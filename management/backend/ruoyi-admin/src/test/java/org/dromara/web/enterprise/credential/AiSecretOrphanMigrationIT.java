package org.dromara.web.enterprise.credential;

import org.junit.jupiter.api.*;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.utility.MountableFile;
import java.nio.file.Path;
import java.util.UUID;
import static org.junit.jupiter.api.Assertions.*;

/** Fixed V014 -> V015 upgrade; no historical record is automatically labelled abandoned. */
@Tag("integration")
@Testcontainers
class AiSecretOrphanMigrationIT {
    private String database;
    private final String commandId=UUID.randomUUID().toString();
    @Container static final GenericContainer<?> postgres=new GenericContainer<>("postgres:17-alpine")
        .withEnv("POSTGRES_DB","migration_test").withEnv("POSTGRES_USER","migration_test").withEnv("POSTGRES_PASSWORD",UUID.randomUUID().toString())
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise").toAbsolutePath().normalize()),"/opt/enterprise-database")
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n",2));
    @BeforeEach void baseline() throws Exception {
        database="orphan_"+UUID.randomUUID().toString().replace("-","");
        assertEquals(0,postgres.execInContainer("createdb","-U","migration_test",database).getExitCode());
        assertEquals(0,shell("mkdir -p /tmp/orphan-baseline/migrations && cp /opt/enterprise-database/migrate.sh /tmp/orphan-baseline/ && "
            +"cp /opt/enterprise-database/migrations/V00[1-9]__*.sql /opt/enterprise-database/migrations/V01[01234]__*.sql /tmp/orphan-baseline/migrations/ && "+environment()+" bash /tmp/orphan-baseline/migrate.sh").getExitCode());
        assertEquals(0,shell("mkdir -p /tmp/orphan-target/migrations && cp /opt/enterprise-database/migrate.sh /tmp/orphan-target/ && "
            +"cp /opt/enterprise-database/migrations/V00[1-9]__*.sql /opt/enterprise-database/migrations/V01[012345]__*.sql /tmp/orphan-target/migrations/").getExitCode());
        sql("begin;insert into sys_user(user_id,user_name,nick_name,account_status) values(7,'legacy.user','历史用户','PENDING'); "
            +"insert into enterprise_command_claim(command_id,actor_id,request_hash,command_hash_key_id,hash_algorithm,canonical_version) values('"+commandId+"',7,repeat('a',64),'historical','HMAC_SHA256','COMMAND_JSON_V1'); "
            +"insert into enterprise_ai_provider(id,name,current_config_version) values(20,'legacy provider',1); "
            +"insert into enterprise_ai_provider_config_revision(provider_id,revision,protocol_profile_id,endpoint) values(20,1,'OPENAI_CHAT_COMPLETIONS_V1','https://api.provider.test/v1'); "
            +"insert into enterprise_ai_provider_secret_version(provider_id,secret_version,secret_ref,origin_command_id,field_names,created_at) values(20,1,'sv1.1."+commandId+"','"+commandId+"','[\"apiKey\"]'::jsonb,now()); "
            +"insert into enterprise_ai_secret_staging_claim(instance_id,command_id,actor_id,provider_id,credential_version,secret_ref,secret_fingerprint,fingerprint_key_id,algorithm,canonical_version,field_names,created_at) "
            +"values(1,'"+commandId+"',7,20,1,'sv1.1."+commandId+"',repeat('b',64),'historical-inner','HMAC_SHA256','SECRET_FIELDS_V1','[\"apiKey\"]'::jsonb,now());commit");
    }
    @Test void repeatedUpgradePreservesOriginalClaimsAndAllEarlierChecksums() throws Exception {
        String claims=sql("select row_to_json(s)::text from enterprise_ai_secret_staging_claim s"),commands=sql("select row_to_json(c)::text from enterprise_command_claim c");
        String versions=sql("select row_to_json(v)::text from enterprise_ai_provider_secret_version v"),history=sql("select string_agg(version||':'||checksum,',' order by version) from enterprise_schema_history");
        migrate();migrate();assertEquals("15",sql("select count(*) from enterprise_schema_history"));
        assertEquals(claims,sql("select row_to_json(s)::text from enterprise_ai_secret_staging_claim s"));assertEquals(commands,sql("select row_to_json(c)::text from enterprise_command_claim c"));
        assertEquals(versions,sql("select row_to_json(v)::text from enterprise_ai_provider_secret_version v"));
        assertEquals(history,sql("select string_agg(version||':'||checksum,',' order by version) from enterprise_schema_history where version<>'V015'"));
        assertEquals("0",sql("select count(*) from enterprise_ai_secret_orphan"));assertEquals("0",sql("select count(*) from enterprise_ai_secret_volume"));
    }
    @Test void conflictingDdlLeavesNoPartialFencesAndCanBeRetried() throws Exception {
        sql("create function enterprise_ai_secret_orphan_command_guard() returns trigger language plpgsql as $$ begin return new;end $$");
        assertNotEquals(0,shell(environment()+" bash /tmp/orphan-target/migrate.sh").getExitCode());
        assertEquals("14",sql("select count(*) from enterprise_schema_history"));
        assertEquals("0",sql("select count(*) from pg_tables where schemaname='public' and tablename='enterprise_ai_secret_orphan'"));
        assertEquals("0",sql("select count(*) from pg_proc where proname='enterprise_ai_secret_orphan_guard'"));
        assertEquals("1",sql("select count(*) from enterprise_ai_secret_staging_claim"));
        sql("drop function enterprise_ai_secret_orphan_command_guard()");migrate();assertEquals("15",sql("select count(*) from enterprise_schema_history"));
    }
    private String environment(){return "POSTGRES_HOST=/var/run/postgresql POSTGRES_DB="+database;}
    private org.testcontainers.containers.Container.ExecResult shell(String script)throws Exception{return postgres.execInContainer("bash","-c",script);}
    private void migrate()throws Exception{assertEquals(0,shell(environment()+" bash /tmp/orphan-target/migrate.sh").getExitCode());}
    private String sql(String statement)throws Exception{var result=postgres.execInContainer("psql","-X","-At","-v","ON_ERROR_STOP=1","-U","migration_test","-d",database,"-c",statement);assertEquals(0,result.getExitCode(),result.getStderr());return result.getStdout().strip();}
}
