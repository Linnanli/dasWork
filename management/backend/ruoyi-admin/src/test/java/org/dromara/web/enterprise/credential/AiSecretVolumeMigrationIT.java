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

/** V013 -> V014 keeps previous evidence intact and never automatically binds legacy secret metadata. */
@Tag("integration")
@Testcontainers
class AiSecretVolumeMigrationIT {
    private String database;
    private final String commandId=UUID.randomUUID().toString();
    @Container static final GenericContainer<?> postgres=new GenericContainer<>("postgres:17-alpine")
        .withEnv("POSTGRES_DB","migration_test").withEnv("POSTGRES_USER","migration_test").withEnv("POSTGRES_PASSWORD",UUID.randomUUID().toString())
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise").toAbsolutePath().normalize()),"/opt/enterprise-database")
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n",2));
    @BeforeEach void baseline() throws Exception {
        database="volume_"+UUID.randomUUID().toString().replace("-","");
        assertEquals(0,postgres.execInContainer("createdb","-U","migration_test",database).getExitCode());
        assertEquals(0,shell("mkdir -p /tmp/volume-baseline/migrations && cp /opt/enterprise-database/migrate.sh /tmp/volume-baseline/ && "
            +"cp /opt/enterprise-database/migrations/V00[1-9]__*.sql /opt/enterprise-database/migrations/V01[0123]__*.sql /tmp/volume-baseline/migrations/ && "+environment()+" bash /tmp/volume-baseline/migrate.sh").getExitCode());
        assertEquals(0,shell("mkdir -p /tmp/volume-target/migrations && cp /opt/enterprise-database/migrate.sh /tmp/volume-target/ && "
            +"cp /opt/enterprise-database/migrations/V00[1-9]__*.sql /opt/enterprise-database/migrations/V01[01234]__*.sql /tmp/volume-target/migrations/").getExitCode());
        sql("begin; insert into sys_user(user_id,user_name,nick_name,account_status) values(7,'legacy.user','历史用户','PENDING'); "
            +"insert into enterprise_command(command_id,actor_id,command_type,target,request_hash,result,command_hash_key_id,hash_algorithm,canonical_version) "
            +"values('original',7,'WRITE','target',repeat('a',64),'{\"saved\":true}'::jsonb,'historical','HMAC_SHA256','COMMAND_JSON_V1'); "
            +"insert into enterprise_ai_provider(id,name,current_config_version) values(20,'legacy provider',1); "
            +"insert into enterprise_ai_provider_config_revision(provider_id,revision,protocol_profile_id,endpoint) values(20,1,'OPENAI_CHAT_COMPLETIONS_V1','https://api.provider.test/v1'); "
            +"insert into enterprise_ai_provider_secret_version(provider_id,secret_version,secret_ref,origin_command_id,state,field_names,created_at) "
            +"values(20,1,'sv1.1."+commandId+"','"+commandId+"','STAGED','[\"apiKey\"]'::jsonb,now()); "
            +"insert into enterprise_ai_secret_staging_claim(instance_id,command_id,actor_id,provider_id,credential_version,secret_ref,secret_fingerprint,fingerprint_key_id,algorithm,canonical_version,field_names,created_at) "
            +"values(1,'"+commandId+"',7,20,1,'sv1.1."+commandId+"',repeat('a',64),'legacy','HMAC_SHA256','SECRET_FIELDS_V1','[\"apiKey\"]'::jsonb,now()); commit");
    }
    @Test void upgradeAndRepeatPreserveDataAndDoNotBindAVolume() throws Exception {
        String user=sql("select row_to_json(u)::text from sys_user u where user_id=7"),command=sql("select row_to_json(c)::text from enterprise_command c"),secret=sql("select row_to_json(v)::text from enterprise_ai_provider_secret_version v");
        String history=sql("select string_agg(version||':'||checksum,',' order by version) from enterprise_schema_history"),claim=sql("select row_to_json(c)::text from enterprise_ai_secret_staging_claim c");
        migrate();migrate();
        assertEquals("14",sql("select count(*) from enterprise_schema_history"));
        assertEquals(user,sql("select row_to_json(u)::text from sys_user u where user_id=7"));
        assertEquals(command,sql("select row_to_json(c)::text from enterprise_command c"));assertEquals(secret,sql("select row_to_json(v)::text from enterprise_ai_provider_secret_version v"));
        assertEquals(claim,sql("select row_to_json(c)::text from enterprise_ai_secret_staging_claim c"));
        assertEquals(history,sql("select string_agg(version||':'||checksum,',' order by version) from enterprise_schema_history where version<>'V014'"));
        assertEquals("0",sql("select count(*) from enterprise_ai_secret_volume"));assertEquals("0",sql("select count(*) from enterprise_ai_secret_maintenance"));
    }
    @Test void conflictRollsBackTheWholeMigrationAndCanBeRetried() throws Exception {
        sql("create table enterprise_ai_secret_maintenance(injected boolean)");
        assertNotEquals(0,shell(environment()+" bash /tmp/volume-target/migrate.sh").getExitCode());
        assertEquals("13",sql("select count(*) from enterprise_schema_history"));
        assertEquals("0",sql("select count(*) from pg_tables where schemaname='public' and tablename='enterprise_ai_secret_volume'"));
        assertEquals("0",sql("select count(*) from pg_proc where proname like 'enterprise_ai_secret_%maintenance%'"));
        assertEquals("1",sql("select count(*) from enterprise_ai_provider_secret_version"));
        sql("drop table enterprise_ai_secret_maintenance");migrate();assertEquals("14",sql("select count(*) from enterprise_schema_history"));
    }
    private String environment(){return "POSTGRES_HOST=/var/run/postgresql POSTGRES_DB="+database;}
    private org.testcontainers.containers.Container.ExecResult shell(String script)throws Exception{return postgres.execInContainer("bash","-c",script);}
    private void migrate()throws Exception{assertEquals(0,shell(environment()+" bash /tmp/volume-target/migrate.sh").getExitCode());}
    private String sql(String statement)throws Exception{
        var result=postgres.execInContainer("psql","-X","-At","-v","ON_ERROR_STOP=1","-U","migration_test","-d",database,"-c",statement);
        assertEquals(0,result.getExitCode(),result.getStderr());return result.getStdout().strip();
    }
}
