package org.dromara.web.enterprise.governance;

import org.junit.jupiter.api.*;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.utility.MountableFile;
import java.nio.file.Path;
import java.util.UUID;
import static org.junit.jupiter.api.Assertions.*;

/** Actual bounded V062 -> V063 runner, repeat migration and late-DDL transactional rollback. */
@Tag("integration")
@Testcontainers
class GovernanceMigrationIT {
    private String database;
    @Container static final GenericContainer<?> postgres = new GenericContainer<>("postgres:17-alpine")
        .withEnv("POSTGRES_DB", "migration_test").withEnv("POSTGRES_USER", "migration_test").withEnv("POSTGRES_PASSWORD", UUID.randomUUID().toString())
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise").toAbsolutePath().normalize()), "/opt/enterprise-database")
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n", 2));
    @BeforeEach void legacy() throws Exception {
        database = "governance_" + UUID.randomUUID().toString().replace("-", "");
        assertEquals(0, postgres.execInContainer("createdb", "-U", "migration_test", database).getExitCode());
        assertEquals(0, shell("mkdir -p /tmp/governance-baseline/migrations /tmp/governance-target/migrations && cp /opt/enterprise-database/migrate.sh /tmp/governance-baseline/ && cp /opt/enterprise-database/migrate.sh /tmp/governance-target/ && "
            + "for file in /opt/enterprise-database/migrations/V*.sql; do version=${file##*/}; version=${version%%__*}; if [[ $version < V063 ]]; then cp \"$file\" /tmp/governance-baseline/migrations/; fi; if [[ $version < V064 ]]; then cp \"$file\" /tmp/governance-target/migrations/; fi; done; " + environment() + " bash /tmp/governance-baseline/migrate.sh").getExitCode());
        sql("insert into sys_user(user_id,user_name,nick_name,account_status) values (7,'legacy.user','历史用户','PENDING'); insert into enterprise_command(command_id,actor_id,command_type,target,request_hash,result,command_hash_key_id,hash_algorithm,canonical_version) values ('original',7,'WRITE','target',repeat('a',64),'{\"saved\":true}'::jsonb,'historical','HMAC_SHA256','COMMAND_JSON_V1')");
    }
    @Test void upgradeAndRepeatPreserveIdentityCommandsAndOriginalChecksums() throws Exception {
        String user = sql("select row_to_json(u)::text from sys_user u where user_id=7"), command = sql("select row_to_json(c)::text from enterprise_command c"),
            identity = sql("select public_id::text from enterprise_ai_desktop_identity"), history = sql("select string_agg(version||':'||checksum,',' order by version) from enterprise_schema_history");
        migrate(); migrate();
        assertEquals("63", sql("select count(*) from enterprise_schema_history")); assertEquals(user, sql("select row_to_json(u)::text from sys_user u where user_id=7"));
        assertEquals(command, sql("select row_to_json(c)::text from enterprise_command c")); assertEquals(identity, sql("select public_id::text from enterprise_ai_desktop_identity"));
        assertEquals(history, sql("select string_agg(version||':'||checksum,',' order by version) from enterprise_schema_history where version<>'V063'"));
        assertEquals("0", sql("select count(*) from enterprise_governance_published")); assertEquals("0", sql("select count(*) from enterprise_governance_policy"));
        assertTrue(sql("select pg_get_constraintdef(oid) from pg_constraint where conname='enterprise_ai_control_outbox_event_type_check'").contains("GOVERNANCE_POLICY_PUBLISHED"));
    }
    @Test void lateDdlFailureRollsBackAllNewTablesAndCanResume() throws Exception {
        sql("create index enterprise_governance_published_time on sys_user(user_id)");
        assertNotEquals(0, shell(environment() + " bash /tmp/governance-target/migrate.sh").getExitCode());
        assertEquals("62", sql("select count(*) from enterprise_schema_history")); assertEquals("0", sql("select count(*) from information_schema.tables where table_name like 'enterprise_governance_%'"));
        assertEquals("0", sql("select count(*) from pg_proc where proname like 'enterprise_governance_%'")); assertEquals("1", sql("select count(*) from enterprise_command"));
        assertFalse(sql("select pg_get_constraintdef(oid) from pg_constraint where conname='enterprise_ai_control_outbox_event_type_check'").contains("GOVERNANCE_POLICY_PUBLISHED"));
        sql("drop index enterprise_governance_published_time"); migrate(); assertEquals("63", sql("select count(*) from enterprise_schema_history"));
    }
    private String environment() { return "POSTGRES_HOST=/var/run/postgresql POSTGRES_DB=" + database; }
    private org.testcontainers.containers.Container.ExecResult shell(String script) throws Exception { return postgres.execInContainer("bash", "-c", script); }
    private void migrate() throws Exception { assertEquals(0, shell(environment() + " bash /tmp/governance-target/migrate.sh").getExitCode()); }
    private String sql(String sql) throws Exception { var result = postgres.execInContainer("psql", "-X", "-At", "-v", "ON_ERROR_STOP=1", "-U", "migration_test", "-d", database, "-c", sql); assertEquals(0, result.getExitCode()); return result.getStdout().strip(); }
}
