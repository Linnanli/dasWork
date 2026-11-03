package org.dromara.web.enterprise.credential;

import cn.hutool.extra.spring.SpringUtil;
import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.command.CommandDigest;
import org.dromara.web.enterprise.gateway.*;
import org.dromara.web.enterprise.gateway.NativeV1Contracts.ExecutionBackend;
import org.dromara.web.enterprise.integration.*;
import org.dromara.web.enterprise.model.*;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.support.DefaultListableBeanFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.*;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.junit.jupiter.*;
import org.testcontainers.utility.MountableFile;
import tools.jackson.databind.json.JsonMapper;
import java.nio.file.Path;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;
import static org.dromara.web.enterprise.integration.AiContracts.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

/** Actual PG command/outbox/authority tests; native HTTP is fault-controlled here and independently tested against pinned source. */
@Tag("integration") @Testcontainers
// Original protocol/SQL tests use explicit historical fixtures; currentWorker tests use production handlers.
class NativeProviderCredentialIT {
    private static final String PASSWORD=UUID.randomUUID().toString(),KEY=key(3),OLD=key(4),SECRET="  native-secret-中文😀  ";
    private static final JsonMapper MAPPER=JsonMapper.builder().build();
    private static final AiJson JSON=new AiJson(MAPPER);
    @Container static final GenericContainer<?> postgres=new GenericContainer<>("postgres:17-alpine")
        .withEnv("POSTGRES_DB","native_provider_intent").withEnv("POSTGRES_USER","native_provider_intent").withEnv("POSTGRES_PASSWORD",PASSWORD).withExposedPorts(5432)
        .withCreateContainerCmdModifier(c->c.getHostConfig().withPortBindings(new com.github.dockerjava.api.model.PortBinding(com.github.dockerjava.api.model.Ports.Binding.bindIpAndPort("127.0.0.1",0),new com.github.dockerjava.api.model.ExposedPort(5432))))
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise").toAbsolutePath().normalize()),"/opt/enterprise-database")
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise/bootstrap.sh").toAbsolutePath().normalize()),"/docker-entrypoint-initdb.d/000-enterprise-bootstrap.sh")
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n",2));
    private final EnterpriseActor admin=new EnterpriseActor(1,"fixture.admin",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.WEB);
    private final EnterpriseActor recoveryAdmin=new EnterpriseActor(2,"fixture.recovery",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.WEB);
    private final String origin=UUID.randomUUID().toString(),recoveryOrigin=UUID.randomUUID().toString();
    private JdbcTemplate jdbc;private EnterpriseStore store;private EnterpriseSessions sessions;private AiImpactService impacts;
    private AiOperationService operations;private NativeCredentialIntentRepository intents;private NativeProviderCredentialService credentials;
    private NativeCredentialApiAdapter api;private DefaultListableBeanFactory beans;private AiOperationWorker worker;
    private final AtomicInteger sends=new AtomicInteger();private final AtomicBoolean exists=new AtomicBoolean(true),loseReply=new AtomicBoolean();
    private final AtomicReference<char[]> sentBuffer=new AtomicReference<>();
    @BeforeAll static void context(){var beans=new DefaultListableBeanFactory();beans.registerSingleton("jsonMapper",MAPPER);new SpringUtil().postProcessBeanFactory(beans);}
    @BeforeEach void setup(){
        var source=new DriverManagerDataSource("jdbc:postgresql://"+postgres.getHost()+":"+postgres.getMappedPort(5432)+"/native_provider_intent","native_provider_intent",PASSWORD);
        jdbc=new JdbcTemplate(source);jdbc.execute("truncate enterprise_ai_model,enterprise_ai_provider,enterprise_ai_origin_session,enterprise_ai_operation,enterprise_ai_impact_preview,enterprise_ai_control_outbox,enterprise_command,enterprise_command_claim,enterprise_audit,sys_oper_log,sys_user_role,sys_user restart identity cascade");
        jdbc.update("insert into sys_user(user_id,user_name,nick_name,account_status) values (1,'fixture.admin','管理员','ACTIVE'),(2,'fixture.recovery','恢复管理员','ACTIVE')");
        jdbc.update("insert into sys_user_role(user_id,role_id) select id,role_id from (values(1),(2)) x(id),sys_role where role_key='ENTERPRISE_ADMIN'");
        jdbc.update("insert into enterprise_ai_origin_session(ref,token_fingerprint,actor_id,auth_version,expires_at,last_activity) values (?::uuid,repeat('a',64),1,1,now()+interval '8 hours',now()),(?::uuid,repeat('b',64),2,1,now()+interval '8 hours',now())",origin,recoveryOrigin);
        jdbc.update("update enterprise_ai_control_state set version=1,policy_epoch=1,catalog_version=1 where instance_id=1");
        var digest=new CommandDigest(MAPPER,"outer","outer:"+KEY);store=spy(new EnterpriseStore(jdbc,new DataSourceTransactionManager(source),digest));
        var control=new AiControlService(jdbc);store.setOrganizationListeners(List.of(control));
        store.tx(()->{jdbc.update("insert into enterprise_ai_provider(id,name,current_config_version) values (20,'provider',1)");jdbc.update("insert into enterprise_ai_provider_config_revision(provider_id,revision,protocol_profile_id,endpoint) values (20,1,'OPENAI_CHAT_COMPLETIONS_V1','https://api.provider.test/v1')");return null;});
        sessions=spy(new EnterpriseSessions(store));doReturn(admin).when(sessions).requireAiOrigin(1,1,origin);doReturn(recoveryAdmin).when(sessions).requireAiOrigin(2,1,recoveryOrigin);
        var metadata=new NativeProviderCredentialQueryService(store);var policy=new AiCatalogPolicy("api.provider.test","CNY");
        impacts=new AiImpactService(store,JSON,digest,List.of(new ProviderCredentialImpactSource(store,JSON,policy,metadata)));
        api=mock(NativeCredentialApiAdapter.class);beans=new DefaultListableBeanFactory();beans.registerSingleton("nativeApi",api);
        doAnswer(call->{assertFalse(TransactionSynchronizationManager.isActualTransactionActive());sends.incrementAndGet();char[] material=call.getArgument(1);sentBuffer.set(material);assertArrayEquals(SECRET.toCharArray(),material);
            if(loseReply.get())throw new EnterpriseException("NATIVE_RESULT_UNKNOWN",503,"synthetic lost response");return new NativeCredentialApiAdapter.WriteAcknowledgement(call.getArgument(0),Instant.now());}).when(api).createApiKey(any(),any());
        when(api.lookup(any())).thenAnswer(call->{assertFalse(TransactionSynchronizationManager.isActualTransactionActive());return exists.get()?Optional.of(new NativeCredentialApiAdapter.Observation(call.getArgument(0),List.of("api_key"),Instant.now())):Optional.empty();});
        intents=new NativeCredentialIntentRepository(store,JSON);
        operations=new AiOperationService(store,sessions,JSON,List.of(new HistoricalProviderCredentialFixture(intents,beans.getBeanProvider(NativeCredentialApiAdapter.class))));
        worker=new AiOperationWorker(operations);configure("old","old:"+OLD);sends.set(0);exists.set(true);loseReply.set(false);
    }
    @AfterEach void stop(){worker.close();}
    @Test void directAckIsSeparateFromPresenceAndCannotActivateWithoutAdoption(){
        var request=request();char[] input=request.fields().getFirst().value();var receipt=credentials.replace(admin,origin,"20",request);drain();
        assertEquals(1,sends.get());assertTrue(cleared(input));assertTrue(cleared(sentBuffer.get()));var plan=intents.get(receipt.operationId());
        assertNotNull(plan.writeAckAt());assertEquals("PRESENT",plan.observedPresence());var view=operations.get(admin,receipt.operationId());
        assertEquals(receipt.commandId(),view.originCommandId());assertEquals(ExecutionBackend.LITELLM_DB_API,view.executionBackend());assertEquals(State.RECOVERY_REQUIRED,view.state());assertEquals(Phase.VERIFYING_NATIVE,view.phase());
        assertEquals("NATIVE_ADOPTION_UNVERIFIED",view.error().code());assertFalse(view.allowedActions().contains("RETRY"));assertFalse(view.allowedActions().contains("RESUBMIT_SECRET"));
        assertNull(jdbc.queryForObject("select current_credential_version from enterprise_ai_provider where id=20",Long.class));
        String all=jdbc.queryForObject("select (select jsonb_agg(to_jsonb(x)) from enterprise_ai_native_provider_credential x)::text || (select jsonb_agg(to_jsonb(x)) from enterprise_ai_operation x)::text || (select jsonb_agg(to_jsonb(x)) from enterprise_ai_integration_outbox x)::text || (select jsonb_agg(to_jsonb(x)) from enterprise_command x)::text || (select jsonb_agg(to_jsonb(x)) from enterprise_audit x)::text",String.class);
        assertFalse(all.contains(SECRET));assertFalse(all.contains("native-secret"));assertNull(jdbc.queryForObject("select to_regclass('enterprise_ai_provider_secret_version')",String.class));
    }
    @Test void originalReplayReturnsSameReceiptOfflineButChangedSecretConflicts(){
        var request=request();String command=request.commandId(),preview=request.previewId();var receipt=credentials.replace(admin,origin,"20",request);
        beans.destroySingleton("nativeApi");assertEquals(receipt,credentials.replace(admin,origin,"20",request(command,preview,SECRET)));
        var different=request(command,preview,"changed-secret");assertCode("COMMAND_CONFLICT",()->credentials.replace(admin,origin,"20",different));assertTrue(cleared(different.fields().getFirst().value()));assertEquals(1,sends.get());
    }
    @Test void currentWorkerTerminatesUnsentOriginalIntentWithoutSecretWaitOrNativeIo(){
        var accepted=loseBeforeClaim();worker.close();
        operations=new AiOperationService(store,sessions,JSON,List.of(new NativeProviderCredentialHandler(intents,beans.getBeanProvider(NativeCredentialApiAdapter.class))));
        worker=new AiOperationWorker(operations);drain();
        var view=operations.get(admin,accepted.operationId());assertEquals(State.FAILED,view.state());assertEquals("LEGACY_CREDENTIAL_WRITE_RETIRED",view.error().code());
        assertEquals("NOT_STARTED",intents.get(accepted.operationId()).sendState());assertEquals(0,sends.get());
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_integration_outbox where state<>'DONE'",Integer.class));
        verify(api,never()).lookup(any());
    }
    @Test void lossBeforeClaimWaitsWithoutSpinAndSameValueRecoveryUsesNewAdmin(){
        var accepted=loseBeforeClaim();drain();var view=operations.get(admin,accepted.operationId());assertEquals(Phase.WAITING_FOR_SECRET,view.phase());assertEquals(State.RUNNING,view.state());assertFalse(view.allowedActions().contains("RESUBMIT_SECRET"));
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_integration_outbox where state<>'DONE'",Integer.class));
        jdbc.update("update enterprise_ai_origin_session set revoked_at=now() where ref=?::uuid",origin);
        var recovery=resubmit(accepted,view.version(),SECRET);String command=recovery.commandId();char[] value=recovery.fields().getFirst().value();
        var receipt=credentials.resubmit(recoveryAdmin,recoveryOrigin,accepted.operationId(),recovery);assertEquals(accepted.operationId(),receipt.operationId());drain();
        assertTrue(cleared(value));assertEquals(1,sends.get());assertEquals(1,jdbc.queryForObject("select actor_id from enterprise_ai_operation",Integer.class));assertEquals(2,jdbc.queryForObject("select actor_id from enterprise_ai_operation_authorization",Integer.class));
        assertEquals(command,jdbc.queryForObject("select sender_command_id from enterprise_ai_native_provider_credential",String.class));
        var replay=new NativeProviderCredentialContracts.Resubmit(NativeV1Contracts.VERSION,ExecutionBackend.LITELLM_DB_API,command,accepted.commandId(),view.version(),"同值恢复原凭据意图",fields(SECRET));
        assertEquals(receipt,credentials.resubmit(recoveryAdmin,recoveryOrigin,accepted.operationId(),replay));assertEquals(1,sends.get());
    }
    @Test void mismatchedContentAndMissingHistoricalKeyCannotConsumeRecovery(){
        var accepted=loseBeforeClaim();drain();String version=operations.get(admin,accepted.operationId()).version();
        assertCode("COMMAND_CONFLICT",()->credentials.resubmit(recoveryAdmin,recoveryOrigin,accepted.operationId(),resubmit(accepted,version,"different")));
        configure("new","new:"+KEY);assertCode("COMMAND_VERIFICATION_UNAVAILABLE",()->credentials.resubmit(recoveryAdmin,recoveryOrigin,accepted.operationId(),resubmit(accepted,version,SECRET)));
        assertEquals("NOT_STARTED",intents.get(accepted.operationId()).sendState());assertEquals(0,sends.get());assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_command",Integer.class));
        configure("new","new:"+KEY+",old:"+OLD);credentials.resubmit(recoveryAdmin,recoveryOrigin,accepted.operationId(),resubmit(accepted,version,SECRET));assertEquals(1,sends.get());assertEquals("old",intents.get(accepted.operationId()).stamp().keyId());
    }
    @Test void concurrentRecoveryClaimsOneSendAndKeepsOriginalIdentity() throws Exception {
        var accepted=loseBeforeClaim();drain();String version=operations.get(admin,accepted.operationId()).version();var start=new CountDownLatch(1);var pool=Executors.newFixedThreadPool(2);
        try{Callable<Boolean> action=()->{start.await();try{credentials.resubmit(recoveryAdmin,recoveryOrigin,accepted.operationId(),resubmit(accepted,version,SECRET));return true;}catch(EnterpriseException conflict){assertTrue(Set.of("VERSION_CONFLICT","RECOVERY_ACTION_NOT_ALLOWED").contains(conflict.code()));return false;}};
            var a=pool.submit(action);var b=pool.submit(action);start.countDown();assertNotEquals(a.get(15,TimeUnit.SECONDS),b.get(15,TimeUnit.SECONDS));
        }finally{pool.shutdownNow();}assertEquals(1,sends.get());assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_ai_operation_authorization",Integer.class));
    }
    @Test void afterClaimCrashAnd404NeverOfferResubmissionOrPostAgain(){
        var request=request();doThrow(new SimulatedCrash()).when(api).createApiKey(any(),any());
        assertThrows(SimulatedCrash.class,()->credentials.replace(admin,origin,"20",request));String id=intents.byCommand(request.commandId()).orElseThrow().content().operationId();
        exists.set(false);drain();var view=operations.get(admin,id);assertEquals(State.UNKNOWN,view.state());assertEquals("SEND_CLAIMED",intents.get(id).sendState());assertNull(intents.get(id).writeAckAt());
        assertFalse(view.allowedActions().contains("RESUBMIT_SECRET"));assertFalse(view.allowedActions().contains("RETRY"));
        credentials.replace(admin,origin,"20",request(request.commandId(),request.previewId(),SECRET));drain();verify(api,times(1)).createApiKey(any(),any());assertEquals(0,sends.get());
        assertCode("RECOVERY_ACTION_NOT_ALLOWED",()->credentials.resubmit(recoveryAdmin,recoveryOrigin,id,resubmit(new Accepted(request.commandId(),id,Kind.CREDENTIAL_REPLACE,"20",State.ACCEPTED,Instant.now().toString(),2, TargetType.PROVIDER),view.version(),SECRET)));
    }
    @Test void lostOriginalAckCannotBeSynthesizedFromMaskedObject(){
        loseReply.set(true);var request=request();var receipt=credentials.replace(admin,origin,"20",request);drain();var view=operations.get(admin,receipt.operationId());
        assertEquals(State.UNKNOWN,view.state());assertNull(intents.get(receipt.operationId()).writeAckAt());assertEquals("PRESENT",intents.get(receipt.operationId()).observedPresence());
        assertEquals(receipt,credentials.replace(admin,origin,"20",request(request.commandId(),request.previewId(),SECRET)));assertEquals(1,sends.get());
    }
    @Test void failedPgAckPersistenceCannotBeRecreatedByLookup(){
        jdbc.execute("create function native_ack_fault() returns trigger language plpgsql as $$ begin raise exception 'injected ACK persistence loss'; end $$");
        jdbc.execute("create trigger native_ack_fault before update on enterprise_ai_native_provider_credential for each row when(old.write_ack_at is null and new.write_ack_at is not null) execute function native_ack_fault()");
        Accepted receipt;try{receipt=credentials.replace(admin,origin,"20",request());}
        finally{jdbc.execute("drop trigger native_ack_fault on enterprise_ai_native_provider_credential;drop function native_ack_fault()");}
        drain();assertEquals(1,sends.get());assertNull(intents.get(receipt.operationId()).writeAckAt());assertEquals("PRESENT",intents.get(receipt.operationId()).observedPresence());
        assertEquals(State.UNKNOWN,operations.get(admin,receipt.operationId()).state());assertFalse(operations.get(admin,receipt.operationId()).allowedActions().contains("RESUBMIT_SECRET"));
    }
    @Test void cancellationBeforeClaimPreventsPostAndAfterClaimCannotPretendUnsent(){
        var accepted=loseBeforeClaim();drain();operations.cancel(admin,accepted.operationId(),new CancelRequest(UUID.randomUUID().toString(),"取消未发送意图",operations.get(admin,accepted.operationId()).version()));drain();
        assertEquals(State.CANCELLED,operations.get(admin,accepted.operationId()).state());assertEquals("NOT_STARTED",intents.get(accepted.operationId()).sendState());assertEquals(0,sends.get());
        var request=request();var sent=credentials.replace(admin,origin,"20",request);drain();operations.cancel(admin,sent.operationId(),new CancelRequest(UUID.randomUUID().toString(),"撤业务许可并核对",operations.get(admin,sent.operationId()).version()));drain();
        assertEquals(State.UNKNOWN,operations.get(admin,sent.operationId()).state());assertEquals("NATIVE_CLEANUP_REQUIRED",operations.get(admin,sent.operationId()).error().code());assertEquals(1,sends.get());
    }
    @Test void revokedRecoverySessionOrChangedProviderCannotTakeSendClaim(){
        var accepted=loseBeforeClaim();drain();String version=operations.get(admin,accepted.operationId()).version();
        jdbc.update("update enterprise_ai_origin_session set revoked_at=now() where ref=?::uuid",recoveryOrigin);
        assertThrows(EnterpriseException.class,()->credentials.resubmit(recoveryAdmin,recoveryOrigin,accepted.operationId(),resubmit(accepted,version,SECRET)));
        jdbc.update("update enterprise_ai_origin_session set revoked_at=null where ref=?::uuid",recoveryOrigin);jdbc.update("update enterprise_ai_provider set version=version+1 where id=20");
        assertCode("VERSION_CONFLICT",()->credentials.resubmit(recoveryAdmin,recoveryOrigin,accepted.operationId(),resubmit(accepted,version,SECRET)));assertEquals("NOT_STARTED",intents.get(accepted.operationId()).sendState());assertEquals(0,sends.get());
    }
    @Test void revocationAfterAcceptanceClearsMemoryAndReturnsTheCommittedReceiptWithoutSending(){
        var once=new AtomicBoolean(true);doAnswer(call->{Object result=call.callRealMethod();if(result instanceof Accepted && once.compareAndSet(true,false))jdbc.update("update enterprise_ai_origin_session set revoked_at=now() where ref=?::uuid",origin);return result;}).when(store).tx(any());
        var input=request();var receipt=credentials.replace(admin,origin,"20",input);assertTrue(cleared(input.fields().getFirst().value()));drain();
        assertEquals(Phase.WAITING_FOR_SECRET,operations.get(admin,receipt.operationId()).phase());assertEquals("NOT_STARTED",intents.get(receipt.operationId()).sendState());assertEquals(0,sends.get());
    }
    @Test void sameRecoveryCommandInParallelReturnsOneReceiptAndOnePost() throws Exception {
        var accepted=loseBeforeClaim();drain();String version=operations.get(admin,accepted.operationId()).version(),command=UUID.randomUUID().toString();
        var start=new CountDownLatch(1);var pool=Executors.newFixedThreadPool(2);
        try{Callable<Accepted> action=()->{start.await();return credentials.resubmit(recoveryAdmin,recoveryOrigin,accepted.operationId(),new NativeProviderCredentialContracts.Resubmit(NativeV1Contracts.VERSION,ExecutionBackend.LITELLM_DB_API,command,accepted.commandId(),version,"同值恢复原凭据意图",fields(SECRET)));};
            var a=pool.submit(action);var b=pool.submit(action);start.countDown();assertEquals(a.get(15,TimeUnit.SECONDS),b.get(15,TimeUnit.SECONDS));
        }finally{pool.shutdownNow();}
        assertEquals(1,sends.get());assertCode("COMMAND_CONFLICT",()->credentials.resubmit(recoveryAdmin,recoveryOrigin,accepted.operationId(),new NativeProviderCredentialContracts.Resubmit(NativeV1Contracts.VERSION,ExecutionBackend.LITELLM_DB_API,command,accepted.commandId(),version,"同值恢复原凭据意图",fields("different"))));
    }
    @Test void immutableBackendIntentAndClaimAreProtectedByDatabase(){
        var receipt=credentials.replace(admin,origin,"20",request());String id=receipt.operationId();
        rejects(()->jdbc.update("update enterprise_ai_operation set execution_backend='LEGACY_PACKAGE',phase='VERIFYING_SECRET' where id=?::uuid",id));
        rejects(()->jdbc.update("update enterprise_ai_native_provider_credential set content_hmac=repeat('0',64),version=version+1 where operation_id=?::uuid",id));
        rejects(()->jdbc.update("update enterprise_ai_native_provider_credential set send_claim=?::uuid,version=version+1 where operation_id=?::uuid",UUID.randomUUID().toString(),id));
        rejects(()->jdbc.update("delete from enterprise_ai_native_provider_credential where operation_id=?::uuid",id));
    }
    @Test void auditFailureRollsBackNativeIntentAndCommandBeforeSending(){
        var request=request();jdbc.execute("create function native_audit_fault() returns trigger language plpgsql as $$ begin raise exception 'injected'; end $$");
        jdbc.execute("create trigger native_audit_fault before insert on enterprise_audit for each row execute function native_audit_fault()");
        try{assertThrows(org.springframework.dao.DataAccessException.class,()->credentials.replace(admin,origin,"20",request));}
        finally{jdbc.execute("drop trigger native_audit_fault on enterprise_audit;drop function native_audit_fault()");}
        assertEquals(0,sends.get());assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_operation",Integer.class));assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_command",Integer.class));
        credentials.replace(admin,origin,"20",request(request.commandId(),request.previewId(),SECRET));assertEquals(1,sends.get());
    }
    @Test void nativeVersionQueryIsOfflineReadOnlyAndProjectsNoSecretProofs(){
        var receipt=credentials.replace(admin,origin,"20",request());drain();
        beans.destroySingleton("nativeApi");clearInvocations(api);
        var query=new NativeProviderCredentialQueryService(store);String before=pgMetadata();
        var page=query.list(admin,"20",1,20);assertEquals(1L,page.total());assertEquals(1,page.items().size());
        var row=page.items().getFirst();assertEquals(NativeV1Contracts.VERSION,row.contractVersion());assertEquals(ExecutionBackend.LITELLM_DB_API,row.executionBackend());
        assertEquals(receipt.operationId(),row.operationId());assertEquals("1",row.providerConfigVersion());assertEquals(NativeProviderCredentialContracts.VersionState.ADOPTION_UNVERIFIED,row.state());
        assertTrue(row.writeAcknowledged());assertNotNull(row.writeAcknowledgedAt());assertEquals(List.of("apiKey"),row.fieldNames());
        assertEquals("PRESENT",row.nativeObservation().presence());assertEquals("CONFIGURED_ENDPOINT",row.nativeObservation().scope());assertNotNull(row.nativeObservation().observedAt());
        assertEquals("UNVERIFIED",row.adoptionState());assertEquals(1,row.references().businessOperations());assertFalse(row.references().complete());
        assertEquals(0L,row.references().nativeModelMappings());assertNull(row.references().runtimeUses());assertEquals("NATIVE_REFERENCE_CENSUS_UNAVAILABLE",row.references().incompleteReason());
        String text=JSON.write(page);var plan=intents.get(receipt.operationId());
        for(String forbidden:List.of(SECRET,"native-secret",plan.stamp().hash(),plan.stamp().keyId(),plan.sendClaim(),origin,"dw-provider-","credential_values","contentHmac","content_hmac","senderSession","native_name","secretRef","maskedLabel"))assertFalse(text.contains(forbidden),forbidden);
        assertEquals(before,pgMetadata());verifyNoInteractions(api);assertTrue(Instant.parse(page.asOf()).isBefore(Instant.now().plusSeconds(1)));
    }
    @Test void nativeVersionQueryKeepsOriginalConfigurationAfterProviderChanges(){
        credentials.replace(admin,origin,"20",request());drain();clearInvocations(api);
        store.tx(()->{
            store.lockInstance();
            jdbc.update("insert into enterprise_ai_provider_config_revision(provider_id,revision,protocol_profile_id,endpoint) values(20,2,'OPENAI_CHAT_COMPLETIONS_V1','https://api.provider.test/v2')");
            jdbc.update("update enterprise_ai_provider set current_config_version=2,version=version+1 where id=20");return null;
        });
        var query=new NativeProviderCredentialQueryService(store);String before=pgMetadata();
        assertEquals("1",query.list(admin,"20",1,20).items().getFirst().providerConfigVersion());
        assertEquals(2L,jdbc.queryForObject("select current_config_version from enterprise_ai_provider where id=20",Long.class));
        assertEquals(before,pgMetadata());verifyNoInteractions(api);
    }
    @Test void providerSummaryPreservesUncertaintyAndDoesNotPromotePendingIntentToCurrentVersion(){
        loseReply.set(true);credentials.replace(admin,origin,"20",request());drain();clearInvocations(api);
        var query=new NativeProviderCredentialQueryService(store);
        var providers=new ProviderConfigurationService(store,JSON,new AiCatalogPolicy("api.provider.test","CNY"),impacts,query,new AiControlService(jdbc));
        var summary=providers.get(admin,"20").credentialSummary();
        assertFalse(summary.configured());assertNull(summary.credentialVersion());assertTrue(summary.maskedLabel().contains("写入未确认"));
        assertNull(jdbc.queryForObject("select current_credential_version from enterprise_ai_provider where id=20",Long.class));
        assertEquals(1,query.references(20).credentialVersions());verifyNoInteractions(api);
    }
    @Test void retainedCancelledCredentialHistoryBlocksProviderDeletionWithoutCurrentPointer(){
        var accepted=loseBeforeClaim();drain();operations.cancel(admin,accepted.operationId(),new CancelRequest(UUID.randomUUID().toString(),"关闭未发送的历史",operations.get(admin,accepted.operationId()).version()));drain();
        var query=new NativeProviderCredentialQueryService(store);var policy=new AiCatalogPolicy("api.provider.test","CNY");
        var source=new ProviderImpactSource(store,JSON,policy,query);
        var snapshot=store.tx(()->{store.lockInstance();return source.inspect(admin,ProviderConfigurationService.deletePreview("20","1"));});
        assertTrue(snapshot.blockedReasons().contains("REFERENCE_IN_USE"));assertEquals(0,query.references(20).businessOperations());
        var providers=new ProviderConfigurationService(store,JSON,policy,impacts,query,new AiControlService(jdbc));
        assertCode("REFERENCE_IN_USE",()->providers.archive(admin,"20",new AiCatalogContracts.DeleteProvider(UUID.randomUUID().toString(),"归档历史引用Provider","1",UUID.randomUUID().toString())));
        assertEquals("DRAFT",jdbc.queryForObject("select state from enterprise_ai_provider where id=20",String.class));assertEquals(0,sends.get());
    }
    @Test void nativeVersionQueryDistinguishesUnsentCancellationFromCleanupAndUnknownWrites(){
        var query=new NativeProviderCredentialQueryService(store);var unsent=loseBeforeClaim();drain();
        var row=query.list(admin,"20",1,20).items().getFirst();assertEquals(NativeProviderCredentialContracts.VersionState.NOT_SENT,row.state());assertFalse(row.writeAcknowledged());
        assertEquals("UNKNOWN",row.nativeObservation().presence());assertNull(row.nativeObservation().observedAt());
        operations.cancel(admin,unsent.operationId(),new CancelRequest(UUID.randomUUID().toString(),"取消未发送查询夹具",operations.get(admin,unsent.operationId()).version()));drain();
        row=query.list(admin,"20",1,20).items().getFirst();assertEquals(NativeProviderCredentialContracts.VersionState.CANCELLED_NOT_SENT,row.state());assertEquals(0,row.references().businessOperations());
        loseReply.set(true);var sent=credentials.replace(admin,origin,"20",request());drain();row=query.list(admin,"20",1,20).items().getFirst();
        assertEquals(NativeProviderCredentialContracts.VersionState.WRITE_UNCONFIRMED,row.state());assertFalse(row.writeAcknowledged());assertEquals("PRESENT",row.nativeObservation().presence());
        operations.cancel(admin,sent.operationId(),new CancelRequest(UUID.randomUUID().toString(),"取消待核对查询夹具",operations.get(admin,sent.operationId()).version()));drain();
        row=query.list(admin,"20",1,20).items().getFirst();assertEquals(NativeProviderCredentialContracts.VersionState.CLEANUP_REQUIRED,row.state());assertTrue(row.cancelRequested());assertFalse(row.references().complete());
    }
    @Test void nativeVersionQueryKeepsMissingObjectSeparateFromSuccessfulWriteAck(){
        exists.set(false);credentials.replace(admin,origin,"20",request());drain();clearInvocations(api);
        var row=new NativeProviderCredentialQueryService(store).list(admin,"20",1,20).items().getFirst();
        assertTrue(row.writeAcknowledged());assertEquals("ABSENT",row.nativeObservation().presence());assertEquals(NativeProviderCredentialContracts.VersionState.VERIFICATION_PENDING,row.state());
        assertEquals("UNVERIFIED",row.adoptionState());verifyNoInteractions(api);
    }
    @Test void nativeVersionQueryPaginatesRetainedIntentsAndDoesNotMixProviders(){
        for(int i=0;i<21;i++){var accepted=loseBeforeClaim();drain();operations.cancel(admin,accepted.operationId(),new CancelRequest(UUID.randomUUID().toString(),"取消分页夹具",operations.get(admin,accepted.operationId()).version()));drain();}
        var query=new NativeProviderCredentialQueryService(store);var first=query.list(admin,"20",1,20);var second=query.list(admin,"20",2,20);
        assertEquals(21L,first.total());assertEquals(20,first.items().size());assertEquals(1,second.items().size());
        var versions=new ArrayList<Long>();first.items().forEach(v->versions.add(Long.parseLong(v.credentialVersion())));versions.add(Long.parseLong(second.items().getFirst().credentialVersion()));
        assertEquals(21,new HashSet<>(versions).size());var sorted=new ArrayList<>(versions);sorted.sort(Comparator.reverseOrder());assertEquals(sorted,versions);
        assertTrue(query.list(admin,"20",3,20).items().isEmpty());assertEquals(0,sends.get());
        store.tx(()->{jdbc.update("insert into enterprise_ai_provider(id,name,current_config_version) values (21,'other-provider',1)");jdbc.update("insert into enterprise_ai_provider_config_revision(provider_id,revision,protocol_profile_id,endpoint) values (21,1,'OPENAI_CHAT_COMPLETIONS_V1','https://api.provider.test/v1')");return null;});
        assertEquals(0L,query.list(admin,"21",1,20).total());assertCode("NOT_FOUND",()->query.list(admin,"999999",1,20));
    }
    @Test void nativeVersionQueryRechecksCurrentAuthorityAndRejectsInvalidPaging(){
        var query=new NativeProviderCredentialQueryService(store);
        assertCode("VALIDATION_ERROR",()->query.list(admin,"20",0,20));assertCode("VALIDATION_ERROR",()->query.list(admin,"20",1,1));
        assertCode("VALIDATION_ERROR",()->query.list(admin,"20",Integer.MAX_VALUE,100));assertCode("VALIDATION_ERROR",()->query.list(admin,"020",1,20));
        jdbc.update("update sys_user set auth_version=auth_version+1 where user_id=1");assertCode("AUTH_REVOKED",()->query.list(admin,"20",1,20));
        var employee=new EnterpriseActor(2,"fixture.recovery",EnterpriseActor.EMPLOYEE,EnterpriseActor.NORMAL,1,EnterpriseActor.WEB);
        assertCode("FORBIDDEN",()->query.list(employee,"999999",1,20));
    }
    @Test void nativeModelBindingUsesItsOriginalNativeAssociationAndReportsOnlyRegisteredReferences(){
        var receipt=credentials.replace(admin,origin,"20",request());var ref=intents.get(receipt.operationId()).reference();
        assertThrows(IllegalStateException.class,()->new NativeModelCredentialReferences(store).bind(901,1,1,ref));
        nativeCandidate(ref,1,1,true);
        store.tx(()->{new NativeModelCredentialReferences(store).bind(901,1,1,ref);return null;});
        assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_ai_native_model_credential",Integer.class));
        assertNull(jdbc.queryForObject("select to_regclass('enterprise_ai_provider_secret_version')",String.class));
        assertEquals(0,jdbc.queryForObject("select count(*) from information_schema.columns where table_schema='public' and table_name='enterprise_ai_model_revision' and column_name='credential_version'",Integer.class));
        var row=new NativeProviderCredentialQueryService(store).list(admin,"20",1,20).items().getFirst();
        assertEquals(1L,row.references().nativeModelMappings());assertFalse(row.references().complete());assertNull(row.references().runtimeUses());
        assertEquals("UNVERIFIED",row.adoptionState());assertNull(jdbc.queryForObject("select current_credential_version from enterprise_ai_provider where id=20",Long.class));
        String publicJson=JSON.write(row);assertFalse(publicJson.contains(ref.name()));assertFalse(publicJson.contains(SECRET));
    }
    @Test void maskedPresenceWithoutOriginalAckAndUnsentMemoryLossCannotAcquireModelOwnership(){
        loseReply.set(true);var receipt=credentials.replace(admin,origin,"20",request());drain();
        assertEquals("PRESENT",intents.get(receipt.operationId()).observedPresence());assertNull(intents.get(receipt.operationId()).writeAckAt());
        rejects(()->nativeCandidate(intents.get(receipt.operationId()).reference(),1,1,true));
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_native_model_revision",Integer.class));
        assertEquals(1,sends.get());
    }
    @Test void neverSentCredentialCannotAcquireModelOwnershipOrBeMistakenForLegacySecret(){
        var receipt=loseBeforeClaim();drain();var plan=intents.get(receipt.operationId());
        assertEquals("NOT_STARTED",plan.sendState());rejects(()->nativeCandidate(plan.reference(),1,1,true));
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_model",Integer.class));assertEquals(0,sends.get());
        operations.cancel(admin,receipt.operationId(),new CancelRequest(UUID.randomUUID().toString(),"关闭未发送原意图",operations.get(admin,receipt.operationId()).version()));
        rejects(()->store.tx(()->{store.lockInstance();
            jdbc.update("update enterprise_ai_operation set cancel_requested=false,state='RUNNING',phase='WAITING_FOR_SECRET',version=version+1 where id=?::uuid",receipt.operationId());
            long version=jdbc.queryForObject("select version from enterprise_ai_operation where id=?::uuid",Long.class,receipt.operationId());
            intents.claim(admin,origin,receipt.commandId(),intents.get(receipt.operationId()),version,false);return null;
        }));
        assertEquals("NOT_STARTED",intents.get(receipt.operationId()).sendState());
        assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_ai_native_credential_reference_fence",Integer.class));assertEquals(0,sends.get());
    }
    @Test void nativeBindingRejectsWrongOriginProviderConfigurationAndImplicitLegacyVersion(){
        var receipt=credentials.replace(admin,origin,"20",request());var ref=intents.get(receipt.operationId()).reference();
        var wrong=new NativeCredentialApiAdapter.Reference(ref.providerId(),ref.credentialVersion(),UUID.randomUUID().toString(),ref.operationId());
        assertCode("NATIVE_REFERENCE_CONFLICT",()->nativeCandidate(wrong,1,1,true));
        jdbc.update("insert into enterprise_ai_provider_config_revision(provider_id,revision,protocol_profile_id,endpoint) values(20,2,'OPENAI_CHAT_COMPLETIONS_V1','https://api.provider.test/v2')");
        rejects(()->nativeCandidate(ref,1,2,true));nativeCandidate(ref,1,1,true);
        rejects(()->jdbc.update("update enterprise_ai_native_model_credential set credential_version=credential_version+1"));
        rejects(()->jdbc.update("delete from enterprise_ai_native_model_credential"));
        assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_ai_native_model_credential",Integer.class));
    }
    @Test void nativeDeploymentWithoutExplicitCredentialAssociationRollsBackAtCommit(){
        var receipt=credentials.replace(admin,origin,"20",request());var ref=intents.get(receipt.operationId()).reference();
        var failure=assertThrows(org.springframework.transaction.TransactionSystemException.class,()->nativeCandidate(ref,1,1,false));
        assertTrue(failure.getMostSpecificCause().getMessage().contains("native model requires an explicit native credential association"));assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_native_model_revision",Integer.class));
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_model",Integer.class));
    }
    @Test void cancellationClosesFutureReferencesButRetainsExistingBindingsAndDoesNotDelete(){
        var receipt=credentials.replace(admin,origin,"20",request());var ref=intents.get(receipt.operationId()).reference();nativeCandidate(ref,1,1,true);
        operations.cancel(admin,receipt.operationId(),new CancelRequest(UUID.randomUUID().toString(),"停止新引用并保留清理事实",operations.get(admin,receipt.operationId()).version()));
        assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_ai_native_credential_reference_fence",Integer.class));
        rejects(()->nativeCandidate(ref,2,1,true));
        rejects(()->jdbc.update("delete from enterprise_ai_native_credential_reference_fence"));
        rejects(()->jdbc.update("update enterprise_ai_native_credential_reference_fence set reason='CANCELLED_ORIGIN'"));
        assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_ai_native_model_credential",Integer.class));
        // Even accidental reopening of an operation flag cannot reopen the retained admission fence.
        jdbc.update("update enterprise_ai_operation set cancel_requested=false where id=?::uuid",receipt.operationId());
        rejects(()->nativeCandidate(ref,2,1,true));assertEquals(1,sends.get());verify(api,never()).delete(any());
    }
    @Test void lateOriginalWriteAckAfterCancellationRemainsFactButCannotAuthorizeNewReferences(){
        loseReply.set(true);var receipt=credentials.replace(admin,origin,"20",request());var plan=intents.get(receipt.operationId());assertNull(plan.writeAckAt());
        operations.cancel(admin,receipt.operationId(),new CancelRequest(UUID.randomUUID().toString(),"原结果未明先关闭引用",operations.get(admin,receipt.operationId()).version()));
        intents.acknowledge(new NativeCredentialIntentRepository.Claim(receipt.operationId(),plan.sendClaim(),plan.reference()),
            new NativeCredentialApiAdapter.WriteAcknowledgement(plan.reference(),Instant.now()));
        assertNotNull(intents.get(receipt.operationId()).writeAckAt());rejects(()->nativeCandidate(plan.reference(),1,1,true));drain();
        assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_ai_native_credential_reference_fence",Integer.class));assertEquals(1,sends.get());verify(api,never()).delete(any());
    }
    @Test void nativeModelOwnershipIsAnUnknownRetirementDependencyUntilItsRealAbsenceIsProven(){
        var receipt=credentials.replace(admin,origin,"20",request());nativeCandidate(intents.get(receipt.operationId()).reference(),1,1,true);
        var dependencies=new ModelRetirementDependencies(store,JSON);var census=dependencies.census(901,1,null);
        assertTrue(census.dependencies().stream().anyMatch(d->d.type().equals("NATIVE_MODEL") && d.reason().equals("NATIVE_MODEL_RETIREMENT_UNVERIFIED") && d.unknown()));
        assertCode("REVISION_REFERENCED",()->dependencies.requireReady(census));
        rejects(()->jdbc.update("update enterprise_ai_model_revision set retired_at=clock_timestamp() where model_id=901 and revision=1"));
        rejects(()->jdbc.update("delete from enterprise_ai_native_model_revision"));
    }
    @Test void concurrentCancellationAndNewModelReferenceHaveOneSerializedAdmissionBoundary() throws Exception {
        var receipt=credentials.replace(admin,origin,"20",request());var ref=intents.get(receipt.operationId()).reference();String version=operations.get(admin,receipt.operationId()).version();
        var start=new CountDownLatch(1);var pool=Executors.newFixedThreadPool(2);boolean bound;
        try{
            var candidate=pool.submit(()->{start.await();try{nativeCandidate(ref,1,1,true);return true;}catch(org.springframework.dao.DataAccessException closed){return false;}});
            var cancel=pool.submit(()->{start.await();return operations.cancel(admin,receipt.operationId(),new CancelRequest(UUID.randomUUID().toString(),"并发取消原凭据",version));});
            start.countDown();bound=candidate.get(15,TimeUnit.SECONDS);cancel.get(15,TimeUnit.SECONDS);
        }finally{pool.shutdownNow();}
        assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_ai_native_credential_reference_fence",Integer.class));
        assertEquals(bound?1:0,jdbc.queryForObject("select count(*) from enterprise_ai_native_model_credential",Integer.class));
        rejects(()->nativeCandidate(ref,2,1,true));assertEquals(1,sends.get());
    }
    private void nativeCandidate(NativeCredentialApiAdapter.Reference ref,long price,long config,boolean bind){
        store.tx(()->{store.lockInstance();
            jdbc.update("insert into enterprise_ai_model(id,alias,display_name) values(901,'native-model','原生引用测试') on conflict(id) do nothing");
            jdbc.update("""
                insert into enterprise_ai_model_revision(model_id,revision,provider_id,provider_config_version,config_digest,snapshot)
                values(901,1,20,?,repeat('a',64),'{}'::jsonb) on conflict(model_id,revision) do nothing
                """,config);
            jdbc.update("""
                insert into enterprise_ai_price_revision(id,model_id,revision,model_revision,currency,effective_at,snapshot,cost_source)
                values(?,901,?,1,'CNY',clock_timestamp(),'{}'::jsonb,'LITELLM_NATIVE')
                """,9000+price,price);
            jdbc.update("""
                insert into enterprise_ai_native_model_revision(model_id,model_revision,price_revision,deployment_id,route,cost_catalog_id,cost_catalog_version,
                    cost_catalog_digest,effective_cost_digest,effective_cost_snapshot,currency)
                values(901,1,?,?::uuid,?,'fixture-catalog','1',repeat('c',64),repeat('d',64),'{"input_cost_per_token":0.000001}'::jsonb,'CNY')
                """,price,UUID.randomUUID().toString(),"dw-model-901-r1-p"+price);
            if(bind)new NativeModelCredentialReferences(store).bind(901,1,price,ref);return null;
        });
    }
    private String pgMetadata(){return jdbc.queryForObject("select jsonb_build_object('intent',(select jsonb_agg(to_jsonb(x) order by operation_id) from enterprise_ai_native_provider_credential x),'operation',(select jsonb_agg(to_jsonb(x) order by id) from enterprise_ai_operation x),'outbox',(select jsonb_agg(to_jsonb(x) order by id) from enterprise_ai_integration_outbox x),'command',(select jsonb_agg(to_jsonb(x) order by command_id) from enterprise_command x),'audit',(select jsonb_agg(to_jsonb(x) order by id) from enterprise_audit x))::text",String.class);}
    private Accepted loseBeforeClaim(){
        var input=request();var once=new AtomicBoolean(true);
        doAnswer(call->{Object result=call.callRealMethod();if(result instanceof Accepted && once.compareAndSet(true,false))throw new SimulatedCrash();return result;}).when(store).tx(any());
        assertThrows(SimulatedCrash.class,()->credentials.replace(admin,origin,"20",input));assertTrue(cleared(input.fields().getFirst().value()));
        var result=store.commandResult(admin,input.commandId()).get("result");return JSON.read(JSON.write(result),Accepted.class);
    }
    private void configure(String current,String keys){credentials=new NativeProviderCredentialService(store,JSON,sessions,impacts,operations,new NativeSecretContentHmac(current,keys),intents,beans.getBeanProvider(NativeCredentialApiAdapter.class),new org.dromara.web.enterprise.credential.NativeProviderIo(store));}
    private NativeProviderCredentialContracts.Replace request(){String preview=impacts.preview(admin,NativeProviderCredentialService.preview("20","1",null)).previewId();return request(UUID.randomUUID().toString(),preview,SECRET);}
    private NativeProviderCredentialContracts.Replace request(String command,String preview,String value){return new NativeProviderCredentialContracts.Replace(NativeV1Contracts.VERSION,ExecutionBackend.LITELLM_DB_API,command,"替换原生凭据","1",null,preview,fields(value));}
    private NativeProviderCredentialContracts.Resubmit resubmit(Accepted original,String version,String value){return new NativeProviderCredentialContracts.Resubmit(NativeV1Contracts.VERSION,ExecutionBackend.LITELLM_DB_API,UUID.randomUUID().toString(),original.commandId(),version,"同值恢复原凭据意图",fields(value));}
    private static List<NativeProviderCredentialContracts.Field> fields(String value){return List.of(new NativeProviderCredentialContracts.Field("apiKey",FieldAction.REPLACE,value.toCharArray()));}
    private void drain(){for(int i=0;i<12;i++){var work=operations.claim(UUID.randomUUID());if(work.isPresent())worker.process(work.get());}}
    private static boolean cleared(char[] value){for(char c:value)if(c!='\0')return false;return true;}
    private static String key(int seed){byte[] bytes=new byte[32];Arrays.fill(bytes,(byte)seed);return Base64.getEncoder().encodeToString(bytes);}
    private static void assertCode(String code,Runnable action){assertEquals(code,assertThrows(EnterpriseException.class,action::run).code());}
    private static void rejects(Runnable action){assertThrows(org.springframework.dao.DataAccessException.class,action::run);}
    private static final class SimulatedCrash extends Error { }
}
