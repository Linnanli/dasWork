package org.dromara.web.enterprise.model;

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

/** The real V010 -> V011 runner preserves W02 data and resumes after a failed file transaction. */
@Tag("integration")
@Testcontainers
class AiGrantMigrationIT {
    private String database;
    @Container static final GenericContainer<?> postgres=new GenericContainer<>("postgres:17-alpine")
        .withEnv("POSTGRES_DB","migration_test").withEnv("POSTGRES_USER","migration_test").withEnv("POSTGRES_PASSWORD",UUID.randomUUID().toString())
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise").toAbsolutePath().normalize()),"/opt/enterprise-database")
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n",2));
    @BeforeEach void legacy() throws Exception {
        database="grant_"+UUID.randomUUID().toString().replace("-","");
        assertEquals(0,postgres.execInContainer("createdb","-U","migration_test",database).getExitCode());
        assertEquals(0,shell("mkdir -p /tmp/grant-baseline/migrations && cp /opt/enterprise-database/migrate.sh /tmp/grant-baseline/ && "
            +"cp /opt/enterprise-database/migrations/V00[1-9]__*.sql /opt/enterprise-database/migrations/V010__*.sql /tmp/grant-baseline/migrations/ && "+environment()+" bash /tmp/grant-baseline/migrate.sh").getExitCode());
        // The target is bounded too: future T06 migrations must not silently change this upgrade assertion.
        assertEquals(0,shell("mkdir -p /tmp/grant-target/migrations && cp /opt/enterprise-database/migrate.sh /tmp/grant-target/ && "
            +"cp /opt/enterprise-database/migrations/V00[1-9]__*.sql /opt/enterprise-database/migrations/V010__*.sql /opt/enterprise-database/migrations/V011__*.sql /tmp/grant-target/migrations/").getExitCode());
        sql("insert into sys_user(user_id,user_name,nick_name,account_status) values (7,'legacy.user','历史用户','PENDING'); "
            +"insert into enterprise_command(command_id,actor_id,command_type,target,request_hash,result,command_hash_key_id,hash_algorithm,canonical_version) "
            +"values('original',7,'WRITE','target',repeat('a',64),'{\"saved\":true}'::jsonb,'historical','HMAC_SHA256','COMMAND_JSON_V1')");
        sql("update enterprise_instance set organization_version=23 where id=1");
    }
    @Test void upgradeAndRepeatPreserveUsersCommandsAndOriginalChecksums() throws Exception {
        String user=sql("select row_to_json(u)::text from sys_user u where user_id=7");
        String command=sql("select row_to_json(c)::text from enterprise_command c");
        String history=sql("select string_agg(version||':'||checksum,',' order by version) from enterprise_schema_history");
        migrate();migrate();
        assertEquals("V001,V002,V003,V004,V005,V006,V007,V008,V009,V010,V011",sql("select string_agg(version,',' order by version) from enterprise_schema_history"));
        assertEquals(user,sql("select row_to_json(u)::text from sys_user u where user_id=7"));
        assertEquals(command,sql("select row_to_json(c)::text from enterprise_command c"));
        assertEquals(history,sql("select string_agg(version||':'||checksum,',' order by version) from enterprise_schema_history where version<>'V011'"));
        assertEquals("0",sql("select count(*) from enterprise_ai_model_grant"));
        assertEquals("1",sql("select count(*) from enterprise_ai_model_default where instance_id=1 and model_id is null and version=1"));
        assertEquals("1:1:1:23",sql("select version||':'||policy_epoch||':'||catalog_version||':'||organization_version from enterprise_ai_control_state"));
    }
    @Test void conflictingTableRollsBackTheWholeNewFileAndUpgradeCanResume() throws Exception {
        sql("create table enterprise_ai_model_grant (injected boolean)");
        assertNotEquals(0,shell(environment()+" bash /tmp/grant-target/migrate.sh").getExitCode());
        assertEquals("10",sql("select count(*) from enterprise_schema_history"));
        assertEquals("0",sql("select count(*) from information_schema.columns where table_name='enterprise_ai_control_state' and column_name='organization_version'"));
        assertEquals("1",sql("select count(*) from enterprise_command"));sql("drop table enterprise_ai_model_grant");migrate();
        assertEquals("11",sql("select count(*) from enterprise_schema_history"));
        assertEquals("1",sql("select count(*) from sys_user where user_id=7"));
    }
    private String environment(){return "POSTGRES_HOST=/var/run/postgresql POSTGRES_DB="+database;}
    private org.testcontainers.containers.Container.ExecResult shell(String script)throws Exception{return postgres.execInContainer("bash","-c",script);}
    private void migrate()throws Exception{assertEquals(0,shell(environment()+" bash /tmp/grant-target/migrate.sh").getExitCode());}
    private String sql(String sql)throws Exception{
        var result=postgres.execInContainer("psql","-X","-At","-v","ON_ERROR_STOP=1","-U","migration_test","-d",database,"-c",sql);
        assertEquals(0,result.getExitCode());return result.getStdout().strip();
    }
}
