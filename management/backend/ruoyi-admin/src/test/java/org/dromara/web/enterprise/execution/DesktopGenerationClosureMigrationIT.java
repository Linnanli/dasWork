package org.dromara.web.enterprise.execution;

import org.junit.jupiter.api.*;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.junit.jupiter.*;
import org.testcontainers.utility.MountableFile;
import java.nio.file.Path;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;

/** V056-to-V057 upgrade/repeat and transactional DDL rollback. No identity, Key, qualification or dispatch is provisioned. */
@Tag("integration") @Testcontainers
class DesktopGenerationClosureMigrationIT {
    @Container static final GenericContainer<?> postgres=new GenericContainer<>("postgres:17-alpine")
        .withEnv("POSTGRES_DB","generation_closure_upgrade").withEnv("POSTGRES_USER","generation_closure_upgrade").withEnv("POSTGRES_PASSWORD",UUID.randomUUID().toString())
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise").toAbsolutePath().normalize()),"/opt/enterprise-database")
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n",2));
    private String database,directory,history;private final Map<String,String> originals=new LinkedHashMap<>();
    @BeforeEach void baseline() throws Exception {
        database="generation_closure_upgrade_"+UUID.randomUUID().toString().replace("-","");directory="/tmp/"+database;
        assertEquals(0,postgres.execInContainer("createdb","-U","generation_closure_upgrade",database).getExitCode());
        var prepare=new StringBuilder("mkdir -p "+directory+"/migrations && cp /opt/enterprise-database/migrate.sh "+directory+"/ && cp");
        for(int i=1;i<=56;i++)prepare.append(" /opt/enterprise-database/migrations/V%03d__*.sql".formatted(i));
        prepare.append(" ").append(directory).append("/migrations/ && ").append(environment()).append(" bash ").append(directory).append("/migrate.sh");
        var result=shell(prepare.toString());assertEquals(0,result.getExitCode(),result.getStderr());
        history=sql("select string_agg(version||':'||checksum,',' order by version) from enterprise_schema_history");originals.clear();
        for(String table:List.of("enterprise_ai_control_state","enterprise_ai_desktop_identity","enterprise_ai_native_budget_control"))originals.put(table,sql("select coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text),'[]'::jsonb)::text from "+table+" t"));
        assertEquals(0,shell("cp /opt/enterprise-database/migrations/V057__ai_desktop_generation_closure.sql "+directory+"/migrations/").getExitCode());
    }
    @Test void upgradeAndRepeatRetainHistoryAndCreateNoAdmissionAuthority(){
        migrate();migrate();preserved();assertEquals("57",sql("select count(*) from enterprise_schema_history"));
        for(String table:List.of("enterprise_ai_native_request_hold","enterprise_ai_native_request_hold_event","enterprise_ai_native_credential","enterprise_ai_request","enterprise_ai_attempt","enterprise_ai_gateway_service_identity"))assertEquals("0",sql("select count(*) from "+table));
        assertEquals("0",sql("select count(*) from enterprise_ai_generation_closure_challenge"));
        assertEquals("0",sql("select count(*) from enterprise_ai_generation_closure_receipt"));
    }
    @Test void lateFunctionCollisionRestoresNamespaceAndAllHistory(){
        String clock=sql("select pg_get_functiondef('enterprise_ai_task_clock_guard()'::regprocedure)");String namespace=sql("select pg_get_functiondef('enterprise_ai_control_operation_namespace_guard()'::regprocedure)");
        sql("create function enterprise_ai_generation_closure_complete() returns trigger language plpgsql as $$ begin raise exception 'original sentinel'; end $$");String sentinel=sql("select pg_get_functiondef('enterprise_ai_generation_closure_complete()'::regprocedure)");
        var failure=shell(environment()+" bash "+directory+"/migrate.sh");assertNotEquals(0,failure.getExitCode());assertTrue(failure.getStderr().contains("enterprise_ai_generation_closure_complete"));preserved();
        assertEquals("56",sql("select count(*) from enterprise_schema_history"));assertEquals(clock,sql("select pg_get_functiondef('enterprise_ai_task_clock_guard()'::regprocedure)"));assertEquals("0",sql("select count(*) from information_schema.columns where table_name='enterprise_ai_task_generation_clock' and column_name in ('closed_at','closure_operation_id')"));assertEquals(namespace,sql("select pg_get_functiondef('enterprise_ai_control_operation_namespace_guard()'::regprocedure)"));
        assertEquals("f",sql("select to_regclass('enterprise_ai_generation_closure_challenge') is not null"));
        assertEquals("f",sql("select to_regclass('enterprise_ai_generation_closure_receipt') is not null"));
        assertEquals("f",sql("select to_regprocedure('enterprise_ai_generation_closure_error(uuid)') is not null"));
        assertEquals(sentinel,sql("select pg_get_functiondef('enterprise_ai_generation_closure_complete()'::regprocedure)"));
        sql("drop function enterprise_ai_generation_closure_complete()");migrate();migrate();preserved();
    }
    private void preserved(){assertEquals(history,sql("select string_agg(version||':'||checksum,',' order by version) from enterprise_schema_history where version<>'V057'"));originals.forEach((table,value)->assertEquals(value,sql("select coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text),'[]'::jsonb)::text from "+table+" t"),table));}
    private String environment(){return "POSTGRES_HOST=/var/run/postgresql POSTGRES_DB="+database;}
    private void migrate(){var result=shell(environment()+" bash "+directory+"/migrate.sh");assertEquals(0,result.getExitCode(),result.getStderr());}
    private org.testcontainers.containers.Container.ExecResult shell(String command){try{return postgres.execInContainer("bash","-c",command);}catch(Exception failure){throw new IllegalStateException(failure);}}
    private String sql(String statement){try{var result=postgres.execInContainer("psql","-X","-At","-v","ON_ERROR_STOP=1","-U","generation_closure_upgrade","-d",database,"-c",statement);assertEquals(0,result.getExitCode(),result.getStderr());return result.getStdout().strip();}catch(Exception failure){throw new IllegalStateException(failure);}}
}
