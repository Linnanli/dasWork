package org.dromara.web.enterprise;

import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.utility.MountableFile;

import java.nio.file.Path;
import java.util.List;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;

/** Installs the native-only schema and checks refusal before DDL against incompatible histories. */
@Tag("integration")
@Testcontainers
class NativeBaselineIT {
    private static final String USER = "native_baseline";
    @Container static final GenericContainer<?> POSTGRES = new GenericContainer<>("postgres:17-alpine")
        .withEnv("POSTGRES_DB", USER).withEnv("POSTGRES_USER", USER)
        .withEnv("POSTGRES_PASSWORD", UUID.randomUUID().toString())
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise").toAbsolutePath().normalize()),
            "/opt/enterprise-database")
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n", 2));

    @Test void freshInstallIsRepeatableAndCreatesNoExecutionAuthority() throws Exception {
        String db = database();
        migrate(db, "/opt/enterprise-database");
        String before = history(db);
        String identity = sql(db, "select public_id from enterprise_ai_desktop_identity where instance_id=1");
        migrate(db, "/opt/enterprise-database");
        assertEquals(before, history(db));
        assertEquals(identity, sql(db, "select public_id from enterprise_ai_desktop_identity where instance_id=1"));
        assertEquals("V001,V002,V003,V004,V005,V006,V007,V008,V009",
            sql(db, "select string_agg(version,',' order by version) from enterprise_schema_history"));
        for (String table : List.of("enterprise_ai_task", "enterprise_ai_generation", "enterprise_ai_binding",
            "enterprise_ai_desktop_session", "enterprise_ai_operation", "enterprise_ai_native_subject",
            "enterprise_ai_native_provider_credential", "enterprise_ai_native_credential",
            "enterprise_ai_native_request_hold", "enterprise_ai_native_model_check_intent")) {
            assertEquals("0", sql(db, "select count(*) from " + table), table);
        }
        for (String table : List.of("enterprise_ai_request", "enterprise_ai_attempt", "enterprise_ai_task_attempt_call",
            "enterprise_ai_budget_account", "enterprise_ai_ledger_entry", "enterprise_ai_billing_model_pause",
            "enterprise_ai_secret_version", "enterprise_ai_secret_staging", "enterprise_ai_secret_reference",
            "enterprise_ai_package_request", "enterprise_ai_deployment_resource", "enterprise_ai_deployment_release")) {
            assertEquals("", sql(db, "select to_regclass('" + table + "')"), table);
        }
        assertEquals("0", sql(db, "select count(*) from information_schema.columns where table_schema='public' "
            + "and ((table_name='enterprise_ai_model' and column_name='active_release_id') "
            + "or (table_name='enterprise_ai_operation' and column_name='release_id'))"));
        assertEquals("0", sql(db, "select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace "
            + "where n.nspname='public' and p.prokind='f' and p.prosrc ~ "
            + "'enterprise_ai_(request|attempt|task_attempt_call|billing_model_pause|package_request|deployment_resource|deployment_release)([^a-z_]|$)'"));
        sql(db, "insert into enterprise_ai_model(id,alias,display_name) values(100,'baseline','基线')");
        assertNotEquals(0, query(db, "update enterprise_ai_model set active_revision=1 where id=100").getExitCode());
        assertNotEquals(0, query(db, "update enterprise_ai_model set active_revision=1,active_price_revision=1 where id=100").getExitCode());
        String backendConstraint = sql(db, "select pg_get_constraintdef(oid) from pg_constraint "
            + "where conrelid='enterprise_ai_operation'::regclass and conname='enterprise_ai_operation_execution_backend_check'");
        assertTrue(backendConstraint.contains("LITELLM_DB_API"));
        assertFalse(backendConstraint.contains("LEGACY_PACKAGE"));
    }

    @Test void lateBaselineFailureRollsBackEveryNativeObjectAndCanRetry() throws Exception {
        String db = database(), dir = directory(db);
        copy(dir, "V00[1-8]__*.sql");
        migrate(db, dir);
        String before = history(db);
        assertEquals(0, shell("cp /opt/enterprise-database/migrations/V009__litellm_native_baseline.sql " + dir
            + "/migrations/ && printf '\\nselect 1/0;\\n' >> " + dir + "/migrations/V009__litellm_native_baseline.sql").getExitCode());
        assertNotEquals(0, migration(db, dir).getExitCode());
        assertEquals(before, history(db));
        assertEquals("0", sql(db, "select count(*) from pg_tables where schemaname='public' and tablename like 'enterprise_ai_%'"));
        assertEquals(0, shell("cp /opt/enterprise-database/migrations/V009__litellm_native_baseline.sql " + dir + "/migrations/").getExitCode());
        migrate(db, dir);
        assertEquals("9", sql(db, "select count(*) from enterprise_schema_history"));
    }

    @Test void incompatibleHistoriesAreRejectedWithoutDdlOrDataChanges() throws Exception {
        for (String mutation : List.of(
            "insert into enterprise_schema_history(version,description,checksum) values('V009','old_ai_catalog',repeat('a',64))",
            "insert into enterprise_schema_history(version,description,checksum) values('V082','old_goal_upgrade',repeat('a',64))",
            "insert into enterprise_schema_history(version,description,checksum) values('V999','unknown',repeat('a',64))",
            "update enterprise_schema_history set checksum=repeat('b',64) where version='V001'",
            "delete from enterprise_schema_history where version='V004'")) {
            String db = database(), dir = directory(db);
            copy(dir, "V00[1-8]__*.sql");
            migrate(db, dir);
            sql(db, "create table fixture_evidence(id integer primary key,value text); "
                + "insert into fixture_evidence values(1,'preserve-original'); " + mutation);
            String before = history(db), objects = objects(db);
            var rejected = migration(db, "/opt/enterprise-database");
            assertNotEquals(0, rejected.getExitCode(), mutation);
            assertEquals(before, history(db), mutation);
            assertEquals(objects, objects(db), mutation);
            assertEquals("preserve-original", sql(db, "select value from fixture_evidence where id=1"));
            assertEquals("", sql(db, "select to_regclass('enterprise_ai_model')"));
        }
    }

    @Test void anUnversionedExistingDatabaseIsRejectedWithoutCreatingHistory() throws Exception {
        String db = database();
        sql(db, "create table fixture_evidence(id integer primary key); insert into fixture_evidence values(1)");
        String before = objects(db);
        assertNotEquals(0, migration(db, "/opt/enterprise-database").getExitCode());
        assertEquals(before, objects(db));
        assertEquals("", sql(db, "select to_regclass('enterprise_schema_history')"));
        assertEquals("1", sql(db, "select count(*) from fixture_evidence"));
    }

    private String database() throws Exception {
        String db = "baseline_" + UUID.randomUUID().toString().replace("-", "");
        assertEquals(0, POSTGRES.execInContainer("createdb", "-U", USER, db).getExitCode());
        return db;
    }
    private String directory(String db) { return "/tmp/" + db; }
    private void copy(String directory, String pattern) throws Exception {
        var result = shell("mkdir -p " + directory + "/migrations && cp /opt/enterprise-database/migrate.sh " + directory
            + "/ && cp /opt/enterprise-database/migrations/" + pattern + " " + directory + "/migrations/");
        assertEquals(0, result.getExitCode(), result.getStderr());
    }
    private String history(String db) throws Exception {
        return sql(db, "select string_agg(row_to_json(h)::text,'|' order by version) from enterprise_schema_history h");
    }
    private String objects(String db) throws Exception {
        return sql(db, "select string_agg(c.relname||':'||c.relkind::text,',' order by c.relname) from pg_class c "
            + "join pg_namespace n on n.oid=c.relnamespace where n.nspname='public'");
    }
    private void migrate(String db, String directory) throws Exception {
        var result = migration(db, directory);
        assertEquals(0, result.getExitCode(), result.getStderr());
    }
    private org.testcontainers.containers.Container.ExecResult migration(String db, String directory) throws Exception {
        return shell("POSTGRES_HOST=/var/run/postgresql POSTGRES_DB=" + db + " bash " + directory + "/migrate.sh");
    }
    private String sql(String db, String statement) throws Exception {
        var result = query(db, statement);
        assertEquals(0, result.getExitCode(), result.getStderr());
        return result.getStdout().strip();
    }
    private org.testcontainers.containers.Container.ExecResult query(String db, String statement) throws Exception {
        return POSTGRES.execInContainer("psql", "-X", "-At", "-v", "ON_ERROR_STOP=1", "-U", USER, "-d", db, "-c", statement);
    }
    private org.testcontainers.containers.Container.ExecResult shell(String statement) throws Exception {
        return POSTGRES.execInContainer("bash", "-c", statement);
    }
}
