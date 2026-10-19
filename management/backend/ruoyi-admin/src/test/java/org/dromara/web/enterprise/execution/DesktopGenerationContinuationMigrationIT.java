package org.dromara.web.enterprise.execution;

import org.junit.jupiter.api.*;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.junit.jupiter.*;
import org.testcontainers.utility.MountableFile;
import java.nio.file.Path;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;

/** V057-to-V058 upgrade/repeat and transactional DDL rollback. No identity, Key, qualification or dispatch is provisioned. */
@Tag("integration") @Testcontainers
class DesktopGenerationContinuationMigrationIT {
    @Container static final GenericContainer<?> postgres=new GenericContainer<>("postgres:17-alpine")
        .withEnv("POSTGRES_DB","generation_continuation_upgrade").withEnv("POSTGRES_USER","generation_continuation_upgrade").withEnv("POSTGRES_PASSWORD",UUID.randomUUID().toString())
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise").toAbsolutePath().normalize()),"/opt/enterprise-database")
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n",2));
    private String database,directory,history;private final Map<String,String> originals=new LinkedHashMap<>();
    @BeforeEach void baseline() throws Exception {
        database="generation_continuation_upgrade_"+UUID.randomUUID().toString().replace("-","");directory="/tmp/"+database;
        assertEquals(0,postgres.execInContainer("createdb","-U","generation_continuation_upgrade",database).getExitCode());
        var prepare=new StringBuilder("mkdir -p "+directory+"/migrations && cp /opt/enterprise-database/migrate.sh "+directory+"/ && cp");
        for(int i=1;i<=57;i++)prepare.append(" /opt/enterprise-database/migrations/V%03d__*.sql".formatted(i));
        prepare.append(" ").append(directory).append("/migrations/ && ").append(environment()).append(" bash ").append(directory).append("/migrate.sh");
        var result=shell(prepare.toString());assertEquals(0,result.getExitCode(),result.getStderr());
        history=sql("select string_agg(version||':'||checksum,',' order by version) from enterprise_schema_history");originals.clear();
        for(String table:List.of("enterprise_ai_control_state","enterprise_ai_desktop_identity","enterprise_ai_native_budget_control"))originals.put(table,sql("select coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text),'[]'::jsonb)::text from "+table+" t"));
        assertEquals(0,shell("cp /opt/enterprise-database/migrations/V058__ai_desktop_generation_continuation.sql "+directory+"/migrations/").getExitCode());
    }
    @Test void upgradeAndRepeatPreserveEveryOriginalRowWithoutOpeningANewGeneration(){
        migrate();migrate();preserved();assertEquals("58",sql("select count(*) from enterprise_schema_history"));
        for(String table:List.of("enterprise_ai_task","enterprise_ai_generation","enterprise_ai_generation_preparation","enterprise_ai_native_credential","enterprise_ai_native_request_hold","enterprise_ai_native_turn_activation","enterprise_ai_generation_closure_receipt"))assertEquals("0",sql("select count(*) from "+table));
        assertEquals("1",sql("select count(*) from information_schema.columns where table_name='enterprise_ai_generation_preparation' and column_name='predecessor_closure_operation_id'"));
        assertEquals("t",sql("select to_regclass('enterprise_ai_generation_distinct_native_turn') is not null"));
        assertEquals("1",sql("select count(*) from pg_trigger where tgname='enterprise_ai_generation_continuation_complete'"));
    }
    @Test void lateFunctionCollisionRollsBackAllConstraintsPointerAndAuthorityFunctions(){
        var functions=new LinkedHashMap<String,String>();
        for(String name:List.of("enterprise_ai_task_pointer_guard()","enterprise_ai_task_generation_tracking()","enterprise_ai_generation_preparation_guard()","enterprise_ai_prepared_generation_guard()","enterprise_ai_prepared_credential_source_is_current(uuid)","enterprise_ai_native_turn_hold_source_is_current(uuid,boolean)"))functions.put(name,sql("select pg_get_functiondef('"+name+"'::regprocedure)"));
        String constraints=sql("select string_agg(conname||':'||pg_get_constraintdef(oid),',' order by conname) from pg_constraint where conrelid in ('enterprise_ai_generation_preparation'::regclass,'enterprise_ai_generation_control_receipt'::regclass)");
        sql("create function enterprise_ai_generation_continuation_complete() returns trigger language plpgsql as $$ begin raise exception 'original sentinel'; end $$");
        var failure=shell(environment()+" bash "+directory+"/migrate.sh");assertNotEquals(0,failure.getExitCode());assertTrue(failure.getStderr().contains("enterprise_ai_generation_continuation_complete"));preserved();
        assertEquals("57",sql("select count(*) from enterprise_schema_history"));functions.forEach((name,value)->assertEquals(value,sql("select pg_get_functiondef('"+name+"'::regprocedure)"),name));
        assertEquals(constraints,sql("select string_agg(conname||':'||pg_get_constraintdef(oid),',' order by conname) from pg_constraint where conrelid in ('enterprise_ai_generation_preparation'::regclass,'enterprise_ai_generation_control_receipt'::regclass)"));
        assertEquals("0",sql("select count(*) from information_schema.columns where table_name='enterprise_ai_generation_preparation' and column_name='predecessor_closure_operation_id'"));
        assertEquals("f",sql("select to_regclass('enterprise_ai_generation_distinct_native_turn') is not null"));assertEquals("f",sql("select to_regprocedure('enterprise_ai_generation_prior_closed(uuid,bigint,text)') is not null"));
        sql("drop function enterprise_ai_generation_continuation_complete()");migrate();migrate();preserved();
    }
    private void preserved(){assertEquals(history,sql("select string_agg(version||':'||checksum,',' order by version) from enterprise_schema_history where version<>'V058'"));originals.forEach((table,value)->assertEquals(value,sql("select coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text),'[]'::jsonb)::text from "+table+" t"),table));}
    private String environment(){return "POSTGRES_HOST=/var/run/postgresql POSTGRES_DB="+database;}
    private void migrate(){var result=shell(environment()+" bash "+directory+"/migrate.sh");assertEquals(0,result.getExitCode(),result.getStderr());}
    private org.testcontainers.containers.Container.ExecResult shell(String command){try{return postgres.execInContainer("bash","-c",command);}catch(Exception failure){throw new IllegalStateException(failure);}}
    private String sql(String statement){try{var result=postgres.execInContainer("psql","-X","-At","-v","ON_ERROR_STOP=1","-U","generation_continuation_upgrade","-d",database,"-c",statement);assertEquals(0,result.getExitCode(),result.getStderr());return result.getStdout().strip();}catch(Exception failure){throw new IllegalStateException(failure);}}
}
