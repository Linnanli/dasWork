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
import java.util.concurrent.*;
import static org.dromara.web.enterprise.credential.SecretVersionStore.*;
import static org.junit.jupiter.api.Assertions.*;

/** Real PG plus encrypted files; acceptance fixtures exercise metadata invariants, not yet the P08/P09 handler. */
@Tag("integration")
@Testcontainers
class CredentialMetadataIT {
    private static final String PASSWORD=UUID.randomUUID().toString(),AES=key(1),FP=key(2),OUTER=key(3),SECRET="provider-secret-sensitive";
    private static final JsonMapper JSON=JsonMapper.builder().build();
    @TempDir Path temporary;
    private JdbcTemplate jdbc; private EnterpriseStore store; private CredentialMetadataRepository metadata; private EncryptedVolumeSecretStore vault;
    private final EnterpriseActor actor=new EnterpriseActor(1,"fixture.admin",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.WEB);
    @Container static final GenericContainer<?> postgres=new GenericContainer<>("postgres:17-alpine")
        .withEnv("POSTGRES_DB","secret_test").withEnv("POSTGRES_USER","secret_test").withEnv("POSTGRES_PASSWORD",PASSWORD).withExposedPorts(5432)
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise").toAbsolutePath().normalize()),"/opt/enterprise-database")
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise/bootstrap.sh").toAbsolutePath().normalize()),"/docker-entrypoint-initdb.d/000-enterprise-bootstrap.sh")
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n",2));
    @BeforeAll static void context() { var beans=new DefaultListableBeanFactory();beans.registerSingleton("jsonMapper",JSON);new SpringUtil().postProcessBeanFactory(beans); }
    @BeforeEach void setup() throws Exception {
        var source=new DriverManagerDataSource("jdbc:postgresql://"+postgres.getHost()+":"+postgres.getMappedPort(5432)+"/secret_test","secret_test",PASSWORD);
        jdbc=new JdbcTemplate(source);
        jdbc.execute("truncate enterprise_ai_provider,enterprise_command,enterprise_command_claim,enterprise_audit,sys_oper_log,sys_user_role,sys_user restart identity cascade");
        jdbc.update("insert into sys_user(user_id,user_name,nick_name,account_status) values (1,'fixture.admin','管理员','ACTIVE')");
        jdbc.update("insert into sys_user_role(user_id,role_id) select 1,role_id from sys_role where role_key='ENTERPRISE_ADMIN'");
        store=new EnterpriseStore(jdbc,new DataSourceTransactionManager(source),new CommandDigest(JSON,"outer","outer:"+OUTER));
        metadata=new CredentialMetadataRepository(jdbc,new AiJson(JSON)); vault=volume("vault");
        store.tx(()-> {
            jdbc.update("insert into enterprise_ai_provider(id,name,current_config_version) values (20,'provider',1)");
            jdbc.update("insert into enterprise_ai_provider_config_revision(provider_id,revision,protocol_profile_id,endpoint) values (20,1,'OPENAI_CHAT_COMPLETIONS_V1','https://api.provider.test/v1')"); return null;
        });
    }

    @Test void stagingRollbackLeavesRecoverableOrphanAndNoPlaintextInPg() {
        Metadata staged=stage(1); assertThrows(IllegalStateException.class,()->store.tx(()-> {store.lockInstance();metadata.register(staged);throw new IllegalStateException("injected rollback");}));
        assertEquals(0L,count("enterprise_ai_secret_staging_claim")); assertEquals(0L,count("enterprise_ai_provider_secret_version"));
        assertTrue(vault.confirm(staged.secretRef(),20,1));
        store.tx(()-> {store.lockInstance();metadata.register(staged);metadata.register(staged);return null;});
        assertEquals(1L,count("enterprise_ai_secret_staging_claim")); assertEquals(1L,count("enterprise_ai_provider_secret_version"));
        var original=store.tx(()->metadata.stagingClaim(staged.commandId()).orElseThrow());assertEquals(staged.fingerprint(),original.metadata().fingerprint());
        assertEquals(staged.secretRef(),original.requireUnbound().metadata().secretRef());
        assertFalse(jdbc.queryForObject("select row_to_json(s)::text from enterprise_ai_secret_staging_claim s",String.class).contains(SECRET));
        assertFalse(jdbc.queryForObject("select row_to_json(s)::text from enterprise_ai_provider_secret_version s",String.class).contains(SECRET));
        assertNull(jdbc.queryForObject("select current_credential_version from enterprise_ai_provider where id=20",Long.class));
        assertCode("CREDENTIAL_VERSION_UNAVAILABLE",()->store.tx(()-> {metadata.requireMappingReference(20,1);return null;}));
    }

