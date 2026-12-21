package org.dromara.web.enterprise.gateway;

import cn.hutool.extra.spring.SpringUtil;
import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.command.CommandDigest;
import org.dromara.web.enterprise.integration.*;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.support.DefaultListableBeanFactory;
import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.*;
import org.springframework.test.web.servlet.*;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.web.bind.annotation.*;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.junit.jupiter.*;
import org.testcontainers.utility.MountableFile;
import tools.jackson.databind.json.JsonMapper;
import java.math.BigDecimal;
import java.nio.file.Path;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;
import java.util.function.UnaryOperator;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.dromara.web.enterprise.gateway.NativeV1Contracts.*;
import static org.dromara.web.enterprise.gateway.NativeBudgetContracts.SubjectType;
import static org.dromara.web.enterprise.gateway.NativeBudgetManagementContracts.*;
import static org.dromara.web.enterprise.integration.AiContracts.*;

/** Actual PG/command/outbox plus explicit synthetic native API and identity faults. This is not EB04 enterprise acceptance. */
@Tag("integration") @Testcontainers
class NativeBudgetAdjustmentIT {
    private static final String PASSWORD=UUID.randomUUID().toString();
    private static final JsonMapper MAPPER=JsonMapper.builder().addModule(new org.dromara.common.json.config.JacksonConfig().registerJavaTimeModule()).build();
    private static final AiJson JSON=new AiJson(MAPPER);
    private static final EnterpriseActor ADMIN=new EnterpriseActor(1,"fixture.admin",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.WEB);
    @Container static final GenericContainer<?> postgres=new GenericContainer<>("postgres:17-alpine")
        .withLabel("daswork.native-budget-adjustment",System.getProperty("daswork.test.run-id","native-budget-adjustment"))
        .withEnv("POSTGRES_DB","budget_adjust").withEnv("POSTGRES_USER","budget_adjust").withEnv("POSTGRES_PASSWORD",PASSWORD).withExposedPorts(5432)
        .withCreateContainerCmdModifier(c->c.getHostConfig().withPortBindings(new com.github.dockerjava.api.model.PortBinding(com.github.dockerjava.api.model.Ports.Binding.bindIpAndPort("127.0.0.1",0),new com.github.dockerjava.api.model.ExposedPort(5432))))
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise").toAbsolutePath().normalize()),"/opt/enterprise-database")
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise/bootstrap.sh").toAbsolutePath().normalize()),"/docker-entrypoint-initdb.d/000-bootstrap.sh")
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n",2));
    @BeforeAll static void context(){var beans=new DefaultListableBeanFactory();beans.registerSingleton("jsonMapper",MAPPER);new SpringUtil().postProcessBeanFactory(beans);}
    private JdbcTemplate jdbc;private EnterpriseStore store;private EnterpriseSessions sessions;private NativeBudgetIntentRepository intents;
    private NativeV1AdminAdapter api;private NativeSubjectService subjects;private NativeBudgetManagementService budgets;private AiOperationService operations;private AiOperationWorker worker;
    private final String origin=UUID.randomUUID().toString();private final AtomicInteger sends=new AtomicInteger(),reads=new AtomicInteger();
    private final Map<String,BigDecimal> limits=Collections.synchronizedMap(new HashMap<>());
    private final AtomicBoolean lostAck=new AtomicBoolean(),readUnavailable=new AtomicBoolean();
    private final AtomicReference<Runnable> onSend=new AtomicReference<>(),onRead=new AtomicReference<>();
    private final AtomicReference<UnaryOperator<NativeV1AdminAdapter.BudgetObservation>> transform=new AtomicReference<>(v->v);
    private NativeSubjectService.Mapping enterprise,department,user;

