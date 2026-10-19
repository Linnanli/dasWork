package org.dromara.web.enterprise.execution;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.utility.MountableFile;
import java.nio.file.Path;
import java.util.UUID;
import static org.junit.jupiter.api.Assertions.*;

/** Real V029-to-V030 upgrade preserves historical authority without manufacturing execution evidence. */
@Tag("integration")
@Testcontainers
class ExecutionInstanceMigrationIT {
    @Container
    static final GenericContainer<?> postgres = new GenericContainer<>("postgres:17-alpine")
        .withEnv("POSTGRES_DB","migration_test").withEnv("POSTGRES_USER","migration_test")
        .withEnv("POSTGRES_PASSWORD",UUID.randomUUID().toString())
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise").toAbsolutePath().normalize()),"/opt/enterprise-database")
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n",2));
    private String database,directory,history,desktop,web,identity,control;
    @BeforeEach void baseline() throws Exception {
        database="proof_"+UUID.randomUUID().toString().replace("-","");directory="/tmp/"+database;
        assertEquals(0,postgres.execInContainer("createdb","-U","migration_test",database).getExitCode());
        var prepare=new StringBuilder("mkdir -p "+directory+"/migrations && cp /opt/enterprise-database/migrate.sh "+directory+"/ && cp");
        for(int i=1;i<=29;i++)prepare.append(" /opt/enterprise-database/migrations/V%03d__*.sql".formatted(i));
        prepare.append(" ").append(directory).append("/migrations/ && ").append(environment()).append(" bash ").append(directory).append("/migrate.sh");
        var result=shell(prepare.toString());assertEquals(0,result.getExitCode(),result.getStderr());
        sql("""
            insert into sys_user(user_id,user_name,nick_name) values(42,'historical.desktop','Historical Desktop');
            insert into enterprise_ai_origin_session(ref,token_fingerprint,actor_id,auth_version,expires_at,last_activity)
            values ('00000000-0000-4000-8000-000000000001',repeat('a',64),42,1,clock_timestamp()+interval '8 hours',clock_timestamp());
            with moment as materialized (select clock_timestamp() now)
            insert into enterprise_ai_desktop_session(ref,instance_id,token_fingerprint,actor_id,auth_version,credential_generation,purpose,issued_at,expires_at)
            select '00000000-0000-4000-8000-000000000002',1,repeat('b',64),42,1,0,'NORMAL',now,now+interval '8 hours' from moment
            """);
        history=sql("select string_agg(version||':'||checksum,',' order by version) from enterprise_schema_history");
        desktop=sql("select row_to_json(s)::text from enterprise_ai_desktop_session s");
        web=sql("select row_to_json(s)::text from enterprise_ai_origin_session s");
        identity=sql("select row_to_json(s)::text from enterprise_ai_desktop_identity s");
        control=sql("select row_to_json(s)::text from enterprise_ai_control_state s");
        assertEquals(0,shell("cp /opt/enterprise-database/migrations/V030__ai_execution_instance_proof.sql "+directory+"/migrations/").getExitCode());
    }
    @Test void upgradeAndRepeatPreserveAuthoritiesWithoutRegisteringInstances() {
        migrate();migrate();preserved();
        assertEquals("30",sql("select count(*) from enterprise_schema_history"));
        assertEquals("0",sql("select count(*) from enterprise_ai_execution_challenge"));
        assertEquals("0",sql("select count(*) from enterprise_ai_execution_instance"));
        assertEquals("0",sql("select count(*) from enterprise_ai_native_credential"));
    }
    @Test void lateDdlConflictRollsBackTablesAndGuardsBeforeRetry() {
        sql("create function enterprise_ai_execution_instance_guard() returns trigger language plpgsql as $$begin return new;end$$");
        var result=shell(environment()+" bash "+directory+"/migrate.sh");assertNotEquals(0,result.getExitCode());
        assertEquals(history,sql("select string_agg(version||':'||checksum,',' order by version) from enterprise_schema_history"));
        assertEquals("0",sql("select count(*) from pg_tables where schemaname='public' and tablename in ('enterprise_ai_execution_challenge','enterprise_ai_execution_instance')"));
        assertEquals("0",sql("select count(*) from pg_proc where proname='enterprise_ai_execution_challenge_guard'"));
        sql("drop function enterprise_ai_execution_instance_guard()");migrate();migrate();preserved();
    }
    private void preserved() {
        assertEquals(history,sql("select string_agg(version||':'||checksum,',' order by version) from enterprise_schema_history where version<>'V030'"));
        assertEquals(desktop,sql("select row_to_json(s)::text from enterprise_ai_desktop_session s"));
        assertEquals(web,sql("select row_to_json(s)::text from enterprise_ai_origin_session s"));
        assertEquals(identity,sql("select row_to_json(s)::text from enterprise_ai_desktop_identity s"));
        assertEquals(control,sql("select row_to_json(s)::text from enterprise_ai_control_state s"));
    }
    private String environment(){return "POSTGRES_HOST=/var/run/postgresql POSTGRES_DB="+database;}
    private void migrate(){var result=shell(environment()+" bash "+directory+"/migrate.sh");assertEquals(0,result.getExitCode(),result.getStderr());}
    private org.testcontainers.containers.Container.ExecResult shell(String command){try{return postgres.execInContainer("bash","-c",command);}catch(Exception failure){throw new IllegalStateException(failure);}}
    private String sql(String statement){try{var result=postgres.execInContainer("psql","-X","-At","-v","ON_ERROR_STOP=1","-U","migration_test","-d",database,"-c",statement);assertEquals(0,result.getExitCode(),result.getStderr());return result.getStdout().strip();}catch(Exception failure){throw new IllegalStateException(failure);}}
}
