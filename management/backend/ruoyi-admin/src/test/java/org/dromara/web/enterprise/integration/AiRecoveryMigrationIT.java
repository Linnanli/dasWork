package org.dromara.web.enterprise.integration;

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

/** V012 -> V013 preserves original acceptance and credentials; failed DDL rolls back before retry. */
@Tag("integration")
@Testcontainers
class AiRecoveryMigrationIT {
    private String database;
    private final String operation=UUID.randomUUID().toString(),origin=UUID.randomUUID().toString();
    @Container static final GenericContainer<?> postgres=new GenericContainer<>("postgres:17-alpine")
        .withEnv("POSTGRES_DB","migration_test").withEnv("POSTGRES_USER","migration_test").withEnv("POSTGRES_PASSWORD",UUID.randomUUID().toString())
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise").toAbsolutePath().normalize()),"/opt/enterprise-database")
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n",2));
    @BeforeEach void baseline() throws Exception {
        database="recovery_"+UUID.randomUUID().toString().replace("-","");
        assertEquals(0,postgres.execInContainer("createdb","-U","migration_test",database).getExitCode());
        assertEquals(0,shell("mkdir -p /tmp/recovery-baseline/migrations && cp /opt/enterprise-database/migrate.sh /tmp/recovery-baseline/ && "
            +"cp /opt/enterprise-database/migrations/V00[1-9]__*.sql /opt/enterprise-database/migrations/V01[012]__*.sql /tmp/recovery-baseline/migrations/ && "+environment()+" bash /tmp/recovery-baseline/migrate.sh").getExitCode());
        assertEquals(0,shell("mkdir -p /tmp/recovery-target/migrations && cp /opt/enterprise-database/migrate.sh /tmp/recovery-target/ && "
            +"cp /opt/enterprise-database/migrations/V00[1-9]__*.sql /opt/enterprise-database/migrations/V01[0123]__*.sql /tmp/recovery-target/migrations/").getExitCode());
        sql("insert into sys_user(user_id,user_name,nick_name,account_status) values (7,'legacy.user','历史用户','PENDING'); "
            +"insert into enterprise_command(command_id,actor_id,command_type,target,request_hash,result,command_hash_key_id,hash_algorithm,canonical_version) "
            +"values('original',7,'WRITE','target',repeat('a',64),'{\"saved\":true}'::jsonb,'historical','HMAC_SHA256','COMMAND_JSON_V1')");
        sql("insert into enterprise_ai_origin_session(ref,token_fingerprint,actor_id,auth_version,expires_at,last_activity) values ('"+origin+"',repeat('a',64),7,1,now()+interval '1 hour',now()); "
            +"insert into enterprise_ai_operation(id,origin_command_id,actor_id,actor_login,actor_auth_version,origin_session_ref,kind,target_type,target_id,phase,intent,state) "
            +"values('"+operation+"','original',7,'legacy.user',1,'"+origin+"','CREDENTIAL_REPLACE','PROVIDER',42,'VERIFYING_SECRET','{}','RECOVERY_REQUIRED')");
    }
    @Test void upgradeAndRepeatPreserveExistingDataAndChecksums() throws Exception {
        String user=sql("select row_to_json(u)::text from sys_user u where user_id=7"),command=sql("select row_to_json(c)::text from enterprise_command c");
        String history=sql("select string_agg(version||':'||checksum,',' order by version) from enterprise_schema_history");
        String acceptance=sql("select row_to_json(o)::text from enterprise_ai_operation o"),session=sql("select row_to_json(s)::text from enterprise_ai_origin_session s");
        String control=sql("select row_to_json(c)::text from enterprise_ai_control_state c"); migrate();migrate();
        assertEquals("V001,V002,V003,V004,V005,V006,V007,V008,V009,V010,V011,V012,V013",sql("select string_agg(version,',' order by version) from enterprise_schema_history"));
        assertEquals(user,sql("select row_to_json(u)::text from sys_user u where user_id=7"));assertEquals(command,sql("select row_to_json(c)::text from enterprise_command c"));
        assertEquals(control,sql("select row_to_json(c)::text from enterprise_ai_control_state c"));
        assertEquals(acceptance,sql("select row_to_json(o)::text from enterprise_ai_operation o"));assertEquals(session,sql("select row_to_json(s)::text from enterprise_ai_origin_session s"));
        assertEquals(history,sql("select string_agg(version||':'||checksum,',' order by version) from enterprise_schema_history where version<>'V013'"));
        assertEquals("0",sql("select count(*) from enterprise_ai_operation_authorization"));
    }
    @Test void conflictRollsBackNewFunctionsAndTablesAndUpgradeResumes() throws Exception {
        sql("create table enterprise_ai_operation_authorization(injected boolean)");
        assertNotEquals(0,shell(environment()+" bash /tmp/recovery-target/migrate.sh").getExitCode());
        assertEquals("12",sql("select count(*) from enterprise_schema_history"));
        assertEquals("0",sql("select count(*) from pg_proc where proname='enterprise_ai_authorization_guard'"));
        assertEquals("0",sql("select count(*) from pg_trigger where tgname='enterprise_ai_operation_identity_guard'"));
        assertEquals("1",sql("select count(*) from enterprise_command"));sql("drop table enterprise_ai_operation_authorization");migrate();
        assertEquals("13",sql("select count(*) from enterprise_schema_history"));assertEquals("1",sql("select count(*) from sys_user where user_id=7"));
    }
    private String environment(){return "POSTGRES_HOST=/var/run/postgresql POSTGRES_DB="+database;}
    private org.testcontainers.containers.Container.ExecResult shell(String script)throws Exception{return postgres.execInContainer("bash","-c",script);}
    private void migrate()throws Exception{assertEquals(0,shell(environment()+" bash /tmp/recovery-target/migrate.sh").getExitCode());}
    private String sql(String sql)throws Exception{
        var result=postgres.execInContainer("psql","-X","-At","-v","ON_ERROR_STOP=1","-U","migration_test","-d",database,"-c",sql);
        assertEquals(0,result.getExitCode());return result.getStdout().strip();
    }
}
