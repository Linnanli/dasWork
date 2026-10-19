package org.dromara.web.enterprise.credential;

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

/** Bounded V011 -> V012 upgrade and whole-file rollback; never invents material for legacy pointers. */
@Tag("integration")
@Testcontainers
class AiSecretMigrationIT {
    private String database;
    @Container static final GenericContainer<?> postgres=new GenericContainer<>("postgres:17-alpine")
        .withEnv("POSTGRES_DB","migration_test").withEnv("POSTGRES_USER","migration_test").withEnv("POSTGRES_PASSWORD",UUID.randomUUID().toString())
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise").toAbsolutePath().normalize()),"/opt/enterprise-database")
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n",2));
    @BeforeEach void baseline() throws Exception {
        database="secret_"+UUID.randomUUID().toString().replace("-","");
        assertEquals(0,postgres.execInContainer("createdb","-U","migration_test",database).getExitCode());
        assertEquals(0,shell("mkdir -p /tmp/secret-baseline/migrations && cp /opt/enterprise-database/migrate.sh /tmp/secret-baseline/ && "
            +"cp /opt/enterprise-database/migrations/V00[1-9]__*.sql /opt/enterprise-database/migrations/V01[01]__*.sql /tmp/secret-baseline/migrations/ && "+environment()+" bash /tmp/secret-baseline/migrate.sh").getExitCode());
        assertEquals(0,shell("mkdir -p /tmp/secret-target/migrations && cp /opt/enterprise-database/migrate.sh /tmp/secret-target/ && "
            +"cp /opt/enterprise-database/migrations/V00[1-9]__*.sql /opt/enterprise-database/migrations/V01[012]__*.sql /tmp/secret-target/migrations/").getExitCode());
        sql("insert into sys_user(user_id,user_name,nick_name,account_status) values (7,'legacy.user','历史用户','PENDING'); "
            +"insert into enterprise_command(command_id,actor_id,command_type,target,request_hash,result,command_hash_key_id,hash_algorithm,canonical_version) "
            +"values('original',7,'WRITE','target',repeat('a',64),'{\"saved\":true}'::jsonb,'historical','HMAC_SHA256','COMMAND_JSON_V1')");
    }
    @Test void upgradeAndRepeatPreserveExistingDataAndChecksums() throws Exception {
        String user=sql("select row_to_json(u)::text from sys_user u where user_id=7"),command=sql("select row_to_json(c)::text from enterprise_command c");
        String history=sql("select string_agg(version||':'||checksum,',' order by version) from enterprise_schema_history");
        String control=sql("select row_to_json(c)::text from enterprise_ai_control_state c"); migrate();migrate();
        assertEquals("V001,V002,V003,V004,V005,V006,V007,V008,V009,V010,V011,V012",sql("select string_agg(version,',' order by version) from enterprise_schema_history"));
        assertEquals(user,sql("select row_to_json(u)::text from sys_user u where user_id=7"));assertEquals(command,sql("select row_to_json(c)::text from enterprise_command c"));
        assertEquals(control,sql("select row_to_json(c)::text from enterprise_ai_control_state c"));
        assertEquals(history,sql("select string_agg(version||':'||checksum,',' order by version) from enterprise_schema_history where version<>'V012'"));
        assertEquals("0",sql("select count(*) from enterprise_ai_provider_secret_version"));
    }
    @Test void conflictRollsBackNewFunctionsAndTablesAndUpgradeResumes() throws Exception {
        sql("create table enterprise_ai_provider_secret_version(injected boolean)");
        assertNotEquals(0,shell(environment()+" bash /tmp/secret-target/migrate.sh").getExitCode());
        assertEquals("11",sql("select count(*) from enterprise_schema_history"));
        assertEquals("0",sql("select count(*) from pg_proc where proname='enterprise_ai_secret_fields_valid'"));
        assertEquals("0",sql("select count(*) from pg_tables where schemaname='public' and tablename='enterprise_ai_secret_staging_claim'"));
        assertEquals("1",sql("select count(*) from enterprise_command"));sql("drop table enterprise_ai_provider_secret_version");migrate();
        assertEquals("12",sql("select count(*) from enterprise_schema_history"));assertEquals("1",sql("select count(*) from sys_user where user_id=7"));
    }
    private String environment(){return "POSTGRES_HOST=/var/run/postgresql POSTGRES_DB="+database;}
    private org.testcontainers.containers.Container.ExecResult shell(String script)throws Exception{return postgres.execInContainer("bash","-c",script);}
    private void migrate()throws Exception{assertEquals(0,shell(environment()+" bash /tmp/secret-target/migrate.sh").getExitCode());}
    private String sql(String sql)throws Exception{
        var result=postgres.execInContainer("psql","-X","-At","-v","ON_ERROR_STOP=1","-U","migration_test","-d",database,"-c",sql);
        assertEquals(0,result.getExitCode());return result.getStdout().strip();
    }
}
