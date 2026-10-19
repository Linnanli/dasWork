package org.dromara.web.enterprise;

import cn.hutool.extra.spring.SpringUtil;
import org.dromara.web.enterprise.command.CommandDigest;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.support.DefaultListableBeanFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.utility.MountableFile;
import tools.jackson.databind.json.JsonMapper;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.*;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.atomic.AtomicInteger;

import static org.junit.jupiter.api.Assertions.*;

/** Production Store against real PostgreSQL locks, commits, key rotation and history registration. */
@Tag("integration")
@Testcontainers
class EnterpriseCommandIT {
    private static final String PASSWORD = UUID.randomUUID().toString();
    private static final String OLD = Base64.getEncoder().encodeToString(new byte[32]);
    private static final String NEW = Base64.getEncoder().encodeToString("new-key-01234567890123456789012345".getBytes(java.nio.charset.StandardCharsets.UTF_8));
    private static final JsonMapper JSON = JsonMapper.builder().build();
    private final EnterpriseActor actor = new EnterpriseActor(0, "fixture.admin", EnterpriseActor.ADMIN, EnterpriseActor.NORMAL, 0);
    private final Map<String, Object> input = Map.of("reason", "测试", "expectedVersion", "1");
    private JdbcTemplate jdbc;
    private DriverManagerDataSource source;
    @TempDir Path temporary;

