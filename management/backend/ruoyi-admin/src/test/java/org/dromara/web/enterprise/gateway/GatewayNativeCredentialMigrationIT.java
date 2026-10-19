package org.dromara.web.enterprise.gateway;

import org.junit.jupiter.api.*;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.junit.jupiter.*;
import org.testcontainers.utility.MountableFile;
import java.nio.file.Path;
import java.util.UUID;
import static org.junit.jupiter.api.Assertions.*;

/** Real V027-to-V028 runner: retained legacy binding is not automatically granted a lease or credential. */
@Tag("integration") @Testcontainers
class GatewayNativeCredentialMigrationIT {
    @Container static final GenericContainer<?> postgres=new GenericContainer<>("postgres:17-alpine")
        .withEnv("POSTGRES_DB","migration_test").withEnv("POSTGRES_USER","migration_test").withEnv("POSTGRES_PASSWORD",UUID.randomUUID().toString())
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise").toAbsolutePath().normalize()),"/opt/enterprise-database")
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n",2));
    private String database,directory,history,legacy,control;
    @BeforeEach void baseline() throws Exception {
        database="credential_"+UUID.randomUUID().toString().replace("-","");directory="/tmp/"+database;assertEquals(0,postgres.execInContainer("createdb","-U","migration_test",database).getExitCode());
        var prepare=new StringBuilder("mkdir -p "+directory+"/migrations && cp /opt/enterprise-database/migrate.sh "+directory+"/ && cp");for(int i=1;i<=27;i++)prepare.append(" /opt/enterprise-database/migrations/V%03d__*.sql".formatted(i));
        prepare.append(" ").append(directory).append("/migrations/ && ").append(environment()).append(" bash ").append(directory).append("/migrate.sh");var result=shell(prepare.toString());assertEquals(0,result.getExitCode(),result.getStderr());
        sql("""
            begin;
            insert into enterprise_ai_provider(id,name,current_config_version) values(20,'legacy',1);
            insert into enterprise_ai_provider_config_revision(provider_id,revision,protocol_profile_id,endpoint) values(20,1,'OPENAI_CHAT_COMPLETIONS_V1','https://legacy.test');
            insert into enterprise_ai_model(id,alias,display_name) values(100,'legacy','历史模型');
            insert into enterprise_ai_model_revision(model_id,revision,provider_id,provider_config_version,config_digest,snapshot) values(100,1,20,1,repeat('a',64),'{}');
            insert into enterprise_ai_task(id,instance_id,subject_type,subject_id,created_session_ref,created_instance_id) values('00000000-0000-0000-0000-000000000001',1,'USER','1',gen_random_uuid(),gen_random_uuid());
            insert into enterprise_ai_generation(task_id,generation,session_ref,execution_instance_id,model_id,model_revision,policy_epoch,state) values('00000000-0000-0000-0000-000000000001',1,gen_random_uuid(),gen_random_uuid(),100,1,1,'READY');
            insert into enterprise_ai_binding(id,task_id,generation,model_id,model_revision,purpose,state) values('00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000001',1,100,1,'BUSINESS','ACTIVE');
            commit;
            """);
        history=sql("select string_agg(version||':'||checksum,',' order by version) from enterprise_schema_history");legacy=sql("select row_to_json(b)::text from enterprise_ai_binding b");control=sql("select pg_get_functiondef('enterprise_ai_binding_lease_guard()'::regprocedure)");
        assertEquals(0,shell("cp /opt/enterprise-database/migrations/V028__ai_native_credential_intents.sql "+directory+"/migrations/").getExitCode());
    }
    @Test void upgradeAndRepeatPreserveLegacyBindingAndLeaseChecksumsWithoutGrantingCredentialOrDelivery(){migrate();migrate();preserved();assertEquals("28",sql("select count(*) from enterprise_schema_history"));
        assertEquals("0",sql("select count(*) from enterprise_ai_native_credential"));assertEquals("0",sql("select count(*) from enterprise_ai_native_delivery"));assertEquals("1:1:1",sql("select version||':'||policy_epoch||':'||catalog_version from enterprise_ai_control_state"));
        assertTrue(sql("select pg_get_functiondef('enterprise_ai_binding_lease_guard()'::regprocedure)").contains("PENDING"));}
    @Test void lateDdlConflictRollsBackNativeTablesAndPendingLeaseGuardThenRetryRetainsOriginalHistory(){
        sql("create function enterprise_ai_native_history_guard() returns trigger language plpgsql as $$begin return new;end$$");var result=shell(environment()+" bash "+directory+"/migrate.sh");assertNotEquals(0,result.getExitCode());
        assertEquals(history,sql("select string_agg(version||':'||checksum,',' order by version) from enterprise_schema_history"));assertEquals(control,sql("select pg_get_functiondef('enterprise_ai_binding_lease_guard()'::regprocedure)"));
        assertEquals("0",sql("select count(*) from pg_tables where schemaname='public' and tablename in ('enterprise_ai_native_credential','enterprise_ai_native_delivery','enterprise_ai_native_credential_event','enterprise_ai_native_delivery_event')"));
        sql("drop function enterprise_ai_native_history_guard()");migrate();migrate();preserved();
    }
    private void preserved(){assertEquals(history,sql("select string_agg(version||':'||checksum,',' order by version) from enterprise_schema_history where version<>'V028'"));assertEquals(legacy,sql("select row_to_json(b)::text from enterprise_ai_binding b"));}
    private String environment(){return "POSTGRES_HOST=/var/run/postgresql POSTGRES_DB="+database;}
    private void migrate(){var result=shell(environment()+" bash "+directory+"/migrate.sh");assertEquals(0,result.getExitCode(),result.getStderr());}
    private org.testcontainers.containers.Container.ExecResult shell(String sql){try{return postgres.execInContainer("bash","-c",sql);}catch(Exception failure){throw new IllegalStateException(failure);}}
    private String sql(String statement){try{var result=postgres.execInContainer("psql","-X","-At","-v","ON_ERROR_STOP=1","-U","migration_test","-d",database,"-c",statement);assertEquals(0,result.getExitCode(),result.getStderr());return result.getStdout().strip();}catch(Exception failure){throw new IllegalStateException(failure);}}
}
