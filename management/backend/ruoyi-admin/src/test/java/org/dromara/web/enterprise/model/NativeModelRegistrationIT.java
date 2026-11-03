package org.dromara.web.enterprise.model;

import cn.hutool.extra.spring.SpringUtil;
import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.command.CommandDigest;
import org.dromara.web.enterprise.credential.*;
import org.dromara.web.enterprise.gateway.*;
import org.dromara.web.enterprise.integration.*;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.support.DefaultListableBeanFactory;
import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.*;
import org.springframework.transaction.support.TransactionSynchronizationManager;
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
import static org.dromara.web.enterprise.integration.AiContracts.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

/** Real business PostgreSQL, existing command/receipt/worker and injected native HTTP faults. No inference or enterprise-license bypass. */
@Tag("integration") @Testcontainers
// Original protocol/SQL tests use explicit historical fixtures; currentWorker tests use production handlers.
class NativeModelRegistrationIT {
    private static final String PASSWORD=UUID.randomUUID().toString(),KEY=Base64.getEncoder().encodeToString(new byte[32]);
    private static final JsonMapper MAPPER=JsonMapper.builder().addModule(new org.dromara.common.json.config.JacksonConfig().registerJavaTimeModule()).build();private static final AiJson JSON=new AiJson(MAPPER);
    @Container static final GenericContainer<?> postgres=new GenericContainer<>("postgres:17-alpine").withExposedPorts(5432)
        .withCreateContainerCmdModifier(c->c.getHostConfig().withPortBindings(new com.github.dockerjava.api.model.PortBinding(com.github.dockerjava.api.model.Ports.Binding.bindIpAndPort("127.0.0.1",0),new com.github.dockerjava.api.model.ExposedPort(5432))))
        .withEnv("POSTGRES_DB","native_model_intent").withEnv("POSTGRES_USER","native_model_intent").withEnv("POSTGRES_PASSWORD",PASSWORD)
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise").toAbsolutePath().normalize()),"/opt/enterprise-database")
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise/bootstrap.sh").toAbsolutePath().normalize()),"/docker-entrypoint-initdb.d/001-bootstrap.sh")
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n",2));
    private final EnterpriseActor admin=new EnterpriseActor(1,"fixture.admin",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.WEB);
    private final EnterpriseActor recovery=new EnterpriseActor(2,"fixture.recovery",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.WEB);
    private final String origin=UUID.randomUUID().toString(),recoveryOrigin=UUID.randomUUID().toString();
    private JdbcTemplate jdbc;private EnterpriseStore store;private EnterpriseSessions sessions;private AiOperationService operations;
    private NativeModelIntentRepository intents;private HistoricalNativeModelRegistrationServiceFixture models;private NativeModelApiAdapter modelApi;private AiOperationWorker worker;
    private NativeModelCatalogService catalog;private HistoricalNativeModelCatalogFixture historicalCatalog;
    private NativeCredentialApiAdapter.Reference credential;private final AtomicInteger sends=new AtomicInteger(),lookups=new AtomicInteger();
    private final AtomicBoolean loseReply=new AtomicBoolean(),matched=new AtomicBoolean(true);private final AtomicReference<Runnable> duringCreate=new AtomicReference<>();
    private final AtomicReference<Runnable> duringCost=new AtomicReference<>();private final AtomicBoolean costUnavailable=new AtomicBoolean();private final AtomicReference<Map<String,Object>> actualCost=new AtomicReference<>();
    @BeforeAll static void context(){var beans=new DefaultListableBeanFactory();beans.registerSingleton("jsonMapper",MAPPER);new SpringUtil().postProcessBeanFactory(beans);}
    @BeforeEach void setup(){
        var source=new DriverManagerDataSource("jdbc:postgresql://"+postgres.getHost()+":"+postgres.getMappedPort(5432)+"/native_model_intent","native_model_intent",PASSWORD);
        jdbc=new JdbcTemplate(source);jdbc.execute("truncate enterprise_ai_model,enterprise_ai_provider,enterprise_ai_origin_session,enterprise_ai_operation,enterprise_ai_impact_preview,enterprise_ai_control_outbox,enterprise_command,enterprise_command_claim,enterprise_audit,sys_oper_log,sys_user_role,sys_user restart identity cascade");
        jdbc.update("insert into sys_user(user_id,user_name,nick_name,account_status) values(1,'fixture.admin','管理员','ACTIVE'),(2,'fixture.recovery','恢复管理员','ACTIVE')");
        jdbc.update("insert into sys_user_role(user_id,role_id) select id,role_id from (values(1),(2)) x(id),sys_role where role_key='ENTERPRISE_ADMIN'");
        jdbc.update("insert into enterprise_ai_origin_session(ref,token_fingerprint,actor_id,auth_version,expires_at,last_activity) values(?::uuid,repeat('a',64),1,1,now()+interval '8 hours',now()),(?::uuid,repeat('b',64),2,1,now()+interval '8 hours',now())",origin,recoveryOrigin);
        jdbc.update("update enterprise_ai_control_state set version=1,policy_epoch=1,catalog_version=1 where instance_id=1");
        var digest=new CommandDigest(MAPPER,"test-outer","test-outer:"+KEY);store=spy(new EnterpriseStore(jdbc,new DataSourceTransactionManager(source),digest));store.setOrganizationListeners(List.of(new AiControlService(jdbc)));
        store.tx(()->{jdbc.update("insert into enterprise_ai_provider(id,name,current_config_version) values(20,'native-provider',1)");
            jdbc.update("insert into enterprise_ai_provider_config_revision(provider_id,revision,protocol_profile_id,endpoint) values(20,1,'OPENAI_CHAT_COMPLETIONS_V1','https://offline-contract.invalid/v1')");return null;});
        sessions=spy(new EnterpriseSessions(store));doReturn(admin).when(sessions).requireAiOrigin(1,1,origin);doReturn(recovery).when(sessions).requireAiOrigin(2,1,recoveryOrigin);doReturn(recoveryOrigin).when(sessions).aiOriginReference();
        var beans=new DefaultListableBeanFactory();var credentialApi=mock(NativeCredentialApiAdapter.class);beans.registerSingleton("nativeCredentialApi",credentialApi);
        when(credentialApi.createApiKey(any(),any())).thenAnswer(call->new NativeCredentialApiAdapter.WriteAcknowledgement(call.getArgument(0),Instant.now()));
        when(credentialApi.lookup(any())).thenAnswer(call->Optional.of(new NativeCredentialApiAdapter.Observation(call.getArgument(0),List.of("api_key"),Instant.now())));
        modelApi=mock(NativeModelApiAdapter.class);beans.registerSingleton("nativeModelApi",modelApi);
        doAnswer(call->{assertFalse(TransactionSynchronizationManager.isActualTransactionActive());sends.incrementAndGet();var spec=(NativeModelApiAdapter.Specification)call.getArgument(0);
            var callback=duringCreate.get();if(callback!=null)callback.run();if(loseReply.get())throw new EnterpriseException("NATIVE_MODEL_RESULT_UNKNOWN",503,"synthetic lost response");
            return new NativeModelApiAdapter.WriteAcknowledgement(spec.identity(),spec.cost().effectiveDigest(),Instant.now());}).when(modelApi).create(any());
        when(modelApi.lookup(any())).thenAnswer(call->{assertFalse(TransactionSynchronizationManager.isActualTransactionActive());lookups.incrementAndGet();if(!matched.get())throw new EnterpriseException("NATIVE_MODEL_RESULT_UNKNOWN",503,"synthetic missing local result");
            var spec=(NativeModelApiAdapter.Specification)call.getArgument(0);return new NativeModelApiAdapter.Observation(spec.identity(),spec.cost().effectiveDigest(),Instant.now());});
        when(modelApi.observeEffectiveCost(any())).thenAnswer(call->{assertFalse(TransactionSynchronizationManager.isActualTransactionActive());var spec=(NativeModelApiAdapter.Specification)call.getArgument(0);var callback=duringCost.get();if(callback!=null)callback.run();if(costUnavailable.get())throw NativeCostSchema.unavailable();return sample(spec);});
        var credentialIntents=new NativeCredentialIntentRepository(store,JSON);intents=new NativeModelIntentRepository(store,sessions,JSON);
        operations=new AiOperationService(store,sessions,JSON,List.of(new NativeProviderCredentialHandler(credentialIntents,beans.getBeanProvider(NativeCredentialApiAdapter.class)),new HistoricalModelRegistrationFixture(intents,beans.getBeanProvider(NativeModelApiAdapter.class))));
        worker=new AiOperationWorker(operations);models=new HistoricalNativeModelRegistrationServiceFixture(store,sessions,JSON,operations,intents);
        var metadata=new NativeProviderCredentialQueryService(store);var impacts=new AiImpactService(store,JSON,digest,List.of(new ProviderCredentialImpactSource(store,JSON,new AiCatalogPolicy("offline-contract.invalid","CNY"),metadata)));
        var credentials=new HistoricalNativeProviderCredentialServiceFixture(store,JSON,sessions,impacts,operations,new NativeSecretContentHmac("test-native","test-native:"+KEY),credentialIntents,beans.getBeanProvider(NativeCredentialApiAdapter.class));
        var preview=impacts.preview(admin,JSON.read(JSON.write(Map.of("action","CREDENTIAL_REPLACE","targetId","20","expectedVersion","1","proposed",Map.of("fields",List.of(Map.of("name","apiKey","action","REPLACE"))))),PreviewRequest.class));
        var receipt=credentials.replace(admin,origin,"20",new NativeProviderCredentialContracts.Replace(NativeV1Contracts.VERSION,NativeV1Contracts.ExecutionBackend.LITELLM_DB_API,UUID.randomUUID().toString(),"创建测试原生命名凭据","1",null,preview.previewId(),List.of(new NativeProviderCredentialContracts.Field("apiKey",FieldAction.REPLACE,"synthetic-native-key".toCharArray()))));
        credential=credentialIntents.get(receipt.operationId()).reference();drain();candidate(1);sends.set(0);lookups.set(0);
        var control=new AiControlService(jdbc);var policy=new AiCatalogPolicy("offline-contract.invalid","CNY");
        catalog=new NativeModelCatalogService(store,sessions,JSON,policy,digest,control,credentialIntents);
        historicalCatalog=new HistoricalNativeModelCatalogFixture(store,sessions,JSON,policy,digest,control,models,new NativeModelCredentialReferences(store));
        store.tx(()->{store.lockInstance();jdbc.update("insert into enterprise_ai_model(id,alias,display_name) values(902,'public-native-model','原生公共入口测试')");return null;});
    }
    @AfterEach void stop(){worker.close();}
    private void currentWorker(){
        worker.close();var beans=new DefaultListableBeanFactory();beans.registerSingleton("nativeModelApi",modelApi);
        operations=new AiOperationService(store,sessions,JSON,List.of(new NativeModelRegistrationHandler(intents,beans.getBeanProvider(NativeModelApiAdapter.class))));
        worker=new AiOperationWorker(operations);
    }
    @Test void currentWorkerClosesUnsentRegistrationWithoutClaimCreateOrCostRead(){
        var accepted=register(request());currentWorker();drain();
        var view=operations.get(admin,accepted.operationId());assertEquals(State.FAILED,view.state());
        assertEquals("LEGACY_MODEL_REGISTRATION_RETIRED",view.error().code());assertEquals("NOT_STARTED",intents.get(accepted.operationId()).sendState());
        assertEquals(0,sends.get());assertEquals(0,lookups.get());verify(modelApi,never()).observeEffectiveCost(any());
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_integration_outbox where state<>'DONE'",Integer.class));
    }
    @Test void currentWorkerKeepsOriginalLostReplyUnknownAndNeverRecreatesTheModel(){
        loseReply.set(true);var accepted=register(request());drain();int sent=sends.get(),observed=lookups.get();assertEquals(1,sent);
        currentWorker();recover(accepted.operationId(),RecoveryAction.RECONCILE);drain();
        assertEquals(State.UNKNOWN,operations.get(admin,accepted.operationId()).state());assertEquals(sent,sends.get());assertTrue(lookups.get()>observed);
        assertNull(intents.get(accepted.operationId()).writeAckAt());
    }
    @Test void currentWorkerKeepsSentCancellationAsUnknownCleanupAndDoesNotDeleteOrReplace(){
        var accepted=register(request());drain();int sent=sends.get();currentWorker();cancel(accepted.operationId());drain();
        var view=operations.get(admin,accepted.operationId());assertEquals(State.UNKNOWN,view.state());assertEquals(CleanupState.UNKNOWN,view.cleanupState());
        assertEquals("NATIVE_MODEL_CLEANUP_REQUIRED",view.error().code());assertEquals(sent,sends.get());
    }
    @Test void credentialAdoptionAuthorityUsesTheBoundOriginalIntentAndClosesWithItsProvider() {
        store.tx(()->{store.lockInstance();jdbc.update("update enterprise_ai_provider set state='ENABLED' where id=20");return null;});
        var plan=catalog.credentialAdoptionPlan(admin,"901","1","1");
        assertNotNull(plan);assertEquals(credential.operationId(),plan.content().operationId());
        assertEquals(credential.credentialVersion(),plan.content().credentialVersion());
        assertNotNull(plan.writeAckAt());assertEquals("SEND_CLAIMED",plan.sendState());
        assertNull(catalog.credentialAdoptionPlan(admin,"901","1","2"));
        store.tx(()->{store.lockInstance();jdbc.update("update enterprise_ai_provider set state='DISABLED' where id=20");return null;});
        assertNull(catalog.credentialAdoptionPlan(admin,"901","1","1"));
    }
    @Test void credentialAdoptionAuthorityCannotSurviveCancellationOfTheOriginalWrite() {
        store.tx(()->{store.lockInstance();jdbc.update("update enterprise_ai_provider set state='ENABLED' where id=20");return null;});
        assertNotNull(catalog.credentialAdoptionPlan(admin,"901","1","1"));
        cancel(credential.operationId());
        assertNull(catalog.credentialAdoptionPlan(admin,"901","1","1"));
    }
    @Test void processCostAuthorityUsesTheExactImmutableVersionAndFixedNativeCatalog() {
        assertNull(catalog.costAdoptionExpectation(admin,"901","1","3"));
        assertCode("NATIVE_MODEL_COST_UNVERIFIED",()->catalog.costAdoptionExpectation(admin,"901","1","1"));
        candidate(2,true);
        var cost=catalog.costAdoptionExpectation(admin,"901","1","2");
        assertEquals(new BigDecimal("0.000001"),cost.pricing().get("input_cost_per_token"));
        assertEquals(Set.of("input_cost_per_token","output_cost_per_token","cache_read_input_token_cost"),cost.pricing().keySet());
        assertEquals(jdbc.queryForObject("select effective_cost_digest from enterprise_ai_native_model_revision where model_id=901 and price_revision=2",String.class),cost.effectiveCostDigest());
        assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_native_model_revision set effective_cost_snapshot='{}'::jsonb where model_id=901 and price_revision=2"));
        assertEquals(cost,catalog.costAdoptionExpectation(admin,"901","1","2"));
    }
    private NativeModelDeletionRecovery deletionRecovery(boolean configured){var beans=new DefaultListableBeanFactory();if(configured)beans.registerSingleton("modelApi",modelApi);return new NativeModelDeletionRecovery(deletions(),beans.getBeanProvider(NativeModelApiAdapter.class));}
    @Test void deletionRecoveryCallsOnlyOriginalTargetedReadsOutsideTransactions(){
        var work=deletionWork();var claim=deletionClaim(work,1);var reads=new AtomicInteger();
        when(modelApi.observeDeletion(claim.specification())).thenAnswer(call->{assertFalse(TransactionSynchronizationManager.isActualTransactionActive());reads.incrementAndGet();return deletionObservation(claim,"NOT_VISIBLE");});
        var first=deletionRecovery(true).reconcile(work.operation().id(),1);assertNull(first.acknowledgedAt());assertEquals("NOT_VISIBLE",first.observations().getLast().visibility());
        deletionRecovery(true).reconcile(work.operation().id(),1);assertEquals(2,reads.get());assertTrue(deletions().claim(work,1,lease(work)).isEmpty());verify(modelApi,never()).delete(any());
    }
    @Test void deletionRecoveryWithoutConfiguredChannelKeepsOriginalAckAndRecordsUnknown(){
        var work=deletionWork();var claim=deletionClaim(work,1);deletions().acknowledge(claim,deletionAck(claim));var original=deletions().get(work.operation().id(),1).acknowledgedAt();
        var target=deletionRecovery(false).reconcile(work.operation().id(),1);assertEquals(original,target.acknowledgedAt());assertEquals("UNKNOWN",target.observations().getLast().visibility());verify(modelApi,never()).observeDeletion(any());verify(modelApi,never()).delete(any());
    }
    @Test void deletionRecoveryKeepsIdentityDriftAndReadFailureUnknownWithoutInventingAck(){
        var work=deletionWork();var claim=deletionClaim(work,1);var id=claim.specification().identity();var other=new NativeModelApiAdapter.Identity(id.modelId(),id.modelRevision(),id.priceRevision(),UUID.randomUUID().toString(),id.originCommandId(),id.operationId());
        when(modelApi.observeDeletion(any())).thenReturn(new NativeModelApiAdapter.DeletionObservation(other,claim.specification().cost().effectiveDigest(),"NOT_VISIBLE",Instant.now()));
        assertEquals("UNKNOWN",deletionRecovery(true).reconcile(work.operation().id(),1).observations().getLast().visibility());
        when(modelApi.observeDeletion(any())).thenThrow(new EnterpriseException("NATIVE_MODEL_RESULT_UNKNOWN",503,"synthetic GET unavailable"));
        var target=deletionRecovery(true).reconcile(work.operation().id(),1);assertEquals(2,target.observations().size());assertNull(target.acknowledgedAt());assertTrue(deletions().claim(work,1,lease(work)).isEmpty());verify(modelApi,never()).delete(any());
    }
    @Test void deletionRecoveryCanRetainOriginalReadAfterConcurrentRevocationAndCancellation(){
        var work=deletionWork();var claim=deletionClaim(work,1);
        when(modelApi.observeDeletion(claim.specification())).thenAnswer(call->{assertFalse(TransactionSynchronizationManager.isActualTransactionActive());expire(work);jdbc.update("update enterprise_ai_operation set state='CANCELLED',cancel_requested=true,version=version+1 where id=?::uuid",work.operation().id());jdbc.update("update enterprise_ai_origin_session set revoked_at=now() where ref=?::uuid",origin);return deletionObservation(claim,"NOT_VISIBLE");});
        var target=deletionRecovery(true).reconcile(work.operation().id(),1);assertEquals("NOT_VISIBLE",target.observations().getLast().visibility());assertNull(target.acknowledgedAt());verify(modelApi,never()).delete(any());
    }
    @Test void deletionRecoveryRejectsUnclaimedTargetAndOuterTransactionBeforeAnyHttp(){
        var work=deletionWork();assertCode("NATIVE_MODEL_DELETE_NOT_CLAIMED",()->deletionRecovery(true).reconcile(work.operation().id(),1));deletionClaim(work,1);
        assertThrows(IllegalStateException.class,()->store.tx(()->deletionRecovery(true).reconcile(work.operation().id(),1)));verify(modelApi,never()).observeDeletion(any());assertTrue(deletions().get(work.operation().id(),1).observations().isEmpty());verify(modelApi,never()).delete(any());
    }
    private NativeModelDeletionRepository deletions(){return new NativeModelDeletionRepository(store,sessions,retirementReservations());}
    /** Repository-level deletion tests explicitly install a lease-only executor; production retirement stays gated. */
    private AiOperationService.Work nextDeletion(){
        var leaseOnly=new AiOperationHandler(){
            public NativeV1Contracts.ExecutionBackend executionBackend(){return NativeV1Contracts.ExecutionBackend.LITELLM_DB_API;}
            public Set<Kind> kinds(){return Set.of(Kind.REVISION_RETIRE);}
            public Set<String> allowedActions(AiOperationService.Snapshot operation){return Set.of();}
            public Transition perform(AiOperationService.Work work,LeaseControl lease){throw new AssertionError("fixture only grants repository test leases");}
        };
        return new AiOperationService(store,sessions,JSON,List.of(leaseOnly)).claim(UUID.randomUUID()).orElseThrow(()->new AssertionError("No pending deletion test work"));
    }
    private AiOperationService.Work deletionWork(){register(request());drain();var reserved=reserveRetirement();enqueue(reserved.operationId());return nextDeletion();}
    private NativeModelDeletionRepository.Claim deletionClaim(AiOperationService.Work work,long price){return deletions().claim(work,price,lease(work)).orElseThrow();}
    private NativeModelApiAdapter.DeleteAcknowledgement deletionAck(NativeModelDeletionRepository.Claim claim){return new NativeModelApiAdapter.DeleteAcknowledgement(claim.specification().identity(),claim.specification().cost().effectiveDigest(),Instant.now());}
    private NativeModelApiAdapter.DeletionObservation deletionObservation(NativeModelDeletionRepository.Claim claim,String visibility){return new NativeModelApiAdapter.DeletionObservation(claim.specification().identity(),claim.specification().cost().effectiveDigest(),visibility,Instant.now());}
    @Test void deletionClaimUsesOriginalCreateIdentityAndRetainsThePhysicalDeletionGate(){
        var work=deletionWork();var claim=deletionClaim(work,1);var original=retirementReservations().get(work.operation().id()).targets().getFirst();
        assertEquals(original.specification(),claim.specification());assertNotEquals(work.operation().id(),claim.specification().identity().operationId());
        assertTrue(deletions().claim(work,1,lease(work)).isEmpty());assertNotNull(deletions().get(work.operation().id(),1).claimedAt());
        assertTrue(new ModelRetirementDependencies(store,JSON).census(901,1,work.operation().id()).dependencies().stream().anyMatch(d->d.type().equals("NATIVE_MODEL")&&d.unknown()));
        rejects(()->jdbc.update("update enterprise_ai_model_revision set retired_at=clock_timestamp() where model_id=901"));verify(modelApi,never()).delete(any());
    }
    @Test void deletionClaimsAreSeparateForEveryOriginalPriceDeployment(){
        register(request());candidate(2);models.register(admin,origin,"901","1","2",request());drain();var reserved=reserveRetirement();enqueue(reserved.operationId());var work=nextDeletion();
        var first=deletionClaim(work,1);var second=deletionClaim(work,2);assertNotEquals(first.token(),second.token());
        assertNotEquals(first.specification().identity().deploymentId(),second.specification().identity().deploymentId());
        deletions().acknowledge(first,deletionAck(first));assertNull(deletions().get(work.operation().id(),2).acknowledgedAt());
        assertEquals(2,jdbc.queryForObject("select count(*) from enterprise_ai_native_model_delete_claim",Integer.class));
    }
    @Test void deletionClaimSurvivesCrashBeforePostAndLeaseReclaimCannotReturnItAgain(){
        var first=deletionWork();var claim=deletionClaim(first,1);expire(first);var reclaimed=nextDeletion();assertEquals(first.operation().id(),reclaimed.operation().id());assertTrue(reclaimed.fence()>first.fence());
        assertTrue(deletions().claim(reclaimed,1,lease(reclaimed)).isEmpty());assertNotNull(deletions().get(first.operation().id(),1).claimedAt());assertNull(deletions().get(first.operation().id(),1).acknowledgedAt());
        assertEquals(claim.token(),jdbc.queryForObject("select send_claim::text from enterprise_ai_native_model_delete_claim",String.class));verify(modelApi,never()).delete(any());
    }
    @Test void deletionClaimCannotBeResetReplacedReboundOrRemoved(){
        var work=deletionWork();deletionClaim(work,1);
        rejects(()->jdbc.update("delete from enterprise_ai_native_model_delete_claim"));
        rejects(()->jdbc.update("update enterprise_ai_native_model_delete_claim set send_claim=?::uuid",UUID.randomUUID().toString()));
        rejects(()->jdbc.update("update enterprise_ai_native_model_delete_claim set sender_fence=sender_fence+1"));
        rejects(()->jdbc.update("update enterprise_ai_native_model_delete_claim set claimed_at=clock_timestamp()"));
        rejects(()->jdbc.update("insert into enterprise_ai_native_model_delete_claim select * from enterprise_ai_native_model_delete_claim"));
        assertTrue(deletions().claim(work,1,lease(work)).isEmpty());
    }
    @Test void deletionCancelledUnsentCreatorNeverObtainsADeleteClaimOrAbsenceFact(){
        var created=register(request());cancel(created.operationId());drain();var reserved=reserveRetirement();enqueue(reserved.operationId());var work=nextDeletion();
        assertCode("NATIVE_MODEL_DELETE_NOT_ALLOWED",()->deletionClaim(work,1));
        rejects(()->deletions().observeUnknown(work.operation().id(),1));var target=deletions().get(work.operation().id(),1);
        assertNull(target.claimedAt());assertNull(target.acknowledgedAt());assertTrue(target.observations().isEmpty());verify(modelApi,never()).delete(any());
    }
    @Test void deletionUnreservedOrWrongTargetCannotObtainAnyClaim(){
        var created=register(request());var work=next();assertCode("NATIVE_RETIREMENT_SOURCE_UNAVAILABLE",()->deletionClaim(work,1));
        worker.process(work);var reserved=reserveRetirement();enqueue(reserved.operationId());var retire=nextDeletion();assertCode("NATIVE_MODEL_DELETE_NOT_ALLOWED",()->deletionClaim(retire,2));
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_native_model_delete_claim",Integer.class));
    }
    @Test void deletionClaimRechecksCurrentOriginAndModelVersion(){
        var work=deletionWork();jdbc.update("update enterprise_ai_model set version=version+1 where id=901");assertThrows(DataAccessException.class,()->deletionClaim(work,1));
        jdbc.update("update enterprise_ai_origin_session set revoked_at=now() where ref=?::uuid",origin);assertThrows(EnterpriseException.class,()->deletionClaim(work,1));
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_native_model_delete_claim",Integer.class));
    }
    @Test void deletionClaimRequiresLiveUncancelledOriginalOperationEvenWithSpoofedLeaseControl(){
        var work=deletionWork();jdbc.update("update enterprise_ai_operation set cancel_requested=true,version=version+1 where id=?::uuid",work.operation().id());
        assertThrows(DataAccessException.class,()->deletions().claim(work,1,mock(AiOperationHandler.LeaseControl.class)));
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_native_model_delete_claim",Integer.class));
    }
    @Test void deletionUnclaimedTargetCanUseExplicitCurrentRecoveryAuthorityWithoutRebindingOriginals(){
        var stale=deletionWork();String operation=stale.operation().id(),command=UUID.randomUUID().toString();jdbc.update("update enterprise_ai_origin_session set revoked_at=now() where ref=?::uuid",origin);
        // Explicit recovery command/authorization fixture; no public native retirement handler is installed.
        store.command(recovery,command,"AI_OPERATION_RECOVER",operation,Map.of("mode","RECONCILE"),()->{
            jdbc.queryForMap("select id from enterprise_ai_operation where id=?::uuid for update",operation);
            jdbc.update("update enterprise_ai_operation set version=version+1 where id=?::uuid",operation);
            jdbc.update("""
                insert into enterprise_ai_operation_authorization(id,operation_id,operation_version,command_id,actor_id,actor_login,actor_auth_version,origin_session_ref,action)
                select ?::uuid,id,version,?,2,'fixture.recovery',1,?::uuid,'RECONCILE' from enterprise_ai_operation where id=?::uuid
                """,UUID.randomUUID().toString(),command,recoveryOrigin,operation);enqueue(operation);return Map.of("operationId",operation);
        });
        var work=nextDeletion();assertEquals(2,work.authorization().actorId());var claim=deletionClaim(work,1);assertEquals(1,retirementReservations().get(operation).actorId());
        assertEquals(2,jdbc.queryForObject("select sender_actor_id from enterprise_ai_native_model_delete_claim",Long.class));
        assertEquals(command,jdbc.queryForObject("select sender_command_id from enterprise_ai_native_model_delete_claim",String.class));
        assertNotEquals(command,claim.specification().identity().originCommandId());assertTrue(deletions().claim(work,1,lease(work)).isEmpty());
    }
    @Test void deletionClaimRejectsExpiredWorkerAndForgedRecoveryAuthority(){
        var work=deletionWork();var forged=new AiOperationService.Work(work.eventId(),work.workerId(),work.fence(),work.operationVersion(),work.action(),work.operation(),new AiOperationService.Authorization(null,work.authorization().commandId(),2,1,recoveryOrigin));
        assertThrows(DataAccessException.class,()->deletions().claim(forged,1,lease(work)));expire(work);
        assertThrows(DataAccessException.class,()->deletions().claim(work,1,mock(AiOperationHandler.LeaseControl.class)));assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_native_model_delete_claim",Integer.class));
    }
    @org.junit.jupiter.params.ParameterizedTest @org.junit.jupiter.params.provider.ValueSource(ints={java.sql.Connection.TRANSACTION_REPEATABLE_READ,java.sql.Connection.TRANSACTION_SERIALIZABLE})
    void deletionClaimRejectsUnsupportedSnapshots(int isolation){
        var work=deletionWork();var transaction=new org.springframework.transaction.support.TransactionTemplate(new DataSourceTransactionManager(jdbc.getDataSource()));transaction.setIsolationLevel(isolation);
        var failure=assertThrows(DataAccessException.class,()->transaction.execute(ignored->{
            var authority=work.authorization();return jdbc.update("""
                insert into enterprise_ai_native_model_delete_claim(operation_id,price_revision,send_claim,sender_event_id,sender_worker_id,
                    sender_fence,sender_operation_version,sender_command_id,sender_actor_id,sender_auth_version,sender_session_ref)
                values(?::uuid,1,?::uuid,?::uuid,?,?,?,?,?,?,?::uuid)
                """,work.operation().id(),UUID.randomUUID().toString(),work.eventId(),work.workerId(),work.fence(),work.operationVersion(),authority.commandId(),authority.actorId(),authority.actorAuthVersion(),authority.sessionRef());
        }));
        assertTrue(failure.getMostSpecificCause().getMessage().contains("native model deletion claim requires READ COMMITTED"));
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_native_model_delete_claim",Integer.class));
    }
    @Test void deletionClaimRequiresIndependentCommitAndRollsBackOnDeferredFailure(){
        var work=deletionWork();assertThrows(IllegalStateException.class,()->store.tx(()->deletionClaim(work,1)));
        jdbc.execute("create function synthetic_delete_claim_commit_failure() returns trigger language plpgsql as $$ begin raise exception 'synthetic delete claim commit failure'; end $$");
        jdbc.execute("create constraint trigger synthetic_delete_claim_commit_failure after insert on enterprise_ai_native_model_delete_claim deferrable initially deferred for each row execute function synthetic_delete_claim_commit_failure()");
        try{assertThrows(org.springframework.transaction.TransactionSystemException.class,()->deletionClaim(work,1));assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_native_model_delete_claim",Integer.class));}
        finally{jdbc.execute("drop trigger synthetic_delete_claim_commit_failure on enterprise_ai_native_model_delete_claim");jdbc.execute("drop function synthetic_delete_claim_commit_failure()");}
        assertNotNull(deletionClaim(work,1));
    }
    @Test void deletionCompetingWorkersHaveExactlyOnePersistentClaim() throws Exception {
        var work=deletionWork();var pool=Executors.newFixedThreadPool(2);var start=new CountDownLatch(1);
        try{var tasks=new ArrayList<Future<Optional<NativeModelDeletionRepository.Claim>>>();for(int i=0;i<2;i++)tasks.add(pool.submit(()->{assertTrue(start.await(10,TimeUnit.SECONDS));return deletions().claim(work,1,lease(work));}));start.countDown();
            assertEquals(1,(tasks.get(0).get(15,TimeUnit.SECONDS).isPresent()?1:0)+(tasks.get(1).get(15,TimeUnit.SECONDS).isPresent()?1:0));
            assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_ai_native_model_delete_claim",Integer.class));
        }finally{pool.shutdownNow();assertTrue(pool.awaitTermination(5,TimeUnit.SECONDS));}
    }
    @Test void deletionLateOriginalAckSurvivesCancellationRevocationAndLeaseLoss(){
        var work=deletionWork();var claim=deletionClaim(work,1);expire(work);
        jdbc.update("update enterprise_ai_operation set cancel_requested=true,state='CANCELLED',version=version+1 where id=?::uuid",work.operation().id());jdbc.update("update enterprise_ai_origin_session set revoked_at=now() where ref=?::uuid",origin);
        deletions().acknowledge(claim,deletionAck(claim));var first=deletions().get(work.operation().id(),1).acknowledgedAt();assertNotNull(first);
        deletions().acknowledge(claim,deletionAck(claim));assertEquals(first,deletions().get(work.operation().id(),1).acknowledgedAt());
        assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_ai_native_model_delete_ack",Integer.class));
        rejects(()->jdbc.update("update enterprise_ai_native_model_delete_ack set recorded_at=clock_timestamp()"));rejects(()->jdbc.update("delete from enterprise_ai_native_model_delete_ack"));
    }
    @Test void deletionAckCannotUseAReplacementTokenTargetOrCostIdentity(){
        var work=deletionWork();var claim=deletionClaim(work,1);var fake=new NativeModelDeletionRepository.Claim(claim.operationId(),claim.priceRevision(),UUID.randomUUID().toString(),claim.specification());
        assertCode("NATIVE_MODEL_DELETE_NOT_ALLOWED",()->deletions().acknowledge(fake,deletionAck(fake)));
        assertCode("NATIVE_MODEL_DELETE_NOT_ALLOWED",()->deletions().acknowledge(claim,new NativeModelApiAdapter.DeleteAcknowledgement(claim.specification().identity(),"f".repeat(64),Instant.now())));
        var id=claim.specification().identity();var wrong=new NativeModelApiAdapter.Identity(id.modelId(),id.modelRevision(),id.priceRevision(),UUID.randomUUID().toString(),id.originCommandId(),id.operationId());
        assertCode("NATIVE_MODEL_DELETE_NOT_ALLOWED",()->deletions().acknowledge(claim,new NativeModelApiAdapter.DeleteAcknowledgement(wrong,id.deploymentId(),Instant.now())));
        rejects(()->jdbc.update("insert into enterprise_ai_native_model_delete_ack(operation_id,price_revision,send_claim) values(?::uuid,1,?::uuid)",work.operation().id(),UUID.randomUUID().toString()));assertNull(deletions().get(work.operation().id(),1).acknowledgedAt());
    }
    @Test void deletionLocalAbsenceUnknownAndPresenceRemainSeparateFromOriginalAck(){
        var work=deletionWork();var claim=deletionClaim(work,1);deletions().observe(work.operation().id(),1,deletionObservation(claim,"NOT_VISIBLE"));deletions().observeUnknown(work.operation().id(),1);deletions().observe(work.operation().id(),1,deletionObservation(claim,"PRESENT"));
        var target=deletions().get(work.operation().id(),1);assertNull(target.acknowledgedAt());assertEquals(List.of("NOT_VISIBLE","UNKNOWN","PRESENT"),target.observations().stream().map(NativeModelDeletionRepository.Observation::visibility).toList());assertTrue(deletions().claim(work,1,lease(work)).isEmpty());
        deletions().acknowledge(claim,deletionAck(claim));deletions().observeUnknown(work.operation().id(),1);assertNotNull(deletions().get(work.operation().id(),1).acknowledgedAt());
        assertTrue(new ModelRetirementDependencies(store,JSON).census(901,1,work.operation().id()).dependencies().stream().anyMatch(d->d.type().equals("NATIVE_MODEL")&&d.unknown()));rejects(()->jdbc.update("update enterprise_ai_model_revision set retired_at=clock_timestamp() where model_id=901"));
        rejects(()->jdbc.update("delete from enterprise_ai_native_model_delete_observation"));rejects(()->jdbc.update("update enterprise_ai_native_model_delete_observation set visibility='NOT_VISIBLE'"));verify(modelApi,never()).delete(any());
    }
    @Test void deletionRecoveryRetainsFactsAfterOriginExpiryButCannotInventAnAck(){
        var work=deletionWork();var claim=deletionClaim(work,1);expire(work);jdbc.update("update enterprise_ai_origin_session set revoked_at=now() where ref=?::uuid",origin);
        deletions().observe(work.operation().id(),1,deletionObservation(claim,"NOT_VISIBLE"));deletions().observeUnknown(work.operation().id(),1);var target=deletions().get(work.operation().id(),1);assertNull(target.acknowledgedAt());assertEquals(2,target.observations().size());
        assertCode("NATIVE_MODEL_DELETE_NOT_ALLOWED",()->deletions().observe(work.operation().id(),1,new NativeModelApiAdapter.DeletionObservation(claim.specification().identity(),"e".repeat(64),"NOT_VISIBLE",Instant.now())));
        assertCode("NATIVE_MODEL_DELETE_NOT_ALLOWED",()->deletions().observe(work.operation().id(),1,deletionObservation(claim,"DELETED")));assertEquals(2,deletions().get(work.operation().id(),1).observations().size());
    }
    // Retirement operations below are explicit SQL fixtures: no public retirement worker or DELETE is implied.
    private NativeModelRetirementIntentRepository retirementReservations(){return new NativeModelRetirementIntentRepository(store,sessions,intents);}
    private String fixtureRetirementOperation(String command){
        String id=UUID.randomUUID().toString();
        var intent=new AiOperationService.Intent("20","901","1",null,null,"1",List.of(),null,"1");
        jdbc.update("""
            insert into enterprise_ai_operation(id,origin_command_id,actor_id,actor_login,actor_auth_version,origin_session_ref,
                kind,target_type,target_id,phase,desired_revision,intent,execution_backend)
            values(?::uuid,?,1,'fixture.admin',1,?::uuid,'REVISION_RETIRE','MODEL',901,'DRAINING',1,?::jsonb,'LITELLM_DB_API')
            """,id,command,origin,JSON.write(intent));return id;
    }
    private NativeModelRetirementIntentRepository.Reservation reserveRetirement(){return reserveRetirement(()->{});}
    private NativeModelRetirementIntentRepository.Reservation reserveRetirement(Runnable beforeCommit){
        String command=UUID.randomUUID().toString();
        var result=store.command(admin,command,"AI_NATIVE_REVISION_RETIRE","901:1",Map.of("expectedVersion","1"),()->{
            String operation=fixtureRetirementOperation(command);retirementReservations().reserve(admin,operation,901,1,1);beforeCommit.run();
            return Map.of("operationId",operation);
        });
        return retirementReservations().get(result.get("operationId").toString());
    }
    private void noRetirementReservation(){assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_native_model_retirement_intent",Integer.class));assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_native_model_retirement_target",Integer.class));}
    @Test void retirementReservationFreezesEveryOriginalDeploymentWithoutChangingCreateIdentity(){
        var first=register(request());candidate(2);var second=models.register(admin,origin,"901","1","2",request());drain();
        var reserved=reserveRetirement();assertEquals(2,reserved.targets().size());
        assertEquals(List.of(intents.get(first.operationId()).specification(),intents.get(second.operationId()).specification()),reserved.targets().stream().map(NativeModelRetirementIntentRepository.Target::specification).toList());
        assertTrue(reserved.targets().stream().allMatch(t->t.creatorDisposition().equals("ACKNOWLEDGED")));
        assertTrue(reserved.targets().stream().noneMatch(t->t.specification().identity().operationId().equals(reserved.operationId())));
        assertEquals(reserved,retirementReservations().get(reserved.operationId()));assertEquals(2,sends.get());
        verify(modelApi,never()).delete(any());assertNull(jdbc.queryForObject("select retired_at from enterprise_ai_model_revision where model_id=901 and revision=1",java.sql.Timestamp.class));
        assertTrue(new ModelRetirementDependencies(store,JSON).census(901,1,reserved.operationId()).dependencies().stream().anyMatch(d->d.type().equals("NATIVE_MODEL")&&d.unknown()));
    }
    @Test void retirementReservationRejectsPendingUnsentCreator(){
        register(request());assertThrows(DataAccessException.class,this::reserveRetirement);noRetirementReservation();assertEquals(0,sends.get());
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_operation where kind='REVISION_RETIRE'",Integer.class));
    }
    @Test void retirementReservationRejectsClaimedUnknownEvenAfterExpiryAndCancellation(){
        var created=register(request());var original=next();intents.claim(original,lease(original)).orElseThrow();expire(original);cancel(created.operationId());drain();
        assertThrows(DataAccessException.class,this::reserveRetirement);noRetirementReservation();assertEquals(0,sends.get());
        assertNull(intents.get(created.operationId()).writeAckAt());
    }
    @Test void retirementReservationAcceptsOnlyTheLateOriginalCreateAck(){
        var created=register(request());var original=next();var claim=intents.claim(original,lease(original)).orElseThrow();expire(original);cancel(created.operationId());drain();
        assertThrows(DataAccessException.class,this::reserveRetirement);noRetirementReservation();
        intents.acknowledge(claim,new NativeModelApiAdapter.WriteAcknowledgement(claim.specification().identity(),claim.specification().cost().effectiveDigest(),Instant.now()));
        var reserved=reserveRetirement();assertEquals("ACKNOWLEDGED",reserved.targets().getFirst().creatorDisposition());assertEquals(claim.specification(),reserved.targets().getFirst().specification());assertEquals(0,sends.get());
        verify(modelApi,never()).delete(any());
    }
    @Test void retirementReservationOfCancelledUnsentCreatorRemainsClosedAfterOperationCancellation(){
        var created=register(request());cancel(created.operationId());drain();var reserved=reserveRetirement();assertEquals("CANCELLED_NOT_SENT",reserved.targets().getFirst().creatorDisposition());
        jdbc.update("update enterprise_ai_operation set state='CANCELLED',cancel_requested=true,version=version+1 where id=?::uuid",reserved.operationId());
        rejects(()->jdbc.queryForObject("select enterprise_ai_revision_require_available(901,1)",Object.class));
        rejects(()->candidate(2));assertThrows(DataAccessException.class,this::reserveRetirement);
        jdbc.update("update enterprise_ai_operation set cancel_requested=false,state='RUNNING',version=version+1 where id=?::uuid",created.operationId());enqueue(created.operationId());
        var stale=next();assertCode("NATIVE_MODEL_SEND_NOT_ALLOWED",()->intents.claim(stale,lease(stale)));assertEquals(0,sends.get());
        assertEquals(reserved,retirementReservations().get(reserved.operationId()));
    }
    @Test void retirementReservationRefusesOneMissingCreatorAmongAcknowledgedDeployments(){
        register(request());drain();candidate(2);assertThrows(DataAccessException.class,this::reserveRetirement);noRetirementReservation();assertEquals(1,sends.get());
    }
    @Test void retirementReservationSourcesAndOwningOperationCannotBeReboundOrRemoved(){
        register(request());drain();var reserved=reserveRetirement();
        rejects(()->jdbc.update("delete from enterprise_ai_native_model_retirement_target"));
        rejects(()->jdbc.update("delete from enterprise_ai_native_model_retirement_intent"));
        rejects(()->jdbc.update("update enterprise_ai_native_model_retirement_target set deployment_id=?::uuid",UUID.randomUUID().toString()));
        rejects(()->jdbc.update("update enterprise_ai_native_model_retirement_target set specification_digest=repeat('f',64)"));
        rejects(()->jdbc.update("update enterprise_ai_native_model_retirement_intent set expected_model_version=2"));
        rejects(()->jdbc.update("update enterprise_ai_operation set intent=intent||'{\"modelRevision\":\"2\"}'::jsonb where id=?::uuid",reserved.operationId()));
        rejects(()->jdbc.update("update enterprise_ai_operation set execution_backend='LEGACY_PACKAGE' where id=?::uuid",reserved.operationId()));
        assertEquals(reserved,retirementReservations().get(reserved.operationId()));
    }
    @Test void retirementReservationCannotCommitWithAnOmittedDeployment(){
        register(request());drain();String command=UUID.randomUUID().toString();
        var failure=assertThrows(org.springframework.transaction.TransactionSystemException.class,()->store.command(admin,command,"AI_NATIVE_REVISION_RETIRE","901:1",Map.of(),()->{
            String operation=fixtureRetirementOperation(command);
            jdbc.update("insert into enterprise_ai_native_model_retirement_intent(operation_id,origin_command_id,actor_id,model_id,model_revision,expected_model_version) values(?::uuid,?,1,901,1,1)",operation,command);
            return Map.of("operationId",operation);
        }));assertTrue(failure.getMostSpecificCause().getMessage().contains("freeze every original deployment"));noRetirementReservation();
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_command where command_id=?",Integer.class,command));
    }
    @Test void retirementReservationRollsBackEveryTargetAndFenceWithItsCommand(){
        register(request());drain();long before=jdbc.queryForObject("select version from enterprise_ai_control_state where instance_id=1",Long.class);assertThrows(IllegalStateException.class,()->reserveRetirement(()->{throw new IllegalStateException("synthetic command failure");}));noRetirementReservation();assertEquals(before,jdbc.queryForObject("select version from enterprise_ai_control_state where instance_id=1",Long.class));
        jdbc.queryForObject("select enterprise_ai_revision_require_available(901,1)",Object.class);assertEquals(1,reserveRetirement().targets().size());
    }
    @Test void retirementReservationRejectsStaleModelAndRevokedOrigin(){
        register(request());drain();jdbc.update("update enterprise_ai_model set version=version+1 where id=901");assertThrows(DataAccessException.class,this::reserveRetirement);noRetirementReservation();
        jdbc.update("update enterprise_ai_model set version=1 where id=901");jdbc.update("update enterprise_ai_origin_session set revoked_at=clock_timestamp() where ref=?::uuid",origin);
        assertThrows(EnterpriseException.class,this::reserveRetirement);noRetirementReservation();
    }
    @Test void retirementReservationSerializesDirectAdmissionAndRemainsClosedAfterTerminalState() throws Exception {
        register(request());drain();var reserved=new CountDownLatch(1);var release=new CountDownLatch(1);var pool=Executors.newFixedThreadPool(2);
        try{
            var first=pool.submit(()->reserveRetirement(()->{reserved.countDown();try{assertTrue(release.await(15,TimeUnit.SECONDS));}catch(InterruptedException failure){Thread.currentThread().interrupt();throw new IllegalStateException(failure);}}));
            assertTrue(reserved.await(15,TimeUnit.SECONDS));var competing=pool.submit(()->candidate(2));
            long until=System.nanoTime()+TimeUnit.SECONDS.toNanos(5);boolean waiting=false;
            while(System.nanoTime()<until){waiting=jdbc.queryForObject("select count(*)>0 from pg_stat_activity where datname=current_database() and pid<>pg_backend_pid() and wait_event_type='Lock' and query like '%enterprise_instance%'",Boolean.class);if(waiting)break;Thread.sleep(20);}
            assertTrue(waiting,"Competing source must actually wait on the PostgreSQL root lock");release.countDown();var plan=first.get(15,TimeUnit.SECONDS);
            assertInstanceOf(DataAccessException.class,assertThrows(ExecutionException.class,()->competing.get(15,TimeUnit.SECONDS)).getCause());
            jdbc.update("update enterprise_ai_operation set state='CANCELLED',cancel_requested=true,version=version+1 where id=?::uuid",plan.operationId());
            rejects(()->jdbc.queryForObject("select enterprise_ai_revision_require_available(901,1)",Object.class));assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_ai_native_model_revision where model_id=901",Integer.class));
        }finally{release.countDown();pool.shutdownNow();}
    }
    @org.junit.jupiter.params.ParameterizedTest
    @org.junit.jupiter.params.provider.ValueSource(ints={java.sql.Connection.TRANSACTION_REPEATABLE_READ,java.sql.Connection.TRANSACTION_SERIALIZABLE})
    void retirementReservationRejectsUnsupportedSnapshots(int isolation){
        register(request());drain();var transaction=new org.springframework.transaction.support.TransactionTemplate(new DataSourceTransactionManager(jdbc.getDataSource()));transaction.setIsolationLevel(isolation);
        var failure=assertThrows(DataAccessException.class,()->transaction.execute(ignored->reserveRetirement()));
        assertTrue(failure.getMostSpecificCause().getMessage().contains("NATIVE_RETIREMENT_ISOLATION_UNSUPPORTED"),failure.getMostSpecificCause().getMessage());noRetirementReservation();
    }
    @org.junit.jupiter.params.ParameterizedTest
    @org.junit.jupiter.params.provider.ValueSource(ints={java.sql.Connection.TRANSACTION_REPEATABLE_READ,java.sql.Connection.TRANSACTION_SERIALIZABLE})
    void retirementReservationDirectSqlRejectsUnsupportedSnapshots(int isolation){
        register(request());drain();var transaction=new org.springframework.transaction.support.TransactionTemplate(new DataSourceTransactionManager(jdbc.getDataSource()));transaction.setIsolationLevel(isolation);
        var failure=assertThrows(DataAccessException.class,()->transaction.execute(ignored->jdbc.queryForObject("select enterprise_ai_native_retirement_require_reservable(901,1,1,?::uuid)",Object.class,UUID.randomUUID().toString())));
        assertTrue(failure.getMostSpecificCause().getMessage().contains("native retirement reservation requires READ COMMITTED"),failure.getMostSpecificCause().getMessage());noRetirementReservation();
    }
    @org.junit.jupiter.params.ParameterizedTest
    @org.junit.jupiter.params.provider.ValueSource(ints={java.sql.Connection.TRANSACTION_REPEATABLE_READ,java.sql.Connection.TRANSACTION_SERIALIZABLE})
    void retirementReservationLegacyAdmissionCannotUseUnsupportedNativeSnapshots(int isolation){
        register(request());drain();var transaction=new org.springframework.transaction.support.TransactionTemplate(new DataSourceTransactionManager(jdbc.getDataSource()));transaction.setIsolationLevel(isolation);
        var failure=assertThrows(DataAccessException.class,()->transaction.execute(ignored->jdbc.queryForObject("select enterprise_ai_revision_require_available(901,1)",Object.class)));
        assertTrue(failure.getMostSpecificCause().getMessage().contains("native mapping admission requires READ COMMITTED"),failure.getMostSpecificCause().getMessage());noRetirementReservation();
    }
    @Test void retirementReservationBlocksLegacyGenerationAndReactivationAfterCancellation(){
        register(request());drain();var reservation=reserveRetirement();jdbc.update("update enterprise_ai_operation set state='CANCELLED',cancel_requested=true,version=version+1 where id=?::uuid",reservation.operationId());
        String task=UUID.randomUUID().toString(),instance=UUID.randomUUID().toString();
        jdbc.update("insert into enterprise_ai_task(id,instance_id,subject_type,subject_id,created_session_ref,created_instance_id) values(?::uuid,1,'SERVICE','retirement-source',?::uuid,?::uuid)",task,origin,instance);
        var failure=assertThrows(DataAccessException.class,()->store.tx(()->jdbc.update("insert into enterprise_ai_generation(task_id,generation,session_ref,execution_instance_id,model_id,model_revision,policy_epoch,state) values(?::uuid,1,?::uuid,?::uuid,901,1,1,'READY')",task,origin,instance)));
        assertTrue(failure.getMostSpecificCause().getMessage().contains("retired or retiring mapping cannot receive new ownership"),failure.getMostSpecificCause().getMessage());
        var activation=assertThrows(DataAccessException.class,()->store.tx(()->jdbc.update("update enterprise_ai_model set active_revision=1 where id=901")));
        assertTrue(activation.getMostSpecificCause().getMessage().contains("retired or retiring mapping cannot receive new ownership"),activation.getMostSpecificCause().getMessage());
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_generation where task_id=?::uuid",Integer.class,task));
    }
    @org.junit.jupiter.params.ParameterizedTest
    @org.junit.jupiter.params.provider.ValueSource(ints={java.sql.Connection.TRANSACTION_REPEATABLE_READ,java.sql.Connection.TRANSACTION_SERIALIZABLE})
    void retirementReservationInvalidatesOlderRootSnapshotsBeforeOwnershipClassification(int isolation) throws Exception {
        register(request());drain();
        jdbc.update("insert into enterprise_ai_model_revision(model_id,revision,provider_id,provider_config_version,config_digest,snapshot) values(902,1,20,1,repeat('b',64),'{}')");
        var snapshot=new CountDownLatch(1);var release=new CountDownLatch(1);var pool=Executors.newSingleThreadExecutor();
        try{
            var old=pool.submit(()->{
                var transaction=new org.springframework.transaction.support.TransactionTemplate(new DataSourceTransactionManager(jdbc.getDataSource()));transaction.setIsolationLevel(isolation);
                return assertThrows(DataAccessException.class,()->transaction.execute(ignored->{
                    jdbc.queryForObject("select version from enterprise_ai_control_state where instance_id=1",Long.class);snapshot.countDown();
                    try{assertTrue(release.await(15,TimeUnit.SECONDS));}catch(InterruptedException failure){Thread.currentThread().interrupt();throw new IllegalStateException(failure);}
                    return jdbc.queryForObject("select enterprise_ai_revision_require_available(902,1)",Object.class);
                }));
            });
            assertTrue(snapshot.await(15,TimeUnit.SECONDS));long before=jdbc.queryForObject("select version from enterprise_ai_control_state where instance_id=1",Long.class);
            reserveRetirement();assertEquals(before+1,jdbc.queryForObject("select version from enterprise_ai_control_state where instance_id=1",Long.class));release.countDown();
            var failure=old.get(15,TimeUnit.SECONDS);assertEquals("40001",assertInstanceOf(java.sql.SQLException.class,failure.getMostSpecificCause()).getSQLState());
            // Fresh READ COMMITTED can still admit the unrelated legacy mapping.
            jdbc.queryForObject("select enterprise_ai_revision_require_available(902,1)",Object.class);
        }finally{release.countDown();pool.shutdownNow();}
    }
    private void retirementIntent(String operation,String reason,boolean unknown){
        var census=new ModelRetirementDependencies(store,JSON).census(901,1,null);
        assertTrue(census.dependencies().contains(new ModelRetirementDependencies.Dependency("NATIVE_MODEL_INTENT",operation,reason,unknown)),census.dependencies().toString());
        assertTrue(census.dependencies().stream().anyMatch(d->d.type().equals("NATIVE_MODEL")&&d.unknown()));
    }
    @Test void retirementListsOriginalUnsentCreateWithoutInventingNativeSend(){
        var accepted=register(request());retirementIntent(accepted.operationId(),"NATIVE_MODEL_CREATE_PENDING",false);
        cancel(accepted.operationId());drain();
        assertTrue(new ModelRetirementDependencies(store,JSON).census(901,1,null).dependencies().stream().noneMatch(d->d.type().equals("NATIVE_MODEL_INTENT")));
        assertEquals(0,sends.get());assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_ai_native_model_intent",Integer.class));
    }
    @Test void retirementKeepsClaimedUnknownCreateAfterLeaseLossAndCancellation(){
        var accepted=register(request());var work=next();intents.claim(work,lease(work)).orElseThrow();expire(work);cancel(accepted.operationId());drain();
        retirementIntent(accepted.operationId(),"NATIVE_MODEL_CREATE_SEND_UNCONFIRMED",true);
        assertNotNull(intents.get(accepted.operationId()).cancelledAt());assertNull(intents.get(accepted.operationId()).writeAckAt());assertEquals(0,sends.get());
    }
    @Test void retirementKeepsLateOriginalAckSeparateFromDeletionAndAdoption(){
        var accepted=register(request());var work=next();var claim=intents.claim(work,lease(work)).orElseThrow();expire(work);cancel(accepted.operationId());drain();
        intents.acknowledge(claim,new NativeModelApiAdapter.WriteAcknowledgement(claim.specification().identity(),claim.specification().cost().effectiveDigest(),Instant.now()));
        retirementIntent(accepted.operationId(),"NATIVE_MODEL_CREATE_ACK_RETAINED",false);
        assertNotNull(intents.get(accepted.operationId()).writeAckAt());assertNull(jdbc.queryForObject("select retired_at from enterprise_ai_model_revision where model_id=901 and revision=1",java.sql.Timestamp.class));
        assertNull(jdbc.queryForObject("select active_revision from enterprise_ai_model where id=901",Long.class));assertEquals(0,sends.get());
    }
    @Test void acceptedCandidateSendsOnceAndKeepsAckObservationAndAdoptionSeparate(){
        var request=request();var receipt=register(request);assertEquals(Kind.MODEL_REGISTER,receipt.kind());assertEquals(State.ACCEPTED,receipt.state());drain();
        var plan=intents.get(receipt.operationId());assertEquals("SEND_CLAIMED",plan.sendState());assertNotNull(plan.writeAckAt());assertNotNull(plan.observedAt());assertEquals(1,sends.get());
        var view=operations.get(admin,receipt.operationId());assertEquals(NativeV1Contracts.ExecutionBackend.LITELLM_DB_API,view.executionBackend());assertEquals(State.RECOVERY_REQUIRED,view.state());
        assertEquals(Phase.VERIFYING_NATIVE,view.phase());assertEquals("NATIVE_MODEL_COST_CATALOG_MISMATCH",view.error().code());assertNull(view.result());
        assertNull(jdbc.queryForObject("select active_revision from enterprise_ai_model where id=901",Long.class));assertFalse(jdbc.queryForObject("select enabled from enterprise_ai_model where id=901",Boolean.class));
        assertNull(jdbc.queryForObject("select current_credential_version from enterprise_ai_provider where id=20",Long.class));assertNull(jdbc.queryForObject("select to_regclass(\'public.enterprise_ai_provider_secret_version\')",String.class));
        assertEquals(credential,plan.specification().credential());assertEquals("dw-model-901-r1-p1",plan.specification().identity().route());assertFalse(JSON.write(view).contains(plan.sendClaim()));
    }
    @Test void sameCommandReplaysOriginalReceiptAndAnotherCommandCannotReuseTheDeployment(){
        var request=request();var receipt=register(request);drain();assertEquals(receipt,register(request));assertEquals(1,sends.get());
        assertCode("COMMAND_CONFLICT",()->register(new NativeModelRegistrationService.Request(request.commandId(),"同号更换原始内容","1")));
        assertCode("NATIVE_MODEL_ALREADY_REGISTERED",()->register(request()));assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_ai_native_model_intent",Integer.class));
    }
    @Test void lostReplyAndMatchingLookupCannotInventAckOrAuthorizeRetry(){
        loseReply.set(true);var receipt=register(request());drain();assertNull(intents.get(receipt.operationId()).writeAckAt());assertNotNull(intents.get(receipt.operationId()).observedAt());
        assertEquals(State.UNKNOWN,operations.get(admin,receipt.operationId()).state());assertFalse(operations.get(admin,receipt.operationId()).allowedActions().contains("RETRY"));
        assertCode("RECOVERY_ACTION_NOT_ALLOWED",()->recover(receipt.operationId(),RecoveryAction.RETRY));recover(receipt.operationId(),RecoveryAction.RECONCILE);drain();
        assertEquals(1,sends.get());assertEquals(State.UNKNOWN,operations.get(admin,receipt.operationId()).state());
    }
    @Test void missingLocalResultKeepsOriginalAckAndLaterLookupStillDoesNotActivate(){
        matched.set(false);var receipt=register(request());drain();assertNotNull(intents.get(receipt.operationId()).writeAckAt());assertNull(intents.get(receipt.operationId()).observedAt());
        assertEquals(State.UNKNOWN,operations.get(admin,receipt.operationId()).state());matched.set(true);recover(receipt.operationId(),RecoveryAction.RECONCILE);drain();
        assertEquals(State.RECOVERY_REQUIRED,operations.get(admin,receipt.operationId()).state());assertEquals(1,sends.get());assertNull(jdbc.queryForObject("select active_revision from enterprise_ai_model where id=901",Long.class));
    }
    @Test void unsentCancellationIsDurableEvenIfAnOperationFlagIsAccidentallyReopened(){
        var receipt=register(request());cancel(receipt.operationId());drain();assertEquals(State.CANCELLED,operations.get(admin,receipt.operationId()).state());assertNotNull(intents.get(receipt.operationId()).cancelledAt());assertEquals(0,sends.get());
        jdbc.update("update enterprise_ai_operation set cancel_requested=false,state='RUNNING',version=version+1 where id=?::uuid",receipt.operationId());enqueue(receipt.operationId());
        var work=next();assertCode("NATIVE_MODEL_SEND_NOT_ALLOWED",()->intents.claim(work,lease(work)));assertEquals(0,sends.get());
        rejects(()->jdbc.update("update enterprise_ai_native_model_intent set cancelled_at=null,version=version+1"));
    }
    @Test void cancellationDuringOriginalCreateRetainsLateAckAndRequiresUnknownCleanup(){
        var receipt=register(request());duringCreate.set(()->cancel(receipt.operationId()));drain();var plan=intents.get(receipt.operationId());
        assertEquals(1,sends.get());assertNotNull(plan.writeAckAt());assertNotNull(plan.cancelledAt());var view=operations.get(admin,receipt.operationId());
        assertEquals(State.UNKNOWN,view.state());assertEquals(CleanupState.UNKNOWN,view.cleanupState());assertEquals("NATIVE_MODEL_CLEANUP_REQUIRED",view.error().code());
    }
    @Test void credentialCancellationDuringOriginalCreateRetainsAckAndRequiresUnknownCleanup(){
        var receipt=register(request());duringCreate.set(()->cancel(credential.operationId()));drain();var plan=intents.get(receipt.operationId());
        assertEquals(1,sends.get());assertNotNull(plan.writeAckAt());assertNull(plan.cancelledAt());assertTrue(intents.credentialSourceClosed(plan));
        var view=operations.get(admin,receipt.operationId());assertEquals(State.UNKNOWN,view.state());assertEquals(CleanupState.UNKNOWN,view.cleanupState());
        assertEquals("NATIVE_MODEL_CLEANUP_REQUIRED",view.error().code());assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_ai_native_model_credential",Integer.class));
        assertNull(jdbc.queryForObject("select active_revision from enterprise_ai_model where id=901",Long.class));
    }
    @Test void staleWorkerCannotClaimButANewLeaseCanSendAnActuallyUnsentIntent(){
        register(request());var stale=next();expire(stale);var current=next();worker.process(stale);assertEquals(0,sends.get());worker.process(current);drain();assertEquals(1,sends.get());
    }
    @Test void crashAfterDurableClaimBeforePostNeverMakesTheSendAvailableAgain(){
        var receipt=register(request());var original=next();assertTrue(intents.claim(original,lease(original)).isPresent());expire(original);worker.process(next());drain();
        assertEquals(0,sends.get());assertEquals("SEND_CLAIMED",intents.get(receipt.operationId()).sendState());assertNull(intents.get(receipt.operationId()).writeAckAt());
        assertEquals(State.UNKNOWN,operations.get(admin,receipt.operationId()).state());recover(receipt.operationId(),RecoveryAction.RECONCILE);drain();assertEquals(0,sends.get());
    }
    @Test void concurrentProcessingOfTheSameWorkHasOneSendAndAStaleOriginalAckIsRetained() throws Exception {
        var receipt=register(request());var work=next();var entered=new CountDownLatch(1);var release=new CountDownLatch(1);var pool=Executors.newFixedThreadPool(2);
        duringCreate.set(()->{entered.countDown();try{assertTrue(release.await(15,TimeUnit.SECONDS));}catch(InterruptedException e){Thread.currentThread().interrupt();throw new IllegalStateException(e);}});
        try{var first=pool.submit(()->worker.process(work));assertTrue(entered.await(15,TimeUnit.SECONDS));var second=pool.submit(()->worker.process(work));second.get(15,TimeUnit.SECONDS);release.countDown();first.get(15,TimeUnit.SECONDS);}
        finally{release.countDown();pool.shutdownNow();}drain();assertEquals(1,sends.get());assertNotNull(intents.get(receipt.operationId()).writeAckAt());assertEquals(State.RECOVERY_REQUIRED,operations.get(admin,receipt.operationId()).state());
    }
    @Test void revokedOriginalSessionRequiresFreshRecoveryAuthorityBeforeFirstSend(){
        var receipt=register(request());jdbc.update("update enterprise_ai_origin_session set revoked_at=clock_timestamp() where ref=?::uuid",origin);drain();
        assertEquals(0,sends.get());assertEquals(State.RECOVERY_REQUIRED,operations.get(admin,receipt.operationId()).state());assertEquals("NOT_STARTED",intents.get(receipt.operationId()).sendState());
        recover(receipt.operationId(),RecoveryAction.RECONCILE);drain();assertEquals(1,sends.get());assertEquals(1L,intents.get(receipt.operationId()).actorId());
        assertEquals(2L,jdbc.queryForObject("select sender_actor_id from enterprise_ai_native_model_intent",Long.class));assertEquals(1L,jdbc.queryForObject("select actor_id from enterprise_ai_operation where id=?::uuid",Long.class,receipt.operationId()));
    }
    @Test void changedCurrentActorAuthorizationCannotSendWithAnOldSession(){
        var receipt=register(request());jdbc.update("update sys_user set auth_version=auth_version+1 where user_id=1");drain();assertEquals(0,sends.get());
        assertEquals("NOT_STARTED",intents.get(receipt.operationId()).sendState());
    }
    @Test void changedModelVersionBeforeClaimDoesNotSend(){register(request());jdbc.update("update enterprise_ai_model set version=version+1 where id=901");drain();assertEquals(0,sends.get());}
    @Test void cancelledCredentialOriginClosesTheModelSendAdmission(){register(request());cancel(credential.operationId());drain();assertEquals(0,sends.get());}
    @Test void sourceMetadataOperationAndSendClaimsCannotBeReboundOrReset(){
        var receipt=register(request());drain();
        rejects(()->jdbc.update("delete from enterprise_ai_native_model_intent"));
        rejects(()->jdbc.update("update enterprise_ai_native_model_intent set specification_digest=repeat('e',64),version=version+1"));
        rejects(()->jdbc.update("update enterprise_ai_native_model_intent set send_state='NOT_STARTED',version=version+1"));
        rejects(()->jdbc.update("update enterprise_ai_native_model_intent set write_ack_at=null,version=version+1"));
        rejects(()->jdbc.update("update enterprise_ai_operation set intent=intent||'{\"modelRevision\":\"2\"}'::jsonb where id=?::uuid",receipt.operationId()));
        rejects(()->jdbc.update("update enterprise_ai_operation set kind='CREDENTIAL_REPLACE',target_type='PROVIDER' where id=?::uuid",receipt.operationId()));assertEquals(1,sends.get());
    }
    @Test void anotherTokenIdentityOrCostCannotSupplyOriginalAckOrObservation(){
        var receipt=register(request());var work=next();var claim=intents.claim(work,lease(work)).orElseThrow();var spec=claim.specification();
        var ack=new NativeModelApiAdapter.WriteAcknowledgement(spec.identity(),spec.cost().effectiveDigest(),Instant.now());
        assertCode("NATIVE_MODEL_SEND_NOT_ALLOWED",()->intents.acknowledge(new NativeModelIntentRepository.Claim(claim.operationId(),UUID.randomUUID().toString(),spec),ack));
        assertCode("NATIVE_MODEL_SEND_NOT_ALLOWED",()->intents.acknowledge(claim,new NativeModelApiAdapter.WriteAcknowledgement(spec.identity(),"e".repeat(64),Instant.now())));
        assertCode("NATIVE_MODEL_SEND_NOT_ALLOWED",()->intents.observe(receipt.operationId(),new NativeModelApiAdapter.Observation(spec.identity(),"e".repeat(64),Instant.now())));
        assertNull(intents.get(receipt.operationId()).writeAckAt());assertNull(intents.get(receipt.operationId()).observedAt());assertEquals(0,sends.get());
    }
    @Test void aNativeOperationWithoutItsDurableIntentCannotCommit(){
        long before=jdbc.queryForObject("select count(*) from enterprise_ai_operation",Long.class);String command=UUID.randomUUID().toString();
        assertThrows(RuntimeException.class,()->store.command(admin,command,"AI_NATIVE_MODEL_REGISTER","901",Map.of(),()->JSON.map(operations.acceptNativeModel(admin,origin,command,"901",
            new AiOperationService.Intent("20","901","1","1",String.valueOf(credential.credentialVersion()),"1",List.of(),null,"1"),"拒绝没有持久意图的操作",UUID.randomUUID().toString()))));
        assertEquals(before,jdbc.queryForObject("select count(*) from enterprise_ai_operation",Long.class));assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_command where command_id=?",Integer.class,command));
    }
    @Test void auditFailureRollsBackAcceptanceIntentReceiptAndOutbox(){
        doThrow(new IllegalStateException("synthetic audit unavailable")).when(store).audit(any(),eq("AI_OPERATION_ACCEPT"),any(),any(),any(),any(),any());
        assertThrows(IllegalStateException.class,()->register(request()));assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_native_model_intent",Integer.class));
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_operation where kind='MODEL_REGISTER'",Integer.class));assertEquals(0,sends.get());
    }
    @Test void repeatedBootstrapPreservesOriginalOperationAndMigrationChecksums() throws Exception {
        var receipt=register(request());drain();String original=jdbc.queryForObject("select row_to_json(o)::text from enterprise_ai_operation o where id=?::uuid",String.class,receipt.operationId());
        var before=jdbc.queryForList("select version,checksum from enterprise_schema_history order by version");
        assertEquals(0,postgres.execInContainer("bash","/opt/enterprise-database/bootstrap.sh").getExitCode());
        assertEquals(before,jdbc.queryForList("select version,checksum from enterprise_schema_history order by version"));assertEquals(original,jdbc.queryForObject("select row_to_json(o)::text from enterprise_ai_operation o where id=?::uuid",String.class,receipt.operationId()));
    }
    @Test void nativePublicMappingPinsCredentialWithoutASecretVolumeOrPrematureHttp(){
        var request=nativeRevision("902","1");var result=historicalCatalog.addRevision(admin,origin,"902",request);
        assertEquals(result,historicalCatalog.addRevision(admin,origin,"902",request));assertEquals("2",result.modelVersion());assertEquals(String.valueOf(credential.credentialVersion()),result.revision().credentialVersion());
        assertTrue(result.revision().missingFields().isEmpty());assertEquals("ACKNOWLEDGED_ADOPTION_UNVERIFIED",result.revision().credentialSourceState());assertEquals(0,sends.get());
        assertEquals(0,jdbc.queryForObject("select count(*) from information_schema.columns where table_name='enterprise_ai_model_revision' and column_name='credential_version'",Integer.class));
        assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_ai_native_model_mapping where model_id=902",Integer.class));
        assertEquals(2L,new NativeProviderCredentialQueryService(store).list(admin,"20",1,20).items().getFirst().references().nativeModelMappings());
        assertEquals(1L,catalog.revisions(admin,"902",1,20).total());assertEquals(result.revision(),catalog.getRevision(admin,"902","1"));
        assertNull(catalog.currentMapping(admin,"902").mapping(),"Historical ACK-bound mapping is never inferred as the new current binding");
    }
    @Test void currentNativeNameBindingCountsImportedCredentialReferencesWithoutPromotingHistoricalAck(){
        historicalCatalog.addRevision(admin,origin,"902",nativeRevision("902","1"));assertNull(catalog.currentMapping(admin,"902").mapping());
        var metadata=new NativeProviderCredentialQueryService(store);long before=metadata.list(admin,"20",1,20).items().getFirst().references().nativeModelMappings();
        jdbc.update("update enterprise_ai_provider set native_credential_name=? where id=20",credential.name());
        var input=JSON.map(nativeRevision("902","2"));input.remove("credentialVersion");
        var result=catalog.saveMapping(admin,origin,"902",JSON.read(JSON.write(input),NativeModelCatalogContracts.SaveMapping.class));
        assertEquals(credential.name(),result.revision().nativeCredentialName());assertNull(result.revision().credentialVersion());
        assertEquals(before+1,metadata.list(admin,"20",1,20).items().getFirst().references().nativeModelMappings());
        assertEquals(result.revision(),catalog.currentMapping(admin,"902").mapping());assertEquals(0,sends.get());
        cancel(credential.operationId());assertEquals("CLOSED",catalog.getRevision(admin,"902","1").credentialSourceState());
        assertEquals("BOUND_CONFIGURATION_UNVERIFIED",catalog.currentMapping(admin,"902").mapping().credentialSourceState());
    }
    @Test void nativePublicPriceCommitsEvidenceCandidateAndOriginalOperationTogether(){
        historicalCatalog.addRevision(admin,origin,"902",nativeRevision("902","1"));var request=nativePrice("2");var receipt=historicalCatalog.addPrice(admin,origin,"902",request);
        assertEquals(0,sends.get());assertEquals(receipt,historicalCatalog.addPrice(admin,origin,"902",request));assertEquals("3",jdbc.queryForObject("select version::text from enterprise_ai_model where id=902",String.class));
        var price=catalog.getPrice(admin,"902","1");assertEquals("CNY",price.currency());assertEquals("PROVIDED_UNVERIFIED",price.evidenceStatus());assertEquals("DECLARED_UNVERIFIED",price.costCatalogState());
        assertEquals(3,price.fields().size());assertEquals(1,price.sourceRefs().size());assertNull(jdbc.queryForObject("select to_regclass(\'public.enterprise_ai_price_item\')",String.class));
        assertEquals(1L,catalog.prices(admin,"902",null,1,20).total());assertEquals(0L,catalog.prices(admin,"902","2",1,20).total());
        assertEquals(2L,new NativeProviderCredentialQueryService(store).list(admin,"20",1,20).items().getFirst().references().nativeModelMappings());
        drain();assertEquals(1,sends.get());var plan=intents.get(receipt.operationId());assertNotNull(plan.writeAckAt());assertNotNull(plan.observedAt());
        assertEquals(price.effectiveCostDigest(),plan.specification().cost().effectiveDigest());assertEquals(State.RECOVERY_REQUIRED,operations.get(admin,receipt.operationId()).state());
        var reference=catalog.findDeployment(admin,"902","1","1");
        assertEquals(plan.specification().identity().deploymentId(),reference.deploymentId());
        assertEquals(plan.specification().identity().route(),reference.route());
        assertEquals(price.effectiveCostDigest(),reference.effectiveCostDigest());
        assertNull(catalog.findDeployment(admin,"902","1","9"));
        assertNull(jdbc.queryForObject("select active_revision from enterprise_ai_model where id=902",Long.class));assertEquals(receipt,historicalCatalog.addPrice(admin,origin,"902",request));assertEquals(1,sends.get());
    }
    @Test void nativePublicOffPeakPriceFreezesFullScheduleAndOriginalCommand(){
        historicalCatalog.addRevision(admin,origin,"902",nativeRevision("902","1"));var request=JSON.map(nativePrice("2"));
        request.put("offPeakPricing",Map.of("fields",nativePrice("2").fields(),"windows",List.of(Map.of("hoursUtc",List.of("00:00-06:00"),"weekdays",List.of(1,2,3,4,5))),"sourceIndex",0,"weekdayTimezone","Asia/Shanghai","offPeakDates",List.of("2026-10-01")));
        var declared=JSON.read(JSON.write(request),NativeModelCatalogContracts.CreatePrice.class);var accepted=historicalCatalog.addPrice(admin,origin,"902",declared);drain();
        assertEquals(accepted,historicalCatalog.addPrice(admin,origin,"902",declared));assertEquals(1,sends.get());
        var view=catalog.getPrice(admin,"902","1");assertNotNull(view.offPeakPricing());assertEquals(3,view.offPeakPricing().fields().size());assertEquals(view.sourceRefs().getFirst().sourceId(),view.offPeakPricing().sourceId());
        var cost=intents.get(accepted.operationId()).specification().cost();assertEquals(view.effectiveCostDigest(),cost.effectiveDigest());assertFalse(cost.offPeakPricing().isEmpty());
        assertEquals("Asia/Shanghai",view.offPeakPricing().weekdayTimezone());assertEquals("Asia/Shanghai",cost.offPeakPricing().get("weekday_timezone"));
        assertEquals(List.of("2026-10-01"),view.offPeakPricing().offPeakDates());assertEquals(List.of("2026-10-01"),cost.offPeakPricing().get("off_peak_dates"));
        assertTrue(catalog.getPrice(admin,"902","1").nativeCostObservation().declaredRatesMatch());
        var stored=NativeCostSchema.readEvidence(jdbc.queryForObject("select effective_cost_snapshot::text from enterprise_ai_native_model_revision where model_id=902 and price_revision=1",String.class));
        assertEquals(cost.pricing(),NativeCostSchema.normalize(stored));assertNull(jdbc.queryForObject("select active_revision from enterprise_ai_model where id=902",Long.class));
        request.put("offPeakPricing",Map.of("fields",nativePrice("2").fields(),"windows",List.of(Map.of("hoursUtc",List.of("00:00-06:00"),"weekdays",List.of(1,2,3,4,5))),"sourceIndex",0,"weekdayTimezone","Asia/Shanghai","offPeakDates",List.of("2026-10-02")));
        assertCode("COMMAND_CONFLICT",()->historicalCatalog.addPrice(admin,origin,"902",JSON.read(JSON.write(request),NativeModelCatalogContracts.CreatePrice.class)));
        request.put("commandId",UUID.randomUUID().toString());request.put("expectedVersion","3");var next=historicalCatalog.addPrice(admin,origin,"902",JSON.read(JSON.write(request),NativeModelCatalogContracts.CreatePrice.class));drain();
        assertNotEquals(cost.effectiveDigest(),intents.get(next.operationId()).specification().cost().effectiveDigest());assertEquals(cost,intents.get(accepted.operationId()).specification().cost());
    }
    @Test void pinnedCnyReviewMatchesRealStoredCatalogVersionsWithoutPromotingTheManagementSample(
        @org.junit.jupiter.api.io.TempDir Path directory) throws Exception {
        historicalCatalog.addRevision(admin,origin,"902",nativeRevision("902","1"));
        var request=JSON.map(nativePrice("2"));request.put("costCatalogId",NativeCostSchema.CATALOG_ID);
        request.put("costCatalogVersion",NativeCostSchema.CATALOG_VERSION);request.put("costCatalogDigest",NativeCostSchema.CATALOG_SHA256);
        historicalCatalog.addPrice(admin,origin,"902",JSON.read(JSON.write(request),NativeModelCatalogContracts.CreatePrice.class));drain();
        var revision=catalog.getRevision(admin,"902","1");var price=catalog.getPrice(admin,"902","1");
        var cost=catalog.costAdoptionExpectation(admin,"902","1","1");assertNotNull(cost);
        String enterprise=catalog.enterpriseId(admin);
        assertEquals(jdbc.queryForObject("select public_id::text from enterprise_ai_desktop_identity where instance_id=1",String.class),enterprise);
        var document=NativeCnyPriceSourceTest.document(revision,price,cost,Instant.now());document.put("enterpriseId",enterprise);
        var source=NativeCnyPriceSourceTest.load(directory,document);
        var proof=source.observe(enterprise,revision,price,cost,Instant.now());
        assertEquals(price.effectiveCostDigest(),proof.effectiveCostDigest());assertEquals(revision.configDigest(),proof.configDigest());
        assertEquals("UNVERIFIED",catalog.getPrice(admin,"902","1").nativeCostObservation().currencyEvidence());
        assertEquals("UNVERIFIED",catalog.getPrice(admin,"902","1").nativeCostObservation().freezeState());
        assertNull(jdbc.queryForObject("select active_revision from enterprise_ai_model where id=902",Long.class));
        assertCode("NATIVE_CNY_SOURCE_UNVERIFIED",()->source.observe(UUID.randomUUID().toString(),revision,price,cost,Instant.now()));
    }
    @Test void incompleteOffPeakSourceOrRatesRollBackWithoutCreatingCandidate(){
        historicalCatalog.addRevision(admin,origin,"902",nativeRevision("902","1"));
        for(var schedule:List.of(Map.of("fields",nativePrice("2").fields().subList(0,2),"windows",List.of(Map.of("hoursUtc",List.of("00:00-06:00"),"weekdays",List.of(1))),"sourceIndex",0),
            Map.of("fields",nativePrice("2").fields(),"windows",List.of(Map.of("hoursUtc",List.of("00:00-06:00"),"weekdays",List.of(1))),"sourceIndex",8))){
            var request=JSON.map(nativePrice("2"));request.put("offPeakPricing",schedule);assertThrows(EnterpriseException.class,()->historicalCatalog.addPrice(admin,origin,"902",JSON.read(JSON.write(request),NativeModelCatalogContracts.CreatePrice.class)));
        }
        assertEquals(0L,catalog.prices(admin,"902",null,1,20).total());assertEquals(0,sends.get());assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_price_source where model_id=902",Integer.class));
    }
    @Test void nativePublicPriceChangeUsesAnotherDeploymentAndKeepsOriginalSourceEvidence(){
        historicalCatalog.addRevision(admin,origin,"902",nativeRevision("902","1"));var first=historicalCatalog.addPrice(admin,origin,"902",nativePrice("2"));drain();var original=intents.get(first.operationId()).specification();
        String sourceId=catalog.getPrice(admin,"902","1").sourceRefs().getFirst().sourceId();var next=JSON.map(nativePrice("3"));next.put("sourceRefs",List.of(Map.of("sourceId",sourceId)));
        var second=historicalCatalog.addPrice(admin,origin,"902",JSON.read(JSON.write(next),NativeModelCatalogContracts.CreatePrice.class));drain();
        assertEquals(2,sends.get());var changed=intents.get(second.operationId()).specification();assertNotEquals(original.identity().deploymentId(),changed.identity().deploymentId());
        assertEquals("dw-model-902-r1-p1",original.identity().route());assertEquals("dw-model-902-r1-p2",changed.identity().route());assertEquals(original,intents.get(first.operationId()).specification());
        assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_ai_price_source where model_id=902",Integer.class));assertEquals(2L,catalog.prices(admin,"902",null,1,20).total());
    }
    @Test void nativePublicLostReplyAndOperationRecoveryNeverRepeatThePriceCreate(){
        historicalCatalog.addRevision(admin,origin,"902",nativeRevision("902","1"));loseReply.set(true);var receipt=historicalCatalog.addPrice(admin,origin,"902",nativePrice("2"));drain();
        assertNull(intents.get(receipt.operationId()).writeAckAt());assertEquals(State.UNKNOWN,operations.get(admin,receipt.operationId()).state());recover(receipt.operationId(),RecoveryAction.RECONCILE);drain();assertEquals(1,sends.get());
        assertFalse(operations.get(admin,receipt.operationId()).allowedActions().contains("RETRY"));
    }
    @Test void nativePublicUnknownCostFieldsCurrencyAndMissingCacheRejectWithoutPartialMetadata(){
        historicalCatalog.addRevision(admin,origin,"902",nativeRevision("902","1"));var unknown=JSON.map(nativePrice("2"));var fields=new ArrayList<>(nativePrice("2").fields());fields.add(new NativeModelCatalogContracts.CostField("input_cost_per_token_above_200k_tokens","CNY_PER_TOKEN","0.000003",0,null));unknown.put("fields",fields);
        assertCode("REQUIREMENT_GAP",()->historicalCatalog.addPrice(admin,origin,"902",JSON.read(JSON.write(unknown),NativeModelCatalogContracts.CreatePrice.class)));
        var currency=JSON.map(nativePrice("2"));currency.put("currency","USD");assertCode("REQUIREMENT_GAP",()->historicalCatalog.addPrice(admin,origin,"902",JSON.read(JSON.write(currency),NativeModelCatalogContracts.CreatePrice.class)));
        var missing=JSON.map(nativePrice("2"));missing.put("fields",nativePrice("2").fields().subList(0,2));assertCode("NATIVE_COST_FIELDS_INCOMPLETE",()->historicalCatalog.addPrice(admin,origin,"902",JSON.read(JSON.write(missing),NativeModelCatalogContracts.CreatePrice.class)));
        var nullName=JSON.map(nativePrice("2"));nullName.put("fields",List.of(java.util.Collections.singletonMap("unit","CNY_PER_TOKEN")));
        assertCode("VALIDATION_ERROR",()->historicalCatalog.addPrice(admin,origin,"902",JSON.read(JSON.write(nullName),NativeModelCatalogContracts.CreatePrice.class)));
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_price_revision where model_id=902",Integer.class));assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_price_source where model_id=902",Integer.class));assertEquals(0,sends.get());
    }
    @Test void nativePublicZeroCostsNeedExplicitEvidenceAndNeverBecomeVerifiedFreePricing(){
        historicalCatalog.addRevision(admin,origin,"902",nativeRevision("902","1"));var request=JSON.map(nativePrice("2"));var fields=new ArrayList<>(nativePrice("2").fields());fields.set(2,new NativeModelCatalogContracts.CostField("cache_read_input_token_cost","CNY_PER_TOKEN","0",0,null));request.put("fields",fields);
        assertThrows(EnterpriseException.class,()->historicalCatalog.addPrice(admin,origin,"902",JSON.read(JSON.write(request),NativeModelCatalogContracts.CreatePrice.class)));
        request.put("commandId",UUID.randomUUID().toString());fields.set(2,new NativeModelCatalogContracts.CostField("cache_read_input_token_cost","CNY_PER_TOKEN","0",0,"合成夹具声明免费，实际人民币依据尚未核验"));request.put("fields",fields);
        historicalCatalog.addPrice(admin,origin,"902",JSON.read(JSON.write(request),NativeModelCatalogContracts.CreatePrice.class));var price=catalog.getPrice(admin,"902","1");assertEquals("PROVIDED_UNVERIFIED",price.evidenceStatus());assertTrue(price.missingFields().contains("NATIVE_CNY_SOURCE_UNVERIFIED"));
    }
    @Test void nativePublicCredentialCancellationClosesAnUnpricedDraftButRetainsItsReference(){
        historicalCatalog.addRevision(admin,origin,"902",nativeRevision("902","1"));cancel(credential.operationId());drain();
        assertEquals("CLOSED",catalog.getRevision(admin,"902","1").credentialSourceState());assertCode("NATIVE_CREDENTIAL_SOURCE_UNAVAILABLE",()->historicalCatalog.addPrice(admin,origin,"902",nativePrice("2")));
        assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_ai_native_model_mapping where model_id=902",Integer.class));assertEquals(0,sends.get());
    }
    @Test void nativePublicRevokedCommitOriginCannotSaveAMappingOrPrice(){
        jdbc.update("update enterprise_ai_origin_session set revoked_at=now() where ref=?::uuid",origin);
        assertThrows(EnterpriseException.class,()->historicalCatalog.addRevision(admin,origin,"902",nativeRevision("902","1")));assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_native_model_mapping",Integer.class));assertEquals(0,sends.get());
    }
    @Test void nativePublicStaleVersionAndChangedOriginalCommandCannotCreateAdditionalPrices(){
        var mapping=nativeRevision("902","1");historicalCatalog.addRevision(admin,origin,"902",mapping);var price=nativePrice("2");historicalCatalog.addPrice(admin,origin,"902",price);
        assertThrows(EnterpriseException.class,()->historicalCatalog.addPrice(admin,origin,"902",nativePrice("2")));
        var changed=JSON.map(price);changed.put("costCatalogDigest","e".repeat(64));assertCode("COMMAND_CONFLICT",()->historicalCatalog.addPrice(admin,origin,"902",JSON.read(JSON.write(changed),NativeModelCatalogContracts.CreatePrice.class)));
        assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_ai_price_revision where model_id=902",Integer.class));
    }
    @Test void nativePublicSourceAndPriceSnapshotsAreImmutableAndPriceNeedsItsOperationAtCommit(){
        historicalCatalog.addRevision(admin,origin,"902",nativeRevision("902","1"));
        rejects(()->jdbc.update("delete from enterprise_ai_native_model_mapping where model_id=902"));rejects(()->jdbc.update("update enterprise_ai_native_model_mapping set actor_id=2 where model_id=902"));
        rejectsAtCommit(()->jdbc.update("insert into enterprise_ai_price_revision(id,model_id,revision,model_revision,currency,effective_at,snapshot,cost_source) values(9901,902,1,1,'CNY',now(),'{}'::jsonb,'LITELLM_NATIVE')"));
        historicalCatalog.addPrice(admin,origin,"902",nativePrice("2"));rejects(()->jdbc.update("update enterprise_ai_price_revision set snapshot='{}'::jsonb where model_id=902"));assertEquals(0,sends.get());
    }
    @Test void nativePublicPriceAuditFailureRollsBackSourcesVersionsOperationAndSendIntent(){
        historicalCatalog.addRevision(admin,origin,"902",nativeRevision("902","1"));var request=nativePrice("2");
        doThrow(new IllegalStateException("synthetic audit failure")).when(store).audit(any(),eq("AI_NATIVE_MODEL_PRICE_CREATE"),any(),any(),any(),any(),any());
        assertThrows(IllegalStateException.class,()->historicalCatalog.addPrice(admin,origin,"902",request));
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_price_revision where model_id=902",Integer.class));assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_price_source where model_id=902",Integer.class));
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_native_model_intent where model_id=902",Integer.class));assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_operation where target_id=902",Integer.class));assertEquals("2",jdbc.queryForObject("select version::text from enterprise_ai_model where id=902",String.class));
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_command where command_id=?",Integer.class,request.commandId()));assertEquals(0,sends.get());
    }
    @Test void nativePublicMetadataNeverFallsBackToLegacyPricesOrCredentialVolumes(){
        historicalCatalog.addRevision(admin,origin,"902",nativeRevision("902","1"));historicalCatalog.addPrice(admin,origin,"902",nativePrice("2"));
        assertNull(jdbc.queryForObject("select to_regclass(\'public.enterprise_ai_provider_secret_version\')",String.class));
        assertEquals("UNRECONCILED",catalog.getRevision(admin,"901","1").credentialSourceState());assertEquals("UNKNOWN",catalog.getPrice(admin,"901","1").evidenceStatus());
    }
    private NativeModelCostApiAdapter.Sample sample(NativeModelApiAdapter.Specification spec){return new NativeModelCostApiAdapter.Sample(spec,new NativeModelCostApiAdapter.Catalog(NativeCostSchema.CATALOG_VERSION,Instant.parse("2026-10-15T00:00:00Z")),actualCost.get()==null?new HashMap<>(spec.cost().pricing()):actualCost.get(),Instant.now());}
    @Test void costSamplesAreImmutableDeduplicatedAndDoNotRenewTheirFirstObservation(){
        var receipt=register(request());drain();var before=jdbc.queryForMap("select * from enterprise_ai_native_model_cost_sample");recover(receipt.operationId(),RecoveryAction.RECONCILE);drain();
        assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_ai_native_model_cost_sample",Integer.class));assertEquals(before,jdbc.queryForMap("select * from enterprise_ai_native_model_cost_sample"));assertEquals(1,sends.get());
        rejects(()->jdbc.update("update enterprise_ai_native_model_cost_sample set snapshot='{}'::jsonb"));rejects(()->jdbc.update("delete from enterprise_ai_native_model_cost_sample"));
    }
    @Test void actualRateDriftCreatesHistoryAndCannotAuthorizeASecondCreate(){
        var receipt=register(request());drain();var changed=new HashMap<String,Object>(intents.get(receipt.operationId()).specification().cost().fields());changed.put("input_cost_per_token",new BigDecimal("0.000004"));actualCost.set(changed);
        recover(receipt.operationId(),RecoveryAction.RECONCILE);drain();assertEquals(2,jdbc.queryForObject("select count(*) from enterprise_ai_native_model_cost_sample",Integer.class));assertEquals("NATIVE_MODEL_COST_RATES_MISMATCH",operations.get(admin,receipt.operationId()).error().code());assertEquals(1,sends.get());
    }
    @Test void failedFreshObservationCannotReuseEarlierSample(){
        var receipt=register(request());drain();costUnavailable.set(true);recover(receipt.operationId(),RecoveryAction.RECONCILE);drain();assertEquals("NATIVE_MODEL_COST_UNVERIFIED",operations.get(admin,receipt.operationId()).error().code());assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_ai_native_model_cost_sample",Integer.class));
    }
    @Test void lateCostSampleSurvivesCancellationAndRequiresUnknownCleanup(){
        var receipt=register(request());duringCost.set(()->cancel(receipt.operationId()));drain();var result=operations.get(admin,receipt.operationId());assertEquals(State.UNKNOWN,result.state());assertEquals(CleanupState.UNKNOWN,result.cleanupState());assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_ai_native_model_cost_sample",Integer.class));
    }
    @Test void failedCostSampleStillHonorsConcurrentCancellation(){
        var receipt=register(request());duringCost.set(()->cancel(receipt.operationId()));costUnavailable.set(true);drain();var result=operations.get(admin,receipt.operationId());assertEquals(State.UNKNOWN,result.state());assertEquals(CleanupState.UNKNOWN,result.cleanupState());assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_native_model_cost_sample",Integer.class));
    }
    @Test void sampleCannotInventWriteAckOrSwitchTheOriginalCandidate(){
        loseReply.set(true);var receipt=register(request());drain();var spec=intents.get(receipt.operationId()).specification();intents.observeCost(receipt.operationId(),sample(spec));assertNull(intents.get(receipt.operationId()).writeAckAt());assertEquals(State.UNKNOWN,operations.get(admin,receipt.operationId()).state());
        var other=new NativeModelApiAdapter.Specification(new NativeModelApiAdapter.Identity(901,1,2,UUID.randomUUID().toString(),spec.identity().originCommandId(),spec.identity().operationId()),spec.providerConfigVersion(),spec.protocolProfileId(),spec.apiBase(),spec.upstreamModel(),spec.credential(),spec.cost());
        assertCode("NATIVE_MODEL_SEND_NOT_ALLOWED",()->intents.observeCost(receipt.operationId(),sample(other)));
        rejects(()->jdbc.update("insert into enterprise_ai_native_model_cost_sample select ?::uuid,operation_id,model_id,model_revision,price_revision,?::uuid,catalog_revision,catalog_sha256,catalog_loaded_at,declared_cost_digest,pricing_digest,snapshot,observed_at,recorded_at from enterprise_ai_native_model_cost_sample",UUID.randomUUID().toString(),UUID.randomUUID().toString()));
    }
    @Test void publicNativePriceShowsSafeExactValuesWithoutQualification(){
        historicalCatalog.addRevision(admin,origin,"902",nativeRevision("902","1"));var receipt=historicalCatalog.addPrice(admin,origin,"902",nativePrice("2"));assertNull(catalog.getPrice(admin,"902","1").nativeCostObservation());drain();
        var price=catalog.getPrice(admin,"902","1");var evidence=price.nativeCostObservation();assertNotNull(evidence);assertEquals("0.000001",evidence.pricing().get("input_cost_per_token"));assertEquals("MANAGEMENT_CHANNEL_SAMPLE",evidence.scope());assertEquals("UNVERIFIED",evidence.currencyEvidence());assertEquals("UNVERIFIED",evidence.freezeState());assertEquals("PROVIDED_UNVERIFIED",price.evidenceStatus());assertNotNull(evidence.recordedAt());assertNotNull(evidence.observedAt());
        assertFalse(JSON.write(price).contains(credential.name()));assertFalse(JSON.write(price).contains("sendClaim"));assertNull(jdbc.queryForObject("select active_revision from enterprise_ai_model where id=902",Long.class));assertEquals(State.RECOVERY_REQUIRED,operations.get(admin,receipt.operationId()).state());
    }
    private NativeModelCatalogContracts.CreateRevision nativeRevision(String model,String expected){return new NativeModelCatalogContracts.CreateRevision(NativeV1Contracts.VERSION,NativeV1Contracts.ExecutionBackend.LITELLM_DB_API,UUID.randomUUID().toString(),"创建原生来源映射草稿",expected,null,"20","1",String.valueOf(credential.credentialVersion()),"offline-contract-fixture","fixture-1",List.of("TEXT"),32768L,4096L,List.of());}
    private NativeModelCatalogContracts.CreatePrice nativePrice(String expected){return new NativeModelCatalogContracts.CreatePrice(NativeV1Contracts.VERSION,NativeV1Contracts.ExecutionBackend.LITELLM_DB_API,UUID.randomUUID().toString(),"提交原生人民币成本候选",expected,"1","CNY","synthetic-catalog","1","c".repeat(64),List.of(
        new NativeModelCatalogContracts.CostField("input_cost_per_token","CNY_PER_TOKEN","0.000001",0,null),new NativeModelCatalogContracts.CostField("output_cost_per_token","CNY_PER_TOKEN","0.000002",0,null),new NativeModelCatalogContracts.CostField("cache_read_input_token_cost","CNY_PER_TOKEN","0.0000001",0,null)),List.of(new AiCatalogContracts.SourceInput(null,"合成价格依据","仅用于隔离合同测试，不证明实际人民币结算。","https://offline-contract.invalid/pricing","2026-10-01T00:00:00Z")),"2026-10-16T00:00:00Z");}
    private void candidate(long price){
        candidate(price,false);
    }
    private void candidate(long price,boolean fixedCatalog){
        store.tx(()->{store.lockInstance();jdbc.update("insert into enterprise_ai_model(id,alias,display_name) values(901,'native-model','原生模型测试') on conflict(id) do nothing");
            var mapping=new AiCatalogContracts.ModelRevisionSnapshot("901","1","20","1",null,"offline-contract-fixture","fixture-1",List.of("TEXT"),32768L,4096L,List.of(),"a".repeat(64),List.of(),null);
            jdbc.update("insert into enterprise_ai_model_revision(model_id,revision,provider_id,provider_config_version,config_digest,snapshot) values(901,1,20,1,repeat('a',64),?::jsonb) on conflict(model_id,revision) do nothing",JSON.write(mapping));
            jdbc.update("insert into enterprise_ai_price_revision(id,model_id,revision,model_revision,currency,effective_at,snapshot,cost_source) values(?,901,?,1,'CNY',clock_timestamp(),'{}'::jsonb,'LITELLM_NATIVE')",9000+price,price);
            var cost=new NativeModelApiAdapter.CostConfiguration(fixedCatalog?NativeCostSchema.CATALOG_ID:"synthetic-fixture",fixedCatalog?NativeCostSchema.CATALOG_VERSION:"1",fixedCatalog?NativeCostSchema.CATALOG_SHA256:"c".repeat(64),"CNY",Map.of("input_cost_per_token",new BigDecimal("0.000001"),"output_cost_per_token",new BigDecimal("0.000002"),"cache_read_input_token_cost",new BigDecimal("0.0000001")));
            jdbc.update("insert into enterprise_ai_native_model_revision(model_id,model_revision,price_revision,deployment_id,route,cost_catalog_id,cost_catalog_version,cost_catalog_digest,effective_cost_digest,effective_cost_snapshot,currency) values(901,1,?,?::uuid,?,?,?,?,?,?::jsonb,'CNY')",
                price,UUID.randomUUID().toString(),"dw-model-901-r1-p"+price,cost.catalogId(),cost.catalogVersion(),cost.catalogDigest(),cost.effectiveDigest(),NativeCostSchema.writeValues(cost.fields()));
            new NativeModelCredentialReferences(store).bind(901,1,price,credential);return null;});
    }
    private NativeModelRegistrationService.Request request(){return new NativeModelRegistrationService.Request(UUID.randomUUID().toString(),"创建固定原生模型候选","1");}
    private Accepted register(NativeModelRegistrationService.Request request){return models.register(admin,origin,"901","1","1",request);}
    private void recover(String id,RecoveryAction action){operations.recover(recovery,id,new RecoveryRequest(UUID.randomUUID().toString(),"授权核对同一模型原操作",operations.get(recovery,id).version(),action));}
    private void cancel(String id){operations.cancel(admin,id,new CancelRequest(UUID.randomUUID().toString(),"取消原模型或凭据操作",operations.get(admin,id).version()));}
    private AiOperationService.Work next(){for(int i=0;i<16;i++){var work=operations.claim(UUID.randomUUID());if(work.isPresent())return work.get();}throw new AssertionError("No pending work");}
    private void drain(){for(int i=0;i<16;i++){var work=operations.claim(UUID.randomUUID());if(work.isPresent())worker.process(work.get());}}
    private void expire(AiOperationService.Work work){jdbc.update("update enterprise_ai_integration_outbox set lease_until=now()-interval '1 second' where id=?::uuid",work.eventId());}
    private AiOperationHandler.LeaseControl lease(AiOperationService.Work work){return new AiOperationHandler.LeaseControl(){public void requireCurrent(){operations.requireLease(work);}public boolean renew(){return operations.renew(work);}};}
    private void enqueue(String id){jdbc.update("insert into enterprise_ai_integration_outbox(id,operation_id,aggregate_version,event_type) select ?::uuid,id,version,'RECONCILE' from enterprise_ai_operation where id=?::uuid",UUID.randomUUID().toString(),id);}
    private static void assertCode(String code,Runnable action){assertEquals(code,assertThrows(EnterpriseException.class,action::run).code());}
    private void rejectsAtCommit(Runnable action){
        var failure=assertThrows(org.springframework.transaction.TransactionSystemException.class,()->store.tx(()->{action.run();return null;}));
        assertTrue(failure.getMostSpecificCause().getMessage().contains("native price requires original model registration intent"));
    }
    private void rejects(Runnable action){assertThrows(DataAccessException.class,()->store.tx(()->{action.run();return null;}));}
}