    @BeforeEach void fixture(){
        jdbc=new JdbcTemplate(new DriverManagerDataSource("jdbc:postgresql://"+postgres.getHost()+":"+postgres.getMappedPort(5432)+"/budget_adjust","budget_adjust",PASSWORD));
        assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_schema_history where version='V048'",Integer.class));
        jdbc.execute("truncate enterprise_ai_native_subject,enterprise_ai_operation,enterprise_ai_origin_session,enterprise_ai_impact_preview,enterprise_command,enterprise_command_claim,enterprise_audit,sys_oper_log,sys_user_role,sys_user,sys_dept restart identity cascade");
        jdbc.update("insert into sys_dept(dept_id,parent_id,ancestors,dept_name,dept_code) values(100,0,'0','root','ROOT'),(101,100,'0,100','parent','PARENT'),(102,101,'0,100,101','leaf','LEAF'),(103,100,'0,100','other','OTHER')");
        jdbc.update("update enterprise_instance set state='READY',root_dept_id=100,organization_version=1,version=1 where id=1");
        jdbc.update("insert into sys_user(user_id,user_name,nick_name,account_status,dept_id) values(1,'fixture.admin','Admin','ACTIVE',100),(2,'fixture.employee','Employee','ACTIVE',102)");
        jdbc.update("insert into sys_user_role select 1,role_id from sys_role where role_key='ENTERPRISE_ADMIN'");
        jdbc.update("insert into sys_user_role select 2,role_id from sys_role where role_key='EMPLOYEE'");
        jdbc.update("insert into enterprise_ai_origin_session(ref,token_fingerprint,actor_id,auth_version,expires_at,last_activity) values(?::uuid,repeat('a',64),1,1,now()+interval '8 hours',now())",origin);
        var digest=new CommandDigest(MAPPER,"fixture","fixture:"+Base64.getEncoder().encodeToString(new byte[32]));store=spy(new EnterpriseStore(jdbc,new DataSourceTransactionManager(jdbc.getDataSource()),digest));
        sessions=spy(new EnterpriseSessions(store));doReturn(ADMIN).when(sessions).requireAiOrigin(1,1,origin);doReturn(origin).when(sessions).aiOriginReference();
        api=mock(NativeV1AdminAdapter.class);subjects=new NativeSubjectService(store,JSON,api);
        when(api.observeBudget(any(),any())).thenAnswer(call->initial(call.getArgument(0),call.getArgument(1)));
        enterprise=ready(Subject.ORGANIZATION,1,new BigDecimal("1000"));department=ready(Subject.DEPARTMENT,102,null);user=ready(Subject.USER,2,null);
        reset(api);for(var mapping:List.of(enterprise,department,user))limits.put(mapping.nativeId(),mapping.initialLimit());
        when(api.observeBudget(any(),any())).thenAnswer(call->{assertFalse(TransactionSynchronizationManager.isActualTransactionActive());reads.incrementAndGet();var callback=onRead.get();if(callback!=null)callback.run();
            if(readUnavailable.get())throw new EnterpriseException("NATIVE_RESULT_UNKNOWN",503,"synthetic missing original result");return transform.get().apply(current(call.getArgument(0),call.getArgument(1)));});
        doAnswer(call->{assertFalse(TransactionSynchronizationManager.isActualTransactionActive());sends.incrementAndGet();String id=call.getArgument(0);BudgetChange change=call.getArgument(1);limits.put(id,change.amount());
            var callback=onSend.get();if(callback!=null)callback.run();if(lostAck.get())throw new EnterpriseException("NATIVE_RESULT_UNKNOWN",503,"synthetic lost ACK");return null;}).when(api).sendBudgetAdjustment(anyString(),any(),any());
        intents=new NativeBudgetIntentRepository(store,sessions,JSON);var beans=new DefaultListableBeanFactory();beans.registerSingleton("nativeApi",api);
        operations=new AiOperationService(store,sessions,JSON,List.of(new NativeBudgetAdjustmentHandler(intents,beans.getBeanProvider(NativeV1AdminAdapter.class))));worker=new AiOperationWorker(operations);
        var impacts=new AiImpactService(store,JSON,digest,List.of(new NativeBudgetImpactSource(intents,JSON)));budgets=new NativeBudgetManagementService(store,sessions,JSON,impacts,operations,intents);
    }
    @AfterEach void close(){if(worker!=null)worker.close();}
    @Test void acceptanceIsAtomicAndReplayNeverDoesNativeIo(){
        var input=request(SubjectType.USER,"2",BudgetAction.LIMIT,"100.123456789123456789");int before=reads.get();var receipt=adjust(SubjectType.USER,"2",input);
        assertEquals(Kind.BUDGET_ADJUST,receipt.kind());assertEquals(State.ACCEPTED,receipt.state());assertEquals(0,sends.get());assertEquals(before,reads.get());
        assertEquals(receipt,adjust(SubjectType.USER,"2",input));assertEquals(before,reads.get());assertEquals("2",budgets.get(ADMIN,SubjectType.USER,"2").version());
        drain();assertEquals(1,sends.get());assertEquals(State.SUCCEEDED,operations.get(ADMIN,receipt.operationId()).state());assertEquals("VERIFIED",budgets.get(ADMIN,SubjectType.USER,"2").writeState());
        assertEquals("UNKNOWN",budgets.get(ADMIN,SubjectType.USER,"2").cacheState());assertNull(operations.get(ADMIN,receipt.operationId()).error());assertTrue(operations.get(ADMIN,receipt.operationId()).allowedActions().isEmpty());
        int readAfter=reads.get();assertEquals(receipt,adjust(SubjectType.USER,"2",input));assertEquals(readAfter,reads.get());assertEquals(1,sends.get());
        assertEquals(JSON.map(receipt),store.commandResult(ADMIN,input.commandId()).get("result"));assertNull(jdbc.queryForObject("select to_regclass(\'public.enterprise_ai_ledger_entry\')",String.class));
    }
    @Test void optionalDepartmentRemoveChangesOnlyItsOwnLimitAndRetainsOriginalReferences(){
        var receipt=adjust(SubjectType.DEPARTMENT,"102",request(SubjectType.DEPARTMENT,"102",BudgetAction.REMOVE,null));drain();
        assertEquals(1,sends.get());verify(api).sendBudgetAdjustment(eq(department.nativeId()),eq(new BudgetChange(Subject.DEPARTMENT,BudgetAction.REMOVE,null)),eq(Instant.parse(department.initialResetAt())));
        assertEquals(department,subjects.verified(Subject.DEPARTMENT,102));assertEquals(State.SUCCEEDED,operations.get(ADMIN,receipt.operationId()).state());
    }
    @Test void enterpriseCanRemoveAndRestoreItsLimitWithoutChangingTheCycleOrSpend() {
        var remove = adjust(SubjectType.ENTERPRISE, "1", request(SubjectType.ENTERPRISE, "1", BudgetAction.REMOVE, null));
        drain();
        assertEquals(State.SUCCEEDED, operations.get(ADMIN, remove.operationId()).state());
        assertNull(limits.get(enterprise.nativeId()));
        var restore = adjust(SubjectType.ENTERPRISE, "1", request(SubjectType.ENTERPRISE, "1", BudgetAction.LIMIT, "100"));
        drain();
        assertEquals(State.SUCCEEDED, operations.get(ADMIN, restore.operationId()).state());
        assertEquals("60", intents.get(restore.operationId()).baseline().minimumSpend());
        assertEquals(enterprise, subjects.verified(Subject.ORGANIZATION, 1));
        assertEquals(0, new BigDecimal("100").compareTo(limits.get(enterprise.nativeId())));
    }
    @Test void positiveEnterpriseLimitAndLoweringBelowSpendRetainSpentSixty(){
        var receipt=adjust(SubjectType.ENTERPRISE,"1",request(SubjectType.ENTERPRISE,"1",BudgetAction.LIMIT,"20"));drain();
        assertEquals("60",intents.get(receipt.operationId()).baseline().minimumSpend());assertEquals("VERIFIED",budgets.get(ADMIN,SubjectType.ENTERPRISE,"1").writeState());assertEquals(1,sends.get());
    }
    @Test void zeroLimitIsPersistedAndSentWithoutResettingCycleOrSpend(){
        var receipt=adjust(SubjectType.ENTERPRISE,"1",request(SubjectType.ENTERPRISE,"1",BudgetAction.LIMIT,"0"));drain();
        assertEquals(1,sends.get());assertEquals(0,new BigDecimal(intents.get(receipt.operationId()).amount()).signum());
        assertEquals("60",intents.get(receipt.operationId()).baseline().minimumSpend());
        assertEquals("VERIFIED",budgets.get(ADMIN,SubjectType.ENTERPRISE,"1").writeState());
        verify(api).sendBudgetAdjustment(eq(enterprise.nativeId()),argThat(change->change.subject()==Subject.ORGANIZATION && change.action()==BudgetAction.LIMIT && change.amount()!=null && change.amount().signum()==0),eq(Instant.parse(enterprise.initialResetAt())));
        assertEquals(enterprise,subjects.verified(Subject.ORGANIZATION,1));
    }
    @Test void lostAckCanOnlyObserveOriginalAndNeverBeReplacedByAMatchingRead(){
        lostAck.set(true);var receipt=adjust(SubjectType.USER,"2",request(SubjectType.USER,"2",BudgetAction.LIMIT,"100"));drain();
        assertEquals(State.UNKNOWN,operations.get(ADMIN,receipt.operationId()).state());assertEquals("OBSERVED_WITHOUT_ACK",budgets.get(ADMIN,SubjectType.USER,"2").writeState());
        recover(receipt.operationId());drain();assertEquals(1,sends.get());assertNull(intents.get(receipt.operationId()).writeAckAt());
        assertEquals(List.of("RECONCILE"),operations.get(ADMIN,receipt.operationId()).allowedActions());
    }
    @Test void missingReadAfterWriteIsNotPermissionToSendAgain(){
        onSend.set(()->readUnavailable.set(true));var receipt=adjust(SubjectType.USER,"2",request(SubjectType.USER,"2",BudgetAction.LIMIT,"100"));drain();
        assertEquals(State.UNKNOWN,operations.get(ADMIN,receipt.operationId()).state());recover(receipt.operationId());drain();assertEquals(1,sends.get());
        readUnavailable.set(false);recover(receipt.operationId());drain();assertEquals(1,sends.get());assertEquals(State.SUCCEEDED,operations.get(ADMIN,receipt.operationId()).state());
    }
    @Test void crashAfterClaimBeforeSendAndExpiredLeaseNeverReclaimsSend(){
        var receipt=adjust(SubjectType.USER,"2",request(SubjectType.USER,"2",BudgetAction.LIMIT,"100"));var original=next();
        assertTrue(intents.claim(original,lease(original),current(Subject.USER,user.nativeId())).isPresent());expire(original);worker.process(next());drain();
        assertEquals(0,sends.get());assertEquals(State.UNKNOWN,operations.get(ADMIN,receipt.operationId()).state());recover(receipt.operationId());drain();assertEquals(0,sends.get());
    }
    @Test void expiredUnsentLeaseRequiresCancelAndANewExplicitCommand(){
        var receipt=adjust(SubjectType.USER,"2",request(SubjectType.USER,"2",BudgetAction.LIMIT,"100"));var original=next();expire(original);worker.process(next());drain();
        assertEquals(0,sends.get());recover(receipt.operationId());drain();assertEquals(0,sends.get());assertEquals("NOT_STARTED",intents.get(receipt.operationId()).sendState());
        cancel(receipt.operationId());drain();assertEquals(State.CANCELLED,operations.get(ADMIN,receipt.operationId()).state());
        adjust(SubjectType.USER,"2",request(SubjectType.USER,"2",BudgetAction.LIMIT,"101"));drain();assertEquals(1,sends.get());
    }
    @Test void staleOriginalWorkerCannotClaimAfterReconciliation(){
        adjust(SubjectType.USER,"2",request(SubjectType.USER,"2",BudgetAction.LIMIT,"100"));var old=next();expire(old);var current=next();worker.process(old);worker.process(current);drain();assertEquals(0,sends.get());
    }
    @Test void newCommandAndPreviewCannotBypassAnUnresolvedAdjustment(){
        lostAck.set(true);var input=request(SubjectType.USER,"2",BudgetAction.LIMIT,"100");var receipt=adjust(SubjectType.USER,"2",input);drain();
        var preview=budgets.preview(ADMIN,SubjectType.USER,"2",proposal("2",BudgetAction.LIMIT,"200"));assertEquals(List.of("BUDGET_OPERATION_IN_PROGRESS"),preview.blockedReasons());
        assertCode("IMPACT_BLOCKED",()->adjust(SubjectType.USER,"2",new Adjust(VERSION,ExecutionBackend.LITELLM_DB_API,UUID.randomUUID().toString(),"synthetic new command","2",preview.previewId(),BudgetAction.LIMIT,"200")));
        assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_ai_native_budget_intent",Integer.class));assertEquals(1,sends.get());assertNotNull(receipt.operationId());
    }
    @Test void confirmedAdjustmentsReleaseBothOccupancyChecksForEverySubject(){
        for(var target:List.of(new String[]{"ENTERPRISE","1"},new String[]{"DEPARTMENT","102"},new String[]{"USER","2"})){
            var type=SubjectType.valueOf(target[0]);String id=target[1];
            var firstInput=request(type,id,BudgetAction.LIMIT,"20");var first=adjust(type,id,firstInput);drain();
            assertEquals(TargetType.valueOf(type.name()),first.targetType());assertEquals(id,first.targetId());
            var firstView=operations.get(ADMIN,first.operationId());
            assertEquals(first.targetType(),firstView.targetType());assertEquals(id,firstView.targetId());
            assertEquals(State.SUCCEEDED,operations.get(ADMIN,first.operationId()).state());
            assertEquals("UNKNOWN",budgets.get(ADMIN,type,id).cacheState());
            assertEquals("2",budgets.get(ADMIN,type,id).version());
            assertEquals(List.of(),budgets.preview(ADMIN,type,id,proposal("2",BudgetAction.LIMIT,"200")).blockedReasons());
            var second=adjust(type,id,request(type,id,BudgetAction.LIMIT,"200"));drain();
            assertNotEquals(first.operationId(),second.operationId());assertEquals(State.SUCCEEDED,operations.get(ADMIN,second.operationId()).state());
            assertEquals("3",budgets.get(ADMIN,type,id).version());assertEquals(second.operationId(),budgets.get(ADMIN,type,id).operationId());
            assertEquals(intents.get(first.operationId()).baseline().budgetId(),intents.get(second.operationId()).baseline().budgetId());
            assertEquals(intents.get(first.operationId()).baseline().resetAt(),intents.get(second.operationId()).baseline().resetAt());
            int before=reads.get();assertEquals(first,adjust(type,id,firstInput));assertEquals(before,reads.get());
            assertCode("VERSION_CONFLICT",()->budgets.preview(ADMIN,type,id,proposal("2",BudgetAction.LIMIT,"300")));
        }
        assertEquals(6,sends.get());
    }
    @Test void previouslyCacheOnlyRecoveryCompletesByReadingItsOriginalIntent(){
        var input=request(SubjectType.USER,"2",BudgetAction.LIMIT,"100");var receipt=adjust(SubjectType.USER,"2",input);var work=next();
        var handler=operations.findHandler(Kind.BUDGET_ADJUST,ExecutionBackend.LITELLM_DB_API).orElseThrow();
        assertEquals(State.SUCCEEDED,handler.perform(work,lease(work)).state());
        // Reproduce the old worker's persisted outcome without changing its original send or ACK.
        operations.finish(work,new AiOperationHandler.Transition(State.RECOVERY_REQUIRED,Phase.VERIFYING_NATIVE,CleanupState.NOT_REQUIRED,null,"NATIVE_BUDGET_CACHE_ACK_UNAVAILABLE",false),()->{});
        assertNotNull(intents.get(receipt.operationId()).writeAckAt());recover(receipt.operationId());drain();
        assertEquals(State.SUCCEEDED,operations.get(ADMIN,receipt.operationId()).state());assertNull(operations.get(ADMIN,receipt.operationId()).error());
        assertEquals("UNKNOWN",budgets.get(ADMIN,SubjectType.USER,"2").cacheState());assertEquals(1,sends.get());
        assertEquals(receipt,adjust(SubjectType.USER,"2",input));
    }
    @Test void completedHistoryAndLateQueuedReconcileCannotTouchANewerAdjustment(){
        var first=adjust(SubjectType.USER,"2",request(SubjectType.USER,"2",BudgetAction.LIMIT,"20"));drain();
        var historical=intents.get(first.operationId());var oldOperation=operations.get(ADMIN,first.operationId());
        var second=adjust(SubjectType.USER,"2",request(SubjectType.USER,"2",BudgetAction.LIMIT,"200"));drain();
        var latestControl=budgets.get(ADMIN,SubjectType.USER,"2");var latestOperation=operations.get(ADMIN,second.operationId());
        assertCode("RECOVERY_ACTION_NOT_ALLOWED",()->recover(first.operationId()));
        jdbc.update("insert into enterprise_ai_integration_outbox(id,operation_id,aggregate_version,event_type) values(?::uuid,?::uuid,?,'RECONCILE')",UUID.randomUUID().toString(),first.operationId(),Long.parseLong(oldOperation.version()));
        int before=reads.get();drain();
        assertEquals(before,reads.get());assertEquals(2,sends.get());assertEquals(historical,intents.get(first.operationId()));
        assertEquals(State.SUCCEEDED,operations.get(ADMIN,first.operationId()).state());assertNull(operations.get(ADMIN,first.operationId()).error());
        assertEquals(latestControl,budgets.get(ADMIN,SubjectType.USER,"2"));assertEquals(latestOperation,operations.get(ADMIN,second.operationId()));
        assertEquals(0,new BigDecimal("200").compareTo(limits.get(user.nativeId())));
    }
    @Test void changedIntentUnderSameCommandIsAConflict(){
        var input=request(SubjectType.USER,"2",BudgetAction.LIMIT,"100");adjust(SubjectType.USER,"2",input);
        assertCode("COMMAND_CONFLICT",()->adjust(SubjectType.USER,"2",new Adjust(VERSION,input.executionBackend(),input.commandId(),input.reason(),input.expectedVersion(),input.previewId(),input.action(),"101")));assertEquals(0,sends.get());
    }
    @Test void changedOrganizationAfterPreviewInvalidatesAcceptance(){
        var input=request(SubjectType.USER,"2",BudgetAction.LIMIT,"100");jdbc.update("update enterprise_instance set organization_version=organization_version+1 where id=1");
        assertCode("PREVIEW_STALE",()->adjust(SubjectType.USER,"2",input));assertEquals(0,sends.get());assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_native_budget_intent",Integer.class));
    }
    @Test void changedOrganizationAfterAcceptanceCannotSend(){
        adjust(SubjectType.USER,"2",request(SubjectType.USER,"2",BudgetAction.LIMIT,"100"));jdbc.update("update enterprise_instance set organization_version=organization_version+1 where id=1");drain();assertEquals(0,sends.get());
    }
    @Test void reparentWithoutVersionBumpDuringBaselineReadCannotSend(){
        adjust(SubjectType.USER,"2",request(SubjectType.USER,"2",BudgetAction.LIMIT,"100"));onRead.set(()->jdbc.update("update sys_dept set parent_id=100 where dept_id=102"));drain();assertEquals(0,sends.get());
    }
    @Test void revokedSessionOrActorAfterAcceptanceCannotSend(){
        adjust(SubjectType.USER,"2",request(SubjectType.USER,"2",BudgetAction.LIMIT,"100"));jdbc.update("update enterprise_ai_origin_session set revoked_at=clock_timestamp() where ref=?::uuid",origin);drain();assertEquals(0,sends.get());
    }
    @Test void changedActorAuthVersionDuringBaselineReadCannotSend(){
        adjust(SubjectType.USER,"2",request(SubjectType.USER,"2",BudgetAction.LIMIT,"100"));onRead.set(()->jdbc.update("update sys_user set auth_version=auth_version+1 where user_id=1"));drain();assertEquals(0,sends.get());
    }
    @Test void periodNotInitializedRefusesFirstWrite(){
        adjust(SubjectType.USER,"2",request(SubjectType.USER,"2",BudgetAction.LIMIT,"100"));transform.set(old->new NativeV1AdminAdapter.BudgetObservation(old.subject(),old.nativeId(),old.budgetId(),old.limit(),Instant.now().minusSeconds(1),old.duration(),old.spend(),old.spendPresence(),Instant.now()));drain();assertEquals(0,sends.get());
    }
    @Test void replacedBudgetAfterWriteRemainsUnknown(){
        var receipt=adjust(SubjectType.DEPARTMENT,"102",request(SubjectType.DEPARTMENT,"102",BudgetAction.LIMIT,"100"));
        onSend.set(()->transform.set(old->new NativeV1AdminAdapter.BudgetObservation(old.subject(),old.nativeId(),"other-budget",old.limit(),old.resetAt(),old.duration(),old.spend(),old.spendPresence(),Instant.now())));drain();
        assertEquals(State.UNKNOWN,operations.get(ADMIN,receipt.operationId()).state());assertNull(intents.get(receipt.operationId()).observedAt());assertEquals(1,sends.get());
    }
    @Test void decreasedSpendAfterWriteRemainsUnknown(){
        var receipt=adjust(SubjectType.USER,"2",request(SubjectType.USER,"2",BudgetAction.LIMIT,"100"));
        onSend.set(()->transform.set(old->new NativeV1AdminAdapter.BudgetObservation(old.subject(),old.nativeId(),old.budgetId(),old.limit(),old.resetAt(),old.duration(),BigDecimal.ZERO,Presence.KNOWN,Instant.now())));drain();
        assertEquals(State.UNKNOWN,operations.get(ADMIN,receipt.operationId()).state());assertEquals(1,sends.get());
    }
    @Test void changedResetAfterWriteRemainsUnknown(){
        var receipt=adjust(SubjectType.USER,"2",request(SubjectType.USER,"2",BudgetAction.LIMIT,"100"));
        onSend.set(()->transform.set(old->new NativeV1AdminAdapter.BudgetObservation(old.subject(),old.nativeId(),old.budgetId(),old.limit(),old.resetAt().plusSeconds(1),old.duration(),old.spend(),old.spendPresence(),Instant.now())));drain();assertEquals(State.UNKNOWN,operations.get(ADMIN,receipt.operationId()).state());
    }
    @Test void lateAckAfterLeaseLossIsRetainedAndReconciledWithoutASecondWrite(){
        var receipt=adjust(SubjectType.USER,"2",request(SubjectType.USER,"2",BudgetAction.LIMIT,"100"));var original=next();onSend.set(()->expire(original));worker.process(original);drain();
        assertNotNull(intents.get(receipt.operationId()).writeAckAt());assertEquals(1,sends.get());assertEquals(State.SUCCEEDED,operations.get(ADMIN,receipt.operationId()).state());
    }
    @Test void twoConcurrentWorkersHaveOnlyOneIrreversibleSend() throws Exception {
        var receipt=adjust(SubjectType.USER,"2",request(SubjectType.USER,"2",BudgetAction.LIMIT,"100"));var work=next();var entered=new CountDownLatch(1);var release=new CountDownLatch(1);var pool=Executors.newFixedThreadPool(2);
        onSend.set(()->{entered.countDown();try{assertTrue(release.await(15,TimeUnit.SECONDS));}catch(InterruptedException failure){Thread.currentThread().interrupt();throw new IllegalStateException(failure);}});
        try{var first=pool.submit(()->worker.process(work));assertTrue(entered.await(15,TimeUnit.SECONDS));pool.submit(()->worker.process(work)).get(15,TimeUnit.SECONDS);
            assertNull(intents.get(receipt.operationId()).writeAckAt());
            assertEquals(List.of("BUDGET_OPERATION_IN_PROGRESS"),budgets.preview(ADMIN,SubjectType.USER,"2",proposal("2",BudgetAction.LIMIT,"200")).blockedReasons());
            release.countDown();first.get(15,TimeUnit.SECONDS);}
        finally{release.countDown();pool.shutdownNow();}drain();assertEquals(1,sends.get());assertNotNull(intents.get(receipt.operationId()).writeAckAt());
    }
    @Test void retainedIntentClaimAmountAuthorityAndReceiptCannotBeRewritten(){
        var receipt=adjust(SubjectType.USER,"2",request(SubjectType.USER,"2",BudgetAction.LIMIT,"100"));drain();
        rejects(()->jdbc.update("delete from enterprise_ai_native_budget_intent"));rejects(()->jdbc.update("update enterprise_ai_native_budget_intent set amount=101,version=version+1"));
        rejects(()->jdbc.update("update enterprise_ai_native_budget_intent set send_state='NOT_STARTED',version=version+1"));rejects(()->jdbc.update("update enterprise_ai_native_budget_intent set baseline=baseline||'{\"duration\":\"1d\"}'::jsonb,version=version+1"));
        rejects(()->jdbc.update("update enterprise_ai_native_budget_intent set write_ack_at=null,version=version+1"));rejects(()->jdbc.update("update enterprise_ai_native_budget_control set operation_id=null,version=version+1"));
        rejects(()->jdbc.update("update enterprise_ai_operation set intent=intent||'{\"baseVersion\":\"2\"}'::jsonb where id=?::uuid",receipt.operationId()));assertEquals(1,sends.get());
    }
    @Test void databaseRefusesAnIntentThatDiffersFromItsPreviewOrHasNoLimit(){
        for(var mismatch:List.of(new String[]{"LIMIT",null},new String[]{"LIMIT","101"},new String[]{"REMOVE",null})){
            var input=request(SubjectType.USER,"2",BudgetAction.LIMIT,"100");
            rejects(()->store.command(ADMIN,input.commandId(),"AI_NATIVE_BUDGET_ADJUST","USER:2",JSON.map(input),()->{
                var context=intents.context(SubjectType.USER,2);String operation=UUID.randomUUID().toString();
                var frozen=new AiOperationService.Intent(null,null,null,null,null,null,List.of(),null,"1");
                var accepted=operations.acceptNativeBudget(ADMIN,origin,input.commandId(),TargetType.USER,"2",frozen,input.reason(),operation);
                intents.register(operation,input.commandId(),1,input.previewId(),context,BudgetAction.valueOf(mismatch[0]),mismatch[1]);return JSON.map(accepted);
            }));
            assertEquals("1",budgets.get(ADMIN,SubjectType.USER,"2").version());assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_operation",Integer.class));
        }assertEquals(0,sends.get());
    }
    @Test void databaseRefusesACommittedOperationWithoutItsDurableBudgetIntent(){
        var input=request(SubjectType.USER,"2",BudgetAction.LIMIT,"100");
        var failure=assertThrows(org.springframework.transaction.TransactionSystemException.class,()->store.command(ADMIN,input.commandId(),"AI_NATIVE_BUDGET_ADJUST","USER:2",JSON.map(input),()->{
            var frozen=new AiOperationService.Intent(null,null,null,null,null,null,List.of(),null,"1");
            return JSON.map(operations.acceptNativeBudget(ADMIN,origin,input.commandId(),TargetType.USER,"2",frozen,input.reason(),UUID.randomUUID().toString()));
        }));
        assertTrue(failure.getMostSpecificCause().getMessage().contains("native operation requires its matching durable intent"));
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_operation",Integer.class));assertEquals(0,sends.get());
    }
    @Test void auditFailureRollsBackControlIntentOperationCommandAndOutbox(){
        var input=request(SubjectType.USER,"2",BudgetAction.LIMIT,"100");doThrow(new IllegalStateException("synthetic audit unavailable")).when(store).audit(any(),eq("AI_OPERATION_ACCEPT"),any(),any(),any(),any(),any());
        assertThrows(IllegalStateException.class,()->adjust(SubjectType.USER,"2",input));assertEquals("1",budgets.get(ADMIN,SubjectType.USER,"2").version());
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_native_budget_intent",Integer.class));assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_operation",Integer.class));assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_integration_outbox",Integer.class));assertEquals(0,sends.get());
    }
    @Test void syncProjectionIsVisibleWithoutGrantingCurrencyCacheOrBalanceEvidence(){
        var receipt=adjust(SubjectType.USER,"2",request(SubjectType.USER,"2",BudgetAction.LIMIT,"100"));drain();var beans=new DefaultListableBeanFactory();beans.registerSingleton("api",api);
        var view=new NativeBudgetQueryService(store,new EnterpriseScopeService(store),beans.getBeanProvider(NativeV1AdminAdapter.class)).read(ADMIN,SubjectType.USER,2);var leaf=view.layers().getLast();
        assertEquals(receipt.operationId(),leaf.sync().operationId());assertEquals("VERIFIED",leaf.sync().writeState());assertEquals("UNKNOWN",leaf.sync().cacheState());assertNull(leaf.currency());assertNull(leaf.maxBudget());assertNull(leaf.availableAmount());
    }
    @Test void repeatedBootstrapPreservesAllReceiptsAndNativeClaims() throws Exception {
        var receipt=adjust(SubjectType.USER,"2",request(SubjectType.USER,"2",BudgetAction.LIMIT,"100"));drain();var checksums=jdbc.queryForList("select version,checksum from enterprise_schema_history order by version");
        String before=jdbc.queryForObject("select row_to_json(i)::text from enterprise_ai_native_budget_intent i where operation_id=?::uuid",String.class,receipt.operationId());assertEquals(0,postgres.execInContainer("bash","/opt/enterprise-database/bootstrap.sh").getExitCode());
        assertEquals(checksums,jdbc.queryForList("select version,checksum from enterprise_schema_history order by version"));assertEquals(before,jdbc.queryForObject("select row_to_json(i)::text from enterprise_ai_native_budget_intent i where operation_id=?::uuid",String.class,receipt.operationId()));
    }
    @Test void standalonePublicHttpRequiresVersionStrictDtoAndExplicitPreview() throws Exception {
        doReturn(ADMIN).when(sessions).requireAiAdmin();var http=http();String path="/enterprise/ai/budgets/USER/2";
        assertEquals(404,http.perform(get(path+"/control")).andReturn().getResponse().getStatus());
        assertEquals(200,http.perform(get(path+"/control").header("X-Daswork-AI-Contract",VERSION)).andReturn().getResponse().getStatus());
        var proposal=proposal("1",BudgetAction.LIMIT,"100");String response=http.perform(post(path+":preview").header("X-Daswork-AI-Contract",VERSION).contentType("application/json").content(JSON.write(proposal))).andReturn().getResponse().getContentAsString();
        var preview=JSON.read(JSON.write(JSON.read(response,Map.class).get("data")),ImpactPreview.class);var request=new Adjust(VERSION,ExecutionBackend.LITELLM_DB_API,UUID.randomUUID().toString(),"synthetic HTTP adjustment","1",preview.previewId(),BudgetAction.LIMIT,"100");
        assertEquals(202,http.perform(post(path+":adjust").header("X-Daswork-AI-Contract",VERSION).contentType("application/json").content(JSON.write(request))).andReturn().getResponse().getStatus());assertEquals(0,sends.get());
        assertEquals(400,http.perform(post(path+":preview").header("X-Daswork-AI-Contract",VERSION).contentType("application/json").content(JSON.write(JSON.map(proposal)).replace("\"maxBudget\":\"100\"","\"maxBudget\":100"))).andReturn().getResponse().getStatus());
    }
    @Test void employeesDepartmentManagersDesktopAndPasswordChangeCannotWrite(){
        for(var actor:List.of(new EnterpriseActor(2,"fixture.employee",EnterpriseActor.EMPLOYEE,EnterpriseActor.NORMAL,1,EnterpriseActor.WEB),
            new EnterpriseActor(1,"fixture.admin",EnterpriseActor.DEPARTMENT_ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.WEB),
            new EnterpriseActor(1,"fixture.admin",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.DESKTOP),
            new EnterpriseActor(1,"fixture.admin",EnterpriseActor.ADMIN,EnterpriseActor.CHANGE_PASSWORD,1,EnterpriseActor.WEB))){
            assertEquals(403,assertThrows(EnterpriseException.class,()->budgets.preview(actor,SubjectType.USER,"2",proposal("1",BudgetAction.LIMIT,"100"))).status());
        }assertEquals(0,sends.get());
    }
    private MockMvc http(){return MockMvcBuilders.standaloneSetup(new NativeBudgetManagementController(sessions,budgets,JSON)).setControllerAdvice(new Faults()).build();}
    @RestControllerAdvice static class Faults {@ExceptionHandler(EnterpriseException.class) org.springframework.http.ResponseEntity<Map<String,Object>> failure(EnterpriseException failure){return org.springframework.http.ResponseEntity.status(failure.status()).body(Map.of("errorCode",failure.code()));}}
    private NativeSubjectService.Mapping ready(Subject subject,long id,BigDecimal limit){return NativeSubjectFixture.ready(store,subjects,subject,id,limit);}
    private NativeV1AdminAdapter.BudgetObservation initial(Subject subject,String id){var row=jdbc.queryForMap("select * from enterprise_ai_native_subject where native_id=?",id);return new NativeV1AdminAdapter.BudgetObservation(subject,id,(String)row.get("budget_id"),(BigDecimal)row.get("initial_limit"),EnterpriseStore.instant(row.get("initial_reset_at")),"1mo",subject==Subject.DEPARTMENT?null:new BigDecimal("60"),subject==Subject.DEPARTMENT?Presence.SOURCE_UNAVAILABLE:Presence.KNOWN,Instant.now());}
    private NativeV1AdminAdapter.BudgetObservation current(Subject subject,String id){var old=initial(subject,id);return new NativeV1AdminAdapter.BudgetObservation(subject,id,old.budgetId(),limits.get(id),old.resetAt(),old.duration(),old.spend(),old.spendPresence(),Instant.now());}
    private Proposal proposal(String version,BudgetAction action,String amount){return new Proposal(VERSION,ExecutionBackend.LITELLM_DB_API,version,action,amount);}
    private Adjust request(SubjectType type,String id,BudgetAction action,String amount){String version=budgets.get(ADMIN,type,id).version();var preview=budgets.preview(ADMIN,type,id,proposal(version,action,amount));return new Adjust(VERSION,ExecutionBackend.LITELLM_DB_API,UUID.randomUUID().toString(),"synthetic budget adjustment",version,preview.previewId(),action,amount);}
    private Accepted adjust(SubjectType type,String id,Adjust input){return budgets.adjust(ADMIN,origin,type,id,input);}
    private void recover(String id){var view=operations.get(ADMIN,id);operations.recover(ADMIN,id,new RecoveryRequest(UUID.randomUUID().toString(),"synthetic original-result reconcile",view.version(),RecoveryAction.RECONCILE));}
    private void cancel(String id){var view=operations.get(ADMIN,id);operations.cancel(ADMIN,id,new CancelRequest(UUID.randomUUID().toString(),"synthetic cancel unsent intent",view.version()));}
    private void drain(){for(int i=0;i<12;i++){
        var next=operations.claim(UUID.randomUUID());if(next.isPresent())worker.process(next.get());
        else if(jdbc.queryForObject("select count(*) from enterprise_ai_integration_outbox where (state='PENDING' and next_attempt_at<=now()) or (state='CLAIMED' and lease_until<=now())",Integer.class)==0)return;
    }fail("outbox did not settle");}
    private AiOperationService.Work next(){return operations.claim(UUID.randomUUID()).orElseThrow();}
    private AiOperationHandler.LeaseControl lease(AiOperationService.Work work){return new AiOperationHandler.LeaseControl(){public void requireCurrent(){operations.requireLease(work);}public boolean renew(){return operations.renew(work);}};}
    private void expire(AiOperationService.Work work){jdbc.update("update enterprise_ai_integration_outbox set lease_until=clock_timestamp()-interval '1 second' where id=?::uuid",work.eventId());}
    private static void assertCode(String code,Runnable action){assertEquals(code,assertThrows(EnterpriseException.class,action::run).code());}
    private static void rejects(Runnable action){assertThrows(DataAccessException.class,action::run);}
}
