package org.dromara.web.enterprise.credential;

import cn.hutool.extra.spring.SpringUtil;
import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.command.CommandDigest;
import org.dromara.web.enterprise.integration.*;
import org.dromara.web.enterprise.model.*;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.support.DefaultListableBeanFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.utility.MountableFile;
import tools.jackson.databind.json.JsonMapper;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicBoolean;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.dromara.web.enterprise.credential.SecretVersionStore.*;
import static org.dromara.web.enterprise.credential.CredentialMetadataRepository.VersionState;
import static org.dromara.web.enterprise.credential.ProviderCredentialContracts.*;
import static org.dromara.web.enterprise.integration.AiContracts.*;
import static org.dromara.web.enterprise.integration.AiContracts.State;

/** Real domain, PostgreSQL and encrypted volume. Only live session transport is stubbed; PG origin authorization stays real. */
@Tag("integration")
@Testcontainers
class ProviderCredentialIT {
    private static final String PASSWORD=UUID.randomUUID().toString(),AES=key(1),FP=key(2),OUTER=key(3),AES2=key(4),FP2=key(5),OUTER2=key(6);
    private static final String SECRET=" exact-provider-secret-中文😀 ";
    private static final JsonMapper JSON=JsonMapper.builder().build();
    @TempDir Path temporary;
    private JdbcTemplate jdbc;private DriverManagerDataSource source;private EnterpriseStore store;private AiJson json;
    private CredentialMetadataRepository metadata;private EncryptedVolumeSecretStore vault;private ProviderCredentialService credentials;
    private ProviderConfigurationService providers;private AiImpactService impacts;private AiOperationService operations;
    private EnterpriseSessions sessions;private AiOperationWorker worker;
    private final EnterpriseActor actor=new EnterpriseActor(1,"fixture.admin",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.WEB);
    private final String origin=UUID.randomUUID().toString();
    @Container static final GenericContainer<?> postgres=new GenericContainer<>("postgres:17-alpine")
        .withEnv("POSTGRES_DB","credential_test").withEnv("POSTGRES_USER","credential_test").withEnv("POSTGRES_PASSWORD",PASSWORD).withExposedPorts(5432)
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise").toAbsolutePath().normalize()),"/opt/enterprise-database")
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise/bootstrap.sh").toAbsolutePath().normalize()),"/docker-entrypoint-initdb.d/000-enterprise-bootstrap.sh")
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n",2));
    @BeforeAll static void context(){var beans=new DefaultListableBeanFactory();beans.registerSingleton("jsonMapper",JSON);new SpringUtil().postProcessBeanFactory(beans);}
    @BeforeEach void setup() throws Exception {
        source=new DriverManagerDataSource("jdbc:postgresql://"+postgres.getHost()+":"+postgres.getMappedPort(5432)+"/credential_test","credential_test",PASSWORD);
        jdbc=new JdbcTemplate(source);json=new AiJson(JSON);
        jdbc.execute("truncate enterprise_ai_secret_volume,enterprise_ai_provider,enterprise_ai_origin_session,enterprise_ai_operation,enterprise_ai_impact_preview,enterprise_ai_control_outbox,enterprise_command,enterprise_command_claim,enterprise_audit,sys_oper_log,sys_user_role,sys_user restart identity cascade");
        jdbc.update("insert into sys_user(user_id,user_name,nick_name,account_status) values (1,'fixture.admin','管理员','ACTIVE')");
        jdbc.update("insert into sys_user_role(user_id,role_id) select 1,role_id from sys_role where role_key='ENTERPRISE_ADMIN'");
        jdbc.update("insert into enterprise_ai_origin_session(ref,token_fingerprint,actor_id,auth_version,expires_at,last_activity) values (?::uuid,repeat('a',64),1,1,now()+interval '8 hours',now())",origin);
        jdbc.update("update enterprise_ai_control_state set version=1,policy_epoch=1,catalog_version=1 where instance_id=1");
        configure("outer","outer:"+OUTER,"aes","aes:"+AES,"inner","inner:"+FP);
        store.tx(()-> {jdbc.update("insert into enterprise_ai_provider(id,name,current_config_version) values (20,'provider',1)");
            jdbc.update("insert into enterprise_ai_provider_config_revision(provider_id,revision,protocol_profile_id,endpoint) values (20,1,'OPENAI_CHAT_COMPLETIONS_V1','https://api.provider.test/v1')");return null;});
    }
    @AfterEach void stop(){if(worker!=null)worker.close();}
    private void configure(String outerId,String outerRing,String aesId,String aesRing,String innerId,String innerRing) throws Exception {
        if(worker!=null)worker.close();
        var digest=new CommandDigest(JSON,outerId,outerRing);store=new EnterpriseStore(jdbc,new DataSourceTransactionManager(source),digest);
        var control=new AiControlService(jdbc);store.setOrganizationListeners(List.of(control));
        metadata=new CredentialMetadataRepository(jdbc,json);
        vault=spy(new EncryptedVolumeSecretStore(JSON,temporary.toRealPath().resolve("volume").toString(),aesId,aesRing,innerId,innerRing,outerRing,new SecretVolumeAuthority(store,json)));
        doAnswer(invocation->{assertFalse(TransactionSynchronizationManager.isActualTransactionActive());return invocation.callRealMethod();}).when(vault).prepare(any());
        doAnswer(invocation->{assertFalse(TransactionSynchronizationManager.isActualTransactionActive());return invocation.callRealMethod();}).when(vault).stageClaimed(any(),any());
        doAnswer(invocation->{assertFalse(TransactionSynchronizationManager.isActualTransactionActive());return invocation.callRealMethod();}).when(vault).confirm(anyString(),anyLong(),anyLong());
        doAnswer(invocation->{assertFalse(TransactionSynchronizationManager.isActualTransactionActive());return invocation.callRealMethod();}).when(vault).destroy(any());
        var policy=new AiCatalogPolicy("api.provider.test","USD");
        impacts=new AiImpactService(store,json,digest,List.of(new ProviderCredentialImpactSource(store,json,policy,metadata)));
        providers=new ProviderConfigurationService(store,json,policy,impacts,List.of(metadata),control);
        sessions=spy(new EnterpriseSessions(store));doReturn(actor).when(sessions).requireAiOrigin(1,1,origin);
        doReturn(origin).when(sessions).aiOriginReference();
        operations=new AiOperationService(store,sessions,json,List.of(new ProviderCredentialHandler(store,metadata,vault,control)));
        credentials=new ProviderCredentialService(store,json,policy,providers,metadata,vault,impacts,operations);
        worker=new AiOperationWorker(operations);
    }
    @Test void replacementCommitsOnlyAfterConfirmationAndAcceptedReplayDoesNotNeedTheVolume() throws Exception {
        Replace input=replace();Accepted accepted=credentials.replace(actor,origin,"20",input).accepted();
        assertNull(current());assertEquals(1,count("enterprise_ai_operation"));assertEquals(1,count("enterprise_ai_provider_secret_version"));
        process();assertEquals(State.SUCCEEDED,operations.get(actor,accepted.operationId()).state());assertTrue(providers.get(actor,"20").credentialSummary().configured());
        assertEquals(operations.get(actor,accepted.operationId()).desiredRevision(),String.valueOf(current()));
        Files.move(temporary.toRealPath().resolve("volume"),temporary.toRealPath().resolve("offline-volume"));
        jdbc.update("update enterprise_ai_impact_preview set expires_at=created_at+interval '1 millisecond',created_at=created_at-interval '1 hour'");
        assertEquals(accepted,credentials.replace(actor,origin,"20",input).accepted());assertFalse(Files.exists(temporary.toRealPath().resolve("volume")));
        assertSafe();
    }
    @Test void concurrentRetransmissionReturnsOneVersionClaimAndOperation() throws Exception {
        Replace input=replace();
        try(var executor=Executors.newFixedThreadPool(6)) {
            var calls=java.util.stream.IntStream.range(0,6).mapToObj(i->executor.submit(()->credentials.replace(actor,origin,"20",input).accepted())).toList();
            var winner=calls.getFirst().get(20,TimeUnit.SECONDS);for(var call:calls)assertEquals(winner,call.get(20,TimeUnit.SECONDS));
        }
        assertEquals(1,count("enterprise_ai_provider_secret_version"));assertEquals(1,count("enterprise_ai_secret_staging_claim"));
        assertEquals(1,count("enterprise_ai_operation"));assertEquals(1,count("enterprise_command"));assertEquals(1,vault.inventory(null,100).records().size());assertSafe();
    }
    @ParameterizedTest @ValueSource(strings={"OUTER","INNER","BOTH"})
    void onlyClaimAndAcceptedHistoryRetainBothOriginalStampsAcrossIndependentAndSimultaneousRotation(String rotation) throws Exception {
        Replace input=replace();doThrow(new EnterpriseException("SECRET_STORE_UNAVAILABLE",503,"故障注入")).when(vault).stageClaimed(any(),any());
        assertCode("SECRET_STORE_UNAVAILABLE",()->credentials.replace(actor,origin,"20",input));assertNull(current());assertEquals(0,count("enterprise_ai_operation"));
        assertEquals(1,count("enterprise_command_claim"));assertEquals(0,vault.inventory(null,100).records().size());
        String ref=jdbc.queryForObject("select secret_ref from enterprise_ai_secret_staging_claim",String.class);
        configure(rotation.equals("INNER")?"outer":"outer2","outer2:"+OUTER2+",outer:"+OUTER,
            "aes2","aes2:"+AES2+",aes:"+AES,rotation.equals("OUTER")?"inner":"inner2","inner2:"+FP2+",inner:"+FP);
        Accepted accepted=credentials.replace(actor,origin,"20",input).accepted();process();
        assertEquals(ref,jdbc.queryForObject("select secret_ref from enterprise_ai_secret_staging_claim",String.class));
        assertEquals("inner",jdbc.queryForObject("select fingerprint_key_id from enterprise_ai_secret_staging_claim",String.class));
        assertEquals("outer",jdbc.queryForObject("select command_hash_key_id from enterprise_command",String.class));
        configure("outer","outer:"+OUTER+",outer2:"+OUTER2,"aes","aes:"+AES+",aes2:"+AES2,"inner","inner:"+FP+",inner2:"+FP2);
        assertEquals(accepted,credentials.replace(actor,origin,"20",input).accepted());assertEquals(1,count("enterprise_ai_operation"));assertSafe();
    }
    @ParameterizedTest @ValueSource(strings={"2026-10-11T12:00:00.123456499Z","2026-10-11T12:00:00.123456500Z","2026-10-11T12:00:00.999999789Z"})
    void stagedRollbackRetainsNanosecondMaterialAndRoundedPgClaimAcrossRestartAndRotation(String createdAt) throws Exception {
        Replace input=replace();
        doAnswer(invocation->{
            assertFalse(TransactionSynchronizationManager.isActualTransactionActive());
            Metadata prepared=(Metadata)invocation.callRealMethod();
            return new Metadata(prepared.instanceId(),prepared.actorId(),prepared.commandId(),prepared.providerId(),prepared.baseCredentialVersion(),
                prepared.credentialVersion(),prepared.secretRef(),prepared.fingerprint(),prepared.fieldNames(),prepared.state(),createdAt,null,null);
        }).when(vault).prepare(any());
        jdbc.execute("create function credential_time_fault() returns trigger language plpgsql as $$ begin raise exception 'injected acceptance rollback';end; $$");
        jdbc.execute("create trigger credential_time_fault before insert on enterprise_ai_operation for each row execute function credential_time_fault()");
        try { assertThrows(org.springframework.dao.DataAccessException.class,()->credentials.replace(actor,origin,"20",input)); }
        finally { jdbc.execute("drop trigger credential_time_fault on enterprise_ai_operation;drop function credential_time_fault()"); }
        assertNull(current());assertEquals(0,count("enterprise_ai_operation"));assertEquals(1,count("enterprise_command_claim"));
        Metadata original=vault.inventory(null,100).records().getFirst();assertEquals(createdAt,original.createdAt());
        Metadata persisted=store.tx(()-> {store.lockInstance();return metadata.stagingClaim(input.commandId()).orElseThrow().metadata();});
        assertEquals(java.time.Instant.parse(createdAt).plusNanos(500).truncatedTo(java.time.temporal.ChronoUnit.MICROS),java.time.Instant.parse(persisted.createdAt()));
        Path file=temporary.toRealPath().resolve("volume").resolve(original.secretRef()+".secret");byte[] sealed=Files.readAllBytes(file);
        configure("outer2","outer2:"+OUTER2+",outer:"+OUTER,"aes2","aes2:"+AES2+",aes:"+AES,"inner2","inner2:"+FP2+",inner:"+FP);
        Accepted accepted;
        try(var executor=Executors.newFixedThreadPool(3)) {
            var calls=java.util.stream.IntStream.range(0,3).mapToObj(i->executor.submit(()->credentials.replace(actor,origin,"20",input).accepted())).toList();
            accepted=calls.getFirst().get(20,TimeUnit.SECONDS);for(var call:calls)assertEquals(accepted,call.get(20,TimeUnit.SECONDS));
        }
        assertEquals(persisted,store.tx(()-> {store.lockInstance();return metadata.stagingClaim(input.commandId()).orElseThrow().metadata();}));
        assertEquals(original,vault.inventory(null,100).records().getFirst());assertArrayEquals(sealed,Files.readAllBytes(file));
        assertEquals(1,count("enterprise_ai_provider_secret_version"));assertEquals(1,count("enterprise_ai_operation"));assertEquals(1,count("enterprise_command"));
        process();assertEquals(State.SUCCEEDED,operations.get(actor,accepted.operationId()).state());assertEquals(original.credentialVersion(),current());
        assertEquals(accepted,credentials.replace(actor,origin,"20",input).accepted());assertSafe();
    }
    @Test void externalOnlyOrphanIsAdoptedAtItsOriginalVersionAfterRotation() throws Exception {
        Replace input=replace();var staged=vault.stage(new Request(1,1,input.commandId(),20,null,55,Mutation.REPLACE,input.fields()));
        assertEquals(0,count("enterprise_command_claim"));assertEquals(0,count("enterprise_ai_secret_staging_claim"));
        configure("outer2","outer2:"+OUTER2+",outer:"+OUTER,"aes2","aes2:"+AES2+",aes:"+AES,"inner2","inner2:"+FP2+",inner:"+FP);
        var accepted=credentials.replace(actor,origin,"20",input).accepted();process();
        assertEquals(55L,current());assertEquals(staged.secretRef(),jdbc.queryForObject("select secret_ref from enterprise_ai_secret_staging_claim",String.class));
        assertEquals("inner",jdbc.queryForObject("select fingerprint_key_id from enterprise_ai_secret_staging_claim",String.class));
        assertEquals("outer2",jdbc.queryForObject("select command_hash_key_id from enterprise_command",String.class));
        assertEquals(accepted,credentials.replace(actor,origin,"20",input).accepted());assertEquals(1,vault.inventory(null,100).records().size());assertSafe();
    }
    @Test void missingEitherHistoricalKeyPreventsNewStagingAndReceiptReadsRemainAuthorized() throws Exception {
        Replace input=replace();Accepted accepted=credentials.replace(actor,origin,"20",input).accepted();
        configure("outer2","outer2:"+OUTER2,"aes","aes:"+AES,"inner","inner:"+FP);
        assertCode("COMMAND_VERIFICATION_UNAVAILABLE",()->credentials.replace(actor,origin,"20",input));verify(vault,never()).stageClaimed(any(),any());
        assertNotNull(store.commandResult(actor,input.commandId()));
        configure("outer","outer:"+OUTER,"aes","aes:"+AES,"inner2","inner2:"+FP2);
        assertCode("COMMAND_VERIFICATION_UNAVAILABLE",()->credentials.replace(actor,origin,"20",input));verify(vault,never()).stageClaimed(any(),any());
        configure("outer","outer:"+OUTER,"aes","aes:"+AES,"inner","inner:"+FP);
        assertEquals(accepted,credentials.replace(actor,origin,"20",input).accepted());assertEquals(1,count("enterprise_ai_operation"));
    }
    @Test void changedSecretOrOrdinaryContentConflictsWithoutAdditionalStaging() {
        Replace input=replace();credentials.replace(actor,origin,"20",input);
        assertCode("COMMAND_CONFLICT",()->credentials.replace(actor,origin,"20",new Replace(input.commandId(),input.reason(),input.expectedVersion(),null,List.of(new Field("apiKey",Action.REPLACE,"different")),input.previewId())));
        assertCode("COMMAND_CONFLICT",()->credentials.replace(actor,origin,"20",new Replace(input.commandId(),"different reason",input.expectedVersion(),null,input.fields(),input.previewId())));
        assertEquals(1,vault.inventory(null,100).records().size());assertEquals(1,count("enterprise_ai_operation"));assertSafe();
    }
    @Test void aDistinctCommandWhileOneIsPendingFailsBeforeCreatingAnotherSnapshot() {
        Replace first=replace(),second=replace();var accepted=credentials.replace(actor,origin,"20",first).accepted();
        EnterpriseException failure=assertThrows(EnterpriseException.class,()->credentials.replace(actor,origin,"20",second));
        assertEquals("OPERATION_IN_PROGRESS",failure.code());assertEquals(409,failure.status());
        assertEquals(1,count("enterprise_ai_operation"));assertEquals(1,count("enterprise_ai_secret_staging_claim"));
        assertEquals(1,vault.inventory(null,100).records().size());assertEquals(accepted,credentials.replace(actor,origin,"20",first).accepted());
        var noChange=new Replace(UUID.randomUUID().toString(),second.reason(),second.expectedVersion(),null,List.of(new Field("apiKey",Action.KEEP,null)),second.previewId());
        assertFalse(credentials.replace(actor,origin,"20",noChange).unchanged().changed());assertEquals(1,count("enterprise_ai_operation"));
    }
    @Test void emptyApiKeyIsKeepAndDoesNotCreateAVersion() {
        Replace input=replace();var noChange=new Replace(UUID.randomUUID().toString(),input.reason(),"1",null,List.of(new Field("apiKey",Action.REPLACE,"")),input.previewId());
        var result=credentials.replace(actor,origin,"20",noChange);assertNull(result.accepted());assertFalse(result.unchanged().changed());
        assertEquals(0,count("enterprise_ai_provider_secret_version"));assertEquals(0,count("enterprise_ai_operation"));verify(vault,never()).prepare(any());
        assertEquals(result,credentials.replace(actor,origin,"20",noChange));
    }
    @Test void cancellationDestroysOnlyTheUnappliedStagedVersionAndCannotResurrectIt() {
        Replace input=replace();var accepted=credentials.replace(actor,origin,"20",input).accepted();
        operations.cancel(actor,accepted.operationId(),new CancelRequest(UUID.randomUUID().toString(),"取消凭据替换","1"));process();process();
        assertEquals(State.CANCELLED,operations.get(actor,accepted.operationId()).state());assertNull(current());
        assertEquals(VersionState.DESTROYED,metadata.version(20,Long.parseLong(operations.get(actor,accepted.operationId()).desiredRevision())).state());
        assertEquals(accepted,credentials.replace(actor,origin,"20",input).accepted());assertEquals(1,vault.inventory(null,100).records().size());assertSafe();
    }
    @Test void irreversibleAllDeletionReconcilesLostResponseAfterOriginalSessionRevocation() {
        credentials.replace(actor,origin,"20",replace());process();long version=current();Delete input=delete(version,true);
        var accepted=credentials.delete(actor,origin,"20",input);process();
        assertEquals(VersionState.DESTROYING,metadata.version(20,version).state());
        assertCode("CANCEL_NOT_ALLOWED",()->operations.cancel(actor,accepted.operationId(),new CancelRequest(UUID.randomUUID().toString(),"不能取消",operations.get(actor,accepted.operationId()).version())));
        jdbc.update("update enterprise_ai_origin_session set revoked_at=now() where ref=?::uuid",origin);
        doThrow(new EnterpriseException("AUTH_REVOKED",401,"故障注入")).when(sessions).requireAiOrigin(1,1,origin);
        AtomicBoolean lost=new AtomicBoolean();doAnswer(invocation->{Object result=invocation.callRealMethod();if(!lost.getAndSet(true))throw new EnterpriseException("RESPONSE_LOST",503,"故障注入");return result;}).when(vault).destroy(any());
        process();assertEquals(State.UNKNOWN,operations.get(actor,accepted.operationId()).state());assertNotNull(current());
        recoverySession(actor);
        operations.recover(actor,accepted.operationId(),new RecoveryRequest(UUID.randomUUID().toString(),"核对原销毁",operations.get(actor,accepted.operationId()).version(),RecoveryAction.RECONCILE));process();
        assertEquals(State.SUCCEEDED,operations.get(actor,accepted.operationId()).state());assertNull(current());assertEquals(VersionState.DESTROYED,metadata.version(20,version).state());
        assertEquals(accepted,credentials.delete(actor,origin,"20",input));assertSafe();
    }
    @Test void aNewAdministratorCanReauthorizeTheOriginalOperationAcrossRestartWithoutChangingItsAcceptor() throws Exception {
        Replace input=replace();var accepted=credentials.replace(actor,origin,"20",input).accepted();
        jdbc.update("update enterprise_ai_origin_session set revoked_at=now() where ref=?::uuid",origin);
        doThrow(new EnterpriseException("AUTH_REVOKED",401,"故障注入")).when(sessions).requireAiOrigin(1,1,origin);
        process();assertEquals(State.RECOVERY_REQUIRED,operations.get(actor,accepted.operationId()).state());assertNull(current());
        jdbc.update("insert into sys_user(user_id,user_name,nick_name,account_status) values (2,'recovery.admin','恢复管理员','ACTIVE')");
        jdbc.update("insert into sys_user_role(user_id,role_id) select 2,role_id from sys_role where role_key='ENTERPRISE_ADMIN'");
        var recovering=new EnterpriseActor(2,"recovery.admin",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.WEB);
        String fresh=recoverySession(recovering);
        var request=new RecoveryRequest(UUID.randomUUID().toString(),"显式授权原操作继续核对",operations.get(actor,accepted.operationId()).version(),RecoveryAction.RECONCILE);
        var receipt=operations.recover(recovering,accepted.operationId(),request);
        assertEquals(receipt,operations.recover(recovering,accepted.operationId(),request));assertEquals(1,count("enterprise_ai_operation_authorization"));
        configure("outer","outer:"+OUTER,"aes","aes:"+AES,"inner","inner:"+FP);
        doThrow(new EnterpriseException("AUTH_REVOKED",401,"故障注入")).when(sessions).requireAiOrigin(1,1,origin);
        doReturn(recovering).when(sessions).requireAiOrigin(2,1,fresh);
        process();assertEquals(State.SUCCEEDED,operations.get(recovering,accepted.operationId()).state());assertNotNull(current());
        var original=jdbc.queryForMap("select actor_id,origin_session_ref,origin_command_id from enterprise_ai_operation where id=?::uuid",accepted.operationId());
        assertEquals(1L,original.get("actor_id"));assertEquals(origin,original.get("origin_session_ref").toString());assertEquals(input.commandId(),original.get("origin_command_id"));
        assertEquals(2L,jdbc.queryForObject("select actor_id from enterprise_ai_operation_authorization",Long.class));
        assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update("update enterprise_ai_operation_authorization set actor_id=1"));
        assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update("update enterprise_ai_operation set actor_id=2"));
        assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update("""
            insert into enterprise_ai_operation_authorization(id,operation_id,operation_version,command_id,actor_id,actor_login,actor_auth_version,origin_session_ref,action)
            select ?::uuid,id,version,?,2,'recovery.admin',1,?::uuid,'RECONCILE' from enterprise_ai_operation where id=?::uuid
            """,UUID.randomUUID().toString(),input.commandId(),fresh,accepted.operationId()));
        assertEquals(1,count("enterprise_ai_operation_authorization"));assertSafe();
    }
    @Test void recoveryAuthorityRevokedAfterExternalConfirmationCannotCommitTheProviderPointer() {
        var accepted=credentials.replace(actor,origin,"20",replace()).accepted();
        jdbc.update("update enterprise_ai_origin_session set revoked_at=now() where ref=?::uuid",origin);
        doThrow(new EnterpriseException("AUTH_REVOKED",401,"故障注入")).when(sessions).requireAiOrigin(1,1,origin);process();
        String fresh=recoverySession(actor);
        operations.recover(actor,accepted.operationId(),new RecoveryRequest(UUID.randomUUID().toString(),"重新授权核对",operations.get(actor,accepted.operationId()).version(),RecoveryAction.RECONCILE));
        doAnswer(invocation->{assertFalse(TransactionSynchronizationManager.isActualTransactionActive());Object result=invocation.callRealMethod();
            jdbc.update("update enterprise_ai_origin_session set revoked_at=now() where ref=?::uuid",fresh);return result;}).when(vault).confirm(anyString(),anyLong(),anyLong());
        process();assertEquals(State.RECOVERY_REQUIRED,operations.get(actor,accepted.operationId()).state());assertNull(current());
        assertEquals(VersionState.STAGED,metadata.version(20,Long.parseLong(operations.get(actor,accepted.operationId()).desiredRevision())).state());
    }
    @Test void recoveryAuditFailureRollsBackAuthorizationReceiptAndNewWorkTogether() {
        var accepted=credentials.replace(actor,origin,"20",replace()).accepted();
        jdbc.update("update enterprise_ai_origin_session set revoked_at=now() where ref=?::uuid",origin);
        doThrow(new EnterpriseException("AUTH_REVOKED",401,"故障注入")).when(sessions).requireAiOrigin(1,1,origin);process();recoverySession(actor);
        var before=operations.get(actor,accepted.operationId());
        var request=new RecoveryRequest(UUID.randomUUID().toString(),"重新授权核对",before.version(),RecoveryAction.RECONCILE);
        jdbc.execute("create function recovery_audit_fault() returns trigger language plpgsql as $$ begin if new.action='AI_OPERATION_RECONCILE' then raise exception 'injected'; end if; return new; end; $$");
        jdbc.execute("create trigger recovery_audit_fault before insert on enterprise_audit for each row execute function recovery_audit_fault()");
        try{assertThrows(org.springframework.dao.DataAccessException.class,()->operations.recover(actor,accepted.operationId(),request));}
        finally{jdbc.execute("drop trigger recovery_audit_fault on enterprise_audit;drop function recovery_audit_fault()");}
        assertEquals(0,count("enterprise_ai_operation_authorization"));assertEquals(before.version(),operations.get(actor,accepted.operationId()).version());
        assertEquals(0L,jdbc.queryForObject("select count(*) from enterprise_command where command_id=?",Long.class,request.commandId()));
        operations.recover(actor,accepted.operationId(),request);process();assertEquals(State.SUCCEEDED,operations.get(actor,accepted.operationId()).state());
    }
    private String recoverySession(EnterpriseActor recovering) {
        String ref=UUID.randomUUID().toString();
        jdbc.update("insert into enterprise_ai_origin_session(ref,token_fingerprint,actor_id,auth_version,expires_at,last_activity) values (?::uuid,?,?,?,?,now())",
            ref,UUID.randomUUID().toString().replace("-","").repeat(2),recovering.userId(),recovering.authVersion(),java.sql.Timestamp.from(java.time.Instant.now().plusSeconds(3600)));
        doReturn(ref).when(sessions).aiOriginReference();doReturn(recovering).when(sessions).requireAiOrigin(recovering.userId(),recovering.authVersion(),ref);return ref;
    }
    @Test void fieldDeletionCreatesAnEmptySnapshotAndCleansTheSourceWithoutChangingAppliedHistory() {
        credentials.replace(actor,origin,"20",replace());process();long old=current();var accepted=credentials.delete(actor,origin,"20",delete(old,false));process();
        var applied=operations.get(actor,accepted.operationId());assertEquals(State.SUCCEEDED,applied.state());assertEquals(CleanupState.PENDING,applied.cleanupState());
        assertNotEquals(old,current());assertFalse(providers.get(actor,"20").credentialSummary().configured());assertEquals(List.of(),metadata.version(20,current()).fieldNames());
        process();var cleaned=operations.get(actor,accepted.operationId());assertEquals(CleanupState.CONFIRMED,cleaned.cleanupState());assertEquals(applied.result(),cleaned.result());
        assertEquals(VersionState.DESTROYED,metadata.version(20,old).state());assertSafe();
    }
    @Test void referencesRejectDeletionAndFinalReceiptRollbackCanResumeTheOriginalStage() {
        Replace input=replace();jdbc.execute("create function credential_audit_fault() returns trigger language plpgsql as $$ begin if new.action='AI_OPERATION_ACCEPT' then raise exception 'injected'; end if; return new; end; $$");
        jdbc.execute("create trigger credential_audit_fault before insert on enterprise_audit for each row execute function credential_audit_fault()");
        try{assertThrows(org.springframework.dao.DataAccessException.class,()->credentials.replace(actor,origin,"20",input));}
        finally{jdbc.execute("drop trigger credential_audit_fault on enterprise_audit;drop function credential_audit_fault()");}
        assertEquals(0,count("enterprise_command"));assertEquals(1,count("enterprise_command_claim"));assertEquals(1,vault.inventory(null,100).records().size());
        credentials.replace(actor,origin,"20",input);process();long version=current();
        jdbc.update("insert into enterprise_ai_secret_reference(reference_kind,owner_id,provider_id,credential_version,state) values ('TASK','unknown-task',20,?,'UNKNOWN')",version);
        Delete deletion=delete(version,true);assertCode("REFERENCE_IN_USE",()->credentials.delete(actor,origin,"20",deletion));
        assertEquals(1,count("enterprise_ai_operation"));assertEquals(version,current());assertEquals(VersionState.AVAILABLE,metadata.version(20,version).state());assertSafe();
    }
    private Replace replace() {
        var fields=List.of(new Field("apiKey",Action.REPLACE,SECRET));String version=providers.get(actor,"20").version();Long base=current();
        var preview=impacts.preview(actor,ProviderCredentialService.preview(ImpactAction.CREDENTIAL_REPLACE,"20",version,base,fields,null,null));
        return new Replace(UUID.randomUUID().toString(),"配置测试凭据",version,base==null?null:String.valueOf(base),fields,preview.previewId());
    }
    private Delete delete(long credential,boolean all) {
        String version=providers.get(actor,"20").version();List<String> fields=all?null:List.of("apiKey");
        var preview=impacts.preview(actor,ProviderCredentialService.preview(ImpactAction.CREDENTIAL_DELETE,"20",version,credential,null,fields,all?"ALL":null));
        return new Delete(UUID.randomUUID().toString(),"删除测试凭据",version,String.valueOf(credential),fields,all?"ALL":null,preview.previewId());
    }
    private void process(){
        jdbc.update("update enterprise_ai_integration_outbox set next_attempt_at=now() where state='PENDING'");
        for(int i=0;i<20;i++){var work=operations.claim(UUID.randomUUID());if(work.isPresent()){worker.process(work.get());return;}}
        fail("No current credential work remained after dropping obsolete events");
    }
    private Long current(){return jdbc.queryForObject("select current_credential_version from enterprise_ai_provider where id=20",Long.class);}
    private long count(String table){return Objects.requireNonNull(jdbc.queryForObject("select count(*) from "+table,Long.class));}
    private void assertSafe(){for(String table:List.of("enterprise_command","enterprise_command_claim","enterprise_ai_operation","enterprise_ai_integration_outbox","enterprise_ai_impact_preview","enterprise_ai_secret_staging_claim","enterprise_ai_provider_secret_version","enterprise_audit","sys_oper_log"))
        assertFalse(jdbc.queryForObject("select coalesce(json_agg(t)::text,'[]') from "+table+" t",String.class).contains(SECRET),table+" must not contain material");
        assertFalse(json.write(credentials.list(actor,"20",1,20)).contains("sv1."));assertFalse(json.write(providers.get(actor,"20")).contains(SECRET));}
    private static String key(int value){byte[] raw=new byte[32];Arrays.fill(raw,(byte)value);return Base64.getEncoder().encodeToString(raw);}
    private static void assertCode(String code,org.junit.jupiter.api.function.Executable work){assertEquals(code,assertThrows(EnterpriseException.class,work).code());}
}
