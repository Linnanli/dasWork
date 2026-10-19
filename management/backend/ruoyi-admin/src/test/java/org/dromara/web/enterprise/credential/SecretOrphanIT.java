package org.dromara.web.enterprise.credential;

import cn.hutool.extra.spring.SpringUtil;
import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.command.CommandDigest;
import org.dromara.web.enterprise.integration.AiJson;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.support.DefaultListableBeanFactory;
import org.springframework.dao.DataAccessException;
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
import static org.dromara.web.enterprise.credential.SecretVersionStore.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

/** Real PostgreSQL and authenticated files; explicit metadata fixtures do not claim to be HTTP acceptance tests. */
@Tag("integration")
@Testcontainers
class SecretOrphanIT {
    private static final String PASSWORD=UUID.randomUUID().toString(),AES=key(1),FP=key(2),OUTER=key(3),SECRET="orphan-sensitive-完整 ";
    private static final JsonMapper JSON=JsonMapper.builder().build();
    private static final EnterpriseActor OPERATOR=new EnterpriseActor(-1,"os:0:root",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,0);
    @TempDir Path temporary;
    private JdbcTemplate jdbc;private EnterpriseStore store;private CredentialMetadataRepository metadata;
    private AiJson json;private SecretVolumeAuthority authority;private EncryptedVolumeSecretStore vault;
    @Container static final GenericContainer<?> postgres=new GenericContainer<>("postgres:17-alpine")
        .withEnv("POSTGRES_DB","orphan_test").withEnv("POSTGRES_USER","orphan_test").withEnv("POSTGRES_PASSWORD",PASSWORD).withExposedPorts(5432)
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise").toAbsolutePath().normalize()),"/opt/enterprise-database")
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise/bootstrap.sh").toAbsolutePath().normalize()),"/docker-entrypoint-initdb.d/000-enterprise-bootstrap.sh")
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n",2));
    @BeforeAll static void context(){var beans=new DefaultListableBeanFactory();beans.registerSingleton("jsonMapper",JSON);new SpringUtil().postProcessBeanFactory(beans);}
    @BeforeEach void setup() throws Exception {
        var source=new DriverManagerDataSource("jdbc:postgresql://"+postgres.getHost()+":"+postgres.getMappedPort(5432)+"/orphan_test","orphan_test",PASSWORD);
        jdbc=new JdbcTemplate(source);jdbc.execute("truncate enterprise_ai_secret_volume,enterprise_ai_provider,enterprise_ai_origin_session,enterprise_command,enterprise_command_claim,enterprise_audit,sys_oper_log,sys_user_role,sys_user restart identity cascade");
        json=new AiJson(JSON);store=new EnterpriseStore(jdbc,new DataSourceTransactionManager(source),new CommandDigest(JSON,"outer","outer:"+OUTER));
        metadata=new CredentialMetadataRepository(jdbc,json);authority=new SecretVolumeAuthority(store,json);vault=volume();
        jdbc.update("insert into sys_user(user_id,user_name,nick_name,account_status) values (1,'fixture.admin','管理员','ACTIVE')");
        jdbc.update("insert into sys_user_role(user_id,role_id) select 1,role_id from sys_role where role_key='ENTERPRISE_ADMIN'");
        store.tx(()-> {jdbc.update("insert into enterprise_ai_provider(id,name,current_config_version) values (20,'provider',1)");
            jdbc.update("insert into enterprise_ai_provider_config_revision(provider_id,revision,protocol_profile_id,endpoint) values (20,1,'OPENAI_CHAT_COMPLETIONS_V1','https://api.provider.test/v1')");return null;});
    }
    @Test void rolledBackMaterialAndUnacceptedMetadataAreReclaimedWithoutRecreatingTheOriginalCommand() {
        Request material=request(1),registered=request(2);Metadata first=vault.stage(material),second=vault.stage(registered);
        assertThrows(IllegalStateException.class,()->store.tx(()-> {store.lockInstance();metadata.register(first);throw new IllegalStateException("rollback");}));
        register(second);var result=reconcile(vault,null,100);assertEquals(2,result.destroyedCount());assertEquals(0,result.protectedCount());
        assertEquals("DESTROYED",state(second.secretRef()));assertEquals(2,count("enterprise_ai_secret_orphan"));assertEquals(4,orphanAudits());
        assertEquals(State.DESTROYED,vault.stage(material).state());assertEquals(State.DESTROYED,vault.stage(registered).state());
        assertCode("CREDENTIAL_STAGING_DESTROYING",()->register(first));
        assertThrows(DataAccessException.class,()->publicClaim(first.commandId()));
        assertThrows(DataAccessException.class,()->receipt(first.commandId()));
        assertThrows(DataAccessException.class,()->jdbc.update("delete from enterprise_ai_secret_orphan where secret_ref=?",first.secretRef()));
        assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_secret_orphan set fingerprint_key_id='other' where secret_ref=?",first.secretRef()));
        assertEquals(2,reconcile(volumeUnchecked(),null,100).destroyedCount());assertEquals(4,orphanAudits());
        String rows=jdbc.queryForObject("select jsonb_agg(to_jsonb(o))::text from enterprise_ai_secret_orphan o",String.class);
        assertFalse(rows.contains(SECRET));assertFalse(jdbc.queryForObject("select jsonb_agg(to_jsonb(a))::text from enterprise_audit a",String.class).contains(SECRET));
    }
    @Test void publicClaimsAcceptedCurrentMappingsAndUnknownOwnersRemainProtected() {
        Metadata onlyPublic=vault.stage(request(1));publicClaim(onlyPublic.commandId());
        Metadata live=vault.stage(request(2));available(live);
        store.tx(()-> {jdbc.update("insert into enterprise_ai_model(id,alias,display_name) values (100,'model','model')");
            jdbc.update("insert into enterprise_ai_model_revision(model_id,revision,provider_id,provider_config_version,credential_version,config_digest,snapshot) values (100,1,20,1,2,repeat('a',64),'{}'::jsonb)");return null;});
        jdbc.update("insert into enterprise_ai_secret_reference(reference_kind,owner_id,provider_id,credential_version,state) values ('TASK','unknown-owner',20,2,'UNKNOWN')");
        Metadata materialSameVersion=vault.stage(request(2));
        Metadata unknown=vault.stage(request(3));operation(UUID.randomUUID().toString(),unknown,"UNKNOWN");
        var result=reconcile(vault,null,100);assertEquals(4,result.protectedCount());assertEquals(0,result.destroyedCount());
        assertEquals(0,count("enterprise_ai_secret_orphan"));assertTrue(vault.confirm(onlyPublic.secretRef(),20,1));
        assertTrue(vault.confirm(materialSameVersion.secretRef(),20,2));assertTrue(vault.confirm(unknown.secretRef(),20,3));
    }
    @Test void materialOnlyOrphanDoesNotStealAnotherCommandsProviderVersionSlotAndPaginationIsBounded() {
        Request first=request("00000000-0000-0000-0000-000000000001",1),second=request("00000000-0000-0000-0000-000000000002",1);
        Metadata material=vault.stage(first),registered=vault.stage(second);register(registered);
        var result=reconcile(vault,null,1);assertEquals(1,result.scanned());assertEquals(1,result.destroyedCount());assertEquals(material.secretRef(),result.nextCursor());
        assertEquals(registered.secretRef(),metadata.version(20,1).secretRef());assertEquals("STAGED",state(registered.secretRef()));assertTrue(vault.confirm(registered.secretRef(),20,1));
        assertFalse(jdbc.queryForObject("select metadata_present from enterprise_ai_secret_orphan where secret_ref=?",Boolean.class,material.secretRef()));
        publicClaim(registered.commandId());assertEquals(1,reconcile(vault,result.nextCursor(),1).protectedCount());
    }
    @Test void lostPhysicalDestructionResultKeepsTheReservationAndAChangedRunReusesItsOriginalIdentity() {
        Metadata staged=vault.stage(request(1));register(staged);var failing=spy(vault);
        doAnswer(call->{assertFalse(TransactionSynchronizationManager.isActualTransactionActive());call.callRealMethod();throw new EnterpriseException("INJECTED_LOST_RESULT",503,"lost");}).when(failing).destroy(any());
        assertCode("INJECTED_LOST_RESULT",()->reconcile(failing,null,100));assertEquals("DESTROYING",state(staged.secretRef()));
        String original=destruction(staged.secretRef());assertEquals(original,vault.inspect(staged.secretRef()).destructionId());assertEquals(1,orphanAudits());
        assertEquals(1,reconcile(volumeUnchecked(),null,100).destroyedCount());assertEquals(original,destruction(staged.secretRef()));
        assertEquals("DESTROYED",state(staged.secretRef()));assertEquals(2,orphanAudits());
    }
    @Test void reservationAuditFailureRollsBackTheFenceBeforeAnyPhysicalDestruction() {
        Metadata staged=vault.stage(request(1));register(staged);fault("RESERVED");
        try {assertCode("SECRET_ORPHAN_RECONCILIATION_UNAVAILABLE",()->reconcile(vault,null,100));}
        finally {clearFault();}
        assertEquals(0,count("enterprise_ai_secret_orphan"));assertEquals("STAGED",state(staged.secretRef()));assertTrue(vault.confirm(staged.secretRef(),20,1));
        assertEquals(1,reconcile(vault,null,100).destroyedCount());
    }
    @Test void completionAuditFailureCanBeRecoveredAfterRestoringAnOlderBackupWithoutResurrection() throws Exception {
        Metadata staged=vault.stage(request(1));register(staged);
        Maintenance backupMaintenance=vault.pause(UUID.randomUUID().toString());Path backup=temporary.toRealPath().resolve("old.sealed");String backupId=vault.backup(backup,backupMaintenance);vault.resume(backupMaintenance);
        fault("DESTROYED");try {assertCode("SECRET_ORPHAN_RECONCILIATION_UNAVAILABLE",()->reconcile(vault,null,100));}finally {clearFault();}
        String original=destruction(staged.secretRef());assertEquals("DESTROYING",state(staged.secretRef()));assertEquals(1,orphanAudits());
        Files.move(root(),temporary.resolve("lost"));var restarted=volume();Maintenance restore=restarted.pause(UUID.randomUUID().toString());
        restarted.restore(backup,backupId,restore);restarted.resume(restore);assertEquals(State.DESTROYED,restarted.inspect(staged.secretRef()).state());
        assertEquals(original,restarted.inspect(staged.secretRef()).destructionId());assertEquals(1,reconcile(restarted,null,100).destroyedCount());
        assertEquals("DESTROYED",state(staged.secretRef()));assertEquals(2,orphanAudits());
    }
    @Test void reservationFencesAnotherPgWriterBeforeTheVolumeIsTouched() throws Exception {
        Metadata staged=vault.stage(request(1));var reserved=new CountDownLatch(1);var release=new CountDownLatch(1);var guarded=spy(store);
        doAnswer(call->{call.callRealMethod();if("AI_SECRET_ORPHAN_RESERVED".equals(call.getArgument(1))) {reserved.countDown();assertTrue(release.await(10,TimeUnit.SECONDS));}return null;})
            .when(guarded).audit(any(),anyString(),anyString(),any(),anyMap(),anyMap(),anyString());
        try(var executor=Executors.newFixedThreadPool(2)) {
            var cleanup=executor.submit(()->new SecretOrphanReconciler(guarded,metadata,vault,json).reconcile(UUID.randomUUID().toString(),null,100,OPERATOR,"race proof"));
            assertTrue(reserved.await(10,TimeUnit.SECONDS));assertTrue(vault.confirm(staged.secretRef(),20,1));
            var writer=executor.submit(()->publicClaim(staged.commandId()));assertThrows(TimeoutException.class,()->writer.get(200,TimeUnit.MILLISECONDS));
            release.countDown();assertEquals(1,cleanup.get(10,TimeUnit.SECONDS).destroyedCount());
            assertInstanceOf(DataAccessException.class,assertThrows(ExecutionException.class,()->writer.get(10,TimeUnit.SECONDS)).getCause());
        } finally {release.countDown();}
    }
    @Test void aClaimThatWinsThePgRaceIsProtectedAndUnavailableDependenciesDoNotAuthorizeCleanup() throws Exception {
        Metadata staged=vault.stage(request(1));var claimed=new CountDownLatch(1);var release=new CountDownLatch(1);
        try(var executor=Executors.newFixedThreadPool(2)) {
            var claim=executor.submit(()->store.tx(()-> {publicClaim(staged.commandId());claimed.countDown();try {assertTrue(release.await(10,TimeUnit.SECONDS));}catch(InterruptedException e){throw new IllegalStateException(e);}return null;}));
            assertTrue(claimed.await(10,TimeUnit.SECONDS));var cleanup=executor.submit(()->reconcile(vault,null,100));
            assertThrows(TimeoutException.class,()->cleanup.get(200,TimeUnit.MILLISECONDS));release.countDown();claim.get(10,TimeUnit.SECONDS);
            assertCode("SECRET_ORPHAN_RECONCILIATION_UNAVAILABLE",()-> {try {cleanup.get(10,TimeUnit.SECONDS);}catch(ExecutionException e){throw (EnterpriseException)e.getCause();}});
        } finally {release.countDown();}
        assertEquals(0,count("enterprise_ai_secret_orphan"));assertTrue(vault.confirm(staged.secretRef(),20,1));
        Maintenance frozen=vault.pause(UUID.randomUUID().toString());assertCode("SECRET_VOLUME_MAINTENANCE",()->reconcile(vault,null,100));vault.resume(frozen);
        assertEquals(1,reconcile(vault,null,100).protectedCount());
        assertCode("OS_AUTHORIZATION_REQUIRED",()->new SecretOrphanReconciler(store,metadata,vault,json).reconcile(UUID.randomUUID().toString(),null,100,new EnterpriseActor(1,"web",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,1),"wrong authority"));
    }
    private SecretOrphanReconciler.Result reconcile(SecretVersionStore storage,String cursor,int limit) {return new SecretOrphanReconciler(store,metadata,storage,json).reconcile(UUID.randomUUID().toString(),cursor,limit,OPERATOR,"explicit orphan reconciliation");}
    private void register(Metadata staged){store.tx(()-> {store.lockInstance();metadata.register(staged);return null;});}
    private void available(Metadata staged){register(staged);String operation=operation(staged.commandId(),staged,"SUCCEEDED");store.tx(()-> {metadata.bind(staged.commandId(),operation);metadata.available(staged.secretRef(),operation);jdbc.update("update enterprise_ai_provider set current_credential_version=? where id=20",staged.credentialVersion());return null;});}
    private String operation(String command,Metadata staged,String state) {
        String operation=UUID.randomUUID().toString(),origin=UUID.randomUUID().toString();
        store.tx(()-> {receipt(command);jdbc.update("insert into enterprise_ai_origin_session(ref,token_fingerprint,actor_id,auth_version,expires_at,last_activity) values (?::uuid,?,1,1,now()+interval '1 hour',now())",origin,UUID.randomUUID().toString().replace("-","").repeat(2));
            jdbc.update("insert into enterprise_ai_operation(id,origin_command_id,actor_id,actor_login,actor_auth_version,origin_session_ref,kind,target_type,target_id,phase,state,intent) values (?::uuid,?,1,'fixture.admin',1,?::uuid,'CREDENTIAL_REPLACE','PROVIDER',20,'COMMITTING',?,?::jsonb)",
                operation,command,origin,state,json.write(Map.of("providerId","20","credentialVersion",String.valueOf(staged.credentialVersion()),"secretRef",staged.secretRef())));return null;});return operation;
    }
    private void publicClaim(String command){jdbc.update("insert into enterprise_command_claim(command_id,actor_id,request_hash) values (?,1,repeat('a',64))",command);}
    private void receipt(String command){jdbc.update("insert into enterprise_command(command_id,actor_id,command_type,target,request_hash,result) values (?,1,'AI_CREDENTIAL_REPLACE','20',repeat('a',64),'{}'::jsonb)",command);}
    private long count(String table){return Objects.requireNonNull(jdbc.queryForObject("select count(*) from "+table,Long.class));}
    private long orphanAudits(){return Objects.requireNonNull(jdbc.queryForObject("select count(*) from enterprise_audit where action like 'AI_SECRET_ORPHAN_%'",Long.class));}
    private String state(String ref){return jdbc.queryForObject("select state from enterprise_ai_provider_secret_version where secret_ref=?",String.class,ref);}
    private String destruction(String ref){return jdbc.queryForObject("select destruction_id::text from enterprise_ai_secret_orphan where secret_ref=?",String.class,ref);}
    private Request request(long version){return request(UUID.randomUUID().toString(),version);}
    private Request request(String command,long version){return new Request(1,1,command,20,null,version,Mutation.REPLACE,List.of(new Field("apiKey",Action.REPLACE,SECRET)));}
    private Path root()throws Exception{return temporary.toRealPath().resolve("volume");}
    private EncryptedVolumeSecretStore volume()throws Exception{return new EncryptedVolumeSecretStore(JSON,root().toString(),"aes","aes:"+AES,"fp","fp:"+FP,"outer:"+OUTER,authority);}
    private EncryptedVolumeSecretStore volumeUnchecked(){try{return volume();}catch(Exception e){throw new IllegalStateException(e);}}
    private void fault(String action){jdbc.execute("create function orphan_audit_fault() returns trigger language plpgsql as $$ begin if new.action='AI_SECRET_ORPHAN_"+action+"' then raise exception 'injected'; end if;return new;end $$");jdbc.execute("create trigger orphan_audit_fault before insert on enterprise_audit for each row execute function orphan_audit_fault()");}
    private void clearFault(){jdbc.execute("drop trigger orphan_audit_fault on enterprise_audit;drop function orphan_audit_fault()");}
    private static String key(int value){byte[] raw=new byte[32];Arrays.fill(raw,(byte)value);return Base64.getEncoder().encodeToString(raw);}
    private static void assertCode(String code,org.junit.jupiter.api.function.Executable action){assertEquals(code,assertThrows(EnterpriseException.class,action).code());}
}