    @Test void boundVersionSummaryAndMappingCheckUseOnlyLocalMetadata() throws Exception {
        Metadata staged=stage(1); String operation=accept(staged); store.tx(()-> {store.lockInstance();metadata.available(staged.secretRef(),operation);
            jdbc.update("update enterprise_ai_provider set current_credential_version=1 where id=20");return null;});
        var bound=store.tx(()->metadata.stagingClaim(staged.commandId()).orElseThrow());assertTrue(bound.receiptExists());
        assertCode("CREDENTIAL_CLAIM_NOT_UNBOUND",bound::requireUnbound);
        Files.delete(temporary.toRealPath().resolve("vault").resolve(staged.secretRef()+".secret"));
        var summary=metadata.summary(20,1L); assertTrue(summary.configured()); assertEquals("凭据版本1已配置",summary.maskedLabel());
        assertFalse(JSON.writeValueAsString(summary).contains(staged.secretRef())); assertFalse(JSON.writeValueAsString(summary).contains(SECRET));
        store.tx(()-> {metadata.requireMappingReference(20,1);return null;});
        var page=metadata.list(20,1,20); assertEquals(1L,page.total()); assertEquals(1,page.items().size());
        assertFalse(JSON.writeValueAsString(page).contains(staged.secretRef())); assertFalse(JSON.writeValueAsString(page).contains(staged.fingerprint().hash()));
    }

    @Test void immutableFieldsAndClaimBindingCannotBeRewrittenOrDeleted() {
        Metadata staged=stage(1); String operation=accept(staged);
        Metadata inconsistent=stage(99);
        var mismatch=assertThrows(org.springframework.transaction.TransactionSystemException.class,()->store.tx(()-> {
            jdbc.update("insert into enterprise_ai_provider_secret_version(provider_id,secret_version,secret_ref,origin_command_id,field_names,created_at) values (20,99,?,?,'[\"apiKey\"]'::jsonb,now())",inconsistent.secretRef(),inconsistent.commandId());
            jdbc.update("insert into enterprise_ai_secret_staging_claim(instance_id,command_id,actor_id,provider_id,credential_version,secret_ref,secret_fingerprint,fingerprint_key_id,algorithm,canonical_version,field_names,created_at) values (1,?,1,20,99,?,?,'f','HMAC_SHA256','SECRET_FIELDS_V1','[]'::jsonb,now())",inconsistent.commandId(),inconsistent.secretRef(),inconsistent.fingerprint().hash());
            return null;
        }));
        assertEquals("23503",assertInstanceOf(java.sql.SQLException.class,mismatch.getCause()).getSQLState());
        assertEquals(1L,count("enterprise_ai_provider_secret_version"));
        assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_secret_staging_claim set fingerprint_key_id='new' where secret_ref=?",staged.secretRef()));
        assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_secret_staging_claim set operation_id=?::uuid where secret_ref=?",UUID.randomUUID().toString(),staged.secretRef()));
        assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_provider_secret_version set field_names='[]'::jsonb where secret_ref=?",staged.secretRef()));
        assertThrows(DataAccessException.class,()->jdbc.update("delete from enterprise_ai_secret_staging_claim where secret_ref=?",staged.secretRef()));
        assertThrows(DataAccessException.class,()->jdbc.update("delete from enterprise_ai_provider_secret_version where secret_ref=?",staged.secretRef()));
        assertEquals(operation,jdbc.queryForObject("select operation_id::text from enterprise_ai_secret_staging_claim",String.class));
    }

    @Test void mappingsAndUnknownRuntimeReferencesBlockDestructionAndRawSqlCannotBypassTheGuard() {
        Metadata staged=stage(1); String operation=accept(staged); available(staged,operation);
        store.tx(()-> {jdbc.update("insert into enterprise_ai_model(id,alias,display_name) values (100,'model','model')");
            jdbc.update("insert into enterprise_ai_model_revision(model_id,revision,provider_id,provider_config_version,credential_version,config_digest,snapshot) values (100,1,20,1,1,repeat('a',64),'{}'::jsonb)");return null;});
        assertEquals(1,metadata.references(20,1,operation).mappings());
        assertCode("REFERENCE_IN_USE",()->store.tx(()-> {metadata.reserveDestruction(staged.secretRef(),operation);return null;}));
        assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_provider_secret_version set state='DESTROYING',destruction_id=?::uuid where secret_ref=?",operation,staged.secretRef()));
        jdbc.update("update enterprise_ai_model_revision set retired_at=now() where model_id=100 and revision=1");
        jdbc.update("insert into enterprise_ai_secret_reference(reference_kind,owner_id,provider_id,credential_version,state) values ('TASK','task',20,1,'UNKNOWN')");
        assertEquals(1,metadata.references(20,1,operation).unknown());
        assertCode("REFERENCE_IN_USE",()->store.tx(()-> {metadata.reserveDestruction(staged.secretRef(),operation);return null;}));
        assertThrows(DataAccessException.class,()->jdbc.update("delete from enterprise_ai_secret_reference where owner_id='task'"));
        jdbc.update("update enterprise_ai_secret_reference set state='RELEASED' where owner_id='task'");
        store.tx(()-> {metadata.reserveDestruction(staged.secretRef(),operation);return null;});
        assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_secret_reference set state='LIVE' where owner_id='task'"));
    }

