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

/** Real V007 upgrades and file-transaction rollback; legacy digests are never guessed or recomputed. */
@Tag("integration")
@Testcontainers
class EnterpriseCommandMigrationIT {
    private String database;
    @Container
    static final GenericContainer<?> postgres = new GenericContainer<>("postgres:17-alpine")
        .withEnv("POSTGRES_DB", "migration_test").withEnv("POSTGRES_USER", "migration_test")
        .withEnv("POSTGRES_PASSWORD", UUID.randomUUID().toString())
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise").toAbsolutePath().normalize()), "/opt/enterprise-database")
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n", 2));

    @BeforeEach
    void legacy() throws Exception {
        database = "command_" + UUID.randomUUID().toString().replace("-", "");
        assertEquals(0, postgres.execInContainer("createdb", "-U", "migration_test", database).getExitCode());
        assertEquals(0, shell("mkdir -p /tmp/command-baseline/migrations && cp /opt/enterprise-database/migrate.sh /tmp/command-baseline/ && "
            + "cp /opt/enterprise-database/migrations/V00[1-7]__*.sql /tmp/command-baseline/migrations/ && "
            + environment() + " bash /tmp/command-baseline/migrate.sh").getExitCode());
        assertEquals(0, shell("mkdir -p /tmp/command-target/migrations && cp /opt/enterprise-database/migrate.sh /tmp/command-target/ && "
            + "cp /opt/enterprise-database/migrations/V00[1-8]__*.sql /tmp/command-target/migrations/").getExitCode());
        sql("insert into enterprise_command(command_id,actor_id,command_type,target,request_hash,result,created_at) "
            + "values('old-command',7,'WRITE','target',repeat('a',64),'{\"saved\":true}','2026-10-01T00:00:00Z'); "
            + "insert into enterprise_command_claim(command_id,actor_id,request_hash,created_at) "
            + "values('old-command',7,repeat('a',64),'2026-10-01T00:00:00Z'),('unknown-claim',8,repeat('b',64),'2026-10-02T00:00:00Z')");
    }

    @Test
    void upgradePreservesLegacyValuesAndRepeatedMigrationDoesNotInventMetadata() throws Exception {
        String command = sql("select row_to_json(c)::text from enterprise_command c");
        String claim = sql("select string_agg(row_to_json(c)::text,'|' order by command_id) from enterprise_command_claim c");
        String history = sql("select string_agg(version||':'||checksum,',' order by version) from enterprise_schema_history");
        migrate(); migrate();
        assertEquals("V001,V002,V003,V004,V005,V006,V007,V008", sql("select string_agg(version,',' order by version) from enterprise_schema_history"));
        assertEquals(history, sql("select string_agg(version||':'||checksum,',' order by version) from enterprise_schema_history where version<>'V008'"));
        assertEquals(command, sql("select row_to_json(c)::text from (select command_id,actor_id,command_type,target,request_hash,result,created_at from enterprise_command) c"));
        assertEquals(claim, sql("select string_agg(row_to_json(c)::text,'|' order by command_id) from (select command_id,actor_id,request_hash,created_at from enterprise_command_claim) c"));
        assertEquals("1", sql("select count(*) from enterprise_command where command_hash_key_id is null"));
        assertEquals("2", sql("select count(*) from enterprise_command_claim where command_hash_key_id is null"));
        assertNotEquals(0, query("update enterprise_command set command_hash_key_id='partial'").getExitCode());
    }

    @Test
    void failedNewFileRollsBackColumnsAndHistoryAndCanResume() throws Exception {
        assertEquals(0, shell("mkdir -p /tmp/command-failure/migrations && cp /opt/enterprise-database/migrate.sh /tmp/command-failure/ && "
            + "cp /opt/enterprise-database/migrations/V00[1-8]__*.sql /tmp/command-failure/migrations/ && "
            + "printf '%s\\n' \"update enterprise_command set command_hash_key_id='partial';\" >> /tmp/command-failure/migrations/V008__command_digest_metadata.sql").getExitCode());
        assertNotEquals(0, shell(environment() + " bash /tmp/command-failure/migrate.sh").getExitCode());
        assertEquals("7", sql("select count(*) from enterprise_schema_history"));
        assertEquals("0", sql("select count(*) from information_schema.columns where table_name='enterprise_command' and column_name='command_hash_key_id'"));
        assertEquals("1", sql("select count(*) from enterprise_command"));
        migrate(); assertEquals("8", sql("select count(*) from enterprise_schema_history"));
    }

    @Test
    void changedAlreadyAppliedChecksumIsRejectedWithoutChangingHistory() throws Exception {
        migrate();
        String before = sql("select checksum from enterprise_schema_history where version='V008'");
        assertEquals(0, shell("mkdir -p /tmp/command-checksum/migrations && cp /opt/enterprise-database/migrate.sh /tmp/command-checksum/ && "
            + "cp /opt/enterprise-database/migrations/V00[1-8]__*.sql /tmp/command-checksum/migrations/ && "
            + "printf '%s\\n' '-- changed file' >> /tmp/command-checksum/migrations/V008__command_digest_metadata.sql").getExitCode());
        assertNotEquals(0, shell(environment() + " bash /tmp/command-checksum/migrate.sh").getExitCode());
        assertEquals(before, sql("select checksum from enterprise_schema_history where version='V008'"));
    }

    private String environment() { return "POSTGRES_HOST=/var/run/postgresql POSTGRES_DB=" + database; }
    private org.testcontainers.containers.Container.ExecResult shell(String script) throws Exception { return postgres.execInContainer("bash", "-c", script); }
    private void migrate() throws Exception { assertEquals(0, shell(environment() + " bash /tmp/command-target/migrate.sh").getExitCode()); }
    private org.testcontainers.containers.Container.ExecResult query(String sql) throws Exception {
        return postgres.execInContainer("psql", "-X", "-At", "-v", "ON_ERROR_STOP=1", "-U", "migration_test", "-d", database, "-c", sql);
    }
    private String sql(String sql) throws Exception { var result = query(sql); assertEquals(0, result.getExitCode()); return result.getStdout().strip(); }
}