    @Container
    static final GenericContainer<?> postgres = new GenericContainer<>("postgres:17-alpine")
        .withEnv("POSTGRES_DB", "command_test").withEnv("POSTGRES_USER", "command_test").withEnv("POSTGRES_PASSWORD", PASSWORD)
        .withExposedPorts(5432)
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise").toAbsolutePath().normalize()), "/opt/enterprise-database")
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise/bootstrap.sh").toAbsolutePath().normalize()),
            "/docker-entrypoint-initdb.d/000-enterprise-bootstrap.sh")
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n", 2));

    @BeforeAll
    static void jsonContext() {
        var beans = new DefaultListableBeanFactory(); beans.registerSingleton("jsonMapper", JSON);
        new SpringUtil().postProcessBeanFactory(beans);
    }

    @BeforeEach
    void database() {
        source = new DriverManagerDataSource("jdbc:postgresql://" + postgres.getHost() + ":" + postgres.getMappedPort(5432) + "/command_test", "command_test", PASSWORD);
        jdbc = new JdbcTemplate(source);
        jdbc.execute("truncate enterprise_ai_integration_outbox,enterprise_ai_operation,enterprise_command,enterprise_command_claim,enterprise_audit,sys_oper_log restart identity cascade");
        jdbc.update("update enterprise_instance set organization_version=1,version=1 where id=1");
    }

    @Test
    void concurrentInstancesSubmitOneBusinessChangeAndReceipt() {
        var first = store("old", "old:" + OLD); var second = store("old", "old:" + OLD);
        var callbacks = new AtomicInteger();
        var submissions = new ArrayList<CompletableFuture<Map<String, Object>>>();
        for (int i = 0; i < 12; i++) {
            var owner = i % 2 == 0 ? first : second;
            submissions.add(CompletableFuture.supplyAsync(() -> owner.command(actor, "concurrent-command", "WRITE", "target", input, () -> {
                callbacks.incrementAndGet();
                long version = owner.bumpOrgVersion();
                owner.audit(actor, "UPDATE_COMMAND_FIXTURE", "COMMAND", "target", Map.of(), Map.of("version", "2"), "测试");
                return Map.of("version", String.valueOf(version));
            })));
        }
        submissions.forEach(result -> assertEquals(Map.of("version", "2"), result.join()));
        assertEquals(1, callbacks.get()); assertCount(1, "enterprise_command"); assertCount(1, "enterprise_audit");
        assertEquals(2L, jdbc.queryForObject("select organization_version from enterprise_instance where id=1", Long.class));
    }

    @Test
    void claimCompletionAfterRotationCopiesOriginalMetadataAndDoesNotAddAnotherClaim() {
        store("old", "old:" + OLD).reserveCommand(actor, "claim-command", "WRITE", "target", input);
        var rotated = store("new", "old:" + OLD + ",new:" + NEW);
        assertEquals(Map.of("saved", true), submit(rotated, "claim-command"));
        rotated.reserveCommand(actor, "claim-command", "WRITE", "target", input);
        assertEquals("old|HMAC_SHA256|COMMAND_JSON_V1", metadata("enterprise_command", "claim-command"));
        assertEquals(metadata("enterprise_command_claim", "claim-command"), metadata("enterprise_command", "claim-command"));
        assertCount(1, "enterprise_command_claim");
        submit(rotated, "new-command"); assertTrue(metadata("enterprise_command", "new-command").startsWith("new|"));
    }

    @Test
    void lostReceiptAndMissingCurrentKeyStillUseHistoryAndReadAuthorization() {
        submit(store("old", "old:" + OLD), "read-command");
        var reader = store("", "old:" + OLD);
        assertEquals(Map.of("saved", true), submit(reader, "read-command"));
        assertError("COMMAND_VERIFICATION_UNAVAILABLE", () -> submit(reader, "new-command"));
        var missingHistory = store("new", "new:" + NEW);
        assertError("COMMAND_VERIFICATION_UNAVAILABLE", () -> submit(missingHistory, "read-command"));
        assertEquals(Map.of("saved", true), missingHistory.commandResult(actor, "read-command").get("result"));
        var employee = new EnterpriseActor(0, "fixture.employee", EnterpriseActor.EMPLOYEE, EnterpriseActor.NORMAL, 0);
        assertThrows(EnterpriseException.class, () -> missingHistory.commandResult(employee, "read-command"));
        assertCount(1, "enterprise_command");
    }

    @Test
    void conflictChecksActorTypeTargetAndClaimBeforeBusinessWrite() {
        var store = store("old", "old:" + OLD);
        store.reserveCommand(actor, "collision-command", "WRITE", "target", input);
        var other = new EnterpriseActor(-1, "fixture.other", EnterpriseActor.ADMIN, EnterpriseActor.NORMAL, 0);
        assertError("COMMAND_CONFLICT", () -> store.command(other, "collision-command", "WRITE", "target", input, () -> fail("must not run")));
        assertError("COMMAND_CONFLICT", () -> store.command(actor, "collision-command", "OTHER", "target", input, () -> fail("must not run")));
        assertError("COMMAND_CONFLICT", () -> store.command(actor, "collision-command", "WRITE", "elsewhere", input, () -> fail("must not run")));
        assertCount(0, "enterprise_command"); assertCount(1, "enterprise_command_claim");
    }

    @Test
    void callbackAndAuditFailureRollBackBusinessAndReceipt() {
        var store = store("old", "old:" + OLD);
        assertThrows(IllegalStateException.class, () -> store.command(actor, "rollback-command", "WRITE", "target", input, () -> {
            store.bumpOrgVersion(); throw new IllegalStateException("injected crash");
        }));
        assertCount(0, "enterprise_command");
        assertEquals(1L, jdbc.queryForObject("select organization_version from enterprise_instance", Long.class));
        jdbc.execute("create function command_audit_failure() returns trigger language plpgsql as $$ begin raise exception 'injected'; end; $$");
        jdbc.execute("create trigger command_audit_failure before insert on enterprise_audit for each row execute function command_audit_failure()");
        try {
            assertThrows(org.springframework.dao.DataAccessException.class, () -> store.command(actor, "rollback-command", "WRITE", "target", input, () -> {
                store.bumpOrgVersion(); store.audit(actor, "WRITE", "COMMAND", "target", Map.of(), Map.of(), "测试"); return Map.of();
            }));
        } finally { jdbc.execute("drop trigger command_audit_failure on enterprise_audit; drop function command_audit_failure()"); }
        assertCount(0, "enterprise_command"); assertCount(0, "enterprise_audit");
        assertEquals(1L, jdbc.queryForObject("select organization_version from enterprise_instance", Long.class));
        submit(store, "rollback-command");
    }

    @Test
    void inconsistentPairAndUnknownVersionsRefuseExecution() {
        var store = store("old", "old:" + OLD);
        store.reserveCommand(actor, "bad-pair-command", "WRITE", "target", input);
        submit(store, "bad-pair-command");
        jdbc.update("update enterprise_command_claim set canonical_version='UNKNOWN' where command_id='bad-pair-command'");
        assertError("COMMAND_VERIFICATION_UNAVAILABLE", () -> submit(store, "bad-pair-command"));
        jdbc.update("update enterprise_command_claim set canonical_version='COMMAND_JSON_V1'");
        jdbc.update("update enterprise_command set hash_algorithm='UNKNOWN'");
        assertError("COMMAND_VERIFICATION_UNAVAILABLE", () -> submit(store, "bad-pair-command"));
        assertThrows(org.springframework.dao.DataAccessException.class, () -> jdbc.update("update enterprise_command set canonical_version=null"));
    }

    @Test
    void legacyRegistrationIsDryRunSafeIdempotentAndNeverRewritesDigest() throws Exception {
        var oldStore = store("old", "old:" + OLD);
        oldStore.reserveCommand(actor, "legacy-command", "WRITE", "target", input); submit(oldStore, "legacy-command");
        String original = jdbc.queryForObject("select request_hash from enterprise_command", String.class);
        jdbc.execute("update enterprise_command set command_hash_key_id=null,hash_algorithm=null,canonical_version=null");
        jdbc.execute("update enterprise_command_claim set command_hash_key_id=null,hash_algorithm=null,canonical_version=null");
        assertError("COMMAND_VERIFICATION_UNAVAILABLE", () -> submit(oldStore, "legacy-command"));
        assertEquals(Map.of("saved", true), oldStore.commandResult(actor, "legacy-command").get("result"));
        runRegistration("old", false, true);
        assertNull(jdbc.queryForObject("select command_hash_key_id from enterprise_command", String.class));
        runRegistration("old", true, true); runRegistration("old", true, true);
        assertEquals(original, jdbc.queryForObject("select request_hash from enterprise_command", String.class));
        assertEquals("old|HMAC_SHA256|LEGACY_JSON_V1", metadata("enterprise_command", "legacy-command"));
        assertEquals(metadata("enterprise_command", "legacy-command"), metadata("enterprise_command_claim", "legacy-command"));
        assertCount(1, "enterprise_audit");
        assertEquals(Map.of("saved", true), submit(store("new", "old:" + OLD + ",new:" + NEW), "legacy-command"));
        runRegistration("other", true, false);
        assertEquals(original, jdbc.queryForObject("select request_hash from enterprise_command", String.class));
    }

    private void runRegistration(String keyId, boolean apply, boolean success) throws Exception {
        runRegistration(List.of(registration("legacy-command", keyId)), apply, success);
    }

    @Test
    void multipleLegacySourcesAndInterruptedRegistrationKeepUnknownGroupsAndOriginalDigests() throws Exception {
        var oldStore = store("old", "old:" + OLD);
        var newStore = store("new", "old:" + OLD + ",new:" + NEW);
        oldStore.reserveCommand(actor, "multi-old-command", "WRITE", "target", input);
        submit(oldStore, "multi-old-command");
        newStore.reserveCommand(actor, "multi-new-command", "WRITE", "target", input);
        submit(newStore, "multi-new-command");
        oldStore.reserveCommand(actor, "multi-conflict-command", "WRITE", "target", input);
        submit(oldStore, "multi-conflict-command");
        var original = jdbc.queryForList("select command_id,request_hash,result,created_at from enterprise_command order by command_id");
        jdbc.execute("update enterprise_command set command_hash_key_id=null,hash_algorithm=null,canonical_version=null");
        jdbc.execute("update enterprise_command_claim set command_hash_key_id=null,hash_algorithm=null,canonical_version=null");
        jdbc.update("update enterprise_command_claim set actor_id=-1 where command_id='multi-conflict-command'");
        var manifest = List.of(registration("multi-old-command", "old"), registration("multi-new-command", "new"),
            registration("multi-conflict-command", "old"));
        runRegistration(manifest, true, false);
        assertEquals("old|HMAC_SHA256|LEGACY_JSON_V1", metadata("enterprise_command", "multi-old-command"));
        assertEquals("new|HMAC_SHA256|LEGACY_JSON_V1", metadata("enterprise_command", "multi-new-command"));
        assertNull(jdbc.queryForObject("select command_hash_key_id from enterprise_command where command_id='multi-conflict-command'", String.class));
        assertEquals(original, jdbc.queryForList("select command_id,request_hash,result,created_at from enterprise_command order by command_id"));
        assertCount(2, "enterprise_audit");
        runRegistration(manifest, true, false);
        assertCount(2, "enterprise_audit");
        assertEquals(Map.of("saved", true), submit(newStore, "multi-old-command"));
        assertEquals(Map.of("saved", true), submit(newStore, "multi-new-command"));
        assertEquals(Map.of("saved", true), newStore.commandResult(actor, "multi-conflict-command").get("result"));
        assertError("COMMAND_CONFLICT", () -> submit(newStore, "multi-conflict-command"));
    }

    private Map<String, String> registration(String commandId, String keyId) {
        return Map.of("commandId", commandId, "keyId", keyId,
            "algorithm", "HMAC_SHA256", "canonicalVersion", "LEGACY_JSON_V1", "source", "fixture $register$ $register_1$ ' \\ evidence");
    }

    private void runRegistration(List<Map<String, String>> entries, boolean apply, boolean success) throws Exception {
        Path manifest = temporary.resolve("metadata.json");
        Files.writeString(manifest, JSON.writeValueAsString(entries));
        var args = new ArrayList<>(List.of("python3", "../../scripts/register-command-history.py", "--manifest", manifest.toString(), "--emit-sql"));
        if (apply) args.addAll(List.of("--apply", "--writers-stopped"));
        var process = new ProcessBuilder(args).start();
        String sql = new String(process.getInputStream().readAllBytes(), java.nio.charset.StandardCharsets.UTF_8);
        assertEquals(0, process.waitFor());
        String file = "/tmp/register.sql";
        postgres.copyFileToContainer(MountableFile.forHostPath(writeSql(sql)), file);
        var result = postgres.execInContainer("psql", "-X", "-v", "ON_ERROR_STOP=1", "-U", "command_test", "-d", "command_test", "-f", file);
        assertEquals(success, result.getExitCode() == 0, "registration exit status matches verified metadata");
    }

    private Path writeSql(String sql) throws Exception { Path file = temporary.resolve("register.sql"); Files.writeString(file, sql); return file; }
    private EnterpriseStore store(String current, String keys) { return new EnterpriseStore(jdbc, new DataSourceTransactionManager(source), new CommandDigest(JSON, current, keys)); }
    private Map<String, Object> submit(EnterpriseStore store, String id) { return store.command(actor, id, "WRITE", "target", input, () -> Map.of("saved", true)); }
    private String metadata(String table, String id) {
        return jdbc.queryForObject("select command_hash_key_id||'|'||hash_algorithm||'|'||canonical_version from " + table + " where command_id=?", String.class, id);
    }
    private void assertCount(int count, String table) { assertEquals(count, jdbc.queryForObject("select count(*) from " + table, Integer.class)); }
    private void assertError(String code, Runnable action) { assertEquals(code, assertThrows(EnterpriseException.class, action::run).code()); }
}