    @Test void destructionReservationFencesAnotherPgWriterBeforeExternalIo() throws Exception {
        Metadata staged=stage(1); String operation=accept(staged); available(staged,operation);
        var reserved=new CountDownLatch(1); var release=new CountDownLatch(1);
        try (var executor=Executors.newFixedThreadPool(2)) {
            Future<?> destroy=executor.submit(()->store.tx(()-> {store.lockInstance();metadata.reserveDestruction(staged.secretRef(),operation);reserved.countDown();
                try {assertTrue(release.await(10,TimeUnit.SECONDS));}catch(InterruptedException failure){throw new IllegalStateException(failure);}return null;}));
            assertTrue(reserved.await(10,TimeUnit.SECONDS));
            Future<?> newReference=executor.submit(()->jdbc.update("insert into enterprise_ai_secret_reference(reference_kind,owner_id,provider_id,credential_version) values ('CHECK','racing-check',20,1)"));
            assertThrows(TimeoutException.class,()->newReference.get(200,TimeUnit.MILLISECONDS));release.countDown();destroy.get(10,TimeUnit.SECONDS);
            var failure=assertThrows(ExecutionException.class,()->newReference.get(10,TimeUnit.SECONDS));assertInstanceOf(DataAccessException.class,failure.getCause());
        } finally {release.countDown();}
        assertTrue(vault.confirm(staged.secretRef(),20,1)); // Reservation blocks references before material destruction.
        assertCode("CREDENTIAL_VERSION_UNAVAILABLE",()->store.tx(()-> {metadata.requireMappingReference(20,1);return null;}));
        assertFalse(metadata.summary(20,1L).configured());
    }

    @Test void externalDestroyLostResponseReconcilesOriginalPermitAndKeepsTombstone() {
        Metadata staged=stage(1); String operation=accept(staged); available(staged,operation);
        DestroyPermit permit=store.tx(()-> {store.lockInstance();return metadata.reserveDestruction(staged.secretRef(),operation);});
        Metadata destroyed=vault.destroy(permit); // Simulated process boundary: external commit happened, PG confirmation did not.
        assertEquals(CredentialMetadataRepository.VersionState.DESTROYING,metadata.version(20,1).state());
        assertEquals(State.DESTROYED,vault.inspect(staged.secretRef()).state());assertEquals(destroyed,vault.destroy(permit));
        store.tx(()-> {store.lockInstance();metadata.destroyed(permit);metadata.destroyed(permit);return null;});
        assertEquals(CredentialMetadataRepository.VersionState.DESTROYED,metadata.version(20,1).state());
        assertFalse(vault.confirm(staged.secretRef(),20,1));assertTrue(metadata.destroyedReferences().contains(staged.secretRef()));
        assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_provider_secret_version set state='AVAILABLE',destruction_id=null,destroyed_at=null where secret_ref=?",staged.secretRef()));
    }

