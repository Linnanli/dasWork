package org.dromara.web.enterprise.execution;

import org.junit.jupiter.api.*;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.utility.MountableFile;
import java.nio.file.Path;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;

/** Actual V033 runner upgrade/rollback. Historical PG fixtures never establish Desktop runtime qualification or execution authority. */
@Tag("integration")
@Testcontainers
class TaskExecutionLimitMigrationIT {
    @Container static final GenericContainer<?> postgres=new GenericContainer<>("postgres:17-alpine")
        .withEnv("POSTGRES_DB","migration_test").withEnv("POSTGRES_USER","migration_test").withEnv("POSTGRES_PASSWORD",UUID.randomUUID().toString())
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise").toAbsolutePath().normalize()),"/opt/enterprise-database")
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n",2));
    private String database,directory,history;
    private final Map<String,String> original=new LinkedHashMap<>();
    @BeforeEach void baseline() throws Exception {
        database="limits_"+UUID.randomUUID().toString().replace("-","");directory="/tmp/"+database;
        assertEquals(0,postgres.execInContainer("createdb","-U","migration_test",database).getExitCode());
        var prepare=new StringBuilder("mkdir -p "+directory+"/migrations && cp /opt/enterprise-database/migrate.sh "+directory+"/ && cp");
        for(int i=1;i<=33;i++)prepare.append(" /opt/enterprise-database/migrations/V%03d__*.sql".formatted(i));
        prepare.append(" ").append(directory).append("/migrations/ && ").append(environment()).append(" bash ").append(directory).append("/migrate.sh");
        var result=shell(prepare.toString());assertEquals(0,result.getExitCode(),result.getStderr());
        sql("""
            begin;
            insert into enterprise_ai_provider(id,name,current_config_version) values(20,'historical-limit',1);
            insert into enterprise_ai_provider_config_revision(provider_id,revision,protocol_profile_id,endpoint) values(20,1,'OPENAI_CHAT_COMPLETIONS_V1','https://provider.test/v1');
            insert into enterprise_ai_model(id,alias,display_name) values(100,'historical-limit','Historical');
            insert into enterprise_ai_model_revision(model_id,revision,provider_id,provider_config_version,config_digest,snapshot) values(100,1,20,1,repeat('a',64),'{}');
            insert into enterprise_ai_task(id,instance_id,subject_type,subject_id,created_session_ref,created_instance_id)
            values('00000000-0000-4000-8000-000000000005',1,'USER','42','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000004');
            insert into enterprise_ai_generation(task_id,generation,session_ref,execution_instance_id,model_id,model_revision,policy_epoch,state,thread_id)
            values('00000000-0000-4000-8000-000000000005',1,'00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000004',100,1,1,'READY','historical-native');
            commit;
            """);
        history=sql("select string_agg(version||':'||checksum,',' order by version) from enterprise_schema_history");original.clear();
        for(String table:List.of("enterprise_ai_task","enterprise_ai_generation","enterprise_ai_model_revision","enterprise_ai_control_state","enterprise_ai_desktop_identity"))original.put(table,sql("select row_to_json(s)::text from "+table+" s"));
        assertEquals(0,shell("cp /opt/enterprise-database/migrations/V034__ai_task_execution_limits.sql "+directory+"/migrations/").getExitCode());
    }
    @Test void upgradeAndRepeatPreserveOriginalTaskWithoutManufacturingControlOrRuntimeAuthority() {
        migrate();migrate();preserved();assertEquals("34",sql("select count(*) from enterprise_schema_history"));
        for(String table:List.of("enterprise_ai_task_execution_limit","enterprise_ai_task_execution_pointer","enterprise_ai_task_generation_clock","enterprise_ai_task_attempt_call","enterprise_ai_desktop_task_owner","enterprise_ai_binding","enterprise_ai_native_credential"))assertEquals("0",sql("select count(*) from "+table));
        assertEquals("3",sql("select count(*) from pg_trigger where tgname in ('enterprise_ai_task_generation_lock','enterprise_ai_task_request_lock','enterprise_ai_task_attempt_lock')"));
    }
    @Test void lateDdlFailureRollsBackNewTablesFunctionsAndTriggersOnOriginalTables() {
        sql("create function enterprise_ai_task_execution_source_guard() returns trigger language plpgsql as $$begin return new;end$$");
        assertNotEquals(0,shell(environment()+" bash "+directory+"/migrate.sh").getExitCode());
        assertEquals(history,sql("select string_agg(version||':'||checksum,',' order by version) from enterprise_schema_history"));
        for(String table:List.of("enterprise_ai_task_execution_limit","enterprise_ai_task_execution_pointer","enterprise_ai_task_generation_clock","enterprise_ai_task_attempt_call"))assertEquals("",sql("select to_regclass('public."+table+"')"));
        assertEquals("0",sql("select count(*) from pg_trigger where tgname in ('enterprise_ai_task_generation_lock','enterprise_ai_task_request_lock','enterprise_ai_task_attempt_lock')"));
        assertEquals("0",sql("select count(*) from pg_proc where proname in ('enterprise_ai_task_limit_guard','enterprise_ai_task_generation_tracking','enterprise_ai_task_attempt_limit')"));
        sql("drop function enterprise_ai_task_execution_source_guard()");migrate();migrate();preserved();
    }
    private void preserved(){assertEquals(history,sql("select string_agg(version||':'||checksum,',' order by version) from enterprise_schema_history where version<>'V034'"));original.forEach((table,value)->assertEquals(value,sql("select row_to_json(s)::text from "+table+" s"),table));}
    private String environment(){return "POSTGRES_HOST=/var/run/postgresql POSTGRES_DB="+database;}
    private void migrate(){var result=shell(environment()+" bash "+directory+"/migrate.sh");assertEquals(0,result.getExitCode(),result.getStderr());}
    private org.testcontainers.containers.Container.ExecResult shell(String command){try{return postgres.execInContainer("bash","-c",command);}catch(Exception failure){throw new IllegalStateException(failure);}}
    private String sql(String statement){try{var result=postgres.execInContainer("psql","-X","-At","-v","ON_ERROR_STOP=1","-U","migration_test","-d",database,"-c",statement);assertEquals(0,result.getExitCode(),result.getStderr());return result.getStdout().strip();}catch(Exception failure){throw new IllegalStateException(failure);}}
}
