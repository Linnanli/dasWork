package org.dromara.web.enterprise.execution;

import org.junit.jupiter.api.*;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.junit.jupiter.*;
import org.testcontainers.utility.MountableFile;
import java.nio.file.Path;
import java.security.KeyPairGenerator;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;

/** Real V035 upgrade/repeat and late DDL rollback. Historical internal rows cannot become Desktop preparation authority. */
@Tag("integration") @Testcontainers
class DesktopGenerationPreparationMigrationIT {
    @Container static final GenericContainer<?> postgres=new GenericContainer<>("postgres:17-alpine")
        .withEnv("POSTGRES_DB","migration_test").withEnv("POSTGRES_USER","migration_test").withEnv("POSTGRES_PASSWORD",UUID.randomUUID().toString())
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise").toAbsolutePath().normalize()),"/opt/enterprise-database")
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n",2));
    private String database,directory,history;
    private final Map<String,String> original=new LinkedHashMap<>();
    @BeforeEach void baseline() throws Exception {
        database="preparation_upgrade_"+UUID.randomUUID().toString().replace("-","");directory="/tmp/"+database;
        assertEquals(0,postgres.execInContainer("createdb","-U","migration_test",database).getExitCode());
        var prepare=new StringBuilder("mkdir -p "+directory+"/migrations && cp /opt/enterprise-database/migrate.sh "+directory+"/ && cp");
        for(int i=1;i<=35;i++)prepare.append(" /opt/enterprise-database/migrations/V%03d__*.sql".formatted(i));
        prepare.append(" ").append(directory).append("/migrations/ && ").append(environment()).append(" bash ").append(directory).append("/migrate.sh");
        var result=shell(prepare.toString());assertEquals(0,result.getExitCode(),result.getStderr());
        sql("""
            begin;
            insert into enterprise_ai_provider(id,name,current_config_version) values(20,'historical-commit-source',1);
            insert into enterprise_ai_provider_config_revision(provider_id,revision,protocol_profile_id,endpoint) values(20,1,'OPENAI_CHAT_COMPLETIONS_V1','https://provider.test/v1');
            insert into enterprise_ai_model(id,alias,display_name) values(100,'historical-commit-source','Historical');
            insert into enterprise_ai_model_revision(model_id,revision,provider_id,provider_config_version,config_digest,snapshot) values(100,1,20,1,repeat('a',64),'{}');
            insert into enterprise_ai_task(id,instance_id,subject_type,subject_id,created_session_ref,created_instance_id)
            values('00000000-0000-4000-8000-000000000005',1,'USER','42','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000004');
            insert into enterprise_ai_generation(task_id,generation,session_ref,execution_instance_id,model_id,model_revision,policy_epoch,state,thread_id)
            values('00000000-0000-4000-8000-000000000005',1,'00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000004',100,1,1,'READY','historical-native');
            commit;
            """);
        history=sql("select string_agg(version||':'||checksum,',' order by version) from enterprise_schema_history");original.clear();
        for(String table:List.of("enterprise_ai_task","enterprise_ai_generation","enterprise_ai_control_state","enterprise_ai_desktop_identity"))original.put(table,sql("select row_to_json(s)::text from "+table+" s"));
        assertEquals(0,shell("cp /opt/enterprise-database/migrations/V036__ai_desktop_generation_preparation.sql "+directory+"/migrations/").getExitCode());
    }
    @Test void upgradeAndRepeatRetainOriginalMetadataWithoutQualificationOrPreparation(){
        migrate();migrate();preserved();assertEquals("36",sql("select count(*) from enterprise_schema_history"));
        for(String table:List.of("enterprise_ai_generation_preparation","enterprise_ai_task_execution_limit","enterprise_ai_task_execution_pointer","enterprise_ai_task_generation_clock","enterprise_ai_desktop_task_owner","enterprise_ai_native_credential","enterprise_ai_binding_lease"))assertEquals("0",sql("select count(*) from "+table));
        assertEquals("5",sql("select count(*) from pg_trigger where tgname in ('enterprise_ai_generation_preparation_control','enterprise_ai_generation_preparation_immutable','enterprise_ai_generation_preparation_origin','enterprise_ai_prepared_generation_origin','enterprise_ai_prepared_generation_complete')"));
        assertTrue(sql("select pg_get_indexdef('enterprise_ai_generation_active'::regclass)").contains("PREPARED"));
    }
    @Test void lateDdlFailureRestoresOriginalStateConstraintIndexFunctionsAndHistory(){
        var originals=new LinkedHashMap<String,String>();
        for(String name:List.of("enterprise_ai_task_clock_guard","enterprise_ai_task_generation_tracking","enterprise_ai_binding_lease_guard","enterprise_ai_generation_receipt_guard"))originals.put(name,function(name));
        String index=sql("select pg_get_indexdef('enterprise_ai_generation_active'::regclass)");
        sql("create constraint trigger enterprise_ai_prepared_generation_complete after insert on enterprise_ai_generation deferrable initially deferred for each row execute function enterprise_ai_task_execution_source_guard()");
        var outcome=shell(environment()+" bash "+directory+"/migrate.sh");assertNotEquals(0,outcome.getExitCode());assertTrue(outcome.getStderr().contains("enterprise_ai_prepared_generation_complete"));
        preserved();originals.forEach((name,value)->assertEquals(value,function(name)));assertEquals(index,sql("select pg_get_indexdef('enterprise_ai_generation_active'::regclass)"));
        assertEquals("f",sql("select to_regclass('enterprise_ai_generation_preparation') is not null"));
        assertEquals("0",sql("select count(*) from information_schema.columns where table_name='enterprise_ai_generation_control_receipt' and column_name='generation'"));
        sql("drop trigger enterprise_ai_prepared_generation_complete on enterprise_ai_generation");migrate();migrate();preserved();
    }
    private String function(String name){return sql("select pg_get_functiondef('"+name+"()'::regprocedure)");}
    private void preserved(){assertEquals(history,sql("select string_agg(version||':'||checksum,',' order by version) from enterprise_schema_history where version<>'V036'"));original.forEach((table,value)->assertEquals(value,sql("select row_to_json(s)::text from "+table+" s"),table));}
    private String environment(){return "POSTGRES_HOST=/var/run/postgresql POSTGRES_DB="+database;}
    private void migrate(){var result=shell(environment()+" bash "+directory+"/migrate.sh");assertEquals(0,result.getExitCode(),result.getStderr());}
    private org.testcontainers.containers.Container.ExecResult shell(String command){try{return postgres.execInContainer("bash","-c",command);}catch(Exception failure){throw new IllegalStateException(failure);}}
    private String sql(String statement){try{var result=postgres.execInContainer("psql","-X","-At","-v","ON_ERROR_STOP=1","-U","migration_test","-d",database,"-c",statement);assertEquals(0,result.getExitCode(),result.getStderr());return result.getStdout().strip();}catch(Exception failure){throw new IllegalStateException(failure);}}
}
