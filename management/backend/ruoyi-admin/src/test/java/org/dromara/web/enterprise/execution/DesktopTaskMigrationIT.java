package org.dromara.web.enterprise.execution;

import org.junit.jupiter.api.*;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.utility.MountableFile;
import java.nio.file.Path;
import java.security.KeyPairGenerator;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;

/** Upgrade preserves V030 evidence and historical tasks without backfilling Desktop task authority. */
@Tag("integration")
@Testcontainers
class DesktopTaskMigrationIT {
    @Container static final GenericContainer<?> postgres=new GenericContainer<>("postgres:17-alpine")
        .withEnv("POSTGRES_DB","migration_test").withEnv("POSTGRES_USER","migration_test").withEnv("POSTGRES_PASSWORD",UUID.randomUUID().toString())
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise").toAbsolutePath().normalize()),"/opt/enterprise-database")
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n",2));
    private String database,directory,history;
    private final Map<String,String> original=new LinkedHashMap<>();
    @BeforeEach void baseline() throws Exception {
        database="tasks_"+UUID.randomUUID().toString().replace("-","");directory="/tmp/"+database;
        assertEquals(0,postgres.execInContainer("createdb","-U","migration_test",database).getExitCode());
        var prepare=new StringBuilder("mkdir -p "+directory+"/migrations && cp /opt/enterprise-database/migrate.sh "+directory+"/ && cp");
        for(int i=1;i<=30;i++)prepare.append(" /opt/enterprise-database/migrations/V%03d__*.sql".formatted(i));
        prepare.append(" ").append(directory).append("/migrations/ && ").append(environment()).append(" bash ").append(directory).append("/migrate.sh");
        var result=shell(prepare.toString());assertEquals(0,result.getExitCode(),result.getStderr());
        String key=Base64.getEncoder().encodeToString(KeyPairGenerator.getInstance("Ed25519").generateKeyPair().getPublic().getEncoded());
        sql("""
            insert into sys_user(user_id,user_name,nick_name) values(42,'historical.task','Historical Task');
            with moment as materialized (select clock_timestamp() now)
            insert into enterprise_ai_desktop_session(ref,instance_id,token_fingerprint,actor_id,auth_version,credential_generation,purpose,issued_at,expires_at)
            select '00000000-0000-4000-8000-000000000001',1,repeat('a',64),42,1,0,'NORMAL',now,now+interval '8 hours' from moment;
            with moment as materialized (select clock_timestamp() now)
            insert into enterprise_ai_execution_challenge(id,session_ref,request_id,execution_instance_id,public_key,key_fingerprint,nonce,issued_at,expires_at)
            select '00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000004','%s','%s',repeat('b',64),now,now+interval '60 seconds' from moment;
            update enterprise_ai_execution_challenge set consumed_at=clock_timestamp();
            insert into enterprise_ai_execution_instance(id,challenge_id,session_ref,public_key,key_fingerprint,registered_at,expires_at)
            select c.execution_instance_id,c.id,c.session_ref,c.public_key,c.key_fingerprint,c.consumed_at,s.expires_at from enterprise_ai_execution_challenge c join enterprise_ai_desktop_session s on s.ref=c.session_ref;
            insert into enterprise_ai_task(id,instance_id,subject_type,subject_id,created_session_ref,created_instance_id)
            values('00000000-0000-4000-8000-000000000005',1,'USER','42','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000004')
            """.formatted(key,ExecutionProof.fingerprint(key)));
        history=sql("select string_agg(version||':'||checksum,',' order by version) from enterprise_schema_history");original.clear();
        for(String table:List.of("enterprise_ai_desktop_session","enterprise_ai_desktop_identity","enterprise_ai_execution_challenge","enterprise_ai_execution_instance","enterprise_ai_task","enterprise_ai_control_state"))original.put(table,sql("select row_to_json(s)::text from "+table+" s"));
        assertEquals(0,shell("cp /opt/enterprise-database/migrations/V031__ai_desktop_task_ownership.sql "+directory+"/migrations/").getExitCode());
    }
    @Test void upgradeAndRepeatPreserveOldTasksWithoutManufacturingOwner() {
        migrate();migrate();preserved();assertEquals("31",sql("select count(*) from enterprise_schema_history"));
        for(String table:newTables())assertEquals("0",sql("select count(*) from "+table));
        assertEquals("0",sql("select count(*) from enterprise_ai_native_credential"));
    }
    @Test void lateDdlFailureRollsBackEveryNewTableFunctionAndMigrationReceipt() {
        sql("create function enterprise_ai_task_create_history_guard() returns trigger language plpgsql as $$begin return new;end$$");
        assertNotEquals(0,shell(environment()+" bash "+directory+"/migrate.sh").getExitCode());
        assertEquals(history,sql("select string_agg(version||':'||checksum,',' order by version) from enterprise_schema_history"));
        for(String table:newTables())assertEquals("",sql("select to_regclass('public."+table+"')"));
        assertEquals("0",sql("select count(*) from pg_proc where proname in ('enterprise_ai_task_create_challenge_guard','enterprise_ai_desktop_task_owner_guard')"));
        sql("drop function enterprise_ai_task_create_history_guard()");migrate();migrate();preserved();
    }
    private List<String> newTables(){return List.of("enterprise_ai_task_create_challenge","enterprise_ai_desktop_task_owner","enterprise_ai_task_thread","enterprise_ai_task_create_receipt");}
    private void preserved(){assertEquals(history,sql("select string_agg(version||':'||checksum,',' order by version) from enterprise_schema_history where version<>'V031'"));original.forEach((table,value)->assertEquals(value,sql("select row_to_json(s)::text from "+table+" s"),table));}
    private String environment(){return "POSTGRES_HOST=/var/run/postgresql POSTGRES_DB="+database;}
    private void migrate(){var result=shell(environment()+" bash "+directory+"/migrate.sh");assertEquals(0,result.getExitCode(),result.getStderr());}
    private org.testcontainers.containers.Container.ExecResult shell(String command){try{return postgres.execInContainer("bash","-c",command);}catch(Exception failure){throw new IllegalStateException(failure);}}
    private String sql(String statement){try{var result=postgres.execInContainer("psql","-X","-At","-v","ON_ERROR_STOP=1","-U","migration_test","-d",database,"-c",statement);assertEquals(0,result.getExitCode(),result.getStderr());return result.getStdout().strip();}catch(Exception failure){throw new IllegalStateException(failure);}}
}
