package org.dromara.web.enterprise;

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

/** Real V028-to-V029 migration. Existing Web authority is preserved without granting Desktop authority. */
@Tag("integration")
@Testcontainers
class DesktopSessionMigrationIT {
    @Container
    static final GenericContainer<?> postgres = new GenericContainer<>("postgres:17-alpine")
        .withEnv("POSTGRES_DB", "migration_test").withEnv("POSTGRES_USER", "migration_test")
        .withEnv("POSTGRES_PASSWORD", UUID.randomUUID().toString())
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise").toAbsolutePath().normalize()), "/opt/enterprise-database")
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n", 2));

    private String database, directory, history, legacy, control;

    @BeforeEach
    void baseline() throws Exception {
        database = "desktop_" + UUID.randomUUID().toString().replace("-", "");
        directory = "/tmp/" + database;
        assertEquals(0, postgres.execInContainer("createdb", "-U", "migration_test", database).getExitCode());
        var prepare = new StringBuilder("mkdir -p " + directory + "/migrations && cp /opt/enterprise-database/migrate.sh " + directory + "/ && cp");
        for (int i = 1; i <= 28; i++) prepare.append(" /opt/enterprise-database/migrations/V%03d__*.sql".formatted(i));
        prepare.append(" ").append(directory).append("/migrations/ && ").append(environment()).append(" bash ").append(directory).append("/migrate.sh");
        var result = shell(prepare.toString());
        assertEquals(0, result.getExitCode(), result.getStderr());
        sql("""
            insert into enterprise_ai_origin_session(ref,token_fingerprint,actor_id,auth_version,expires_at,last_activity)
            values ('00000000-0000-0000-0000-000000000001',repeat('a',64),42,1,clock_timestamp()+interval '8 hours',clock_timestamp())
            """);
        history = sql("select string_agg(version||':'||checksum,',' order by version) from enterprise_schema_history");
        legacy = sql("select row_to_json(s)::text from enterprise_ai_origin_session s");
        control = sql("select row_to_json(c)::text from enterprise_ai_control_state c");
        assertEquals(0, shell("cp /opt/enterprise-database/migrations/V029__ai_desktop_session_authority.sql " + directory + "/migrations/").getExitCode());
    }

    @Test
    void upgradeAndRepeatPreserveWebAuthorityAndChecksumsWithoutCreatingDesktopSession() {
        migrate();
        String identity = sql("select public_id::text from enterprise_ai_desktop_identity where instance_id=1");
        UUID.fromString(identity);
        migrate();
        preserved();
        assertEquals(identity, sql("select public_id::text from enterprise_ai_desktop_identity where instance_id=1"));
        assertEquals("29", sql("select count(*) from enterprise_schema_history"));
        assertEquals("0", sql("select count(*) from enterprise_ai_desktop_session"));
        assertEquals("0", sql("select count(*) from enterprise_ai_native_credential"));
    }

    @Test
    void lateDdlConflictRollsBackIdentityAndSessionTablesBeforeRetry() {
        sql("create function enterprise_ai_desktop_session_guard() returns trigger language plpgsql as $$begin return new;end$$");
        var result = shell(environment() + " bash " + directory + "/migrate.sh");
        assertNotEquals(0, result.getExitCode());
        assertEquals(history, sql("select string_agg(version||':'||checksum,',' order by version) from enterprise_schema_history"));
        assertEquals("0", sql("select count(*) from pg_tables where schemaname='public' and tablename in ('enterprise_ai_desktop_identity','enterprise_ai_desktop_session')"));
        assertEquals("0", sql("select count(*) from pg_proc where proname='enterprise_ai_desktop_identity_guard'"));
        sql("drop function enterprise_ai_desktop_session_guard()");
        migrate(); migrate(); preserved();
        assertEquals("0", sql("select count(*) from enterprise_ai_desktop_session"));
    }

    private void preserved() {
        assertEquals(history, sql("select string_agg(version||':'||checksum,',' order by version) from enterprise_schema_history where version<>'V029'"));
        assertEquals(legacy, sql("select row_to_json(s)::text from enterprise_ai_origin_session s"));
        assertEquals(control, sql("select row_to_json(c)::text from enterprise_ai_control_state c"));
    }

    private String environment() { return "POSTGRES_HOST=/var/run/postgresql POSTGRES_DB=" + database; }
    private void migrate() {
        var result = shell(environment() + " bash " + directory + "/migrate.sh");
        assertEquals(0, result.getExitCode(), result.getStderr());
    }
    private org.testcontainers.containers.Container.ExecResult shell(String command) {
        try { return postgres.execInContainer("bash", "-c", command); }
        catch (Exception failure) { throw new IllegalStateException(failure); }
    }
    private String sql(String statement) {
        try {
            var result = postgres.execInContainer("psql", "-X", "-At", "-v", "ON_ERROR_STOP=1", "-U", "migration_test", "-d", database, "-c", statement);
            assertEquals(0, result.getExitCode(), result.getStderr());
            return result.getStdout().strip();
        } catch (Exception failure) { throw new IllegalStateException(failure); }
    }
}
