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
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.utility.MountableFile;
import tools.jackson.databind.json.JsonMapper;

import java.nio.file.*;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.dromara.web.enterprise.credential.SecretVersionStore.*;

/** Actual PG authority and encrypted files. Acceptance rows below are explicit metadata fixtures, not a P08 worker substitute. */
@Tag("integration")
@Testcontainers
class SecretVolumeIT {
    private static final String PASSWORD=UUID.randomUUID().toString(),AES=key(1),FP=key(2),OUTER=key(3);
    private static final JsonMapper JSON=JsonMapper.builder().build();
    @TempDir Path temporary;
    private JdbcTemplate jdbc; private EnterpriseStore store; private CredentialMetadataRepository metadata;
    private SecretVolumeAuthority authority; private EncryptedVolumeSecretStore vault;
    @Container static final GenericContainer<?> postgres=new GenericContainer<>("postgres:17-alpine")
        .withEnv("POSTGRES_DB","volume_test").withEnv("POSTGRES_USER","volume_test").withEnv("POSTGRES_PASSWORD",PASSWORD).withExposedPorts(5432)
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise").toAbsolutePath().normalize()),"/opt/enterprise-database")
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise/bootstrap.sh").toAbsolutePath().normalize()),"/docker-entrypoint-initdb.d/000-enterprise-bootstrap.sh")
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n",2));
    @BeforeAll static void context(){var beans=new DefaultListableBeanFactory();beans.registerSingleton("jsonMapper",JSON);new SpringUtil().postProcessBeanFactory(beans);}
    @BeforeEach void setup() throws Exception {
        var source=new DriverManagerDataSource("jdbc:postgresql://"+postgres.getHost()+":"+postgres.getMappedPort(5432)+"/volume_test","volume_test",PASSWORD);
        jdbc=new JdbcTemplate(source);
        jdbc.execute("truncate enterprise_ai_secret_volume,enterprise_ai_provider,enterprise_ai_origin_session,enterprise_command,enterprise_command_claim,enterprise_audit,sys_oper_log,sys_user_role,sys_user restart identity cascade");
        var json=new AiJson(JSON);store=new EnterpriseStore(jdbc,new DataSourceTransactionManager(source),new CommandDigest(JSON,"outer","outer:"+OUTER));
        metadata=new CredentialMetadataRepository(jdbc,json);authority=new SecretVolumeAuthority(store,json);vault=volume();
        jdbc.update("insert into sys_user(user_id,user_name,nick_name,account_status) values (1,'fixture.admin','管理员','ACTIVE')");
        jdbc.update("insert into sys_user_role(user_id,role_id) select 1,role_id from sys_role where role_key='ENTERPRISE_ADMIN'");
        store.tx(()-> {jdbc.update("insert into enterprise_ai_provider(id,name,current_config_version) values (20,'provider',1)");
            jdbc.update("insert into enterprise_ai_provider_config_revision(provider_id,revision,protocol_profile_id,endpoint) values (20,1,'OPENAI_CHAT_COMPLETIONS_V1','https://api.provider.test/v1')");return null;});
    }
    @Test void lostVolumeCannotMintANewIdentityAndASealedBackupRestoresTheRegisteredOne() throws Exception {
        Metadata live=available(1);String identity=authority.current().volumeId();
        Maintenance first=vault.pause(UUID.randomUUID().toString());Path backup=temporary.toRealPath().resolve("backup.sealed");String id=vault.backup(backup,first);vault.resume(first);
        Files.move(root(),temporary.resolve("lost"));
        var restarted=volume();assertFalse(restarted.ready());assertFalse(Files.exists(root().resolve(".identity")));
        assertCode("SECRET_VOLUME_IDENTITY_UNAVAILABLE",()->restarted.stage(request(2)));assertEquals(identity,authority.current().volumeId());
        Maintenance restore=restarted.pause(UUID.randomUUID().toString());assertFalse(restarted.ready());
        restarted.restore(backup,id,restore);assertEquals(identity,authority.current().volumeId());
        assertCode("SECRET_VOLUME_MAINTENANCE",()->restarted.confirm(live.secretRef(),20,1));
        restarted.resume(restore);assertTrue(restarted.ready());assertTrue(restarted.confirm(live.secretRef(),20,1));
    }
    @Test void anOlderBackupCannotReopenWhileAPgAcceptedVersionIsMissing() throws Exception {
        Metadata first=available(1);Maintenance old=vault.pause(UUID.randomUUID().toString());Path oldFile=temporary.toRealPath().resolve("old.sealed");String oldId=vault.backup(oldFile,old);vault.resume(old);
        Metadata second=available(2);Maintenance restore=vault.pause(UUID.randomUUID().toString());Path current=temporary.toRealPath().resolve("current.sealed");String currentId=vault.backup(current,restore);
        Files.move(root(),temporary.resolve("lost"));var restarted=volume();
        restarted.restore(oldFile,oldId,restore);assertCode("CREDENTIAL_VERSION_UNAVAILABLE",()->restarted.resume(restore));
        assertEquals("FROZEN",authority.current().state());assertFalse(restarted.ready());
        restarted.restore(current,currentId,restore);restarted.resume(restore);
        assertTrue(restarted.confirm(first.secretRef(),20,1));assertTrue(restarted.confirm(second.secretRef(),20,2));
    }
    @Test void restoringABackupBeforeDestructionCannotResurrectPgTombstones() throws Exception {
        Metadata original=available(1);Maintenance before=vault.pause(UUID.randomUUID().toString());Path backup=temporary.toRealPath().resolve("before.sealed");String id=vault.backup(backup,before);vault.resume(before);
        DestroyPermit deletion=store.tx(()-> {store.lockInstance();return metadata.reserveDestruction(original.secretRef(),UUID.randomUUID().toString());});
        vault.destroy(deletion);store.tx(()-> {store.lockInstance();metadata.destroyed(deletion);jdbc.update("update enterprise_ai_provider set current_credential_version=null where id=20");return null;});
        Files.move(root(),temporary.resolve("lost"));var restarted=volume();Maintenance restore=restarted.pause(UUID.randomUUID().toString());
        restarted.restore(backup,id,restore);restarted.resume(restore);
        assertEquals(State.DESTROYED,restarted.inspect(original.secretRef()).state());assertFalse(restarted.confirm(original.secretRef(),20,1));
        assertEquals(State.DESTROYED,restarted.stage(new Request(1,1,original.commandId(),20,null,1,Mutation.REPLACE,List.of(new Field("apiKey",Action.REPLACE,"test-material")))).state());
    }
    @Test void frozenAuthorityBlocksAnotherWriterDirectPgReferencesAndForgedMaintenanceOwnership() throws Exception {
        Metadata live=available(1),unbound=vault.stage(request(2));Maintenance permit=vault.pause(UUID.randomUUID().toString());var other=volume();
        assertFalse(other.ready());assertCode("SECRET_VOLUME_MAINTENANCE",()->other.stage(request(3)));
        assertThrows(DataAccessException.class,()->store.tx(()-> {store.lockInstance();metadata.register(unbound);return null;}));
        assertThrows(DataAccessException.class,()->jdbc.update("insert into enterprise_ai_secret_reference(reference_kind,owner_id,provider_id,credential_version,state) values ('TASK','another-writer',20,1,'LIVE')"));
        assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_provider set current_credential_version=null where id=20"));
        assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_provider_secret_version set updated_at=now()"));
        assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_secret_volume set state='OPEN',maintenance_id=null,version=version+1"));
        assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_secret_maintenance set state='COMPLETED',completed_at=now() where id=?::uuid",permit.id()));
        assertCode("SECRET_VOLUME_MAINTENANCE_IN_PROGRESS",()->other.pause(UUID.randomUUID().toString()));
        assertCode("SECRET_VOLUME_MAINTENANCE_REQUIRED",()->other.inventory(null,10,new Maintenance(UUID.randomUUID().toString(),permit.volumeId())));
        assertEquals(2,other.inventory(null,10,permit).records().size());assertEquals(permit,other.pause(permit.id()));
        other.resume(permit);assertTrue(vault.confirm(live.secretRef(),20,1));
        assertCode("SECRET_VOLUME_MAINTENANCE_COMPLETED",()->vault.pause(permit.id()));
    }
    @Test void backupAndRestoreRequireCommittedMaintenanceAndCannotUseAnotherVolumeBackup() throws Exception {
        available(1);Path backup=temporary.toRealPath().resolve("other.sealed");
        var other=new EncryptedVolumeSecretStore(JSON,temporary.toRealPath().resolve("other").toString(),"aes","aes:"+AES,"fp","fp:"+FP,"outer:"+OUTER);
        other.stage(request(8));String otherId=other.backup(backup);
        assertCode("SECRET_VOLUME_MAINTENANCE_REQUIRED",()->vault.backup(temporary.resolve("unsafe.sealed")));
        assertCode("SECRET_VOLUME_MAINTENANCE_REQUIRED",()->vault.restore(backup,new RestoreAuthority(otherId,Set.of())));
        Maintenance permit=vault.pause(UUID.randomUUID().toString());
        assertThrows(EnterpriseException.class,()->vault.restore(backup,otherId,permit));assertEquals("FROZEN",authority.current().state());vault.resume(permit);
    }
    @Test void pauseAndResumeAuditFailuresRollbackAuthorityAndHistoryTogether() throws Exception {
        available(1);fault("PAUSE");String failed=UUID.randomUUID().toString();
        try{assertThrows(EnterpriseException.class,()->vault.pause(failed));}finally{clearFault();}
        assertEquals("OPEN",authority.current().state());assertEquals(0L,jdbc.queryForObject("select count(*) from enterprise_ai_secret_maintenance where id=?::uuid",Long.class,failed));
        Maintenance permit=vault.pause(UUID.randomUUID().toString());fault("RESUME");
        try{assertThrows(EnterpriseException.class,()->vault.resume(permit));}finally{clearFault();}
        assertEquals("FROZEN",authority.current().state());assertEquals("FROZEN",jdbc.queryForObject("select state from enterprise_ai_secret_maintenance where id=?::uuid",String.class,permit.id()));
        vault.resume(permit);assertEquals("COMPLETED",jdbc.queryForObject("select state from enterprise_ai_secret_maintenance where id=?::uuid",String.class,permit.id()));
    }
    @Test void missingIdentityMarkerCanBeRestoredWithoutReplacingAuthenticatedLocalRecords() throws Exception {
        Metadata live=available(1);Maintenance permit=vault.pause(UUID.randomUUID().toString());Path backup=temporary.toRealPath().resolve("backup.sealed");String id=vault.backup(backup,permit);
        byte[] existing=Files.readAllBytes(root().resolve(live.secretRef()+".secret"));Files.delete(root().resolve(".identity"));
        assertThrows(EnterpriseException.class,()->vault.resume(permit));vault.restore(backup,id,permit);vault.resume(permit);
        assertTrue(vault.confirm(live.secretRef(),20,1));assertNotEquals(0,existing.length);
        assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_secret_volume set volume_id=?::uuid,version=version+1",UUID.randomUUID().toString()));
        assertThrows(DataAccessException.class,()->jdbc.update("delete from enterprise_ai_secret_maintenance"));
    }
    @Test void operatorIdentityAndReasonCommitWithTheBarrierAndResumeReplayDoesNotReopenItAgain() {
        available(1);var operator=new EnterpriseActor(-1,"os:1000:operator",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,0);
        Maintenance permit=vault.pause(UUID.randomUUID().toString(),operator,"凭据卷备份");vault.resume(permit,operator,"核对备份后恢复写入");
        long version=authority.current().version();vault.resume(permit,operator,"原完成结果查回");assertEquals(version,authority.current().version());
        assertEquals(2L,jdbc.queryForObject("select count(*) from enterprise_audit where actor_login='os:1000:operator' and action in ('AI_SECRET_VOLUME_PAUSE','AI_SECRET_VOLUME_RESUME')",Long.class));
        assertEquals("核对备份后恢复写入",jdbc.queryForObject("select reason from enterprise_audit where action='AI_SECRET_VOLUME_RESUME'",String.class));
        Maintenance newer=vault.pause(UUID.randomUUID().toString(),operator,"下一项维护");vault.resume(permit,operator,"旧回执查询");
        assertEquals(newer.id(),authority.current().maintenanceId());assertEquals("FROZEN",authority.current().state());vault.resume(newer,operator,"结束维护");
    }
    @Test void lostBackupAuditKeepsTheSealedFileAndItsAuthenticatedIdQueryableWithoutUnfreezing() throws Exception {
        available(1);Maintenance permit=vault.pause(UUID.randomUUID().toString());Path path=temporary.toRealPath().resolve("backup.sealed");
        String id=vault.backup(path,permit);fault("BACKUP");
        try {assertCode("SECRET_VOLUME_AUDIT_UNAVAILABLE",()->authority.evidence(permit,new EnterpriseActor(-1,"os:0:root",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,0),SecretVolumeAuthority.Evidence.BACKUP,id,"备份验证"));}
        finally {clearFault();}
        assertEquals("FROZEN",authority.current().state());assertEquals(id,vault.backupId(path,permit));
        authority.evidence(permit,new EnterpriseActor(-1,"os:0:root",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,0),SecretVolumeAuthority.Evidence.BACKUP,id,"核对原备份");
        assertEquals(1L,jdbc.queryForObject("select count(*) from enterprise_audit where action='AI_SECRET_VOLUME_BACKUP'",Long.class));vault.resume(permit);
    }
    private Metadata available(long version) {
        Metadata staged=vault.stage(request(version));String operation=UUID.randomUUID().toString(),origin=UUID.randomUUID().toString();
        assertTrue(vault.confirm(staged.secretRef(),20,version));
        store.tx(()-> {store.lockInstance();metadata.register(staged);
            jdbc.update("insert into enterprise_ai_origin_session(ref,token_fingerprint,actor_id,auth_version,expires_at,last_activity) values (?::uuid,?,1,1,now()+interval '1 hour',now())",origin,UUID.randomUUID().toString().replace("-","").repeat(2));
            jdbc.update("insert into enterprise_command(command_id,actor_id,command_type,target,request_hash,result) values (?,1,'AI_CREDENTIAL_REPLACE','20',repeat('a',64),?::jsonb)",staged.commandId(),"{\"operationId\":\""+operation+"\"}");
            jdbc.update("insert into enterprise_ai_operation(id,origin_command_id,actor_id,actor_login,actor_auth_version,origin_session_ref,kind,target_type,target_id,phase,state,intent) values (?::uuid,?,1,'fixture.admin',1,?::uuid,'CREDENTIAL_REPLACE','PROVIDER',20,'COMMITTING','SUCCEEDED','{}')",operation,staged.commandId(),origin);
            metadata.bind(staged.commandId(),operation);metadata.available(staged.secretRef(),operation);
            jdbc.update("update enterprise_ai_provider set current_credential_version=? where id=20",version);return null;});return staged;
    }
    private Request request(long version) { return new Request(1,1,UUID.randomUUID().toString(),20,null,version,Mutation.REPLACE,List.of(new Field("apiKey",Action.REPLACE,"test-material"))); }
    private Path root() throws Exception { return temporary.toRealPath().resolve("volume"); }
    private EncryptedVolumeSecretStore volume() throws Exception { return new EncryptedVolumeSecretStore(JSON,root().toString(),"aes","aes:"+AES,"fp","fp:"+FP,"outer:"+OUTER,authority); }
    private void fault(String action) {
        jdbc.execute("create function volume_audit_fault() returns trigger language plpgsql as $$ begin if new.action='AI_SECRET_VOLUME_"+action+"' then raise exception 'injected'; end if; return new; end; $$");
        jdbc.execute("create trigger volume_audit_fault before insert on enterprise_audit for each row execute function volume_audit_fault()");
    }
    private void clearFault(){jdbc.execute("drop trigger volume_audit_fault on enterprise_audit;drop function volume_audit_fault()");}
    private static String key(int value){byte[] raw=new byte[32];Arrays.fill(raw,(byte)value);return Base64.getEncoder().encodeToString(raw);}
    private static void assertCode(String code,org.junit.jupiter.api.function.Executable action){assertEquals(code,assertThrows(EnterpriseException.class,action).code());}
}
