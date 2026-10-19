package org.dromara.web.enterprise.gateway;

import cn.hutool.extra.spring.SpringUtil;
import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.command.CommandDigest;
import org.dromara.web.enterprise.integration.AiJson;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.support.DefaultListableBeanFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.*;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.junit.jupiter.*;
import org.testcontainers.utility.MountableFile;
import tools.jackson.databind.json.JsonMapper;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.*;
import static org.dromara.web.enterprise.gateway.GatewayAccountingService.*;
import static org.junit.jupiter.api.Assertions.*;

/** Real PG accounting/body transactions with explicit trusted-record fixtures; no gateway authentication, dispatch or Provider acceptance is claimed. */
@Tag("integration") @Testcontainers
class GatewayAccountingIT {
    private static final String PASSWORD=UUID.randomUUID().toString();private static final JsonMapper JSON=JsonMapper.builder().build();
    @Container static final GenericContainer<?> postgres=new GenericContainer<>("postgres:17-alpine")
        .withEnv("POSTGRES_DB","accounting_test").withEnv("POSTGRES_USER","accounting_test").withEnv("POSTGRES_PASSWORD",PASSWORD).withExposedPorts(5432)
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise").toAbsolutePath().normalize()),"/opt/enterprise-database")
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise/bootstrap.sh").toAbsolutePath().normalize()),"/docker-entrypoint-initdb.d/000-enterprise-bootstrap.sh")
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n",2));
    private JdbcTemplate jdbc;private EnterpriseStore store;private GatewayAccountingService service;private String binding;
    private static final Scope ENTERPRISE=new Scope(ScopeType.ENTERPRISE,"1"),USER=new Scope(ScopeType.USER,"1"),DEPARTMENT=new Scope(ScopeType.DEPARTMENT,"100");
    private static final Instant RECEIVED=Instant.parse("2026-10-12T09:00:00Z");
    @BeforeAll static void beans(){var beans=new DefaultListableBeanFactory();beans.registerSingleton("jsonMapper",JSON);new SpringUtil().postProcessBeanFactory(beans);}
    @BeforeEach void setup(){
        var source=new DriverManagerDataSource("jdbc:postgresql://"+postgres.getHost()+":"+postgres.getMappedPort(5432)+"/accounting_test","accounting_test",PASSWORD);jdbc=new JdbcTemplate(source);
        jdbc.execute("truncate enterprise_ai_task,enterprise_ai_provider,enterprise_ai_budget_account,enterprise_ai_body_capacity,enterprise_ai_gateway_service_identity,enterprise_ai_acceptance_envelope restart identity cascade");
        store=new EnterpriseStore(jdbc,new DataSourceTransactionManager(source),new CommandDigest(JSON,"outer","outer:"+Base64.getEncoder().encodeToString(new byte[32])));
        service=new GatewayAccountingService(store,new AiJson(JSON),"CNY","Asia/Shanghai");
        store.tx(()-> {
        new GatewayServiceIdentity(store).register(new GatewayServiceIdentity.Registration("gateway-service","gateway","b".repeat(64)));
        jdbc.update("insert into enterprise_ai_provider(id,name,current_config_version) values(20,'fixture',1)");
        jdbc.update("insert into enterprise_ai_provider_config_revision(provider_id,revision,protocol_profile_id,endpoint) values(20,1,'OPENAI_CHAT_COMPLETIONS_V1','https://provider.test/v1')");
        jdbc.update("insert into enterprise_ai_model(id,alias,display_name) values(100,'fixture','模型')");
        jdbc.update("insert into enterprise_ai_model_revision(model_id,revision,provider_id,provider_config_version,config_digest,snapshot) values(100,1,20,1,?,'{}')","a".repeat(64));
        jdbc.update("insert into enterprise_ai_price_revision(id,model_id,revision,model_revision,currency,effective_at,snapshot) values(1,100,1,1,'CNY',now(),'{}')");
        String task=uuid();binding=uuid();
        jdbc.update("insert into enterprise_ai_task(id,instance_id,subject_type,subject_id,created_session_ref,created_instance_id) values(?::uuid,1,'USER','1',?::uuid,?::uuid)",task,uuid(),uuid());
        jdbc.update("insert into enterprise_ai_generation(task_id,generation,session_ref,execution_instance_id,model_id,model_revision,policy_epoch,state) values(?::uuid,1,?::uuid,?::uuid,100,1,1,'READY')",task,uuid(),uuid());
        jdbc.update("insert into enterprise_ai_binding(id,task_id,generation,model_id,model_revision,purpose,state) values(?::uuid,?::uuid,1,100,1,'BUSINESS','ACTIVE')",binding,task);return null;});
        service.configureCapacity(new Capacity(10000,1000,2000,60,30));service.configureAccount(ENTERPRISE,"2026-10","1.00",0);
    }
    @Test void requestBudgetAndExactBytesCommitOnceAndReplayConflictDoesNotCreateAnotherAttempt(){
        var input=input("0.6",100,List.of(ENTERPRISE,DEPARTMENT,USER));var first=service.recordReservation(input);assertEquals(first,service.recordReservation(input));
        assertEquals(1,count("enterprise_ai_request"));assertEquals(1,count("enterprise_ai_attempt"));assertEquals(3,count("enterprise_ai_attempt_scope"));
        assertMoney("0.6","reserved");assertEquals((long)input.body().length,capacity("occupied_bytes"));assertEquals(100,capacity("reserved_bytes"));
        assertArrayEquals(input.body(),jdbc.queryForObject("select payload from enterprise_ai_body_chunk",byte[].class));
        var changed=new RecordedRequest(input.gatewayId(),input.exchangeId(),input.bindingId(),1,"0.7",input.receivedAt(),input.body(),input.payloadHash(),100,1,Map.of(),input.scopes());
        code("GATEWAY_EXCHANGE_CONFLICT",()->service.recordReservation(changed));assertEquals(1,count("enterprise_ai_attempt"));
    }
    @Test void concurrentAdmissionsCannotExceedOneYuanAndRollbackAllOtherFacts() throws Exception {
        var start=new CountDownLatch(1);var workers=Executors.newFixedThreadPool(2);
        try {var calls=new ArrayList<Future<String>>();for(int i=0;i<2;i++)calls.add(workers.submit(()-> {start.await();try{service.recordReservation(input("0.6",100,List.of(ENTERPRISE,USER)));return "OK";}catch(EnterpriseException failure){return failure.code();}}));
            start.countDown();var outcomes=new ArrayList<String>();for(var future:calls)outcomes.add(future.get(15,TimeUnit.SECONDS));assertEquals(Set.of("OK","BUDGET_EXCEEDED"),new HashSet<>(outcomes));
            assertEquals(1,count("enterprise_ai_request"));assertEquals(1,count("enterprise_ai_capacity_reservation"));assertMoney("0.6","reserved");
        }finally{workers.shutdownNow();}
    }
    @Test void optionalBudgetCreationBackfillsUnknownAndLateSettlementUsesTheNewAccount(){
        var first=service.recordReservation(input("0.8",100,List.of(ENTERPRISE,DEPARTMENT,USER)));dispatched(first);
        assertEquals("UNKNOWN",service.markUnknown(first.attemptId(),uuid(),"gateway:lost-result"));
        code("BUDGET_BELOW_OCCUPIED",()->service.configureAccount(DEPARTMENT,"2026-10","0.5",0));assertEquals(1,count("enterprise_ai_budget_account"));
        var account=service.configureAccount(DEPARTMENT,"2026-10","1",0);assertEquals(0,new BigDecimal(account.reserved()).compareTo(new BigDecimal("0.8")));
        assertEquals("SETTLED",service.settleVerified(first.attemptId(),uuid(),"0.2","provider:usage"));assertEquals(0,jdbc.queryForObject("select reserved from enterprise_ai_budget_account where id=?::uuid",BigDecimal.class,account.id()).signum());
        assertEquals(0,jdbc.queryForObject("select settled from enterprise_ai_budget_account where id=?::uuid",BigDecimal.class,account.id()).compareTo(new BigDecimal("0.2")));
    }
    @Test void settledHistoryBackfillsOnlyItsFrozenDepartmentAndAdjustingBelowOccupiedIsRejected(){
        var first=service.recordReservation(input("0.8",100,List.of(ENTERPRISE,DEPARTMENT,USER)));dispatched(first);service.settleVerified(first.attemptId(),uuid(),"0.3","provider:usage");
        var old=service.configureAccount(DEPARTMENT,"2026-10","0.5",0);assertEquals(0,new BigDecimal(old.settled()).compareTo(new BigDecimal("0.3")));assertEquals(0,new BigDecimal(old.reserved()).signum());
        var current=service.configureAccount(new Scope(ScopeType.DEPARTMENT,"200"),"2026-10","0.5",0);assertEquals(0,new BigDecimal(current.settled()).signum());
        code("BUDGET_BELOW_OCCUPIED",()->service.configureAccount(DEPARTMENT,"2026-10","0.2",old.version()));code("BUDGET_VERSION_STALE",()->service.configureAccount(DEPARTMENT,"2026-10","0.5",0));
        assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update("update enterprise_ai_attempt_scope set scope_id='200'"));
    }
    @Test void usageReplayAndConflictingLateEvidenceNeverDoubleSettleOrOverwrite(){
        var first=service.recordReservation(input("0.8",100,List.of(ENTERPRISE,USER)));dispatched(first);String event=uuid();
        assertEquals("SETTLED",service.settleVerified(first.attemptId(),event,"0.2","provider:usage"));assertEquals("SETTLED",service.settleVerified(first.attemptId(),event,"0.20","provider:usage"));
        code("ACCOUNTING_EVENT_CONFLICT",()->service.settleVerified(first.attemptId(),event,"0.3","provider:usage"));
        assertEquals("EVIDENCE_CONFLICT",service.settleVerified(first.attemptId(),uuid(),"0.3","provider:late"));assertMoney("0.2","settled");assertMoney("0","reserved");assertEquals(2,count("enterprise_ai_ledger_entry"));
        assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update("update enterprise_ai_ledger_entry set amount=0"));
    }
    @Test void unknownRetainsItsSingleReservationAndCannotBeReleasedAsAnUnsentRequest(){
        var first=service.recordReservation(input("0.8",100,List.of(ENTERPRISE,USER)));dispatched(first);String event=uuid();
        service.markUnknown(first.attemptId(),event,"gateway:timeout");service.markUnknown(first.attemptId(),event,"gateway:timeout");assertMoney("0.8","reserved");
        code("DISPATCH_RESULT_UNKNOWN",()->service.rejectBeforeDispatch(first.attemptId(),uuid(),"client:cancel"));assertMoney("0.8","reserved");
    }
    @Test void upperBoundFailureRetainsOccupancyAndRequiresEvidenceReview(){
        var first=service.recordReservation(input("0.6",100,List.of(ENTERPRISE,USER)));dispatched(first);
        assertEquals("REVIEW_REQUIRED",service.settleVerified(first.attemptId(),uuid(),"0.7","provider:over-bound"));assertMoney("0.6","reserved");assertMoney("0","settled");
        code("ACCOUNTING_REVIEW_REQUIRED",()->service.settleVerified(first.attemptId(),uuid(),"0.4","provider:later"));
    }
    @Test void rejectBeforeDispatchReleasesAllBudgetsAndCanBeReplayed(){
        var first=service.recordReservation(input("0.6",100,List.of(ENTERPRISE,USER)));String event=uuid();
        assertEquals("RELEASED",service.rejectBeforeDispatch(first.attemptId(),event,"authority:revoked"));assertEquals("RELEASED",service.rejectBeforeDispatch(first.attemptId(),event,"authority:revoked"));assertMoney("0","reserved");
        service.recordReservation(input("1",100,List.of(ENTERPRISE,USER)));assertMoney("1","reserved");
    }
    @Test void missingMonthlyBudgetAndCapacityRollbackRatherThanAssumeAvailability(){
        var original=input("0.1",100,List.of(ENTERPRISE,USER));var november=new RecordedRequest("gateway",uuid(),binding,1,"0.1",Instant.parse("2026-10-31T16:00:00Z"),original.body(),original.payloadHash(),100,1,Map.of(),original.scopes());
        code("BUDGET_NOT_CONFIGURED",()->service.recordReservation(november));assertEquals(0,count("enterprise_ai_request"));
        jdbc.update("delete from enterprise_ai_body_capacity");code("BODY_CAPACITY_NOT_CONFIGURED",()->service.recordReservation(original));assertEquals(0,count("enterprise_ai_attempt"));assertMoney("0","reserved");
    }
    @Test void binaryChunksAcknowledgeOnlyPersistedOrderedBytesAndTerminalReleasesUnusedSpace(){
        var first=service.recordReservation(input("0.2",100,List.of(ENTERPRISE,USER)));byte[] chinese="汉".getBytes(StandardCharsets.UTF_8);byte[] one={chinese[0]},two={chinese[1],chinese[2]};
        var initial=service.append(first.attemptId(),Direction.RESPONSE,0,0,one,hash(one),false);assertEquals(initial,service.append(first.attemptId(),Direction.RESPONSE,0,0,one,hash(one),false));
        code("BODY_SEQUENCE_CONFLICT",()->service.append(first.attemptId(),Direction.RESPONSE,2,1,two,hash(two),true));
        code("BODY_CHUNK_CONFLICT",()->service.append(first.attemptId(),Direction.RESPONSE,0,0,two,hash(two),false));
        service.append(first.attemptId(),Direction.RESPONSE,1,1,two,hash(two),true);assertEquals(0,capacity("reserved_bytes"));
        var saved=jdbc.queryForList("select c.payload from enterprise_ai_body_chunk c join enterprise_ai_body_manifest m on m.id=c.manifest_id where m.direction='RESPONSE' order by sequence",byte[].class);
        assertArrayEquals(one,saved.getFirst());assertArrayEquals(two,saved.getLast());code("BODY_SEQUENCE_CONFLICT",()->service.append(first.attemptId(),Direction.RESPONSE,2,3,new byte[0],hash(new byte[0]),true));
    }
    @Test void responseOverBoundAndBadHashDoNotProduceAcknowledgementOrModifySavedWatermark(){
        var first=service.recordReservation(input("0.2",2,List.of(ENTERPRISE,USER)));byte[] bytes={1,2,3};
        code("BODY_BOUND_EXCEEDED",()->service.append(first.attemptId(),Direction.RESPONSE,0,0,bytes,hash(bytes),true));
        code("VALIDATION_ERROR",()->service.append(first.attemptId(),Direction.RESPONSE,0,0,new byte[]{1},"a".repeat(64),false));
        assertEquals(0,jdbc.queryForObject("select captured_through from enterprise_ai_body_manifest where direction='RESPONSE'",Long.class));assertEquals(2,capacity("reserved_bytes"));
    }
    @Test void restartUsesExistingAccountingAndBodyHistoryWithoutResettingLimits(){
        var input=input("0.8",100,List.of(ENTERPRISE,USER));var first=service.recordReservation(input);service=new GatewayAccountingService(store,new AiJson(JSON),"CNY","Asia/Shanghai");
        assertEquals(first,service.recordReservation(input));code("BUDGET_EXCEEDED",()->service.recordReservation(input("0.3",100,List.of(ENTERPRISE,USER))));
        var manifest=jdbc.queryForList("select expires_at,received_at from enterprise_ai_body_manifest where direction='RESPONSE'").getFirst();
        assertEquals(RECEIVED,((java.sql.Timestamp)manifest.get("received_at")).toInstant());assertEquals(RECEIVED.plusSeconds(30*86400L),((java.sql.Timestamp)manifest.get("expires_at")).toInstant());
    }
    @Test void directWritersCannotRewriteOwnershipPriceOrBudgetAndBodySummaries(){
        var first=service.recordReservation(input("0.6",100,List.of(ENTERPRISE,USER)));
        assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update("update enterprise_ai_task set subject_id='2'"));
        assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update("update enterprise_ai_attempt set upper_bound=0 where id=?::uuid",first.attemptId()));
        assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update("update enterprise_ai_budget_account set reserved=0"));
        assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update("update enterprise_ai_body_manifest set captured_through=0 where direction='REQUEST'"));
        assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update("update enterprise_ai_body_capacity set occupied_bytes=0"));
        assertMoney("0.6","reserved");
    }
    @Test void invalidBindingAndForeignSubjectScopesRollbackAllAccounting(){
        code("BILLING_SCOPE_INVALID",()->service.recordReservation(input("0.1",100,List.of(ENTERPRISE,new Scope(ScopeType.USER,"2")))));
        jdbc.update("update enterprise_ai_binding set state='REVOKED' where id=?::uuid",binding);
        code("GATEWAY_BINDING_UNAVAILABLE",()->service.recordReservation(input("0.1",100,List.of(ENTERPRISE,USER))));assertEquals(0,count("enterprise_ai_request"));assertMoney("0","reserved");
    }
    @Test void requiredAcceptancePolicyCannotBeOmittedAndStartupReplayDoesNotResetIt(){
        service=new GatewayAccountingService(store,new AiJson(JSON),"CNY","Asia/Shanghai",true);
        code("ACCEPTANCE_ENVELOPE_NOT_CONFIGURED",()->service.recordReservation(input("0.6",100,List.of(ENTERPRISE,USER))));assertEquals(0,count("enterprise_ai_request"));
        var cap=cap();cap.configure("a04-new","NEW_A04_T08_T13_X01_X03_ACCEPTANCE","1.00",List.of("gateway"));
        var request=input("0.6",100,List.of(ENTERPRISE,USER));var first=service.recordReservation(request);assertEquals(first,service.recordReservation(request));
        cap.configure("a04-new","NEW_A04_T08_T13_X01_X03_ACCEPTANCE","1.00",List.of("gateway"));acceptanceMoney("0.6","reserved");
        code("ACCEPTANCE_AUTHORIZATION_CONFLICT",()->cap.configure("a04-new","NEW_A04_T08_T13_X01_X03_ACCEPTANCE","2.00",List.of("gateway")));
        code("ACCEPTANCE_GATEWAY_ALREADY_ENROLLED",()->cap.configure("replacement","NEW_ACCEPTANCE","1.00",List.of("gateway")));
        assertEquals(1,count("enterprise_ai_acceptance_envelope"));assertEquals(2,count("enterprise_ai_acceptance_event"));
    }
    @Test void crossMonthAndReconstructedServiceKeepCumulativeOneYuanIncludingUnknown(){
        cap().configure("a04-new","NEW_A04_T08_T13_X01_X03_ACCEPTANCE","1.00",List.of("gateway"));
        var october=service.recordReservation(input("0.6",100,List.of(ENTERPRISE,USER)));dispatched(october);service.markUnknown(october.attemptId(),uuid(),"gateway:timeout");
        service=new GatewayAccountingService(store,new AiJson(JSON),"CNY","Asia/Shanghai");service.configureAccount(ENTERPRISE,"2026-11","10",0);
        code("ACCEPTANCE_LIMIT_EXCEEDED",()->service.recordReservation(november("0.5")));acceptanceMoney("0.6","reserved");assertEquals(1,count("enterprise_ai_attempt"));
        service.recordReservation(november("0.4"));acceptanceMoney("1","reserved");
        service.settleVerified(october.attemptId(),uuid(),"0.2","provider:late");acceptanceMoney("0.2","settled");acceptanceMoney("0.4","reserved");
        assertEquals(0,jdbc.queryForObject("select settled from enterprise_ai_budget_account where period='2026-10'",BigDecimal.class).compareTo(new BigDecimal("0.2")));
        assertEquals(0,jdbc.queryForObject("select settled from enterprise_ai_budget_account where period='2026-11'",BigDecimal.class).signum());
    }
    @Test void cumulativeLastAmountCompetitionAcrossGatewaysUsesTheSameAttemptTransaction() throws Exception {
        service.configureAccount(ENTERPRISE,"2026-10","10",1);store.tx(()->{new GatewayServiceIdentity(store).register(new GatewayServiceIdentity.Registration("gateway-two-service","gateway-two","c".repeat(64)));return null;});
        cap().configure("a04-new","NEW_A04_T08_T13_X01_X03_ACCEPTANCE","1.00",List.of("gateway","gateway-two"));
        var start=new CountDownLatch(1);var workers=Executors.newFixedThreadPool(2);
        try {var futures=new ArrayList<Future<String>>();for(String gateway:List.of("gateway","gateway-two"))futures.add(workers.submit(()->{start.await();var initial=input("0.6",100,List.of(ENTERPRISE,USER));
            var request=new RecordedRequest(gateway,initial.exchangeId(),binding,1,"0.6",RECEIVED,initial.body(),initial.payloadHash(),100,1,Map.of(),initial.scopes());
            try{service.recordReservation(request);return "OK";}catch(EnterpriseException failure){return failure.code();}}));start.countDown();var outcomes=new HashSet<String>();for(var future:futures)outcomes.add(future.get(15,TimeUnit.SECONDS));
            assertEquals(Set.of("OK","ACCEPTANCE_LIMIT_EXCEEDED"),outcomes);assertEquals(1,count("enterprise_ai_request"));assertEquals(1,count("enterprise_ai_acceptance_attempt"));assertEquals(1,count("enterprise_ai_capacity_reservation"));acceptanceMoney("0.6","reserved");
        }finally{workers.shutdownNow();}
    }
    @Test void enrollingAfterHistoryBackfillsAllPeriodsAndRefusesInsufficientAuthorization(){
        var october=service.recordReservation(input("0.6",100,List.of(ENTERPRISE,USER)));dispatched(october);service.settleVerified(october.attemptId(),uuid(),"0.3","provider:usage");
        service.configureAccount(ENTERPRISE,"2026-11","1",0);var next=service.recordReservation(november("0.6"));dispatched(next);service.markUnknown(next.attemptId(),uuid(),"gateway:unknown");
        code("ACCEPTANCE_LIMIT_BELOW_OCCUPIED",()->cap().configure("a04-new","NEW_A04_T08_T13_X01_X03_ACCEPTANCE","0.8",List.of("gateway")));
        assertEquals(0,count("enterprise_ai_acceptance_gateway"));assertEquals(0,count("enterprise_ai_acceptance_event"));
        cap().configure("a04-new","NEW_A04_T08_T13_X01_X03_ACCEPTANCE","1",List.of("gateway"));assertEquals(2,count("enterprise_ai_acceptance_attempt"));acceptanceMoney("0.3","settled");acceptanceMoney("0.6","reserved");
    }
    @Test void unknownReplayAndOverBoundEvidenceRetainExactlyOneCumulativeReservation(){
        cap().configure("a04-new","NEW_A04_T08_T13_X01_X03_ACCEPTANCE","1",List.of("gateway"));var first=service.recordReservation(input("0.6",100,List.of(ENTERPRISE,USER)));dispatched(first);
        String event=uuid();service.markUnknown(first.attemptId(),event,"gateway:lost");service.markUnknown(first.attemptId(),event,"gateway:lost");acceptanceMoney("0.6","reserved");
        assertEquals("REVIEW_REQUIRED",service.settleVerified(first.attemptId(),uuid(),"0.7","provider:over-bound"));acceptanceMoney("0.6","reserved");acceptanceMoney("0","settled");
        code("BILLING_MODEL_PAUSED",()->service.recordReservation(input("0.2",100,List.of(ENTERPRISE,USER))));
        assertEquals(1,count("enterprise_ai_billing_model_pause"));assertEquals(1,count("enterprise_ai_cost_anomaly"));acceptanceMoney("0.6","reserved");
    }
    @Test void settlementReplayAndUnsentReleaseNeverResetOrDoubleSpendCumulativeHistory(){
        cap().configure("a04-new","NEW_A04_T08_T13_X01_X03_ACCEPTANCE","1",List.of("gateway"));var first=service.recordReservation(input("0.6",100,List.of(ENTERPRISE,USER)));dispatched(first);String event=uuid();
        service.settleVerified(first.attemptId(),event,"0.2","provider:usage");service.settleVerified(first.attemptId(),event,"0.20","provider:usage");
        assertEquals("EVIDENCE_CONFLICT",service.settleVerified(first.attemptId(),uuid(),"0.3","provider:conflict"));acceptanceMoney("0.2","settled");
        var second=service.recordReservation(input("0.8",100,List.of(ENTERPRISE,USER)));service.rejectBeforeDispatch(second.attemptId(),uuid(),"authority:unsent");acceptanceMoney("0.2","settled");acceptanceMoney("0","reserved");
        code("ACCEPTANCE_LIMIT_EXCEEDED",()->service.recordReservation(input("0.9",100,List.of(ENTERPRISE,USER))));assertEquals(2,count("enterprise_ai_attempt"));
    }
    @Test void databaseWritersCannotResetCumulativeSummaryMoveReferencesOrBypassEnrollment(){
        cap().configure("a04-new","NEW_A04_T08_T13_X01_X03_ACCEPTANCE","1",List.of("gateway"));var first=service.recordReservation(input("0.6",100,List.of(ENTERPRISE,USER)));
        assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update("update enterprise_ai_acceptance_envelope set reserved=0"));
        assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update("update enterprise_ai_acceptance_envelope set limit_amount=2"));
        assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update("delete from enterprise_ai_acceptance_attempt"));
        assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update("update enterprise_ai_acceptance_gateway set envelope_id='replacement'"));
        var rejected=assertThrows(org.springframework.transaction.TransactionSystemException.class,()->store.tx(()->{jdbc.update("insert into enterprise_ai_attempt(id,request_id,ordinal,model_id,model_revision,price_revision,period,currency,upper_bound) select ?::uuid,request_id,2,model_id,model_revision,price_revision,period,currency,0 from enterprise_ai_attempt where id=?::uuid",uuid(),first.attemptId());return null;}));
        assertTrue(rejected.getMostSpecificCause().getMessage().contains("acceptance enrollment must include every retained gateway attempt"));
        assertEquals(1,count("enterprise_ai_attempt"));acceptanceMoney("0.6","reserved");
    }
    @Test void priceV1ExcessPrecisionIsRejectedByBothJavaAndOtherSqlWriters(){
        code("VALIDATION_ERROR",()->service.recordReservation(input("0.0000000000001",100,List.of(ENTERPRISE,USER))));
        assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update("insert into enterprise_ai_acceptance_envelope(id,authorization_scope,currency,limit_amount) values('bad-scale','TEST','CNY',0.0000000000001)"));
        assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update("insert into enterprise_ai_acceptance_envelope(id,authorization_scope,currency,limit_amount) values('bad-range','TEST','CNY',1e26)"));
        assertEquals(0,count("enterprise_ai_acceptance_envelope"));
    }
    @Test void checkCensusUsesExactDiagnosticAssociationAndCountsEachAttemptCostOnceAcrossBudgetDimensions(){
        String check=uuid(),otherCheck=uuid(),diagnostic=diagnosticBinding(check);var first=service.recordReservation(diagnosticInput(diagnostic,"0.2",List.of(ENTERPRISE,new Scope(ScopeType.SERVICE,"check-executor"),DEPARTMENT)));
        service.configureAccount(DEPARTMENT,"2026-10","1",0);service.recordReservation(diagnosticInput(diagnosticBinding(otherCheck),"0.2",List.of(ENTERPRISE,new Scope(ScopeType.SERVICE,"check-executor"))));service.recordReservation(input("0.1",100,List.of(ENTERPRISE,USER)));
        terminal(first,"SUCCEEDED");byte[] bytes="private diagnostic response".getBytes(StandardCharsets.UTF_8);service.append(first.attemptId(),Direction.RESPONSE,0,0,bytes,hash(bytes),true);service.settleVerified(first.attemptId(),uuid(),"0.05","fixture:usage");
        var snapshot=checkQuery().check(check);assertEquals(check,snapshot.checkId());assertEquals(1,snapshot.requests().size());assertEquals(1,snapshot.attempts().size());assertEquals(diagnostic,snapshot.bindings().getFirst().id());assertEquals(first.requestId(),snapshot.requests().getFirst().id());assertEquals(first.attemptId(),snapshot.attempts().getFirst().id());
        assertEquals(0,new BigDecimal(snapshot.money().getFirst().confirmedCost()).compareTo(new BigDecimal("0.05")));assertEquals(0,new BigDecimal(snapshot.money().getFirst().heldUpperBound()).signum());
        assertEquals(0,snapshot.unresolvedExecution());assertEquals(0,snapshot.unresolvedAccounting());assertEquals(0,snapshot.incompleteBodies());assertEquals("UNVERIFIED",snapshot.attempts().getFirst().providerBillingEvidence());assertTrue(count("enterprise_ai_ledger_entry")>snapshot.attempts().size());
        String serialized=new AiJson(JSON).write(snapshot);assertFalse(serialized.contains("private diagnostic response"));assertFalse(serialized.contains("你好"));assertFalse(serialized.contains("payload_hash"));assertFalse(serialized.contains("session_ref"));assertFalse(serialized.contains("QUALIFIED"));
        assertEquals(snapshot.version(),checkQuery().check(check).version());
    }
    @Test void cancelledCheckExecutionRetainsUnknownAccountingAndPartialBodyAfterBindingRevocation(){
        String check=uuid(),diagnostic=diagnosticBinding(check);var first=service.recordReservation(diagnosticInput(diagnostic,"0.6",List.of(ENTERPRISE,new Scope(ScopeType.SERVICE,"check-executor"))));
        terminal(first,"CANCELLED");service.markUnknown(first.attemptId(),uuid(),"fixture:cancel-lost-usage");jdbc.update("update enterprise_ai_binding set state='REVOKED' where id=?::uuid",diagnostic);
        var pending=checkQuery().check(check);assertEquals("REVOKED",pending.bindings().getFirst().state());assertEquals(0,pending.unresolvedExecution());assertEquals(1,pending.unresolvedAccounting());assertEquals(1,pending.unknownAccounting());assertEquals(1,pending.incompleteBodies());assertEquals(0,new BigDecimal(pending.money().getFirst().heldUpperBound()).compareTo(new BigDecimal("0.6")));
        service.settleVerified(first.attemptId(),uuid(),"0.1","fixture:late-usage");var settled=checkQuery().check(check);assertNotEquals(pending.version(),settled.version());assertEquals(0,settled.unresolvedAccounting());assertEquals(1,settled.incompleteBodies());assertEquals("CANCELLED",settled.attempts().getFirst().dispatchState());assertEquals("SETTLED",settled.attempts().getFirst().accountingState());
    }
    @Test void settledCheckAccountingDoesNotHideUnknownExecutionOrPromoteProviderBillingEvidence(){
        String check=uuid(),diagnostic=diagnosticBinding(check);var first=service.recordReservation(diagnosticInput(diagnostic,"0.4",List.of(ENTERPRISE,new Scope(ScopeType.SERVICE,"check-executor"))));dispatched(first);service.markUnknown(first.attemptId(),uuid(),"fixture:lost-dispatch-result");service.settleVerified(first.attemptId(),uuid(),"0.1","fixture:known-usage");
        service.append(first.attemptId(),Direction.RESPONSE,0,0,new byte[0],hash(new byte[0]),true);var snapshot=checkQuery().check(check);
        assertEquals(1,snapshot.unresolvedExecution());assertEquals(0,snapshot.unresolvedAccounting());assertEquals(0,snapshot.incompleteBodies());assertEquals("UNKNOWN",snapshot.attempts().getFirst().dispatchState());assertEquals("UNVERIFIED",snapshot.attempts().getFirst().providerBillingEvidence());
    }
    @Test void checkUpperBoundReviewKeepsOriginalHeldAmountAndDoesNotReportZeroPendingFees(){
        String check=uuid(),diagnostic=diagnosticBinding(check);var first=service.recordReservation(diagnosticInput(diagnostic,"0.2",List.of(ENTERPRISE,new Scope(ScopeType.SERVICE,"check-executor"))));terminal(first,"FAILED");assertEquals("REVIEW_REQUIRED",service.settleVerified(first.attemptId(),uuid(),"0.3","fixture:excess"));
        var snapshot=checkQuery().check(check);assertEquals(1,snapshot.reviewRequired());assertEquals(1,snapshot.unresolvedAccounting());assertEquals(0,snapshot.unresolvedExecution());assertEquals(0,new BigDecimal(snapshot.money().getFirst().heldUpperBound()).compareTo(new BigDecimal("0.2")));assertEquals(0,new BigDecimal(snapshot.money().getFirst().confirmedCost()).signum());
    }
    @Test void checkCensusRequiresAServiceDiagnosticBindingInsteadOfAssumingUnknownChecksHaveZeroFees(){
        code("CHECK_ACCOUNTING_SNAPSHOT_UNAVAILABLE",()->checkQuery().check(uuid()));
        String check=uuid();store.tx(()->{jdbc.update("insert into enterprise_ai_binding(id,task_id,generation,model_id,model_revision,purpose,check_id,state) select ?::uuid,task_id,generation,model_id,model_revision,'DIAGNOSTIC',?::uuid,'ACTIVE' from enterprise_ai_binding where id=?::uuid",uuid(),check,binding);return null;});
        code("CHECK_ACCOUNTING_SNAPSHOT_UNAVAILABLE",()->checkQuery().check(check));
        String valid=uuid();diagnosticBinding(valid);var empty=checkQuery().check(valid);assertTrue(empty.requests().isEmpty());assertTrue(empty.attempts().isEmpty());assertTrue(empty.money().isEmpty());assertEquals(1,empty.bindings().size());assertEquals(0,empty.unresolvedAccounting());
    }
    @Test void missingBodySourceOrFalseWatermarkCannotProduceVerifiedCheckAccounting(){
        String check=uuid(),diagnostic=diagnosticBinding(check);var first=service.recordReservation(diagnosticInput(diagnostic,"0.2",List.of(ENTERPRISE,new Scope(ScopeType.SERVICE,"check-executor"))));var original=checkQuery().check(check);
        jdbc.execute("alter table enterprise_ai_body_chunk rename to injected_unavailable_check_chunks");
        try {var failure=assertThrows(EnterpriseException.class,()->checkQuery().check(check));assertEquals("CHECK_ACCOUNTING_SNAPSHOT_UNAVAILABLE",failure.code());assertEquals(503,failure.status());assertFalse(failure.getMessage().contains("injected_unavailable"));}
        finally {jdbc.execute("alter table injected_unavailable_check_chunks rename to enterprise_ai_body_chunk");}
        assertEquals(original.version(),checkQuery().check(check).version());
        assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update("update enterprise_ai_body_manifest set captured_through=captured_through+1 where attempt_id=?::uuid and direction='REQUEST'",first.attemptId()));
        code("CHECK_ACCOUNTING_SNAPSHOT_UNAVAILABLE",()->store.tx(()->{jdbc.update("update enterprise_ai_body_manifest set captured_through=captured_through+1 where attempt_id=?::uuid and direction='REQUEST'",first.attemptId());return checkQuery().check(check);}));
        assertEquals(original.version(),checkQuery().check(check).version());assertEquals(1,count("enterprise_ai_attempt"));assertMoney("0.2","reserved");
    }
    @Test void missingLedgerOrAnAttemptStateWithoutMatchingReservationsCannotBecomeVerifiedCheckFees(){
        String check=uuid(),diagnostic=diagnosticBinding(check);var first=service.recordReservation(diagnosticInput(diagnostic,"0.2",List.of(ENTERPRISE,new Scope(ScopeType.SERVICE,"check-executor"))));var original=checkQuery().check(check);
        jdbc.execute("alter table enterprise_ai_ledger_entry rename to injected_unavailable_check_ledger");
        try {code("CHECK_ACCOUNTING_SNAPSHOT_UNAVAILABLE",()->checkQuery().check(check));}
        finally {jdbc.execute("alter table injected_unavailable_check_ledger rename to enterprise_ai_ledger_entry");}
        assertEquals(original.version(),checkQuery().check(check).version());
        assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update("update enterprise_ai_attempt set accounting_state='SETTLED',confirmed_cost=0.1,dispatch_state='SUCCEEDED',version=version+1 where id=?::uuid",first.attemptId()));
        code("CHECK_ACCOUNTING_SNAPSHOT_UNAVAILABLE",()->store.tx(()->{jdbc.update("update enterprise_ai_attempt set accounting_state='SETTLED',confirmed_cost=0.1,dispatch_state='SUCCEEDED',version=version+1 where id=?::uuid",first.attemptId());return checkQuery().check(check);}));
        assertEquals(original.version(),checkQuery().check(check).version());assertMoney("0.2","reserved");assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_ledger_entry where event_type='SETTLE'",Long.class));
    }
    @Test void persistedChunkBytesMustMatchTheirHashBeforeReportingACompleteDiagnosticBody(){
        String check=uuid(),diagnostic=diagnosticBinding(check);var first=service.recordReservation(diagnosticInput(diagnostic,"0.2",List.of(ENTERPRISE,new Scope(ScopeType.SERVICE,"check-executor"))));byte[] corrupt="injected body mismatch".getBytes(StandardCharsets.UTF_8);
        String manifest=jdbc.queryForObject("select id::text from enterprise_ai_body_manifest where attempt_id=?::uuid and direction='RESPONSE'",String.class,first.attemptId());
        assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update("insert into enterprise_ai_body_chunk(manifest_id,sequence,byte_offset,payload,content_hash,terminal) values(?::uuid,0,0,?,repeat('0',64),true)",manifest,corrupt));
        var partial=checkQuery().check(check);assertEquals(1,partial.incompleteBodies());
        service.append(first.attemptId(),Direction.RESPONSE,0,0,corrupt,hash(corrupt),true);var complete=checkQuery().check(check);assertEquals(0,complete.incompleteBodies());assertNotEquals(partial.version(),complete.version());assertMoney("0.2","reserved");
    }
    @Test void retirementRetainsUnknownCostAfterGenerationClosureAndRequiresSeparateExecutionCompletion() {
        var receipt=service.recordReservation(input("0.2",100,List.of(ENTERPRISE,USER)));dispatched(receipt);
        service.markUnknown(receipt.attemptId(),uuid(),"retirement-accounting-fixture:unresolved");
        jdbc.update("update enterprise_ai_binding set state='REVOKED' where id=?::uuid",binding);
        jdbc.update("update enterprise_ai_generation set state='CLOSED'");
        var dependencies=new org.dromara.web.enterprise.model.ModelRetirementDependencies(store,new AiJson(JSON));
        var census=dependencies.census(100,1,null);assertTrue(census.dependencies().stream().anyMatch(org.dromara.web.enterprise.model.ModelRetirementDependencies.Dependency::unknown));
        assertMoney("0.2","reserved");code("REVISION_REFERENCED",()->dependencies.requireReady(census));
        assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update("update enterprise_ai_model_revision set retired_at=now() where model_id=100"));
        assertEquals("SETTLED",service.settleVerified(receipt.attemptId(),uuid(),"0.15","retirement-accounting-fixture:synthetic-cost"));
        assertMoney("0","reserved");assertMoney("0.15","settled");
        // A synthetic internal accounting fact does not finish execution or demonstrate a paid Provider call.
        code("REVISION_REFERENCED",()->dependencies.requireReady(dependencies.census(100,1,null)));
        terminal(receipt,"SUCCEEDED");dependencies.requireReady(dependencies.census(100,1,null));
        jdbc.update("update enterprise_ai_model_revision set retired_at=now() where model_id=100");
        assertEquals(1,count("enterprise_ai_request"));assertEquals(1,count("enterprise_ai_attempt"));assertMoney("0.15","settled");
    }
    private GatewayCheckAccountingSnapshotService checkQuery(){return new GatewayCheckAccountingSnapshotService(store,new AiJson(JSON));}
    private String diagnosticBinding(String check){
        Scope owner=new Scope(ScopeType.SERVICE,"check-executor");if(jdbc.queryForList("select id from enterprise_ai_budget_account where scope_type='SERVICE' and scope_id='check-executor'").isEmpty())service.configureAccount(owner,"2026-10","1",0);
        return store.tx(()->{String task=uuid(),id=uuid();jdbc.update("insert into enterprise_ai_task(id,instance_id,subject_type,subject_id,created_session_ref,created_instance_id) values(?::uuid,1,'SERVICE','check-executor',?::uuid,?::uuid)",task,uuid(),uuid());
            jdbc.update("insert into enterprise_ai_generation(task_id,generation,session_ref,execution_instance_id,model_id,model_revision,policy_epoch,state) values(?::uuid,1,?::uuid,?::uuid,100,1,1,'READY')",task,uuid(),uuid());
            jdbc.update("insert into enterprise_ai_binding(id,task_id,generation,model_id,model_revision,purpose,check_id,state) values(?::uuid,?::uuid,1,100,1,'DIAGNOSTIC',?::uuid,'ACTIVE')",id,task,check);return id;});
    }
    private RecordedRequest diagnosticInput(String diagnostic,String upper,List<Scope> scopes){var original=input(upper,100,scopes);return new RecordedRequest(original.gatewayId(),original.exchangeId(),diagnostic,1,upper,original.receivedAt(),original.body(),original.payloadHash(),100,1,original.organizationSnapshot(),scopes);}
    private void terminal(Receipt receipt,String state){jdbc.update("update enterprise_ai_attempt set dispatch_state=?,version=version+1 where id=?::uuid",state,receipt.attemptId());}
    private GatewayAcceptanceEnvelope cap(){return new GatewayAcceptanceEnvelope(store,"CNY");}
    private void acceptanceMoney(String amount,String field){assertEquals(0,jdbc.queryForObject("select "+field+" from enterprise_ai_acceptance_envelope where id='a04-new'",BigDecimal.class).compareTo(new BigDecimal(amount)));}
    private RecordedRequest november(String upper){var initial=input(upper,100,List.of(ENTERPRISE,USER));return new RecordedRequest("gateway",initial.exchangeId(),binding,1,upper,Instant.parse("2026-10-31T16:00:00Z"),initial.body(),initial.payloadHash(),100,1,Map.of(),initial.scopes());}
    private RecordedRequest input(String upper,long response,List<Scope> scopes){byte[] body="{\"input\":\"你好\"}".getBytes(StandardCharsets.UTF_8);return new RecordedRequest("gateway",uuid(),binding,1,upper,RECEIVED,body,hash(body),response,1,Map.of(),scopes);}
    private void dispatched(Receipt first){jdbc.update("update enterprise_ai_attempt set dispatch_state='DISPATCHED' where id=?::uuid",first.attemptId());}
    private long count(String table){return jdbc.queryForObject("select count(*) from "+table,Long.class);}
    private long capacity(String field){return jdbc.queryForObject("select "+field+" from enterprise_ai_body_capacity where instance_id=1",Long.class);}
    private void assertMoney(String expected,String field){assertEquals(0,jdbc.queryForObject("select "+field+" from enterprise_ai_budget_account where scope_type='ENTERPRISE'",BigDecimal.class).compareTo(new BigDecimal(expected)));}
    private static String uuid(){return UUID.randomUUID().toString();}
    private static void code(String expected,Runnable action){assertEquals(expected,assertThrows(EnterpriseException.class,action::run).code());}
}