    @Test void onlyCommandClaimAndAcceptedOperationProtectStagingFromOrphanCollection() {
        Metadata onlyClaim=stage(1); store.tx(()-> {store.lockInstance();metadata.register(onlyClaim);return null;});
        store.reserveCommand(actor,onlyClaim.commandId(),"AI_CREDENTIAL_REPLACE","20",Map.of("secretRef",onlyClaim.secretRef()));
        assertEquals(1,metadata.references(20,1,null).commands());
        assertCode("REFERENCE_IN_USE",()->store.tx(()-> {metadata.reserveDestruction(onlyClaim.secretRef(),UUID.randomUUID().toString());return null;}));
        Metadata accepted=stage(2); String operation=accept(accepted); assertEquals(1,metadata.references(20,2,null).operations());
        assertCode("REFERENCE_IN_USE",()->store.tx(()-> {metadata.reserveDestruction(accepted.secretRef(),UUID.randomUUID().toString());return null;}));
        jdbc.update("update enterprise_ai_operation set state='SUCCEEDED' where id=?::uuid",operation);
        Metadata base=stage(99);String baseOperation=accept(base);available(base,baseOperation);
        jdbc.update("update enterprise_ai_operation set state='SUCCEEDED' where id=?::uuid",baseOperation);
        assertFalse(metadata.references(20,99,null).inUse());
        Metadata dependent=vault.stage(new Request(1,1,UUID.randomUUID().toString(),20,new Base(base.secretRef(),99),100,Mutation.REPLACE,List.of(new Field("apiKey",Action.REPLACE,"replacement"))));
        store.tx(()-> {metadata.register(dependent);return null;});
        store.reserveCommand(actor,dependent.commandId(),"AI_CREDENTIAL_REPLACE","20",Map.of("secretRef",dependent.secretRef()));
        assertEquals(1,metadata.references(20,99,null).commands());
        assertCode("REFERENCE_IN_USE",()->store.tx(()-> {metadata.reserveDestruction(base.secretRef(),UUID.randomUUID().toString());return null;}));
        assertCode("CREDENTIAL_DESTRUCTION_IN_PROGRESS",()-> {
            String id=UUID.randomUUID().toString();Metadata orphan=stage(3);
            store.tx(()-> {metadata.register(orphan);metadata.reserveDestruction(orphan.secretRef(),id);return null;});
            store.tx(()-> {metadata.reserveDestruction(orphan.secretRef(),UUID.randomUUID().toString());return null;});
        });
        assertNotNull(operation);
    }

    @Test void restoreUsesPgPendingDestructionCensusAndNeverExposesTheOldBackupValue() throws Exception {
        Metadata staged=stage(1); String operation=accept(staged); available(staged,operation);
        Path backup=temporary.toRealPath().resolve("backup.sealed"); String id=vault.backup(backup);
        store.tx(()-> {store.lockInstance();metadata.reserveDestruction(staged.secretRef(),operation);return null;});
        var restored=volume("restored"); restored.restore(backup,new RestoreAuthority(id,metadata.destroyedReferences()));
        assertFalse(restored.confirm(staged.secretRef(),20,1)); assertEquals(State.DESTROYED,restored.inspect(staged.secretRef()).state());
    }

    private Metadata stage(long version) {return vault.stage(new Request(1,1,UUID.randomUUID().toString(),20,null,version,Mutation.REPLACE,List.of(new Field("apiKey",Action.REPLACE,SECRET))));}
    private String accept(Metadata staged) {
        String operation=UUID.randomUUID().toString(),origin=UUID.randomUUID().toString();
        store.command(actor,staged.commandId(),"AI_CREDENTIAL_REPLACE","20",Map.of("secretRef",staged.secretRef()),()-> {
            metadata.register(staged);
            jdbc.update("insert into enterprise_ai_origin_session(ref,token_fingerprint,actor_id,auth_version,expires_at,last_activity) values (?::uuid,?,1,1,now()+interval '1 hour',now())",origin,UUID.randomUUID().toString().replace("-","")+"a".repeat(32));
            jdbc.update("insert into enterprise_ai_operation(id,origin_command_id,actor_id,actor_login,actor_auth_version,origin_session_ref,kind,target_type,target_id,phase,intent) values (?::uuid,?,1,'fixture.admin',1,?::uuid,'CREDENTIAL_REPLACE','PROVIDER',20,'VERIFYING_SECRET',?::jsonb)",
                operation,staged.commandId(),origin,JSON.writeValueAsString(Map.of("providerId","20","credentialVersion",String.valueOf(staged.credentialVersion()),"secretRef",staged.secretRef())));
            metadata.bind(staged.commandId(),operation);return Map.of("operationId",operation);
        });return operation;
    }
    private void available(Metadata staged,String operation) {store.tx(()-> {store.lockInstance();metadata.available(staged.secretRef(),operation);return null;});}
    private EncryptedVolumeSecretStore volume(String name) throws Exception {return new EncryptedVolumeSecretStore(JSON,temporary.toRealPath().resolve(name).toString(),"a","a:"+AES,"f","f:"+FP);}
    private long count(String table) {return Objects.requireNonNull(jdbc.queryForObject("select count(*) from "+table,Long.class));}
    private static String key(int value) {byte[] bytes=new byte[32];Arrays.fill(bytes,(byte)value);return Base64.getEncoder().encodeToString(bytes);}
    private static void assertCode(String code,org.junit.jupiter.api.function.Executable action) {assertEquals(code,assertThrows(EnterpriseException.class,action).code());}
}
