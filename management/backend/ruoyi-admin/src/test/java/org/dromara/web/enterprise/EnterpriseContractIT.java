package org.dromara.web.enterprise;

import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.utility.MountableFile;
import tools.jackson.databind.json.JsonMapper;

import java.io.ByteArrayOutputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.nio.file.Files;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.CompletableFuture;

import static org.junit.jupiter.api.Assertions.*;

/** Real HTTP, PostgreSQL transactions and Redis sessions; no mocked business dependencies. */
@Tag("integration")
@Testcontainers
@ActiveProfiles({"management", "enterprise"})
@SpringBootTest(classes = org.dromara.DromaraApplication.class, webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class EnterpriseContractIT {
    private static final String PASSWORD = "测试 密码 8Q!mZn7#rT4-Star";
    private static final String SERVICE_PASSWORD = UUID.randomUUID().toString();
    private static final Path DATABASE = Path.of("../../database/enterprise").toAbsolutePath().normalize();
    @TempDir static Path credentialDirectory;

    @Container
    static final GenericContainer<?> postgres = new GenericContainer<>("postgres:17-alpine")
        .withEnv("POSTGRES_DB", "enterprise_test").withEnv("POSTGRES_USER", "enterprise_test")
        .withEnv("POSTGRES_PASSWORD", SERVICE_PASSWORD).withExposedPorts(5432)
        .withCopyToContainer(MountableFile.forHostPath(DATABASE), "/opt/enterprise-database")
        .withCopyToContainer(MountableFile.forHostPath(DATABASE.resolve("bootstrap.sh")), "/docker-entrypoint-initdb.d/000-enterprise-bootstrap.sh")
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n", 2));

    @Container
    static final GenericContainer<?> redis = redisContainer();
    @Container
    static final GenericContainer<?> deliveryRedis = redisContainer();

    private static GenericContainer<?> redisContainer() {
        return new GenericContainer<>("redis:7.4-alpine").withExposedPorts(6379)
            .withCommand("redis-server", "--requirepass", SERVICE_PASSWORD, "--appendonly", "no", "--save", "")
            .waitingFor(Wait.forLogMessage(".*Ready to accept connections.*\\n", 1));
    }

    @DynamicPropertySource
    static void services(DynamicPropertyRegistry properties) {
        properties.add("enterprise.ai.execution.admission-profile", () -> "INDEPENDENT_RUNTIME_V1");
        properties.add("spring.datasource.dynamic.datasource.master.url", () -> "jdbc:postgresql://" + postgres.getHost() + ":" + postgres.getMappedPort(5432) + "/enterprise_test");
        properties.add("spring.datasource.dynamic.datasource.master.username", () -> "enterprise_test");
        properties.add("spring.datasource.dynamic.datasource.master.password", () -> SERVICE_PASSWORD);
        properties.add("spring.data.redis.host", redis::getHost);
        properties.add("spring.data.redis.port", () -> redis.getMappedPort(6379));
        properties.add("spring.data.redis.password", () -> SERVICE_PASSWORD);
        properties.add("MANAGEMENT_JWT_SECRET", () -> SERVICE_PASSWORD + SERVICE_PASSWORD);
        properties.add("ENTERPRISE_COMMAND_KEY_ID", () -> "it-command-v1");
        properties.add("ENTERPRISE_COMMAND_KEYS", () -> "it-command-v1:" + Base64.getEncoder().encodeToString(new byte[32]));
        properties.add("ENTERPRISE_DELIVERY_KEY", () -> Base64.getEncoder().encodeToString(new byte[32]));
        properties.add("ENTERPRISE_DELIVERY_REDIS_PASSWORD", () -> SERVICE_PASSWORD);
        properties.add("enterprise.delivery.redis.host", deliveryRedis::getHost);
        properties.add("enterprise.delivery.redis.port", () -> deliveryRedis.getMappedPort(6379));
        properties.add("enterprise.import.validated", () -> true);
        properties.add("enterprise.ai.allowed-provider-hosts", () -> "api.provider.test");
        properties.add("enterprise.native-secret-content.current-key-id", () -> "it-native-content");
        properties.add("enterprise.native-secret-content.keys", () -> "it-native-content:"+Base64.getEncoder().encodeToString(new byte[32]));
        properties.add("enterprise.ai.settlement-currency", () -> "USD");
        properties.add("enterprise.ai.tasks.max-calls", () -> "3");
        properties.add("enterprise.ai.tasks.max-active-seconds", () -> "120");
        properties.add("enterprise.ai.tasks.max-consecutive-failures", () -> "2");
        properties.add("enterprise.ai.secrets.root", () -> {
            try { return credentialDirectory.toRealPath().resolve("volume").toString(); }
            catch(java.io.IOException failure) { throw new IllegalStateException("Test volume cannot be initialized",failure); }
        });
        properties.add("enterprise.ai.secrets.encryption-key-id", () -> "http-aes");
        properties.add("enterprise.ai.secrets.encryption-keys", () -> "http-aes:"+testKey(1));
        properties.add("enterprise.ai.secrets.fingerprint-key-id", () -> "http-inner");
        properties.add("enterprise.ai.secrets.fingerprint-keys", () -> "http-inner:"+testKey(2));
        properties.add("logging.file.path", () -> "target/integration-logs");
    }

    @Autowired JdbcTemplate jdbc;
    @Autowired EnterpriseSessions enterpriseSessions;
    @Autowired EnterpriseStore enterpriseStore;
    @Value("${local.server.port}") int port;
    private final JsonMapper json = JsonMapper.builder().build();
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build();

    @BeforeEach
    void reset() throws Exception {
        assertEquals(java.util.stream.IntStream.rangeClosed(1,64).mapToObj(i->"V%03d".formatted(i)).collect(java.util.stream.Collectors.joining(",")), jdbc.queryForObject("select string_agg(version, ',' order by version) from enterprise_schema_history", String.class));
        jdbc.execute("""
            truncate enterprise_governance_policy,enterprise_ai_task,enterprise_ai_control_outbox,enterprise_ai_model_grant_item,enterprise_ai_model_grant,enterprise_ai_integration_outbox,enterprise_ai_operation,enterprise_ai_impact_item,enterprise_ai_impact_preview,enterprise_ai_origin_session,enterprise_ai_session_revocation,
              enterprise_ai_price_source_ref,enterprise_ai_price_item,enterprise_ai_price_revision,enterprise_ai_price_source,
              enterprise_ai_model_revision,enterprise_ai_model,enterprise_ai_provider_config_revision,enterprise_ai_provider,
              enterprise_management_scope,enterprise_delivery,
              enterprise_command,enterprise_command_claim,enterprise_audit,enterprise_import_batch,
              sys_user_role,sys_user_post,sys_user,sys_post,sys_dept,sys_oper_log,sys_login_info restart identity cascade
            """);
        jdbc.update("update enterprise_instance set state='NOT_INITIALIZED',first_admin_id=null,root_dept_id=null,organization_version=1,version=1,initialized_at=null where id=1");
        jdbc.update("update enterprise_ai_control_state set version=1,policy_epoch=1,catalog_version=1,organization_version=1 where instance_id=1");
        jdbc.update("insert into enterprise_ai_model_default(instance_id) values (1) on conflict(instance_id) do update set model_id=null,version=1");
        for (GenericContainer<?> service : List.of(redis, deliveryRedis)) {
            assertEquals(0, service.execInContainer("redis-cli", "-a", SERVICE_PASSWORD, "FLUSHDB").getExitCode());
        }
    }

    @Test
    void initializationIsSerializedAndClosesAfterOneAdministrator() throws Exception {
        var tasks = List.of("first.admin", "other.admin").stream().map(login -> CompletableFuture.supplyAsync(() -> {
            try { return request("POST", "/enterprise/setup", null, Map.of("enterpriseName", "并发测试企业", "login", login, "name", "管理员", "password", PASSWORD,
                "confirmPassword", PASSWORD, "commandId", UUID.randomUUID().toString())).status(); }
            catch (Exception failure) { throw new IllegalStateException("Concurrent setup request failed", failure); }
        })).toList();
        assertEquals(List.of(200, 409), tasks.stream().map(CompletableFuture::join).sorted().toList());
        assertEquals(1, jdbc.queryForObject("select count(*) from sys_user", Integer.class));
        assertEquals(1, jdbc.queryForObject("select count(*) from sys_dept", Integer.class));
        assertEquals("并发测试企业", jdbc.queryForObject("select dept_name from sys_dept", String.class));
        assertEquals(jdbc.queryForObject("select organization_version from enterprise_instance where id=1",Long.class),
            jdbc.queryForObject("select organization_version from enterprise_ai_control_state where instance_id=1",Long.class));
        assertEquals(1L,jdbc.queryForObject("select count(*) from enterprise_ai_control_outbox where event_type='ORGANIZATION_CHANGED'",Long.class));
        assertEquals(1, jdbc.queryForObject("select count(*) from sys_user u join enterprise_instance i on i.first_admin_id=u.user_id and i.root_dept_id=u.dept_id", Integer.class));
        assertEquals("READY", data("GET", "/enterprise/setup/status", null, null).get("state"));
    }

    @Test
    void enterpriseNameIsRequiredAndValidatedBeforeInitialization() throws Exception {
        var input = new LinkedHashMap<String, Object>(Map.of("login", "it.admin", "name", "管理员", "password", PASSWORD,
            "confirmPassword", PASSWORD, "commandId", UUID.randomUUID().toString()));
        assertEquals(400, request("POST", "/enterprise/setup", null, input).status());
        for (String name : List.of("", "   ", "企".repeat(81), "企业\n名称")) {
            input.put("enterpriseName", name);
            assertEquals(400, request("POST", "/enterprise/setup", null, input).status());
        }
        assertEquals(0, jdbc.queryForObject("select count(*) from sys_dept", Integer.class));
        assertEquals(0, jdbc.queryForObject("select count(*) from sys_user", Integer.class));
        assertEquals("NOT_INITIALIZED", data("GET", "/enterprise/setup/status", null, null).get("state"));
    }

    @Test
    void auditFailureRollsBackRootAdministratorAndReadyStateTogether() throws Exception {
        jdbc.execute("create function fail_setup_audit() returns trigger language plpgsql as $$ begin raise exception 'injected setup failure'; end; $$");
        jdbc.execute("create trigger fail_setup_audit before insert on enterprise_audit for each row execute function fail_setup_audit()");
        try {
            assertEquals(503, request("POST", "/enterprise/setup", null, Map.of("enterpriseName", "事务测试企业", "login", "it.admin",
                "name", "管理员", "password", PASSWORD, "confirmPassword", PASSWORD, "commandId", UUID.randomUUID().toString())).status());
            assertEquals(0, jdbc.queryForObject("select count(*) from sys_dept", Integer.class));
            assertEquals(0, jdbc.queryForObject("select count(*) from sys_user", Integer.class));
            assertNull(jdbc.queryForObject("select root_dept_id from enterprise_instance", Long.class));
            assertEquals("NOT_INITIALIZED", data("GET", "/enterprise/setup/status", null, null).get("state"));
            assertEquals(1L,jdbc.queryForObject("select policy_epoch from enterprise_ai_control_state where instance_id=1",Long.class));
            assertEquals(0L,jdbc.queryForObject("select count(*) from enterprise_ai_control_outbox",Long.class));
        } finally {
            jdbc.execute("drop trigger fail_setup_audit on enterprise_audit");
            jdbc.execute("drop function fail_setup_audit()");
        }
        initialize();
        assertEquals("READY", data("GET", "/enterprise/setup/status", null, null).get("state"));
    }

    @Test
    void enterpriseRootCanBeRenamedAndProtectsTheWholeDepartmentTree() throws Exception {
        String admin = initialize();
        var root = list(data("GET", "/enterprise/departments", admin, null).get("items")).getFirst();
        assertEquals(true, root.get("isRoot")); assertNull(root.get("parentId"));
        assertEquals(root.get("id"), data("GET", "/enterprise/profile", admin, null).get("departmentId"));
        var child = department(admin, "IT-CHILD");
        assertEquals(root.get("id"), child.get("parentId"));
        for (var action : List.of(Map.entry("DELETE", ""), Map.entry("POST", "/status"), Map.entry("PUT", ""))) {
            var fields = new LinkedHashMap<String, Object>(Map.of("expectedVersion", root.get("version"), "name", "不能更改根结构",
                "status", "DISABLED", "parentId", child.get("id")));
            var denied = request(action.getKey(), "/enterprise/departments/" + root.get("id") + action.getValue(), admin, mutation(fields));
            assertEquals(409, denied.status()); assertEquals("ROOT_DEPARTMENT_PROTECTED", denied.body().get("errorCode"));
        }
        var renamed = data("PUT", "/enterprise/departments/" + root.get("id"), admin,
            mutation(Map.of("expectedVersion", root.get("version"), "name", "新的企业名称", "parentId", 0)));
        assertEquals("新的企业名称", renamed.get("name")); assertEquals(true, renamed.get("isRoot"));
        assertNull(renamed.get("parentId")); assertEquals("ACTIVE", renamed.get("status"));
        var invalidMove = preview(admin, List.of(List.of(root.get("code").toString(), "导入移动根部门", child.get("code").toString())), "DEPARTMENTS", "UPDATE");
        assertEquals(1, map(invalidMove.get("counts")).get("errors"));
        assertEquals("ROOT_DEPARTMENT_PROTECTED", list(list(invalidMove.get("rows")).getFirst().get("errors")).getFirst().get("code"));
        var batch = preview(admin, List.of(List.of("IT-IMPORTED", "导入一级部门", "")), "DEPARTMENTS", "ADD");
        assertEquals(root.get("code"), map(list(batch.get("rows")).getFirst().get("after")).get("parentCode"));
        data("POST", "/enterprise/imports/" + batch.get("batchId") + "/commit", admin, mutation(Map.of("expectedVersion", batch.get("version"))));
        assertEquals(Long.valueOf(root.get("id").toString()), jdbc.queryForObject("select parent_id from sys_dept where dept_code='IT-IMPORTED'", Long.class));
        assertEquals(1, jdbc.queryForObject("select count(*) from sys_dept where parent_id=0 and del_flag='0'", Integer.class));
        assertThrows(org.springframework.dao.DataAccessException.class,
            () -> jdbc.update("update sys_dept set status='1' where dept_id=?", Long.valueOf(root.get("id").toString())));
    }

    @Test
    void mixedImportPersistsRowsInOrderAndReplaysWithoutDuplicateCredentials() throws Exception {
        String admin = initialize();
        department(admin, "IT-A");
        var batch = preview(admin, List.of(List.of("row.first", "有效员工", "IT-A", "00123", ""),
            List.of("row.invalid", "无效员工", "UNKNOWN", "", ""),
            List.of("ROW.FIRST", "重复员工", "IT-A", "", "")));
        var command = mutation(Map.of("expectedVersion", batch.get("version")));
        String path = "/enterprise/imports/" + batch.get("batchId") + "/commit";
        long originalEpoch=jdbc.queryForObject("select policy_epoch from enterprise_ai_control_state where instance_id=1",Long.class);
        long originalEvents=jdbc.queryForObject("select count(*) from enterprise_ai_control_outbox where event_type='ORGANIZATION_CHANGED'",Long.class);
        var result = data("POST", path, admin, command);
        assertEquals(Map.of("added", 1, "updated", 0, "moved", 0, "errors", 2), result.get("counts"));
        assertEquals(List.of("SAVED", "FAILED", "FAILED"), list(result.get("rows")).stream().map(row -> row.get("state")).toList());
        assertEquals(result, data("POST", path, admin, command));
        assertEquals(result, data("POST", path, admin, mutation(Map.of("expectedVersion", batch.get("version")))));
        assertEquals(1, jdbc.queryForObject("select count(*) from sys_user where user_name='row.first'", Integer.class));
        assertEquals("00123", jdbc.queryForObject("select job_number from sys_user where user_name='row.first'", String.class));
        assertEquals(1, jdbc.queryForObject("select count(*) from enterprise_delivery", Integer.class));
        assertEquals(3, jdbc.queryForObject("select count(*) from enterprise_import_row", Integer.class));
        assertEquals(originalEpoch+1,jdbc.queryForObject("select policy_epoch from enterprise_ai_control_state where instance_id=1",Long.class));
        assertEquals(originalEvents+1,jdbc.queryForObject("select count(*) from enterprise_ai_control_outbox where event_type='ORGANIZATION_CHANGED'",Long.class));
        assertEquals(jdbc.queryForObject("select organization_version from enterprise_instance where id=1",Long.class),jdbc.queryForObject("select organization_version from enterprise_ai_control_state where instance_id=1",Long.class));
    }

    @ParameterizedTest
    @ValueSource(strings = {"PEOPLE", "DEPARTMENTS"})
    void upsertDoesNotTurnPreviewAddsIntoUpdates(String kind) throws Exception {
        String admin = initialize();
        var department = department(admin, "IT-A");
        var rows = "PEOPLE".equals(kind) ? List.of(List.of("late.object", "导入资料", "IT-A")) : List.of(List.of("LATE-OBJECT", "导入资料", ""));
        var batch = preview(admin, rows, kind, "UPSERT");
        var created = "PEOPLE".equals(kind) ? person(admin, "late.object", department) : department(admin, "LATE-OBJECT");
        var result = data("POST", "/enterprise/imports/" + batch.get("batchId") + "/commit", admin, mutation(Map.of("expectedVersion", batch.get("version"))));
        assertEquals(Map.of("added", 0, "updated", 0, "moved", 0, "errors", 1), result.get("counts"));
        assertEquals("OBJECT_EXISTS", list(list(result.get("rows")).getFirst().get("errors")).getFirst().get("code"));
        var current = importedObject(admin, kind, created.get("id"));
        assertEquals(created.get("name"), current.get("name")); assertEquals(created.get("version"), current.get("version"));
    }

    @ParameterizedTest
    @ValueSource(strings = {"PEOPLE", "DEPARTMENTS"})
    void upsertRetainsDuplicateIdentityErrorsFromTheFile(String kind) throws Exception {
        String admin = initialize(); department(admin, "IT-A");
        var rows = "PEOPLE".equals(kind) ? List.of(List.of("file.duplicate", "第一行", "IT-A"), List.of("FILE.DUPLICATE", "第二行", "IT-A"))
            : List.of(List.of("FILE-DUPLICATE", "第一行", ""), List.of("FILE-DUPLICATE", "第二行", ""));
        var batch = preview(admin, rows, kind, "UPSERT");
        var result = data("POST", "/enterprise/imports/" + batch.get("batchId") + "/commit", admin, mutation(Map.of("expectedVersion", batch.get("version"))));
        assertEquals(Map.of("added", 1, "updated", 0, "moved", 0, "errors", 1), result.get("counts"));
        assertEquals("PEOPLE".equals(kind) ? "DUPLICATE_LOGIN" : "DUPLICATE_DEPARTMENT_CODE",
            list(list(result.get("rows")).getLast().get("errors")).getFirst().get("code"));
        var saved = list(result.get("items")).getFirst();
        assertEquals("第一行", importedObject(admin, kind, saved.get("id")).get("name"));
    }

    @Test
    void interruptedImportExposesCommittedRowsAndResumesAfterExpiry() throws Exception {
        String admin = initialize(); department(admin, "IT-A");
        var batch = preview(admin, List.of(List.of("resume.first", "第一行", "IT-A"), List.of("resume.second", "第二行", "IT-A")));
        var command = mutation(Map.of("expectedVersion", batch.get("version")));
        String path = "/enterprise/imports/" + batch.get("batchId");
        // Revoke the actor as the first business row commits, forcing the next row to stop.
        jdbc.execute("""
            create function it_import_revoke() returns trigger language plpgsql as $$ begin
            if new.action='CREATE_PERSON' and new.after_value->>'login'='resume.first' then
              update sys_user set auth_version=auth_version+1 where user_name='it.admin';
            end if; return new; end; $$;
            create trigger it_import_revoke before insert on enterprise_audit for each row execute function it_import_revoke()
            """);
        try { assertEquals(401, request("POST", path + "/commit", admin, command).status()); }
        finally { jdbc.execute("drop trigger it_import_revoke on enterprise_audit; drop function it_import_revoke()"); }
        assertEquals("COMMITTING", jdbc.queryForObject("select state from enterprise_import_batch where id=?", String.class, batch.get("batchId")));
        jdbc.update("update enterprise_import_batch set expires_at=now()-interval '1 second' where id=?", batch.get("batchId"));
        admin = login("it.admin", PASSWORD);
        var view = data("GET", path, admin, null);
        assertEquals("COMMITTING", view.get("state"));
        var progress = map(view.get("progress"));
        assertEquals(1, progress.get("processedRows")); assertEquals(2, progress.get("totalRows"));
        assertEquals("SAVED", list(view.get("rows")).getFirst().get("state"));
        assertNotNull(list(progress.get("items")).getFirst().get("deliveryId"));
        var result = data("POST", path + "/commit", admin, command);
        assertEquals(Map.of("added", 2, "updated", 0, "moved", 0, "errors", 0), result.get("counts"));
        assertEquals(result, data("POST", path + "/commit", admin, command));
        assertEquals(2, jdbc.queryForObject("select count(*) from enterprise_delivery", Integer.class));
        assertEquals(2, jdbc.queryForObject("select count(*) from enterprise_import_row where batch_id=?", Integer.class, batch.get("batchId")));
    }

    @Test
    void failedRowAuditRollsBackItsUserRelationsCommandAndDeliveryOnly() throws Exception {
        String admin = initialize();
        department(admin, "IT-A");
        jdbc.execute("""
            create function it_audit_fault() returns trigger language plpgsql as $$ begin
            if new.action='CREATE_PERSON' and new.after_value->>'login'='row.audit.fail' then
              raise exception 'integration audit fault'; end if; return new; end; $$;
            create trigger it_audit_fault before insert on enterprise_audit for each row execute function it_audit_fault()
            """);
        try {
            var batch = preview(admin, List.of(List.of("row.audit.fail", "审计故障", "IT-A", "", ""),
                List.of("row.audit.ok", "正常员工", "IT-A", "", "")));
            var result = data("POST", "/enterprise/imports/" + batch.get("batchId") + "/commit", admin,
                mutation(Map.of("expectedVersion", batch.get("version"))));
            assertEquals(Map.of("added", 1, "updated", 0, "moved", 0, "errors", 1), result.get("counts"));
            assertEquals(0, jdbc.queryForObject("select count(*) from sys_user where user_name='row.audit.fail'", Integer.class));
            assertEquals(1, jdbc.queryForObject("select count(*) from sys_user where user_name='row.audit.ok'", Integer.class));
            assertEquals(1, jdbc.queryForObject("select count(*) from enterprise_delivery", Integer.class));
            assertEquals(0, jdbc.queryForObject("select count(*) from sys_user_role r left join sys_user u on u.user_id=r.user_id where u.user_id is null", Integer.class));
            assertEquals(0, jdbc.queryForObject("select count(*) from enterprise_command where command_type='IMPORT_ROW' and target=?",
                Integer.class, batch.get("batchId") + ":2"));
        } finally {
            jdbc.execute("drop trigger it_audit_fault on enterprise_audit; drop function it_audit_fault()");
        }
    }

    @Test
    void roleChangeRevokesSessionAndIndependentScopeDoesNotFollowHomeDepartment() throws Exception {
        String admin = initialize();
        var inside = department(admin, "INSIDE");
        var outside = department(admin, "OUTSIDE");
        var visible = person(admin, "visible.employee", inside);
        var hidden = person(admin, "hidden.employee", outside);
        var manager = person(admin, "scope.manager", outside);
        String oldToken = activate(admin, manager);
        manager = data("GET", "/enterprise/people/" + manager.get("id"), admin, null);
        data("PUT", "/enterprise/people/" + manager.get("id") + "/role", admin,
            mutation(Map.of("expectedVersion", manager.get("version"), "role", "DEPARTMENT_ADMIN",
                "managementScopes", List.of(Map.of("departmentId", inside.get("id"), "includeChildren", true)))));
        assertEquals(401, request("GET", "/enterprise/auth/me", oldToken, null).status());
        String scoped = login("scope.manager", PASSWORD);
        assertEquals(visible.get("id"), data("GET", "/enterprise/people/" + visible.get("id"), scoped, null).get("id"));
        var denied = request("GET", "/enterprise/people/" + hidden.get("id"), scoped, null);
        assertEquals(404, denied.status());
        assertFalse(json.writeValueAsString(denied.body()).contains("hidden.employee"));
        assertEquals(1, data("GET", "/enterprise/people?pageSize=100", scoped, null).get("total"));
        assertEquals(403, request("POST", "/enterprise/people", scoped,
            mutation(Map.of("login", "denied.employee", "name", "禁止创建", "departmentId", inside.get("id")))).status());
        assertEquals(0, jdbc.queryForObject("select count(*) from sys_user where user_name='denied.employee'", Integer.class));
    }

    @Test
    void credentialDeliveryIsOnceOnlyAndDisableRevokesExistingSession() throws Exception {
        String admin = initialize();
        var person = person(admin, "credential.employee", department(admin, "IT-A"));
        String employee = activate(admin, person);
        assertEquals(410, request("POST", "/enterprise/deliveries/" + person.get("deliveryId") + "/claim", admin, Map.of()).status());
        person = data("GET", "/enterprise/people/" + person.get("id"), admin, null);
        data("POST", "/enterprise/people/" + person.get("id") + "/status", admin,
            mutation(Map.of("expectedVersion", person.get("version"), "state", "DISABLED", "confirmationLogin", person.get("login"))));
        assertEquals(401, request("GET", "/enterprise/auth/me", employee, null).status());
        String persistent = jdbc.queryForObject("select coalesce(string_agg(result::text,''),'') from enterprise_command", String.class);
        assertFalse(persistent.contains(PASSWORD));
        assertFalse(persistent.contains("credential_hash"));
    }

    @Test
    void concurrentAdministratorDisablePreservesOneAvailableAdministrator() throws Exception {
        String admin = initialize();
        var second = person(admin, "second.admin", department(admin, "IT-A"));
        activate(admin, second);
        second = data("GET", "/enterprise/people/" + second.get("id"), admin, null);
        data("PUT", "/enterprise/people/" + second.get("id") + "/role", admin,
            mutation(Map.of("expectedVersion", second.get("version"), "role", "ENTERPRISE_ADMIN", "managementScopes", List.of())));
        String other = login("second.admin", PASSWORD);
        var first = data("GET", "/enterprise/profile", admin, null);
        second = data("GET", "/enterprise/people/" + second.get("id"), admin, null);
        var actors = List.of(Map.entry(admin, first), Map.entry(other, second));
        var tasks = actors.stream().map(actor -> CompletableFuture.supplyAsync(() -> {
            try { return request("POST", "/enterprise/people/" + actor.getValue().get("id") + "/status", actor.getKey(),
                mutation(Map.of("expectedVersion", actor.getValue().get("version"), "state", "DISABLED", "confirmationLogin", actor.getValue().get("login")))).status(); }
            catch (Exception failure) { throw new IllegalStateException("Concurrent status request failed", failure); }
        })).toList();
        assertEquals(List.of(200, 409), tasks.stream().map(CompletableFuture::join).sorted().toList());
        assertEquals(1, jdbc.queryForObject("select count(*) from sys_user where account_status='ACTIVE'", Integer.class));
    }

    @Test
    void aiReceiptsRequireServerWebAudienceAndPreserveLegacyWebSessions() throws Exception {
        String admin = initialize();
        String commandId = UUID.randomUUID().toString();
        Long owner = jdbc.queryForObject("select user_id from sys_user where user_name='it.admin'", Long.class);
        jdbc.update("""
            insert into enterprise_command(command_id,actor_id,command_type,target,request_hash,result,
              command_hash_key_id,hash_algorithm,canonical_version)
            values(?,?,'AI_PROVIDER_CREATE','42',repeat('0',64),'{"id":"42"}'::jsonb,
              'it-command-v1','HMAC_SHA256','COMMAND_JSON_V1')
            """, commandId, owner);
        String path = "/enterprise/commands/" + commandId;
        assertEquals(Map.of("id", "42"), data("GET", path, admin, null).get("result"));
        var session = cn.dev33.satoken.stp.StpUtil.getTokenSessionByToken(admin);
        assertEquals(EnterpriseActor.WEB, session.get("enterpriseAudience"));
        session.delete("enterpriseAudience");
        assertEquals(Map.of("id", "42"), data("GET", path, admin, null).get("result"));
        session.set("enterpriseAudience", EnterpriseActor.DESKTOP);
        // The HTTP helper always sends clientid=enterprise-web; it cannot override server audience.
        var denied = request("GET", path, admin, null);
        assertEquals(403, denied.status());
        assertEquals("WEB_SESSION_REQUIRED", denied.body().get("errorCode"));
        assertEquals(403, request("GET", "/enterprise/ai/operations/" + UUID.randomUUID(), admin, null).status());
        session.set("enterpriseAudience", EnterpriseActor.WEB);
        assertEquals(Map.of("id", "42"), data("GET", path, admin, null).get("result"));
    }

    @Test
    void aiReadPreviewAndRecoveryRejectOtherRolesAndInternalRoutesNeverUseWebFallback() throws Exception {
        String admin = initialize();
        var department = department(admin, "AI-SCOPE");
        var person = person(admin, "ai.manager", department);
        String employee = activate(admin, person);
        assertEquals(403, request("GET", "/enterprise/ai/capabilities", employee, null).status());
        var current = data("GET", "/enterprise/people/" + person.get("id"), admin, null);
        data("PUT", "/enterprise/people/" + person.get("id") + "/role", admin,
            mutation(Map.of("expectedVersion", current.get("version"), "role", EnterpriseActor.DEPARTMENT_ADMIN,
                "managementScopes", List.of(Map.of("departmentId", department.get("id"), "includeChildren", true)))));
        String manager = login("ai.manager", PASSWORD);
        assertEquals(401, request("GET", "/enterprise/ai/capabilities", employee, null).status());
        assertEquals(403, request("GET", "/enterprise/ai/capabilities", manager, null).status());
        assertEquals(403, request("POST", "/enterprise/ai/impacts:preview", manager, Map.of()).status());
        assertEquals(403, request("POST", "/enterprise/ai/operations/" + UUID.randomUUID() + "/recover", manager, Map.of()).status());
        for (String path : List.of("/internal/ai/deployment/claims", "/enterprise/internal/ai/admissions")) {
            for (String token : Arrays.asList(admin, null)) {
                var denied = request("POST", path, token, Map.of());
                assertEquals(503, denied.status());
                assertEquals("SERVICE_AUTHENTICATION_UNAVAILABLE", denied.body().get("errorCode"));
            }
        }
    }

    @Test
    void aiOperationHttpContractsReadCurrentFactsAndRejectUnlistedInput() throws Exception {
        String admin = initialize();
        enterpriseStore.tx(()->{
            jdbc.update("insert into enterprise_ai_provider(id,name,current_config_version) values (42,'操作契约夹具',1)");
            jdbc.update("insert into enterprise_ai_provider_config_revision(provider_id,revision,protocol_profile_id,endpoint) values (42,1,'OPENAI_CHAT_COMPLETIONS_V1','https://api.provider.test/v1')");
            return null;
        });
        String origin = UUID.randomUUID().toString(); String commandId = UUID.randomUUID().toString(); String id = UUID.randomUUID().toString();
        Long owner = jdbc.queryForObject("select user_id from sys_user where user_name='it.admin'", Long.class);
        jdbc.update("insert into enterprise_ai_origin_session(ref,token_fingerprint,actor_id,auth_version,expires_at,last_activity) values(?::uuid,repeat('a',64),?,1,now()+interval '8 hours',now())", origin, owner);
        jdbc.update("insert into enterprise_command(command_id,actor_id,command_type,target,request_hash,result) values(?,?,'AI_CREDENTIAL_REPLACE','42',repeat('0',64),?::jsonb)",
            commandId, owner, json.writeValueAsString(Map.of("operationId", id, "state", "ACCEPTED")));
        jdbc.update("""
            insert into enterprise_ai_operation(id,origin_command_id,actor_id,actor_login,actor_auth_version,origin_session_ref,
              kind,target_type,target_id,phase,state,cleanup_state,intent,result)
            values(?::uuid,?,?,'it.admin',1,?::uuid,'CREDENTIAL_REPLACE','PROVIDER',42,'COMMITTING','SUCCEEDED','UNKNOWN',
              '{"secretRef":"internal-only-reference"}'::jsonb,'{"appliedVersion":"2","policyEpoch":"1","appliedAt":"2026-10-11T00:00:00Z"}'::jsonb)
            """, id, commandId, owner, origin);
        var current = data("GET", "/enterprise/ai/operations/" + id, admin, null);
        assertEquals("SUCCEEDED", current.get("state")); assertEquals("UNKNOWN", current.get("cleanupState")); assertEquals("1", current.get("version"));
        assertFalse(json.writeValueAsString(current).contains("internal-only-reference"));
        assertFalse(current.containsKey("originSessionRef"));
        assertEquals(1, data("GET", "/enterprise/ai/providers/42/operations", admin, null).get("total"));
        assertEquals(400, request("GET", "/enterprise/ai/providers/42/operations?pageSize=10", admin, null).status());
        assertEquals(400, request("GET", "/enterprise/ai/operations/" + id + "?unexpected=1", admin, null).status());
        for (Map<String, Object> input : List.<Map<String, Object>>of(
            Map.of("commandId", UUID.randomUUID().toString(), "reason", "核对", "expectedVersion", 1, "mode", "RECONCILE"),
            Map.of("commandId", UUID.randomUUID().toString(), "reason", "核对", "expectedVersion", "1", "mode", "FORCE_SUCCESS"),
            Map.of("commandId", UUID.randomUUID().toString(), "reason", "核对", "expectedVersion", "1", "mode", "RECONCILE", "apiKey", "private-secret"))) {
            var invalid = request("POST", "/enterprise/ai/operations/" + id + "/recover", admin, input);
            assertEquals(400, invalid.status()); assertFalse(json.writeValueAsString(invalid.body()).contains("private-secret"));
        }
        assertEquals(409, request("POST", "/enterprise/ai/operations/" + id + "/cancel", admin,
            Map.of("commandId", UUID.randomUUID().toString(), "reason", "取消", "expectedVersion", "1")).status());
        assertEquals(1, jdbc.queryForObject("select count(*) from enterprise_command where command_type='AI_CREDENTIAL_REPLACE'", Integer.class));
    }

    @Test
    void aiOriginalSessionReferenceIsServerGeneratedAndLogoutRevokesCommitAuthority() throws Exception {
        String admin = initialize();
        var user = jdbc.queryForMap("select user_id,auth_version from sys_user where user_name='it.admin'");
        long owner = EnterpriseStore.number(user.get("user_id")); long authVersion = EnterpriseStore.number(user.get("auth_version"));
        var actor = new EnterpriseActor(owner, "it.admin", EnterpriseActor.ADMIN, EnterpriseActor.NORMAL, authVersion, EnterpriseActor.WEB);
        var mockRequest = new org.springframework.mock.web.MockHttpServletRequest();
        mockRequest.addHeader("Authorization", "Bearer " + admin); mockRequest.addHeader("clientid", "enterprise-web");
        mockRequest.setAttribute(EnterpriseSessions.REQUEST_ACTOR, actor);
        var previous = org.springframework.web.context.request.RequestContextHolder.getRequestAttributes();
        String reference;
        try {
            org.springframework.web.context.request.RequestContextHolder.setRequestAttributes(new org.springframework.web.context.request.ServletRequestAttributes(mockRequest));
            cn.dev33.satoken.context.SaTokenContextForThreadLocalStaff.setModelBox(
                new cn.dev33.satoken.servlet.model.SaRequestForServlet(mockRequest),
                new cn.dev33.satoken.servlet.model.SaResponseForServlet(new org.springframework.mock.web.MockHttpServletResponse()),
                new cn.dev33.satoken.servlet.model.SaStorageForServlet(mockRequest));
            reference = enterpriseSessions.aiOriginReference();
            assertEquals(reference, enterpriseSessions.aiOriginReference());
        } finally {
            cn.dev33.satoken.context.SaTokenContextForThreadLocalStaff.clearModelBox();
            org.springframework.web.context.request.RequestContextHolder.setRequestAttributes(previous);
        }
        assertEquals(actor, enterpriseSessions.requireAiOrigin(owner, authVersion, reference));
        enterpriseStore.tx(() -> { enterpriseSessions.requireAiOriginCommit(owner, authVersion, reference); return null; });
        assertFalse(jdbc.queryForObject("select row_to_json(s)::text from enterprise_ai_origin_session s where ref=?::uuid", String.class, reference).contains(admin));
        assertEquals(200, request("POST", "/enterprise/auth/logout", admin, Map.of()).status());
        assertNotNull(jdbc.queryForObject("select revoked_at from enterprise_ai_origin_session where ref=?::uuid", java.sql.Timestamp.class, reference));
        assertThrows(EnterpriseException.class, () -> enterpriseSessions.requireAiOrigin(owner, authVersion, reference));
        assertThrows(EnterpriseException.class, () -> enterpriseStore.tx(() -> { enterpriseSessions.requireAiOriginCommit(owner, authVersion, reference); return null; }));
    }

    @Test
    void aiCatalogHttpPersistsRealDraftsAndRejectsWritableReadFields() throws Exception {
        String admin=initialize();
        var capabilities=data("GET","/enterprise/ai/capabilities",admin,null);
        assertEquals(false,map(capabilities.get("readiness")).get("checkReady"));
        var providerRequest=aiMutation(Map.of("name","测试 Provider","protocolProfileId","OPENAI_CHAT_COMPLETIONS_V1","endpoint","https://api.provider.test/v1"));
        var provider=data("POST","/enterprise/ai/providers",admin,providerRequest);
        assertEquals("DRAFT",provider.get("state"));assertEquals("1",provider.get("version"));assertEquals(false,map(provider.get("credentialSummary")).get("configured"));
        assertEquals(provider,data("POST","/enterprise/ai/providers",admin,providerRequest));
        assertEquals(1,((Number)data("GET","/enterprise/ai/providers?page=1&pageSize=20",admin,null).get("total")).intValue());
        assertEquals(400,request("GET","/enterprise/ai/providers?secretRef=internal",admin,null).status());
        var invalid=new LinkedHashMap<>(providerRequest);invalid.put("commandId",UUID.randomUUID().toString());invalid.put("apiKey","never-return-this-secret");
        Response rejected=request("POST","/enterprise/ai/providers",admin,invalid);assertEquals(400,rejected.status());
        assertFalse(json.writeValueAsString(rejected.body()).contains("never-return-this-secret"));
        var model=data("POST","/enterprise/ai/models",admin,aiMutation(Map.of("alias","http-draft","displayName","草稿模型")));
        assertEquals("UNKNOWN",map(model.get("availability")).get("state"));assertEquals(true,map(model.get("availability")).get("stale"));
        assertNull(map(model.get("availability")).get("observedAt"));
        var revision=data("POST","/enterprise/ai/models/"+model.get("id")+"/revisions",admin,aiMutation(Map.of("expectedVersion",model.get("version"),
            "providerId",provider.get("id"),"providerConfigVersion","1","inputTypes",List.of(),"requiredCapabilities",List.of())));
        var mapping=map(revision.get("revision"));assertEquals("1",mapping.get("revision"));assertNull(mapping.get("upstreamModel"));
        assertTrue(((List<?>)mapping.get("missingFields")).contains("credentialVersion"));
        var price=data("POST","/enterprise/ai/models/"+model.get("id")+"/prices",admin,aiMutation(Map.of("expectedVersion",map(revision.get("model")).get("version"),
            "modelRevision","1","currency","USD","items",List.of(Map.of("code","INPUT_TOKENS","applicability","APPLICABLE","unit","TOKEN","unitSize",1000000,"unitPrice","0.000000000000000001")),
            "sourceRefs",List.of(Map.of("title","报价说明","text","依据摘录","capturedAt","2026-10-11T00:00:00Z")),"effectiveAt","2099-01-01T00:00:00Z","roundingProfile","PRICE_V1")));
        assertNull(map(price.get("model")).get("active"));assertEquals(false,map(price.get("model")).get("enabled"));
        assertEquals("0.000000000000000001",list(map(price.get("price")).get("items")).getFirst().get("unitPrice"));
        var malformed=aiMutation(Map.of("expectedVersion",3,"displayName","错误版本"));
        assertEquals(400,request("PUT","/enterprise/ai/models/"+model.get("id"),admin,malformed).status());
        assertEquals(503,request("POST","/enterprise/ai/models/"+model.get("id")+"/checks",admin,Map.of()).status());
        assertEquals(503,request("POST","/enterprise/ai/models/"+model.get("id")+"/activate",admin,Map.of()).status());
        var status=data("GET","/enterprise/ai/integration-status",admin,null);
        assertEquals(Set.of("state","qualificationGates","coordinator","servingSet","unresolvedOperations","asOf"),status.keySet());
        assertEquals("NOT_CONNECTED",map(status.get("coordinator")).get("state"));
        assertEquals(true,map(status.get("coordinator")).get("stale"));
        assertEquals(404,request("GET","/enterprise/ai/providers/42/operations",admin,null).status());
        assertEquals(404,request("GET","/enterprise/ai/models/42/operations",admin,null).status());
    }

    @Test
    void aiProviderConfigHttpRequiresMatchingPreviewAndRetainsTheOldVersion() throws Exception {
        String admin=initialize();
        var provider=data("POST","/enterprise/ai/providers",admin,aiMutation(Map.of("name","Provider","protocolProfileId","OPENAI_CHAT_COMPLETIONS_V1","endpoint","https://api.provider.test/v1")));
        String path="/enterprise/ai/providers/"+provider.get("id");
        var preview=data("POST","/enterprise/ai/impacts:preview",admin,Map.of("action","PROVIDER_CONFIG","targetId",provider.get("id"),"expectedVersion","1",
            "proposed",Map.of("protocolProfileId","OPENAI_CHAT_COMPLETIONS_V1","endpoint","https://api.provider.test/v2")));
        var update=aiMutation(Map.of("expectedVersion","1","name","Provider","protocolProfileId","OPENAI_CHAT_COMPLETIONS_V1","endpoint","https://api.provider.test/v2","previewId",preview.get("previewId")));
        var result=data("PUT",path,admin,update);assertEquals("2",result.get("providerConfigVersion"));assertEquals(result,data("PUT",path,admin,update));
        var configs=data("GET",path+"/config-revisions",admin,null);assertEquals(2,((Number)configs.get("total")).intValue());
        assertEquals("https://api.provider.test/v1",list(configs.get("items")).get(1).get("endpoint"));
        assertEquals(409,request("GET","/enterprise/ai/impact-previews/"+preview.get("previewId")+"/items",admin,null).status());
        var secretPreview=request("POST","/enterprise/ai/impacts:preview",admin,Map.of("action","PROVIDER_DELETE","targetId",provider.get("id"),"expectedVersion","2","proposed",Map.of("fieldNames",List.of("apiKey"))));
        assertEquals(400,secretPreview.status());
    }

    private Map<String,Object> aiMutation(Map<String,Object> fields) {
        Map<String,Object> result=new LinkedHashMap<>(fields);result.put("commandId",UUID.randomUUID().toString());result.put("reason","A04 集成测试");return result;
    }

    @Test
    void aiGrantHttpUsesExistingSubjectsStrictTypedContractsAndTruthfulEmptyAuthority() throws Exception {
        String admin=initialize();var department=department(admin,"grant-http");String id=department.get("id").toString();
        var model=data("POST","/enterprise/ai/models",admin,aiMutation(Map.of("alias","grant-http","displayName","未资格模型")));
        assertEquals("DENIED",map(model.get("authorization")).get("state"));
        var root=data("GET","/enterprise/ai/grants/ENTERPRISE/1",admin,null);assertEquals("0",root.get("version"));assertEquals("EXPLICIT",root.get("allowMode"));
        var inherited=data("GET","/enterprise/ai/grants/DEPARTMENT/"+id,admin,null);assertEquals("INHERIT",inherited.get("allowMode"));assertEquals("0",inherited.get("version"));
        assertEquals(404,request("GET","/enterprise/ai/grants/USER/999",admin,null).status());
        var previewInput=Map.of("subjectType","DEPARTMENT","subjectId",id,"expectedVersion","0","allowMode","INHERIT","allowModelIds",List.of(),"denyModelIds",List.of(model.get("id")));
        var preview=data("POST","/enterprise/ai/grants:preview",admin,previewInput);assertEquals("0",map(preview.get("before")).get("version"));assertEquals("1",map(preview.get("after")).get("version"));
        assertNull(map(preview.get("counts")).get("runningTaskCount"));
        var input=aiMutation(Map.of("expectedVersion","0","allowMode","INHERIT","allowModelIds",List.of(),"denyModelIds",List.of(model.get("id")),"previewId",preview.get("previewId")));
        String path="/enterprise/ai/grants/DEPARTMENT/"+id;var saved=data("PUT",path,admin,input);assertEquals("1",saved.get("version"));assertEquals(saved,data("PUT",path,admin,input));
        assertEquals(409,request("GET","/enterprise/ai/impact-previews/"+preview.get("previewId")+"/items",admin,null).status());
        var outside=new LinkedHashMap<String,Object>(previewInput);outside.put("subjectType","ENTERPRISE");outside.put("subjectId","1");outside.put("allowMode","EXPLICIT");outside.put("allowModelIds",List.of(model.get("id")));outside.put("denyModelIds",List.of());
        var rejected=request("POST","/enterprise/ai/grants:preview",admin,outside);assertEquals(422,rejected.status());assertEquals("GRANT_OUTSIDE_PARENT",rejected.body().get("errorCode"));
        assertEquals(400,request("POST","/enterprise/ai/impacts:preview",admin,Map.of("action","GRANT_SET","targetId","DEPARTMENT:"+id,"expectedVersion","1","proposed",Map.of())).status());
        var bad=new LinkedHashMap<String,Object>(input);bad.put("commandId",UUID.randomUUID().toString());bad.put("policyEpoch","999");assertEquals(400,request("PUT",path,admin,bad).status());
        var permission=data("GET","/enterprise/ai/models/"+model.get("id")+"?subjectType=DEPARTMENT&subjectId="+id,admin,null);assertEquals("DENIED",map(permission.get("authorization")).get("state"));
        assertEquals(400,request("GET","/enterprise/ai/models/"+model.get("id")+"?subjectType=USER",admin,null).status());
    }

    @Test
    void aiDefaultClearDisableAndOrganizationCommandsCommitCurrentControlIntentions() throws Exception {
        String admin=initialize();var original=data("GET","/enterprise/ai/default-model",admin,null);assertNull(original.get("modelId"));
        var preview=data("POST","/enterprise/ai/impacts:preview",admin,Map.of("action","DEFAULT_SET","targetId","1","expectedVersion",original.get("version"),"proposed",Map.of()));
        var clear=aiMutation(Map.of("expectedVersion",original.get("version"),"previewId",preview.get("previewId")));
        var cleared=data("PUT","/enterprise/ai/default-model",admin,clear);assertNull(cleared.get("modelId"));assertEquals("2",cleared.get("version"));assertEquals(cleared,data("PUT","/enterprise/ai/default-model",admin,clear));
        var model=data("POST","/enterprise/ai/models",admin,aiMutation(Map.of("alias","disable-http","displayName","停用草稿")));String id=model.get("id").toString();
        assertEquals(422,request("POST","/enterprise/ai/impacts:preview",admin,Map.of("action","DEFAULT_SET","targetId","1","expectedVersion","2","proposed",Map.of("modelId",id))).status());
        var disablePreview=data("POST","/enterprise/ai/impacts:preview",admin,Map.of("action","MODEL_DISABLE","targetId",id,"expectedVersion","1","proposed",Map.of()));
        var disableInput=aiMutation(Map.of("expectedVersion","1","previewId",disablePreview.get("previewId")));
        var disabled=data("POST","/enterprise/ai/models/"+id+"/disable",admin,disableInput);assertEquals(false,map(disabled.get("model")).get("enabled"));assertNull(disabled.get("cleanupOperationId"));
        assertEquals(disabled,data("POST","/enterprise/ai/models/"+id+"/disable",admin,disableInput));
        assertEquals("1",jdbc.queryForObject("select disable_epoch::text from enterprise_ai_model where id=?",String.class,Long.valueOf(id)));
        long epoch=jdbc.queryForObject("select policy_epoch from enterprise_ai_control_state where instance_id=1",Long.class);
        var department=department(admin,"control-org");assertEquals(epoch+1,jdbc.queryForObject("select policy_epoch from enterprise_ai_control_state where instance_id=1",Long.class));
        var other=department(admin,"control-other");
        var person=person(admin,"control.person",department);String personId=person.get("id").toString();
        var grant=data("GET","/enterprise/ai/grants/USER/"+personId,admin,null);String previousOrganization=grant.get("organizationVersion").toString();
        data("PUT","/enterprise/people/"+personId,admin,mutation(Map.of("expectedVersion",person.get("version"),"name",person.get("name"),"departmentId",other.get("id"))));
        var moved=data("GET","/enterprise/ai/grants/USER/"+personId,admin,null);assertNotEquals(previousOrganization,moved.get("organizationVersion"));
        assertEquals("0",moved.get("version"));assertTrue(list(moved.get("ancestors")).stream().anyMatch(row->row.get("subjectId").equals(other.get("id").toString())));
        assertEquals(jdbc.queryForObject("select organization_version from enterprise_instance where id=1",Long.class),jdbc.queryForObject("select organization_version from enterprise_ai_control_state where instance_id=1",Long.class));
        assertTrue(jdbc.queryForObject("select count(*) from enterprise_ai_control_outbox where event_type='ORGANIZATION_CHANGED' and state='PENDING'",Long.class)>0);
        assertEquals(0L,jdbc.queryForObject("select count(*) from enterprise_ai_control_outbox where state<>'PENDING'",Long.class));
    }

    @Test
    void aiNativeSubjectHttpKeepsReadOnlyRecoverySeparateFromManagementAndWebAuthority() throws Exception {
        String admin=initialize(),base="/enterprise/ai/native-subjects";
        var input=aiMutation(Map.of("contractVersion","LITELLM_NATIVE_V1","executionBackend","LITELLM_DB_API",
            "subject","ORGANIZATION","subjectId","1","initialBudgetAction","LIMIT","initialLimit","100"));
        var empty=nativeRead(base,admin);assertEquals(200,empty.status());
        var page=map(empty.body().get("data"));assertEquals(0,page.get("total"));assertTrue(list(page.get("items")).isEmpty());assertNotNull(page.get("asOf"));
        assertEquals(404,request("GET",base,admin,null).body().get("code"));
        assertEquals(401,nativeRead(base,null).status());
        for(String query:List.of("?nativeId=untrusted","?subjectId=1","?page=0","?pageSize=1"))assertEquals(400,nativeRead(base+query,admin).status());
        assertEquals(404,nativeRead(base+"/"+UUID.randomUUID(),admin).status());assertEquals(400,nativeRead(base+"/invalid",admin).status());
        var unavailable=nativePost(base,admin,input);assertEquals(503,unavailable.status());assertEquals("NATIVE_MANAGEMENT_UNAVAILABLE",unavailable.body().get("errorCode"));
        for(String field:List.of("nativeId","spend","resetAt","tags")){
            var invalid=new LinkedHashMap<>(input);invalid.put(field,"untrusted");assertEquals(400,nativePost(base,admin,invalid).status());
        }
        var numeric=new LinkedHashMap<>(input);numeric.put("initialLimit",100);assertEquals(400,nativePost(base,admin,numeric).status());
        var mutation=aiMutation(Map.of("contractVersion","LITELLM_NATIVE_V1","executionBackend","LITELLM_DB_API","expectedVersion","1"));
        for(String action:List.of(":provision",":reconcile"))assertEquals(404,nativePost(base+"/"+UUID.randomUUID()+action,admin,mutation).status());
        String desktop=data("POST","/desktop/auth/login",null,Map.of("login","it.admin","password",PASSWORD)).get("token").toString();
        assertEquals(403,nativeRead(base,desktop).status());assertEquals(403,nativePost(base,desktop,input).status());
        var dept=department(admin,"native-subject-readers");var person=person(admin,"native.subject.reader",dept);String employee=activate(admin,person);
        assertEquals(403,nativeRead(base,employee).status());assertEquals(403,nativePost(base,employee,input).status());
        var current=data("GET","/enterprise/people/"+person.get("id"),admin,null);
        data("PUT","/enterprise/people/"+person.get("id")+"/role",admin,mutation(Map.of("expectedVersion",current.get("version"),
            "role",EnterpriseActor.DEPARTMENT_ADMIN,"managementScopes",List.of(Map.of("departmentId",dept.get("id"),"includeChildren",true)))));
        String manager=login("native.subject.reader",PASSWORD);assertEquals(401,nativeRead(base,employee).status());
        assertEquals(403,nativeRead(base,manager).status());assertEquals(403,nativePost(base,manager,input).status());
        jdbc.update("update sys_user set auth_version=auth_version+1 where user_name='it.admin'");assertEquals(401,nativeRead(base,admin).status());
        assertEquals(0L,jdbc.queryForObject("select count(*) from enterprise_ai_native_subject",Long.class));
        assertEquals(0L,jdbc.queryForObject("select count(*) from enterprise_ai_native_write",Long.class));
        assertEquals(0L,jdbc.queryForObject("select count(*) from enterprise_ai_native_credential",Long.class));
        assertEquals(0L,jdbc.queryForObject("select count(*) from enterprise_command where command_type like 'AI_NATIVE_SUBJECT_%'",Long.class));
    }

    @Test
    void aiNativeCredentialHttpRequiresExplicitVersionAndSeparateManagementReadiness() throws Exception {
        String admin=initialize(),secret="native-input-never-echo-"+UUID.randomUUID();
        var provider=data("POST","/enterprise/ai/providers",admin,aiMutation(Map.of("name","Native contract Provider","protocolProfileId","OPENAI_CHAT_COMPLETIONS_V1","endpoint","https://api.provider.test/v1")));
        String path="/enterprise/ai/providers/"+provider.get("id")+"/credentials:replace";
        var input=aiMutation(Map.of("contractVersion","LITELLM_NATIVE_V1","executionBackend","LITELLM_DB_API","expectedVersion","1",
            "previewId",UUID.randomUUID().toString(),"fields",List.of(Map.of("name","apiKey","action","REPLACE","value",secret))));
        assertEquals(400,request("POST",path,admin,input).status());
        var nativeRequest=HttpRequest.newBuilder(URI.create("http://127.0.0.1:"+port+path)).timeout(Duration.ofSeconds(30))
            .header("Authorization","Bearer "+admin).header("Content-Type","application/json").header("X-Daswork-AI-Contract","LITELLM_NATIVE_V1")
            .POST(HttpRequest.BodyPublishers.ofString(json.writeValueAsString(input))).build();
        var response=HttpClient.newHttpClient().send(nativeRequest,HttpResponse.BodyHandlers.ofString());assertEquals(503,response.statusCode());
        assertTrue(response.body().contains("NATIVE_MANAGEMENT_UNAVAILABLE"));assertFalse(response.body().contains(secret));
        var nativeDelete=HttpRequest.newBuilder(URI.create("http://127.0.0.1:"+port+"/enterprise/ai/providers/"+provider.get("id")+"/credentials:delete"))
            .header("Authorization","Bearer "+admin).header("Content-Type","application/json").header("X-Daswork-AI-Contract","LITELLM_NATIVE_V1")
            .POST(HttpRequest.BodyPublishers.ofString(json.writeValueAsString(aiMutation(Map.of("expectedVersion","1","credentialVersion","1","scope","ALL","previewId",UUID.randomUUID().toString()))))).build();
        var unsupported=http.send(nativeDelete,HttpResponse.BodyHandlers.ofString());
        assertEquals(200,unsupported.statusCode());assertEquals(404,json.readValue(unsupported.body(),Map.class).get("code"));
        assertEquals(0L,jdbc.queryForObject("select count(*) from enterprise_ai_native_provider_credential",Long.class));
        assertEquals(0L,jdbc.queryForObject("select count(*) from enterprise_ai_operation",Long.class));
        assertEquals(0L,jdbc.queryForObject("select count(*) from enterprise_command where command_type like 'AI_NATIVE_CREDENTIAL_%'",Long.class));
    }

    @Test
    void aiNativeCredentialVersionsHaveIndependentStrictReadOnlyHttpContract() throws Exception {
        String admin=initialize();var nativeCapabilities=map(data("GET","/enterprise/ai/capabilities",admin,null).get("nativeCredentials"));
        assertEquals("LITELLM_NATIVE_V1",nativeCapabilities.get("contractVersion"));assertEquals("LITELLM_DB_API",nativeCapabilities.get("executionBackend"));
        assertEquals(false,nativeCapabilities.get("writeConfigured"));assertEquals(false,nativeCapabilities.get("resubmitConfigured"));
        assertEquals(false,nativeCapabilities.get("adoptionReady"));assertEquals(false,nativeCapabilities.get("deleteReady"));var department=department(admin,"native-credential-readers");String employee=activate(admin,person(admin,"native.credential.employee",department));
        var provider=data("POST","/enterprise/ai/providers",admin,aiMutation(Map.of("name","Native query Provider","protocolProfileId","OPENAI_CHAT_COMPLETIONS_V1","endpoint","https://api.provider.test/v1")));
        String path="/enterprise/ai/providers/"+provider.get("id")+"/credential-versions";
        var response=nativeRead(path+"?page=1&pageSize=20",admin);assertEquals(200,response.status());
        var page=map(response.body().get("data"));assertEquals(0,page.get("total"));assertTrue(list(page.get("items")).isEmpty());assertNotNull(page.get("asOf"));
        assertEquals(400,nativeRead(path+"?secretRef=internal",admin).status());assertEquals(400,nativeRead(path+"?page=0",admin).status());
        assertEquals(400,nativeRead(path+"?pageSize=1",admin).status());assertEquals(403,nativeRead(path,employee).status());
        assertEquals(404,nativeRead("/enterprise/ai/providers/99999999/credential-versions",admin).status());
        assertEquals(0L,jdbc.queryForObject("select count(*) from enterprise_ai_operation",Long.class));
        assertEquals(0L,jdbc.queryForObject("select count(*) from enterprise_command where command_type like 'AI_NATIVE_CREDENTIAL_%'",Long.class));
    }
    @Test
    void aiCredentialsHttpUsesRealDurableStorageAndKeepsMaterialOutOfResponsesPgAndLogs() throws Exception {
        String admin=initialize(),secret="http-provider-material-"+UUID.randomUUID();
        var readiness=map(data("GET","/enterprise/ai/capabilities",admin,null).get("readiness"));
        assertEquals(true,readiness.get("credentialReady"));assertEquals(false,readiness.get("checkReady"));assertEquals(false,readiness.get("activationReady"));
        var provider=data("POST","/enterprise/ai/providers",admin,aiMutation(Map.of("name","HTTP secret Provider","protocolProfileId","OPENAI_CHAT_COMPLETIONS_V1","endpoint","https://api.provider.test/v1")));
        String id=provider.get("id").toString(),path="/enterprise/ai/providers/"+id;
        var preview=data("POST","/enterprise/ai/impacts:preview",admin,Map.of("action","CREDENTIAL_REPLACE","targetId",id,"expectedVersion","1",
            "proposed",Map.of("fields",List.of(Map.of("name","apiKey","action","REPLACE")))));
        var input=aiMutation(Map.of("expectedVersion","1","fields",List.of(Map.of("field","apiKey","action","REPLACE","value",secret)),"previewId",preview.get("previewId")));
        Response response=request("POST",path+"/credentials:replace",admin,input);assertEquals(202,response.status());
        var accepted=map(response.body().get("data"));String operation=accepted.get("operationId").toString();
        var applied=awaitOperation(admin,operation);assertEquals("SUCCEEDED",applied.get("state"));
        assertEquals(response,request("POST",path+"/credentials:replace",admin,input));
        var current=data("GET",path,admin,null);var summary=map(current.get("credentialSummary"));assertEquals(true,summary.get("configured"));
        var versions=data("GET",path+"/credential-versions?page=1&pageSize=20",admin,null);assertEquals(1,versions.get("total"));
        var row=list(versions.get("items")).getFirst();assertFalse(row.containsKey("secretRef"));assertFalse(row.containsKey("fingerprint"));
        var nativeVersions=map(nativeRead(path+"/credential-versions",admin).body().get("data"));assertEquals(0,nativeVersions.get("total"));assertTrue(list(nativeVersions.get("items")).isEmpty());
        var deletionPreview=data("POST","/enterprise/ai/impacts:preview",admin,Map.of("action","CREDENTIAL_DELETE","targetId",id,"expectedVersion",current.get("version"),
            "proposed",Map.of("credentialVersion",summary.get("credentialVersion"),"scope","ALL")));
        var deletion=aiMutation(Map.of("expectedVersion",current.get("version"),"credentialVersion",summary.get("credentialVersion"),"scope","ALL","previewId",deletionPreview.get("previewId")));
        Response deleted=request("POST",path+"/credentials:delete",admin,deletion);assertEquals(202,deleted.status());
        assertEquals("SUCCEEDED",awaitOperation(admin,map(deleted.body().get("data")).get("operationId").toString()).get("state"));
        assertNull(map(data("GET",path,admin,null).get("credentialSummary")).get("credentialVersion"));
        for(Object value:List.of(response.body(),current,versions,data("GET","/enterprise/commands/"+input.get("commandId"),admin,null))) {
            String text=json.writeValueAsString(value);assertFalse(text.contains(secret));assertFalse(text.contains("sv1."));
        }
        for(String table:List.of("enterprise_command","enterprise_command_claim","enterprise_ai_operation","enterprise_ai_integration_outbox","enterprise_ai_impact_preview","enterprise_ai_secret_staging_claim","enterprise_ai_provider_secret_version","enterprise_audit","sys_oper_log"))
            assertFalse(jdbc.queryForObject("select coalesce(json_agg(t)::text,'[]') from "+table+" t",String.class).contains(secret),table+" must not contain material");
        // Production logback-plus.xml fixes log.path to ./logs; inspect the actual appenders, not an unused Boot property.
        assertTrue(Files.isRegularFile(Path.of("logs/sys-console.log")));
        try(var files=Files.walk(Path.of("logs"))) {
            for(Path file:files.filter(Files::isRegularFile).filter(p->p.getFileName().toString().endsWith(".log")).toList())
                assertFalse(Files.readString(file).contains(secret),"Request material must not appear in application logs");
        }
    }
    @Test
    void aiCredentialsHttpRejectsUndeclaredFieldsMasksAndUnprivilegedSessions() throws Exception {
        String admin=initialize();var department=department(admin,"credential-users");String employee=activate(admin,person(admin,"credential.employee",department));
        var provider=data("POST","/enterprise/ai/providers",admin,aiMutation(Map.of("name","Strict secret Provider","protocolProfileId","OPENAI_CHAT_COMPLETIONS_V1","endpoint","https://api.provider.test/v1")));
        String id=provider.get("id").toString(),path="/enterprise/ai/providers/"+id;
        var preview=data("POST","/enterprise/ai/impacts:preview",admin,Map.of("action","CREDENTIAL_REPLACE","targetId",id,"expectedVersion","1",
            "proposed",Map.of("fields",List.of(Map.of("name","apiKey","action","REPLACE")))));
        for(var field:List.of(Map.of("field","Authorization","action","REPLACE","value","test"),Map.of("field","apiKey","action","REPLACE","value","***masked***"),
            Map.of("field","apiKey","action","REPLACE","value","test","unexpected","field"))) {
            var input=aiMutation(Map.of("expectedVersion","1","previewId",preview.get("previewId"),"fields",List.of(field)));
            assertEquals(400,request("POST",path+"/credentials:replace",admin,input).status());
            assertEquals(403,request("POST",path+"/credentials:replace",employee,input).status());
        }
        assertEquals(403,request("GET",path+"/credential-versions",employee,null).status());
        assertEquals(400,request("GET",path+"/credential-versions?secretRef=internal",admin,null).status());
        var unchanged=request("POST",path+"/credentials:replace",admin,aiMutation(Map.of("expectedVersion","1","previewId",preview.get("previewId"),
            "fields",List.of(Map.of("field","apiKey","action","REPLACE","value","")))));
        assertEquals(200,unchanged.status());assertEquals(false,map(unchanged.body().get("data")).get("changed"));
        assertEquals(0L,jdbc.queryForObject("select count(*) from enterprise_ai_provider_secret_version",Long.class));
        assertEquals(0L,jdbc.queryForObject("select count(*) from enterprise_ai_operation",Long.class));
    }
    @Test
    void aiCredentialRecoveryUsesTheNewRealWebSessionAndPreservesTheOriginalAcceptance() throws Exception {
        String originalAdmin=initialize();
        var provider=data("POST","/enterprise/ai/providers",originalAdmin,aiMutation(Map.of("name","Recoverable Provider",
            "protocolProfileId","OPENAI_CHAT_COMPLETIONS_V1","endpoint","https://api.provider.test/v1")));
        String id=provider.get("id").toString(),path="/enterprise/ai/providers/"+id;
        var preview=data("POST","/enterprise/ai/impacts:preview",originalAdmin,Map.of("action","CREDENTIAL_REPLACE","targetId",id,"expectedVersion","1",
            "proposed",Map.of("fields",List.of(Map.of("name","apiKey","action","REPLACE")))));
        jdbc.execute("create function recovery_commit_fault() returns trigger language plpgsql as $$ begin if new.current_credential_version is not null then raise exception 'injected'; end if; return new; end; $$");
        jdbc.execute("create trigger recovery_commit_fault before update on enterprise_ai_provider for each row execute function recovery_commit_fault()");
        String operation;
        try {
            var input=aiMutation(Map.of("expectedVersion","1","previewId",preview.get("previewId"),
                "fields",List.of(Map.of("field","apiKey","action","REPLACE","value","recovery-test-material-"+UUID.randomUUID()))));
            var accepted=request("POST",path+"/credentials:replace",originalAdmin,input);assertEquals(202,accepted.status());
            operation=map(accepted.body().get("data")).get("operationId").toString();
            assertEquals("UNKNOWN",awaitOperation(originalAdmin,operation).get("state"));
        } finally { jdbc.execute("drop trigger recovery_commit_fault on enterprise_ai_provider;drop function recovery_commit_fault()"); }
        String originalOrigin=jdbc.queryForObject("select origin_session_ref::text from enterprise_ai_operation where id=?::uuid",String.class,operation);
        assertEquals(200,request("POST","/enterprise/auth/logout",originalAdmin,Map.of()).status());
        String freshAdmin=login("it.admin",PASSWORD),recoverPath="/enterprise/ai/operations/"+operation+"/recover";
        var input=aiMutation(Map.of("expectedVersion",data("GET","/enterprise/ai/operations/"+operation,freshAdmin,null).get("version"),"mode","RECONCILE"));
        assertEquals(401,request("POST",recoverPath,originalAdmin,input).status());
        var recovered=request("POST","/enterprise/ai/operations/"+operation.toUpperCase(Locale.ROOT)+"/recover",freshAdmin,input);assertEquals(202,recovered.status());
        assertEquals(recovered,request("POST",recoverPath,freshAdmin,input));
        long completedRecoveryVersion=Long.parseLong(input.get("expectedVersion").toString())+3;
        assertEquals("SUCCEEDED",awaitOperation(freshAdmin,operation,completedRecoveryVersion).get("state"));
        assertEquals(true,map(data("GET",path,freshAdmin,null).get("credentialSummary")).get("configured"));
        assertEquals(1L,jdbc.queryForObject("select count(*) from enterprise_ai_operation_authorization where operation_id=?::uuid",Long.class,operation));
        assertNotEquals(originalOrigin,jdbc.queryForObject("select origin_session_ref::text from enterprise_ai_operation_authorization where operation_id=?::uuid",String.class,operation));
        assertEquals(originalOrigin,jdbc.queryForObject("select origin_session_ref::text from enterprise_ai_operation where id=?::uuid",String.class,operation));
        assertNotNull(jdbc.queryForObject("select revoked_at from enterprise_ai_origin_session where ref=?::uuid",java.sql.Timestamp.class,originalOrigin));
    }
    private Map<String,Object> awaitOperation(String token,String id) throws Exception {
        return awaitOperation(token,id,0);
    }
    private Map<String,Object> awaitOperation(String token,String id,long minimumVersion) throws Exception {
        long deadline=System.nanoTime()+Duration.ofSeconds(25).toNanos();Map<String,Object> operation;
        do {
            operation=data("GET","/enterprise/ai/operations/"+id,token,null);
            if(!Set.of("ACCEPTED","RUNNING").contains(operation.get("state"))
                && Long.parseLong(operation.get("version").toString())>=minimumVersion)return operation;
            Thread.sleep(250);
        } while(System.nanoTime()<deadline);
        fail("Credential operation did not converge within the test deadline");return operation;
    }
    private static String testKey(int value){byte[] key=new byte[32];Arrays.fill(key,(byte)value);return Base64.getEncoder().encodeToString(key);}

    @Test
    void desktopLoginRegistersDistinctOriginsAndStableEnterpriseIdentityWithoutTemplateAuthority() throws Exception {
        String admin=initialize();
        var first=data("POST","/desktop/auth/login",null,Map.of("login","it.admin","password",PASSWORD));
        var second=data("POST","/desktop/auth/login",null,Map.of("login","it.admin","password",PASSWORD));
        String token=first.get("token").toString(),reference=first.get("sessionRef").toString();
        assertNotEquals(token,second.get("token")); assertNotEquals(reference,second.get("sessionRef"));
        assertEquals(first.get("enterpriseId"),second.get("enterpriseId"));
        UUID.fromString(first.get("enterpriseId").toString());
        var session=cn.dev33.satoken.stp.StpUtil.getTokenSessionByToken(token);
        assertEquals(EnterpriseActor.DESKTOP,session.get("enterpriseAudience"));
        assertEquals("enterprise-desktop",cn.dev33.satoken.stp.StpUtil.getLoginDeviceTypeByToken(token));
        assertNull(session.get(org.dromara.common.satoken.utils.LoginHelper.LOGIN_USER_KEY));
        var me=data("GET","/desktop/auth/me",token,null);
        assertEquals(reference,me.get("sessionRef")); assertEquals(first.get("enterpriseId"),me.get("enterpriseId"));
        assertFalse(me.containsKey("token"));
        long userId=Long.parseLong(map(first.get("user")).get("id").toString());
        assertEquals(reference,enterpriseSessions.requireDesktopOrigin(userId,1,reference).reference());
        assertEquals(reference,enterpriseStore.tx(()->enterpriseSessions.requireDesktopOriginCommit(userId,1,reference)).reference());
        assertEquals(2,jdbc.queryForObject("select count(*) from enterprise_ai_desktop_session",Integer.class));
        assertEquals(true,jdbc.queryForObject("select expires_at=issued_at+interval '8 hours' from enterprise_ai_desktop_session where ref=?::uuid",Boolean.class,reference));
        assertFalse(jdbc.queryForObject("select row_to_json(s)::text from enterprise_ai_desktop_session s where ref=?::uuid",String.class,reference).contains(token));
        assertEquals(200,request("GET","/enterprise/ai/capabilities",admin,null).status());
    }

    @Test
    void desktopCatalogUsesCurrentRealEmployeeSourceAndReportsNoUnqualifiedDraftOrSecrets() throws Exception {
        String admin=initialize();
        data("POST","/enterprise/ai/models",admin,Map.of("commandId",UUID.randomUUID().toString(),"reason","目录隔离","alias","private-draft-alias","displayName","未准入草稿"));
        var person=person(admin,"catalog.member",department(admin,"CATALOG"));
        var delivered=data("POST","/enterprise/deliveries/"+person.get("deliveryId")+"/claim",admin,Map.of());
        String initial=list(delivered.get("items")).getFirst().get("credential").toString();
        String limited=data("POST","/desktop/auth/login",null,Map.of("login","catalog.member","password",initial)).get("token").toString();
        assertEquals(403,request("GET","/desktop/ai/models",limited,null).status());
        var normal=data("POST","/desktop/auth/change-password",limited,Map.of("password",PASSWORD,"confirmPassword",PASSWORD,"commandId",UUID.randomUUID().toString()));
        String desktop=normal.get("token").toString();
        var catalog=data("GET","/desktop/ai/models",desktop,null);
        assertEquals(normal.get("enterpriseId"),catalog.get("enterpriseId"));
        assertEquals(1,catalog.get("schemaVersion"));assertEquals(false,catalog.get("runtimeQualified"));
        assertTrue(((List<?>)catalog.get("models")).isEmpty());assertNull(catalog.get("defaultModelId"));
        assertTrue(((List<?>)catalog.get("reasonCodes")).contains("QUALIFICATION_NOT_CONNECTED"));
        assertTrue(((List<?>)catalog.get("reasonCodes")).contains("MODEL_DISABLED"));
        assertEquals(jdbc.queryForObject("select policy_epoch::text from enterprise_ai_control_state where instance_id=1",String.class),catalog.get("policyEpoch"));
        assertEquals(jdbc.queryForObject("select organization_version::text from enterprise_instance where id=1",String.class),catalog.get("organizationVersion"));
        String serialized=json.writeValueAsString(catalog);
        for(String secret:List.of(desktop,initial,"private-draft-alias","apiKey","endpoint","sessionRef","providerConfigVersion"))assertFalse(serialized.contains(secret),secret);
        assertEquals(400,request("GET","/desktop/ai/models?userId=1",desktop,null).status());
        assertEquals(403,request("POST","/desktop/ai/models",desktop,Map.of()).status());
        assertEquals(403,request("GET","/desktop/ai/models",admin,null).status());
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_execution_instance",Integer.class));
        assertNoTaskExecutionGrant();
        data("POST","/desktop/auth/logout",desktop,Map.of());
        assertEquals(401,request("GET","/desktop/ai/models",desktop,null).status());
    }

    @Test
    void desktopCatalogRechecksRevocationAndDoesNotCreateExecutionAuthorityOnRead() throws Exception {
        initialize();
        var login=data("POST","/desktop/auth/login",null,Map.of("login","it.admin","password",PASSWORD));
        String token=login.get("token").toString();
        var first=data("GET","/desktop/ai/models",token,null);
        assertEquals(Set.of("schemaVersion","enterpriseId","policyEpoch","catalogVersion","organizationVersion","defaultModelId","models","reasonCodes","observedAt","runtimeQualified"),first.keySet());
        assertTrue(((List<?>)first.get("models")).isEmpty());assertEquals(false,first.get("runtimeQualified"));
        enterpriseStore.tx(()-> {enterpriseStore.lockInstance();jdbc.update("update enterprise_ai_desktop_session set revoked_at=clock_timestamp() where ref=?::uuid",login.get("sessionRef"));return null;});
        assertEquals(401,request("GET","/desktop/ai/models",token,null).status());
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_task",Integer.class));
        assertNoTaskExecutionGrant();
    }

    @Test
    void desktopAndWebTokensCannotCrossRoutesAndClientAudienceOrSubjectFieldsAreRejected() throws Exception {
        String admin=initialize();
        String desktop=data("POST","/desktop/auth/login",null,Map.of("login","it.admin","password",PASSWORD)).get("token").toString();
        for(String path:List.of("/enterprise/ai/providers","/enterprise/people","/enterprise/auth/me","/system/user/list","/desktop/ai/tasks","/desktop/auth/activity"))
            assertEquals(403,request("GET",path,desktop,null).status(),path);
        var rejected=request("GET","/desktop/auth/me",admin,null);
        assertEquals(403,rejected.status()); assertEquals("DESKTOP_SESSION_REQUIRED",rejected.body().get("errorCode"));
        for(String field:List.of("audience","userId","instanceId","sessionRef")) {
            var body=new LinkedHashMap<String,Object>(Map.of("login","it.admin","password",PASSWORD)); body.put(field,"WEB");
            assertEquals(400,request("POST","/desktop/auth/login",null,body).status());
        }
        assertEquals(400,request("POST","/desktop/auth/login",null,Map.of("login",123,"password",PASSWORD)).status());
        assertEquals(400,request("GET","/desktop/auth/me?audience=WEB",desktop,null).status());
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_native_credential",Integer.class));
    }

    @Test
    void desktopInitialPasswordChangePreservesAudienceAndRevokesLimitedAuthorityInSameCommit() throws Exception {
        String admin=initialize(); var person=person(admin,"desktop.initial",department(admin,"DESKTOP-INITIAL"));
        var claim=data("POST","/enterprise/deliveries/"+person.get("deliveryId")+"/claim",admin,Map.of());
        String initial=list(claim.get("items")).getFirst().get("credential").toString();
        String webLimited=login("desktop.initial",initial);
        var limited=data("POST","/desktop/auth/login",null,Map.of("login","desktop.initial","password",initial));
        String token=limited.get("token").toString(),reference=limited.get("sessionRef").toString();
        assertEquals(EnterpriseActor.CHANGE_PASSWORD,limited.get("purpose"));
        assertEquals(EnterpriseActor.CHANGE_PASSWORD,data("GET","/desktop/auth/me",token,null).get("purpose"));
        assertEquals(403,request("POST","/desktop/auth/own-password",token,Map.of()).status());
        long id=Long.parseLong(person.get("id").toString());
        assertEquals(401,assertThrows(EnterpriseException.class,()->enterpriseSessions.requireDesktopOrigin(id,1,reference)).status());
        var normal=data("POST","/desktop/auth/change-password",token,Map.of("password",PASSWORD,"confirmPassword",PASSWORD,"commandId",UUID.randomUUID().toString()));
        assertEquals(EnterpriseActor.NORMAL,normal.get("purpose")); assertEquals(limited.get("enterpriseId"),normal.get("enterpriseId"));
        assertNotEquals(reference,normal.get("sessionRef"));
        assertEquals(EnterpriseActor.DESKTOP,cn.dev33.satoken.stp.StpUtil.getTokenSessionByToken(normal.get("token").toString()).get("enterpriseAudience"));
        assertNotNull(jdbc.queryForObject("select revoked_at from enterprise_ai_desktop_session where ref=?::uuid",java.sql.Timestamp.class,reference));
        assertEquals(401,request("GET","/desktop/auth/me",token,null).status());
        assertEquals(401,request("GET","/enterprise/auth/me",webLimited,null).status());
        assertNull(jdbc.queryForObject("select credential_kind from sys_user where user_id=?",String.class,id));
        assertEquals(403,request("GET","/enterprise/ai/capabilities",normal.get("token").toString(),null).status());
    }

    @Test
    void desktopResetUsesSeparateEntryAndOneCredentialConsumptionInvalidatesAllLimitedSessions() throws Exception {
        String admin=initialize(); var person=person(admin,"desktop.reset",department(admin,"DESKTOP-RESET"));
        activate(admin,person);
        var reset=data("POST","/enterprise/people/"+person.get("id")+"/credentials",admin,
            Map.of("kind","RESET","expectedVersion",data("GET","/enterprise/people/"+person.get("id"),admin,null).get("version"),"commandId",UUID.randomUUID().toString(),"reason","桌面重置验证"));
        var claim=data("POST","/enterprise/deliveries/"+reset.get("deliveryId")+"/claim",admin,Map.of());
        String code=list(claim.get("items")).getFirst().get("credential").toString();
        assertEquals(401,request("POST","/desktop/auth/login",null,Map.of("login","desktop.reset","password",code)).status());
        var one=data("POST","/desktop/auth/reset-login",null,Map.of("login","desktop.reset","code",code));
        var two=data("POST","/desktop/auth/reset-login",null,Map.of("login","desktop.reset","code",code));
        assertEquals(EnterpriseActor.CHANGE_PASSWORD,one.get("purpose"));
        assertEquals(jdbc.queryForObject("select credential_expires_at from sys_user where user_id=?",java.sql.Timestamp.class,Long.parseLong(person.get("id").toString())).toInstant(),java.time.Instant.parse(one.get("expiresAt").toString()));
        var normal=data("POST","/desktop/auth/change-password",one.get("token").toString(),
            Map.of("password",PASSWORD,"confirmPassword",PASSWORD,"commandId",UUID.randomUUID().toString()));
        assertEquals(EnterpriseActor.NORMAL,normal.get("purpose"));
        assertEquals(401,request("GET","/desktop/auth/me",two.get("token").toString(),null).status());
        assertNotNull(jdbc.queryForObject("select revoked_at from enterprise_ai_desktop_session where ref=?::uuid",java.sql.Timestamp.class,two.get("sessionRef").toString()));
        assertEquals(401,request("POST","/desktop/auth/reset-login",null,Map.of("login","desktop.reset","code",code)).status());
        assertEquals(EnterpriseActor.NORMAL,data("POST","/desktop/auth/login",null,Map.of("login","desktop.reset","password",PASSWORD)).get("purpose"));
    }

    @Test
    void desktopOriginIsBoundToActualTokenAndMissingLiveMappingCannotAuthorizeBackgroundWork() throws Exception {
        initialize();
        var first=data("POST","/desktop/auth/login",null,Map.of("login","it.admin","password",PASSWORD));
        var second=data("POST","/desktop/auth/login",null,Map.of("login","it.admin","password",PASSWORD));
        String firstToken=first.get("token").toString(),secondToken=second.get("token").toString();
        cn.dev33.satoken.stp.StpUtil.getTokenSessionByToken(firstToken).set("enterpriseDesktopOrigin",second.get("sessionRef"));
        assertEquals(401,request("GET","/desktop/auth/me",firstToken,null).status());
        assertEquals(200,request("GET","/desktop/auth/me",secondToken,null).status());
        org.dromara.common.redis.utils.RedisUtils.deleteObject("enterprise:desktop-origin:"+second.get("sessionRef"));
        long id=Long.parseLong(map(second.get("user")).get("id").toString());
        assertEquals(401,assertThrows(EnterpriseException.class,()->enterpriseSessions.requireDesktopOrigin(id,1,second.get("sessionRef").toString())).status());
        assertEquals(200,request("GET","/desktop/auth/me",secondToken,null).status());
    }

    @Test
    void desktopSessionHasFixedHardExpiryAndPgRevocationRejectsCachedToken() throws Exception {
        initialize(); var login=data("POST","/desktop/auth/login",null,Map.of("login","it.admin","password",PASSWORD));
        String token=login.get("token").toString(),reference=login.get("sessionRef").toString();
        cn.dev33.satoken.stp.StpUtil.getTokenSessionByToken(token).set("enterpriseLastActivity",java.time.Instant.now().minusSeconds(3600).getEpochSecond());
        assertEquals(200,request("GET","/desktop/auth/me",token,null).status());
        assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update("update enterprise_ai_desktop_session set expires_at=expires_at+interval '1 second' where ref=?::uuid",reference));
        assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update("update enterprise_ai_desktop_identity set public_id=gen_random_uuid() where instance_id=1"));
        jdbc.update("update enterprise_ai_desktop_session set revoked_at=clock_timestamp() where ref=?::uuid",reference);
        assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update("update enterprise_ai_desktop_session set revoked_at=null where ref=?::uuid",reference));
        long id=Long.parseLong(map(login.get("user")).get("id").toString());
        assertEquals(401,assertThrows(EnterpriseException.class,()->enterpriseStore.tx(()->enterpriseSessions.requireDesktopOriginCommit(id,1,reference))).status());
        assertEquals(401,request("GET","/desktop/auth/me",token,null).status());
    }

    @Test
    void desktopLogoutKeepsRevocationHistoryAndReloginCannotReviveOriginalReference() throws Exception {
        initialize(); var login=data("POST","/desktop/auth/login",null,Map.of("login","it.admin","password",PASSWORD));
        String token=login.get("token").toString(),reference=login.get("sessionRef").toString();
        data("POST","/desktop/auth/logout",token,Map.of());
        assertEquals(401,request("GET","/desktop/auth/me",token,null).status());
        assertNotNull(jdbc.queryForObject("select revoked_at from enterprise_ai_desktop_session where ref=?::uuid",java.sql.Timestamp.class,reference));
        assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update("delete from enterprise_ai_desktop_session where ref=?::uuid",reference));
        var next=data("POST","/desktop/auth/login",null,Map.of("login","it.admin","password",PASSWORD));
        assertNotEquals(reference,next.get("sessionRef")); assertEquals(login.get("enterpriseId"),next.get("enterpriseId"));
        assertNull(org.dromara.common.redis.utils.RedisUtils.getCacheObject("enterprise:desktop-origin:"+reference));
        long id=Long.parseLong(map(login.get("user")).get("id").toString());
        assertEquals(401,assertThrows(EnterpriseException.class,()->enterpriseStore.tx(()->enterpriseSessions.requireDesktopOriginCommit(id,1,reference))).status());
    }

    @Test
    void desktopOwnPasswordChangeRevokesAllOldAudienceAuthoritiesAndPreservesDesktopIssuer() throws Exception {
        String admin=initialize(); var person=person(admin,"desktop.own",department(admin,"DESKTOP-OWN")); String web=activate(admin,person);
        var one=data("POST","/desktop/auth/login",null,Map.of("login","desktop.own","password",PASSWORD));
        var two=data("POST","/desktop/auth/login",null,Map.of("login","desktop.own","password",PASSWORD));
        String replacement="桌面 更新 9Q!mZn7#rT4-Star";
        String command=UUID.randomUUID().toString();
        var next=data("POST","/desktop/auth/own-password",one.get("token").toString(),Map.of("oldPassword",PASSWORD,"password",replacement,"commandId",command,"expectedVersion",map(one.get("user")).get("version").toString()));
        assertEquals(EnterpriseActor.DESKTOP,cn.dev33.satoken.stp.StpUtil.getTokenSessionByToken(next.get("token").toString()).get("enterpriseAudience"));
        assertEquals(401,request("GET","/desktop/auth/me",two.get("token").toString(),null).status());
        assertEquals(401,request("GET","/enterprise/auth/me",web,null).status());
        assertEquals(2,jdbc.queryForObject("select count(*) from enterprise_ai_desktop_session where actor_id=? and revoked_at is not null",Integer.class,Long.parseLong(person.get("id").toString())));
        String durable=jdbc.queryForObject("select row_to_json(c)::text from enterprise_command c where command_id=?",String.class,command);
        assertFalse(durable.contains(replacement)); assertFalse(durable.contains(next.get("token").toString()));
        assertEquals(EnterpriseActor.NORMAL,data("POST","/desktop/auth/login",null,Map.of("login","desktop.own","password",replacement)).get("purpose"));
    }

    @ParameterizedTest
    @ValueSource(booleans = {false, true})
    void passwordReplacementCannotAdoptLaterAuthVersionOrReplayReceiptForNewSession(boolean desktop) throws Exception {
        String admin=initialize(); var person=person(admin,"desktop.race",department(admin,"DESKTOP-RACE"));
        String web=activate(admin,person),base=desktop?"/desktop/auth":"/enterprise/auth";
        var current=desktop?data("POST",base+"/login",null,Map.of("login","desktop.race","password",PASSWORD))
            :Map.of("token",web,"user",data("GET",base+"/me",web,null));
        long id=Long.parseLong(person.get("id").toString());
        long before=jdbc.queryForObject("select auth_version from sys_user where user_id=?",Long.class,id);
        String replacement="并发 改密 9Q!mZn7#rT4-Star",command=UUID.randomUUID().toString();
        var input=Map.of("oldPassword",PASSWORD,"password",replacement,"commandId",command,
            "expectedVersion",map(current.get("user")).get("version").toString());
        // Deterministic PG fault at the post-password-commit logout boundary; all HTTP/session/command code remains real.
        jdbc.execute("create function test_desktop_later_auth() returns trigger language plpgsql as $$begin update sys_user set auth_version=auth_version+1 where user_id="+id+";return new;end$$");
        jdbc.execute("create trigger test_desktop_later_auth before insert on enterprise_ai_session_revocation for each row execute function test_desktop_later_auth()");
        try {
            assertEquals(401,request("POST",base+"/own-password",current.get("token").toString(),input).status());
            assertEquals(before+2,jdbc.queryForObject("select auth_version from sys_user where user_id=?",Long.class,id));
            assertEquals(before+1,jdbc.queryForObject("select (result->>'authVersion')::bigint from enterprise_command where command_id=?",Long.class,command));
            assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_desktop_session where actor_id=? and revoked_at is null",Integer.class,id));
        } finally {
            jdbc.execute("drop trigger test_desktop_later_auth on enterprise_ai_session_revocation");
            jdbc.execute("drop function test_desktop_later_auth()");
        }
        var fresh=data("POST",base+"/login",null,Map.of("login","desktop.race","password",replacement));
        assertEquals(401,request("POST",base+"/own-password",fresh.get("token").toString(),input).status());
        assertEquals(before+2,jdbc.queryForObject("select auth_version from sys_user where user_id=?",Long.class,id));
        assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_command where command_id=?",Integer.class,command));
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_desktop_session where actor_id=? and revoked_at is null",Integer.class,id));
    }

    @Test
    void desktopOriginCommitFailureDoesNotReturnTokenAndDoesNotLeaveLiveSession() throws Exception {
        initialize();
        long id=jdbc.queryForObject("select user_id from sys_user where user_name='it.admin'",Long.class);
        jdbc.execute("create function test_desktop_commit_failure() returns trigger language plpgsql as $$begin raise exception 'injected Desktop origin commit failure';end$$");
        jdbc.execute("create trigger test_desktop_commit_failure before insert on enterprise_ai_desktop_session for each row execute function test_desktop_commit_failure()");
        try {
            var failure=request("POST","/desktop/auth/login",null,Map.of("login","it.admin","password",PASSWORD));
            assertEquals(503,failure.status()); assertEquals("DESKTOP_SESSION_UNAVAILABLE",failure.body().get("errorCode"));
            assertFalse(failure.body().containsKey("token")); assertFalse(failure.body().toString().contains("injected"));
            assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_desktop_session",Integer.class));
            assertTrue(cn.dev33.satoken.stp.StpUtil.getTokenValueListByLoginId("enterprise:"+id,"enterprise-desktop").isEmpty());
        } finally {
            jdbc.execute("drop trigger test_desktop_commit_failure on enterprise_ai_desktop_session");
            jdbc.execute("drop function test_desktop_commit_failure()");
        }
        assertEquals(EnterpriseActor.NORMAL,data("POST","/desktop/auth/login",null,Map.of("login","it.admin","password",PASSWORD)).get("purpose"));
    }

    @Test
    void desktopAccountDisableRoleChangeAndDeletionInvalidateLiveOriginsAndPreserveHistory() throws Exception {
        String admin=initialize(); var dept=department(admin,"DESKTOP-CURRENT");
        var person=person(admin,"desktop.current",dept); activate(admin,person);
        long id=Long.parseLong(person.get("id").toString()); String path="/enterprise/people/"+id;
        var one=data("POST","/desktop/auth/login",null,Map.of("login","desktop.current","password",PASSWORD));
        long auth=jdbc.queryForObject("select auth_version from sys_user where user_id=?",Long.class,id);
        data("POST",path+"/status",admin,Map.of("state","DISABLED","confirmationLogin","desktop.current",
            "expectedVersion",data("GET",path,admin,null).get("version"),"commandId",UUID.randomUUID().toString(),"reason","桌面停用验证"));
        assertEquals(401,assertThrows(EnterpriseException.class,()->enterpriseSessions.requireDesktopOrigin(id,auth,one.get("sessionRef").toString())).status());
        assertEquals(401,request("GET","/desktop/auth/me",one.get("token").toString(),null).status());
        assertEquals(401,request("POST","/desktop/auth/login",null,Map.of("login","desktop.current","password",PASSWORD)).status());
        data("POST",path+"/status",admin,Map.of("state","ACTIVE","confirmationLogin","desktop.current",
            "expectedVersion",data("GET",path,admin,null).get("version"),"commandId",UUID.randomUUID().toString(),"reason","桌面重新启用验证"));
        assertEquals(401,assertThrows(EnterpriseException.class,()->enterpriseStore.tx(()->enterpriseSessions.requireDesktopOriginCommit(id,auth,one.get("sessionRef").toString()))).status());
        var two=data("POST","/desktop/auth/login",null,Map.of("login","desktop.current","password",PASSWORD));
        data("PUT",path+"/role",admin,Map.of("role",EnterpriseActor.DEPARTMENT_ADMIN,
            "managementScopes",List.of(Map.of("departmentId",dept.get("id"),"includeChildren",true)),
            "expectedVersion",data("GET",path,admin,null).get("version"),"commandId",UUID.randomUUID().toString(),"reason","桌面角色变更验证"));
        assertEquals(401,request("GET","/desktop/auth/me",two.get("token").toString(),null).status());
        var three=data("POST","/desktop/auth/login",null,Map.of("login","desktop.current","password",PASSWORD));
        assertEquals(EnterpriseActor.DEPARTMENT_ADMIN,map(three.get("user")).get("role"));
        data("DELETE",path,admin,Map.of("confirmationLogin","desktop.current","expectedVersion",data("GET",path,admin,null).get("version"),
            "commandId",UUID.randomUUID().toString(),"reason","桌面删除验证"));
        long latest=jdbc.queryForObject("select auth_version from sys_user where user_id=?",Long.class,id);
        assertEquals(401,assertThrows(EnterpriseException.class,()->enterpriseSessions.requireDesktopOrigin(id,latest-1,three.get("sessionRef").toString())).status());
        assertEquals(401,request("GET","/desktop/auth/me",three.get("token").toString(),null).status());
        assertEquals(3,jdbc.queryForObject("select count(*) from enterprise_ai_desktop_session where actor_id=?",Integer.class,id));
        assertEquals(3,jdbc.queryForObject("select count(*) from enterprise_ai_desktop_session where actor_id=? and revoked_at is not null",Integer.class,id));
    }

    @Test
    void executionInstanceProofUsesOriginalDesktopAuthorityAndConsumesOneNonceWithoutRuntimeQualification() throws Exception {
        String web=initialize();var login=data("POST","/desktop/auth/login",null,Map.of("login","it.admin","password",PASSWORD));String token=login.get("token").toString();
        var pair=java.security.KeyPairGenerator.getInstance("Ed25519").generateKeyPair();String key=Base64.getEncoder().encodeToString(pair.getPublic().getEncoded()),requestId=UUID.randomUUID().toString();
        Map<String,Object> input=Map.of("schemaVersion",1,"requestId",requestId,"publicKey",key);
        assertEquals(403,request("POST","/desktop/ai/instances/challenges",web,input).status());
        var challenge=data("POST","/desktop/ai/instances/challenges",token,input);
        assertEquals(challenge,data("POST","/desktop/ai/instances/challenges",token,input));
        assertEquals(login.get("sessionRef"),challenge.get("sessionRef"));
        var other=java.security.KeyPairGenerator.getInstance("Ed25519").generateKeyPair();
        assertEquals(409,request("POST","/desktop/ai/instances/challenges",token,Map.of("schemaVersion",1,"requestId",requestId,"publicKey",Base64.getEncoder().encodeToString(other.getPublic().getEncoded()))).status());
        String signature=instanceSignature(pair,challenge);
        var proof=data("POST","/desktop/ai/instances/registrations",token,Map.of("schemaVersion",1,"challengeId",challenge.get("challengeId"),"signature",signature));
        assertEquals(false,proof.get("runtimeQualified"));assertEquals("VERIFIED",proof.get("proofStatus"));assertEquals(login.get("expiresAt"),proof.get("expiresAt"));
        String path="/desktop/ai/instances/"+proof.get("executionInstanceId");assertEquals(proof,data("GET",path,token,null));
        assertEquals(409,request("POST","/desktop/ai/instances/registrations",token,Map.of("schemaVersion",1,"challengeId",challenge.get("challengeId"),"signature",signature)).status());
        assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_ai_execution_instance",Integer.class));
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_native_credential",Integer.class));
        assertEquals(400,request("POST","/desktop/ai/tasks",token,Map.of()).status());
        assertEquals(400,request("POST","/desktop/ai/tasks/"+UUID.randomUUID()+"/generations",token,Map.of()).status());
        assertEquals(403,request("POST","/desktop/ai/tasks/"+UUID.randomUUID()+"/generations/1/bind-turn",token,Map.of()).status());
        String otherToken=data("POST","/desktop/auth/login",null,Map.of("login","it.admin","password",PASSWORD)).get("token").toString();assertEquals(404,request("GET",path,otherToken,null).status());
        data("POST","/desktop/auth/logout",token,Map.of());assertEquals(401,request("GET",path,token,null).status());
        assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_ai_execution_instance",Integer.class));
    }

    @Test
    void executionProofRejectsWrongKeyForeignSourceCommitFailureAndRevokedSession() throws Exception {
        initialize();var login=data("POST","/desktop/auth/login",null,Map.of("login","it.admin","password",PASSWORD));String token=login.get("token").toString();
        var pair=java.security.KeyPairGenerator.getInstance("Ed25519").generateKeyPair();String key=Base64.getEncoder().encodeToString(pair.getPublic().getEncoded());
        var challenge=data("POST","/desktop/ai/instances/challenges",token,Map.of("schemaVersion",1,"requestId",UUID.randomUUID().toString(),"publicKey",key));
        String foreign=data("POST","/desktop/auth/login",null,Map.of("login","it.admin","password",PASSWORD)).get("token").toString();
        var wrong=java.security.KeyPairGenerator.getInstance("Ed25519").generateKeyPair();
        assertEquals(400,request("POST","/desktop/ai/instances/registrations",token,Map.of("schemaVersion",1,"challengeId",challenge.get("challengeId"),"signature",instanceSignature(wrong,challenge))).status());
        assertEquals(404,request("POST","/desktop/ai/instances/registrations",foreign,Map.of("schemaVersion",1,"challengeId",challenge.get("challengeId"),"signature",instanceSignature(pair,challenge))).status());
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_execution_challenge where consumed_at is not null",Integer.class));
        jdbc.execute("create function execution_proof_commit_failure() returns trigger language plpgsql as $$begin raise exception 'injected proof commit failure';end$$");
        jdbc.execute("create trigger execution_proof_commit_failure before insert on enterprise_ai_execution_instance for each row execute function execution_proof_commit_failure()");
        try {assertEquals(503,request("POST","/desktop/ai/instances/registrations",token,Map.of("schemaVersion",1,"challengeId",challenge.get("challengeId"),"signature",instanceSignature(pair,challenge))).status());}
        finally {jdbc.execute("drop trigger execution_proof_commit_failure on enterprise_ai_execution_instance");jdbc.execute("drop function execution_proof_commit_failure()");}
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_execution_challenge where consumed_at is not null",Integer.class));
        data("POST","/desktop/auth/logout",token,Map.of());
        assertEquals(401,request("POST","/desktop/ai/instances/registrations",token,Map.of("schemaVersion",1,"challengeId",challenge.get("challengeId"),"signature",instanceSignature(pair,challenge))).status());
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_execution_instance",Integer.class));
    }

    @Test
    void executionProofQuotaAndConcurrentConsumersCannotDuplicateRegistration() throws Exception {
        initialize();String token=data("POST","/desktop/auth/login",null,Map.of("login","it.admin","password",PASSWORD)).get("token").toString();
        var pair=java.security.KeyPairGenerator.getInstance("Ed25519").generateKeyPair();String key=Base64.getEncoder().encodeToString(pair.getPublic().getEncoded());
        Map<String,Object> input=Map.of("schemaVersion",1,"requestId",UUID.randomUUID().toString(),"publicKey",key);
        var first=data("POST","/desktop/ai/instances/challenges",token,input);
        assertEquals(400,request("POST","/desktop/ai/instances/challenges",token,Map.of("schemaVersion",1,"requestId",UUID.randomUUID().toString(),"publicKey",key,"runtimeQualified",true)).status());
        for(int i=1;i<8;i++)data("POST","/desktop/ai/instances/challenges",token,Map.of("schemaVersion",1,"requestId",UUID.randomUUID().toString(),"publicKey",key));
        assertEquals(429,request("POST","/desktop/ai/instances/challenges",token,Map.of("schemaVersion",1,"requestId",UUID.randomUUID().toString(),"publicKey",key)).status());
        assertEquals(first,data("POST","/desktop/ai/instances/challenges",token,input));
        var body=Map.of("schemaVersion",1,"challengeId",first.get("challengeId"),"signature",instanceSignature(pair,first));
        var one=CompletableFuture.supplyAsync(()->uncheckedRequest("POST","/desktop/ai/instances/registrations",token,body));
        var two=CompletableFuture.supplyAsync(()->uncheckedRequest("POST","/desktop/ai/instances/registrations",token,body));
        var statuses=new ArrayList<>(List.of(one.get().status(),two.get().status()));Collections.sort(statuses);assertEquals(List.of(200,409),statuses);
        assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_ai_execution_instance",Integer.class));
        assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_ai_execution_challenge where consumed_at is not null",Integer.class));
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_native_credential",Integer.class));
    }

    @Test
    void executionProofOriginalNonceExpiresWithoutBeingExtendedByRepeatedChallenge() throws Exception {
        initialize();String token=data("POST","/desktop/auth/login",null,Map.of("login","it.admin","password",PASSWORD)).get("token").toString();
        var pair=java.security.KeyPairGenerator.getInstance("Ed25519").generateKeyPair();String key=Base64.getEncoder().encodeToString(pair.getPublic().getEncoded());
        Map<String,Object> input=Map.of("schemaVersion",1,"requestId",UUID.randomUUID().toString(),"publicKey",key);
        var challenge=data("POST","/desktop/ai/instances/challenges",token,input);
        var expiry=java.time.Instant.parse(challenge.get("expiresAt").toString());
        var issued=java.time.Instant.parse(challenge.get("issuedAt").toString());assertEquals(Duration.ofSeconds(60),Duration.between(issued,expiry));
        long remaining=Duration.between(java.time.Instant.now(),expiry.plusMillis(150)).toMillis();if(remaining>0)Thread.sleep(remaining);
        assertEquals(challenge,data("POST","/desktop/ai/instances/challenges",token,input));
        assertEquals(409,request("POST","/desktop/ai/instances/registrations",token,Map.of("schemaVersion",1,"challengeId",challenge.get("challengeId"),"signature",instanceSignature(pair,challenge))).status());
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_execution_challenge where consumed_at is not null",Integer.class));
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_execution_instance",Integer.class));
    }

    @Test
    void signedDesktopTaskHasPermanentOwnerImmutableReceiptAndNoExecutionGrant() throws Exception {
        String admin=initialize();var desktop=taskDesktop("it.admin");var intent=taskIntent(desktop,"fixture-native-thread-1");
        var challenge=data("POST","/desktop/ai/tasks/challenges",desktop.token(),intent);
        assertEquals(challenge,data("POST","/desktop/ai/tasks/challenges",desktop.token(),intent));
        var created=data("POST","/desktop/ai/tasks",desktop.token(),taskBody(desktop,intent,challenge));
        assertEquals(challenge.get("taskId"),created.get("taskId"));assertEquals("1",created.get("version"));assertEquals("READY",created.get("state"));assertEquals(false,created.get("runtimeQualified"));
        assertEquals(desktop.proof().get("sessionRef"),created.get("createdSessionRef"));assertEquals(desktop.proof().get("executionInstanceId"),created.get("createdInstanceId"));
        String task=created.get("taskId").toString(),operation=intent.get("operationId").toString();
        assertEquals(created,data("GET","/desktop/ai/operations/"+operation,desktop.token(),null));
        assertEquals(409,request("POST","/desktop/ai/tasks",desktop.token(),taskBody(desktop,intent,challenge)).status());
        assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update("update enterprise_ai_desktop_task_owner set client_task_id=?::uuid where task_id=?::uuid",UUID.randomUUID().toString(),task));
        assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update("delete from enterprise_ai_task_thread where task_id=?::uuid",task));
        assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update("delete from enterprise_ai_task_create_receipt where operation_id=?::uuid",operation));
        jdbc.update("update enterprise_ai_task set state='CLOSED',version=2 where id=?::uuid",task);
        var fresh=taskDesktop("it.admin");var read=data("GET","/desktop/ai/tasks/"+task,fresh.token(),null);
        assertEquals("CLOSED",read.get("state"));assertEquals("2",read.get("version"));assertEquals(created,data("GET","/desktop/ai/operations/"+operation,fresh.token(),null));
        assertEquals(404,request("POST","/desktop/ai/tasks/challenges",fresh.token(),taskIntent(desktop,"fixture-old-instance-adoption")).status());
        var employee=person(admin,"task.other",department(admin,"task.other"));activate(admin,employee);var other=taskDesktop("task.other");
        assertEquals(404,request("GET","/desktop/ai/tasks/"+task,other.token(),null).status());assertEquals(404,request("GET","/desktop/ai/operations/"+operation,other.token(),null).status());
        assertEquals(403,request("GET","/desktop/ai/tasks/"+task,admin,null).status());
        assertEquals(400,request("POST","/desktop/ai/tasks/"+task+"/generations",fresh.token(),Map.of()).status());
        assertEquals(403,request("POST","/desktop/ai/tasks/"+task+"/generations/1/credentials",fresh.token(),Map.of()).status());
        assertNoTaskExecutionGrant();
        assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_audit where action='CREATE_DESKTOP_TASK'",Integer.class));
    }

    @Test
    void taskSignatureWrongIntentForeignSourceAndAuditFailureNeverConsumeChallenge() throws Exception {
        initialize();var desktop=taskDesktop("it.admin");var intent=taskIntent(desktop,"fixture-rollback-thread");var challenge=data("POST","/desktop/ai/tasks/challenges",desktop.token(),intent);
        var wrong=new TaskDesktop(desktop.token(),java.security.KeyPairGenerator.getInstance("Ed25519").generateKeyPair(),desktop.proof());
        assertEquals(400,request("POST","/desktop/ai/tasks",desktop.token(),taskBody(wrong,intent,challenge)).status());
        var changed=taskBody(desktop,intent,challenge);changed.put("nativeThreadId","fixture-mutated-thread");assertEquals(409,request("POST","/desktop/ai/tasks",desktop.token(),changed).status());
        var unknown=taskBody(desktop,intent,challenge);unknown.put("ownerSubjectId","another-user");assertEquals(400,request("POST","/desktop/ai/tasks",desktop.token(),unknown).status());
        assertEquals(400,request("POST","/desktop/ai/tasks?owner=7",desktop.token(),taskBody(desktop,intent,challenge)).status());
        var foreign=taskDesktop("it.admin");var foreignBody=taskBody(desktop,intent,challenge);foreignBody.put("executionInstanceId",foreign.proof().get("executionInstanceId"));
        assertEquals(409,request("POST","/desktop/ai/tasks",foreign.token(),foreignBody).status());
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_task_create_challenge where consumed_at is not null",Integer.class));
        jdbc.execute("create function task_audit_commit_failure() returns trigger language plpgsql as $$begin if new.action='CREATE_DESKTOP_TASK' then raise exception 'injected task audit failure';end if;return new;end$$");
        jdbc.execute("create trigger task_audit_commit_failure before insert on enterprise_audit for each row execute function task_audit_commit_failure()");
        try {assertEquals(503,request("POST","/desktop/ai/tasks",desktop.token(),taskBody(desktop,intent,challenge)).status());}
        finally {jdbc.execute("drop trigger task_audit_commit_failure on enterprise_audit");jdbc.execute("drop function task_audit_commit_failure()");}
        for(String table:List.of("enterprise_ai_task","enterprise_ai_desktop_task_owner","enterprise_ai_task_thread","enterprise_ai_task_create_receipt"))assertEquals(0,jdbc.queryForObject("select count(*) from "+table,Integer.class));
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_task_create_challenge where consumed_at is not null",Integer.class));
        data("POST","/desktop/ai/tasks",desktop.token(),taskBody(desktop,intent,challenge));assertNoTaskExecutionGrant();
    }

    @Test
    void twoSignedTaskOperationsCannotTakeTheSameNativeThread() throws Exception {
        initialize();var desktop=taskDesktop("it.admin");var first=taskIntent(desktop,"fixture-contended-thread");var second=taskIntent(desktop,"fixture-contended-thread");
        var one=data("POST","/desktop/ai/tasks/challenges",desktop.token(),first);var two=data("POST","/desktop/ai/tasks/challenges",desktop.token(),second);
        var a=taskBody(desktop,first,one);var b=taskBody(desktop,second,two);
        var resultA=CompletableFuture.supplyAsync(()->uncheckedRequest("POST","/desktop/ai/tasks",desktop.token(),a));var resultB=CompletableFuture.supplyAsync(()->uncheckedRequest("POST","/desktop/ai/tasks",desktop.token(),b));
        var statuses=new ArrayList<>(List.of(resultA.get().status(),resultB.get().status()));Collections.sort(statuses);assertEquals(List.of(200,409),statuses);
        for(String table:List.of("enterprise_ai_task","enterprise_ai_desktop_task_owner","enterprise_ai_task_thread","enterprise_ai_task_create_receipt"))assertEquals(1,jdbc.queryForObject("select count(*) from "+table,Integer.class));
        assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_ai_task_create_challenge where consumed_at is not null",Integer.class));assertNoTaskExecutionGrant();
    }

    @Test
    void taskChallengeQuotaOperationConflictAndMalformedIntentAreRejected() throws Exception {
        initialize();var desktop=taskDesktop("it.admin");var intent=taskIntent(desktop,"fixture-pending-0");var first=data("POST","/desktop/ai/tasks/challenges",desktop.token(),intent);
        var changed=new LinkedHashMap<>(intent);changed.put("nativeThreadId","fixture-another");assertEquals(409,request("POST","/desktop/ai/tasks/challenges",desktop.token(),changed).status());
        var invalid=new LinkedHashMap<>(intent);invalid.put("nativeThreadId","线程");assertEquals(400,request("POST","/desktop/ai/tasks/challenges",desktop.token(),invalid).status());
        var unknown=new LinkedHashMap<>(intent);unknown.put("runtimeQualified",true);assertEquals(400,request("POST","/desktop/ai/tasks/challenges",desktop.token(),unknown).status());
        for(int i=1;i<8;i++)data("POST","/desktop/ai/tasks/challenges",desktop.token(),taskIntent(desktop,"fixture-pending-"+i));
        assertEquals(429,request("POST","/desktop/ai/tasks/challenges",desktop.token(),taskIntent(desktop,"fixture-pending-8")).status());
        assertEquals(first,data("POST","/desktop/ai/tasks/challenges",desktop.token(),intent));assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_task",Integer.class));assertNoTaskExecutionGrant();
    }

    @Test
    void expiredTaskNonceCannotBeExtendedOrCreateTask() throws Exception {
        initialize();var desktop=taskDesktop("it.admin");var intent=taskIntent(desktop,"fixture-expired-task");var challenge=data("POST","/desktop/ai/tasks/challenges",desktop.token(),intent);
        var expiry=java.time.Instant.parse(challenge.get("expiresAt").toString());var issued=java.time.Instant.parse(challenge.get("issuedAt").toString());assertEquals(Duration.ofSeconds(60),Duration.between(issued,expiry));
        long remaining=Duration.between(java.time.Instant.now(),expiry.plusMillis(150)).toMillis();if(remaining>0)Thread.sleep(remaining);
        assertEquals(challenge,data("POST","/desktop/ai/tasks/challenges",desktop.token(),intent));assertEquals(409,request("POST","/desktop/ai/tasks",desktop.token(),taskBody(desktop,intent,challenge)).status());
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_task_create_challenge where consumed_at is not null",Integer.class));assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_task",Integer.class));assertNoTaskExecutionGrant();
    }

    @Test
    void originalSessionRevocationBlocksTaskCommitEvenWhileRedisTokenExists() throws Exception {
        initialize();var desktop=taskDesktop("it.admin");var intent=taskIntent(desktop,"fixture-revoked-task");var challenge=data("POST","/desktop/ai/tasks/challenges",desktop.token(),intent);
        jdbc.update("update enterprise_ai_desktop_session set revoked_at=clock_timestamp() where ref=?::uuid",desktop.proof().get("sessionRef"));
        assertEquals(401,request("POST","/desktop/ai/tasks",desktop.token(),taskBody(desktop,intent,challenge)).status());
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_task_create_challenge where consumed_at is not null",Integer.class));assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_task",Integer.class));assertNoTaskExecutionGrant();
    }

    @Test
    void signedGenerationDenialIsDurableImmutableOwnerScopedAndGrantsNothing() throws Exception {
        String admin=initialize();var desktop=taskDesktop("it.admin");var created=registeredTask(desktop,"generation-denial-thread");
        var intent=generationIntent(desktop,created);String path=generationPath(created);var challenge=data("POST",path+"/challenges",desktop.token(),intent);
        assertEquals(challenge,data("POST",path+"/challenges",desktop.token(),intent));
        var rejected=request("POST",path,desktop.token(),generationBody(desktop,intent,challenge));assertEquals(409,rejected.status());assertEquals("RUNTIME_NOT_QUALIFIED",rejected.body().get("errorCode"));
        String operation=intent.get("operationId").toString();var original=data("GET","/desktop/ai/operations/"+operation,desktop.token(),null);
        assertEquals("REJECTED",original.get("state"));assertEquals("RUNTIME_NOT_QUALIFIED",original.get("errorCode"));assertEquals(false,original.get("executionAuthorized"));assertEquals(false,original.get("runtimeQualified"));
        assertEquals(desktop.proof().get("sessionRef"),original.get("sessionRef"));assertEquals(desktop.proof().get("executionInstanceId"),original.get("executionInstanceId"));assertEquals("1",original.get("version"));
        assertEquals("GENERATION_SIGNATURE_REPLAYED",request("POST",path,desktop.token(),generationBody(desktop,intent,challenge)).body().get("errorCode"));
        assertEquals(challenge,data("POST",path+"/challenges",desktop.token(),intent));assertNoTaskExecutionGrant();
        var frozen=jdbc.queryForMap("select * from enterprise_ai_task_execution_limit where task_id=?::uuid",created.get("taskId"));
        assertEquals(3L,frozen.get("max_calls"));assertEquals(120000L,frozen.get("max_active_millis"));assertEquals(2L,frozen.get("max_consecutive_failures"));
        assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_ai_task_execution_pointer where task_id=?::uuid and generation is null and native_thread_id is null and version=1",Integer.class,created.get("taskId")));
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_task_generation_clock",Integer.class));assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_task_attempt_call",Integer.class));
        assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_ai_generation_control_receipt",Integer.class));assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_audit where action='REJECT_DESKTOP_GENERATION'",Integer.class));
        assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update("update enterprise_ai_generation_control_receipt set error_code='MODEL_RESELECT_REQUIRED' where operation_id=?::uuid",operation));
        assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update("delete from enterprise_ai_generation_challenge where operation_id=?::uuid",operation));
        jdbc.update("update enterprise_ai_task set state='CLOSED',version=2 where id=?::uuid",created.get("taskId"));
        var fresh=taskDesktop("it.admin");assertEquals(original,data("GET","/desktop/ai/operations/"+operation,fresh.token(),null));
        assertEquals(frozen,jdbc.queryForMap("select * from enterprise_ai_task_execution_limit where task_id=?::uuid",created.get("taskId")));
        var person=person(admin,"generation.other",department(admin,"generation.other"));activate(admin,person);var other=taskDesktop("generation.other");
        assertEquals(404,request("GET","/desktop/ai/operations/"+operation,other.token(),null).status());assertEquals(404,request("POST",path+"/challenges",other.token(),generationIntent(other,created)).status());
        assertEquals(403,request("POST",path+"/challenges",admin,intent).status());
    }
    @Test
    void generationInvalidSignaturesChangedIntentAndForeignProofNeverConsumeNonce() throws Exception {
        initialize();var desktop=taskDesktop("it.admin");var task=registeredTask(desktop,"generation-intent-thread");var intent=generationIntent(desktop,task);String path=generationPath(task);
        var challenge=data("POST",path+"/challenges",desktop.token(),intent);var wrong=new TaskDesktop(desktop.token(),java.security.KeyPairGenerator.getInstance("Ed25519").generateKeyPair(),desktop.proof());
        assertEquals(400,request("POST",path,desktop.token(),generationBody(wrong,intent,challenge)).status());
        for(String field:List.of("expectedVersion","contextMode","resumeFromGeneration","selection")) {
            var changed=generationBody(desktop,intent,challenge);changed.put(field,switch(field){case "expectedVersion"->"2";case "contextMode"->"CLEAN";case "resumeFromGeneration"->"1";default->Map.of("modelId","2","revision","1","priceRevision","1","policyEpoch","1","catalogVersion","1","capabilityDigest","a".repeat(64));});
            assertEquals(409,request("POST",path,desktop.token(),changed).status());
        }
        var extra=generationBody(desktop,intent,challenge);extra.put("runtimeQualified",true);assertEquals(400,request("POST",path,desktop.token(),extra).status());
        assertEquals(400,request("POST",path+"?actorId=1",desktop.token(),generationBody(desktop,intent,challenge)).status());
        assertEquals(400,request("POST","/desktop/ai/tasks/"+UUID.randomUUID()+"/generations",desktop.token(),generationBody(desktop,intent,challenge)).status());
        var foreign=taskDesktop("it.admin");var cross=generationBody(desktop,intent,challenge);cross.put("executionInstanceId",foreign.proof().get("executionInstanceId"));
        assertEquals(409,request("POST",path,foreign.token(),cross).status());
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_generation_challenge where consumed_at is not null",Integer.class));assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_generation_control_receipt",Integer.class));assertNoTaskExecutionGrant();
    }
    @Test
    void generationAuditFailureRollsBackRefusalAndConsumptionTogether() throws Exception {
        initialize();var desktop=taskDesktop("it.admin");var task=registeredTask(desktop,"generation-audit-thread");var intent=generationIntent(desktop,task);String path=generationPath(task);var challenge=data("POST",path+"/challenges",desktop.token(),intent);
        jdbc.execute("create function generation_audit_failure() returns trigger language plpgsql as $$begin if new.action='REJECT_DESKTOP_GENERATION' then raise exception 'injected generation audit failure';end if;return new;end$$");
        jdbc.execute("create trigger generation_audit_failure before insert on enterprise_audit for each row execute function generation_audit_failure()");
        try {assertEquals(503,request("POST",path,desktop.token(),generationBody(desktop,intent,challenge)).status());}
        finally {jdbc.execute("drop trigger generation_audit_failure on enterprise_audit");jdbc.execute("drop function generation_audit_failure()");}
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_generation_control_receipt",Integer.class));assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_generation_challenge where consumed_at is not null",Integer.class));
        assertEquals("RUNTIME_NOT_QUALIFIED",request("POST",path,desktop.token(),generationBody(desktop,intent,challenge)).body().get("errorCode"));assertNoTaskExecutionGrant();
    }
    @Test
    void concurrentGenerationSignatureIsConsumedOnceAndSeparateRefusalsDoNotAdvanceTask() throws Exception {
        initialize();var desktop=taskDesktop("it.admin");var task=registeredTask(desktop,"generation-concurrent-thread");var intent=generationIntent(desktop,task);String path=generationPath(task);var challenge=data("POST",path+"/challenges",desktop.token(),intent);var body=generationBody(desktop,intent,challenge);
        var one=CompletableFuture.supplyAsync(()->uncheckedRequest("POST",path,desktop.token(),body));var two=CompletableFuture.supplyAsync(()->uncheckedRequest("POST",path,desktop.token(),body));
        assertEquals(Set.of("RUNTIME_NOT_QUALIFIED","GENERATION_SIGNATURE_REPLAYED"),Set.of(one.get().body().get("errorCode"),two.get().body().get("errorCode")));
        assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_ai_generation_control_receipt",Integer.class));assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_audit where action='REJECT_DESKTOP_GENERATION'",Integer.class));
        var next=generationIntent(desktop,task);var nextChallenge=data("POST",path+"/challenges",desktop.token(),next);assertEquals(409,request("POST",path,desktop.token(),generationBody(desktop,next,nextChallenge)).status());
        assertEquals(2,jdbc.queryForObject("select count(*) from enterprise_ai_generation_control_receipt",Integer.class));assertEquals(1L,jdbc.queryForObject("select version from enterprise_ai_task",Long.class));assertNoTaskExecutionGrant();
    }
    @Test
    void generationQuotaAndOperationNamespacesPreserveOriginalDeadlines() throws Exception {
        initialize();var desktop=taskDesktop("it.admin");var task=registeredTask(desktop,"generation-quota-thread");var intent=generationIntent(desktop,task);String path=generationPath(task);var original=data("POST",path+"/challenges",desktop.token(),intent);
        for(int i=1;i<8;i++)data("POST",path+"/challenges",desktop.token(),generationIntent(desktop,task));
        assertEquals(429,request("POST",path+"/challenges",desktop.token(),generationIntent(desktop,task)).status());assertEquals(original,data("POST",path+"/challenges",desktop.token(),intent));
        assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update("update enterprise_ai_generation_challenge set expires_at=expires_at+interval '1 second' where id=?::uuid",original.get("challengeId")));
        var collision=new LinkedHashMap<>(intent);collision.put("operationId",task.get("operationId"));assertEquals(409,request("POST",path+"/challenges",desktop.token(),collision).status());
        var taskCollision=new LinkedHashMap<>(taskIntent(desktop,"generation-new-thread"));taskCollision.put("operationId",intent.get("operationId"));assertEquals(409,request("POST","/desktop/ai/tasks/challenges",desktop.token(),taskCollision).status());
        assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update("""
            insert into enterprise_ai_task_create_challenge(id,operation_id,task_id,session_ref,execution_instance_id,actor_id,client_task_id,native_thread_id,body_hash,nonce,issued_at,expires_at)
            select ?::uuid,operation_id,?::uuid,session_ref,execution_instance_id,actor_id,?::uuid,native_thread_id,body_hash,nonce,issued_at,expires_at from enterprise_ai_generation_challenge where id=?::uuid
            """,UUID.randomUUID().toString(),UUID.randomUUID().toString(),UUID.randomUUID().toString(),original.get("challengeId")));assertNoTaskExecutionGrant();
    }
    @Test
    void generationSourceRevocationAndDatabaseConsumptionGuardRemainClosed() throws Exception {
        initialize();var desktop=taskDesktop("it.admin");var task=registeredTask(desktop,"generation-source-thread");var intent=generationIntent(desktop,task);String path=generationPath(task);var challenge=data("POST",path+"/challenges",desktop.token(),intent);
        assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update("update enterprise_ai_generation_challenge set consumed_at=clock_timestamp() where id=?::uuid",challenge.get("challengeId")));
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_generation_challenge where consumed_at is not null",Integer.class));
        jdbc.update("update enterprise_ai_desktop_session set revoked_at=clock_timestamp() where ref=?::uuid",desktop.proof().get("sessionRef"));
        assertEquals(401,request("POST",path,desktop.token(),generationBody(desktop,intent,challenge)).status());assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_generation_control_receipt",Integer.class));assertNoTaskExecutionGrant();
    }
    @Test
    void signedGenerationTaskVersionConflictIsAnOriginalRefusalRatherThanExecution() throws Exception {
        initialize();var desktop=taskDesktop("it.admin");var task=registeredTask(desktop,"generation-version-thread");var intent=generationIntent(desktop,task);String path=generationPath(task);var challenge=data("POST",path+"/challenges",desktop.token(),intent);
        jdbc.update("update enterprise_ai_task set version=version+1 where id=?::uuid",task.get("taskId"));
        assertEquals("TASK_VERSION_CONFLICT",request("POST",path,desktop.token(),generationBody(desktop,intent,challenge)).body().get("errorCode"));
        var receipt=data("GET","/desktop/ai/operations/"+intent.get("operationId"),desktop.token(),null);assertEquals("2",receipt.get("version"));assertEquals("1",receipt.get("expectedVersion"));assertNoTaskExecutionGrant();
    }
    @Test
    void expiredGenerationChallengeCannotBeRefreshedOrTurnIntoPermission() throws Exception {
        initialize();var desktop=taskDesktop("it.admin");var task=registeredTask(desktop,"generation-expiry-thread");var intent=generationIntent(desktop,task);String path=generationPath(task);var challenge=data("POST",path+"/challenges",desktop.token(),intent);
        var expiry=java.time.Instant.parse(challenge.get("expiresAt").toString());assertEquals(Duration.ofSeconds(60),Duration.between(java.time.Instant.parse(challenge.get("issuedAt").toString()),expiry));
        long remaining=Duration.between(java.time.Instant.now(),expiry.plusMillis(150)).toMillis();if(remaining>0)Thread.sleep(remaining);
        assertEquals(challenge,data("POST",path+"/challenges",desktop.token(),intent));assertEquals("GENERATION_CHALLENGE_EXPIRED",request("POST",path,desktop.token(),generationBody(desktop,intent,challenge)).body().get("errorCode"));
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_generation_challenge where consumed_at is not null",Integer.class));assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_generation_control_receipt",Integer.class));assertNoTaskExecutionGrant();
    }
    @Test
    void signedCredentialIssueAndClaimRefusalsAreDurableOwnerScopedAndNeverContainMaterial() throws Exception {
        String admin=initialize();var desktop=taskDesktop("it.admin");var task=registeredTask(desktop,"credential-denial-thread");
        for(String action:List.of("ISSUE","CLAIM")){
            var intent=credentialIntent(desktop,task,action);String base=credentialBase(task);var c=data("POST",base+"/credential-challenges",desktop.token(),intent);
            assertEquals(c,data("POST",base+"/credential-challenges",desktop.token(),intent));
            String path=base+"/credentials:"+action.toLowerCase(Locale.ROOT);var body=credentialBody(desktop,intent,c);
            var denied=request("POST",path,desktop.token(),body);assertEquals(409,denied.status());assertEquals("CREDENTIAL_PREPARATION_UNAVAILABLE",denied.body().get("errorCode"));
            String get="/desktop/ai/credential-operations/"+intent.get("operationId");var receipt=data("GET",get,desktop.token(),null);
            assertEquals("REJECTED",receipt.get("state"));assertEquals("DESKTOP_CREDENTIAL_"+action+"_V1",receipt.get("profile"));assertEquals(false,receipt.get("executionAuthorized"));assertFalse(receipt.containsKey("key"));assertFalse(receipt.containsKey("credential"));
            assertEquals("CREDENTIAL_SIGNATURE_REPLAYED",request("POST",path,desktop.token(),body).body().get("errorCode"));
            var fresh=taskDesktop("it.admin");assertEquals(receipt,data("GET",get,fresh.token(),null));
            var person=person(admin,"credential.other."+action.toLowerCase(Locale.ROOT),department(admin,"credential.other."+action));activate(admin,person);var other=taskDesktop("credential.other."+action.toLowerCase(Locale.ROOT));
            assertEquals(404,request("GET",get,other.token(),null).status());assertEquals(404,request("POST",base+"/credential-challenges",other.token(),credentialIntent(other,task,action)).status());
            assertEquals(403,request("GET",get,admin,null).status());
            assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update("update enterprise_ai_credential_control_receipt set error_code='MODEL_RESELECT_REQUIRED' where operation_id=?::uuid",intent.get("operationId")));
        }
        assertEquals(2,jdbc.queryForObject("select count(*) from enterprise_ai_credential_control_receipt",Integer.class));assertEquals(2,jdbc.queryForObject("select count(*) from enterprise_audit where action='REJECT_DESKTOP_CREDENTIAL'",Integer.class));assertNoTaskExecutionGrant();
    }
    @Test
    void credentialInvalidSignatureChangedPreparationActionAndExtraFieldsCannotConsume() throws Exception {
        initialize();var desktop=taskDesktop("it.admin");var task=registeredTask(desktop,"credential-signature-thread");var intent=credentialIntent(desktop,task,"ISSUE");String base=credentialBase(task);var c=data("POST",base+"/credential-challenges",desktop.token(),intent);String path=base+"/credentials:issue";
        var wrong=new TaskDesktop(desktop.token(),java.security.KeyPairGenerator.getInstance("Ed25519").generateKeyPair(),desktop.proof());assertEquals(400,request("POST",path,desktop.token(),credentialBody(wrong,intent,c)).status());
        for(String field:List.of("preparationOperationId","expectedVersion","action")){
            var changed=credentialBody(desktop,intent,c);changed.put(field,field.equals("expectedVersion")?"2":field.equals("action")?"CLAIM":UUID.randomUUID().toString());assertEquals(field.equals("action")?400:409,request("POST",path,desktop.token(),changed).status());
        }
        var extra=credentialBody(desktop,intent,c);extra.put("runtimeQualified",true);assertEquals(400,request("POST",path,desktop.token(),extra).status());
        assertEquals(400,request("POST",path+"?actorId=1",desktop.token(),credentialBody(desktop,intent,c)).status());
        assertEquals(400,request("POST","/desktop/ai/tasks/"+UUID.randomUUID()+"/credentials:issue",desktop.token(),credentialBody(desktop,intent,c)).status());
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_credential_challenge where consumed_at is not null",Integer.class));assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_credential_control_receipt",Integer.class));assertNoTaskExecutionGrant();
    }
    @Test
    void credentialAuditFailureRollsBackOriginalRefusalAndSignatureTogether() throws Exception {
        initialize();var desktop=taskDesktop("it.admin");var task=registeredTask(desktop,"credential-audit-thread");var intent=credentialIntent(desktop,task,"ISSUE");String base=credentialBase(task);var c=data("POST",base+"/credential-challenges",desktop.token(),intent);var body=credentialBody(desktop,intent,c);
        jdbc.execute("create function credential_audit_failure() returns trigger language plpgsql as $$begin if new.action='REJECT_DESKTOP_CREDENTIAL' then raise exception 'injected credential audit failure';end if;return new;end$$");jdbc.execute("create trigger credential_audit_failure before insert on enterprise_audit for each row execute function credential_audit_failure()");
        try{assertEquals(503,request("POST",base+"/credentials:issue",desktop.token(),body).status());}finally{jdbc.execute("drop trigger credential_audit_failure on enterprise_audit");jdbc.execute("drop function credential_audit_failure()");}
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_credential_control_receipt",Integer.class));assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_credential_challenge where consumed_at is not null",Integer.class));
        assertEquals("CREDENTIAL_PREPARATION_UNAVAILABLE",request("POST",base+"/credentials:issue",desktop.token(),body).body().get("errorCode"));assertNoTaskExecutionGrant();
    }
    @Test
    void concurrentCredentialSignatureCreatesOneOriginalRefusalOnly() throws Exception {
        initialize();var desktop=taskDesktop("it.admin");var task=registeredTask(desktop,"credential-concurrent-thread");var intent=credentialIntent(desktop,task,"CLAIM");String base=credentialBase(task);var c=data("POST",base+"/credential-challenges",desktop.token(),intent);var body=credentialBody(desktop,intent,c);String path=base+"/credentials:claim";
        var first=CompletableFuture.supplyAsync(()->uncheckedRequest("POST",path,desktop.token(),body));var second=CompletableFuture.supplyAsync(()->uncheckedRequest("POST",path,desktop.token(),body));
        assertEquals(Set.of("CREDENTIAL_PREPARATION_UNAVAILABLE","CREDENTIAL_SIGNATURE_REPLAYED"),Set.of(first.get().body().get("errorCode"),second.get().body().get("errorCode")));
        assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_ai_credential_control_receipt",Integer.class));assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_audit where action='REJECT_DESKTOP_CREDENTIAL'",Integer.class));assertNoTaskExecutionGrant();
    }
    @Test
    void credentialQuotasCrossOperationNamespacesAndDatabaseConsumptionRemainClosed() throws Exception {
        initialize();var desktop=taskDesktop("it.admin");var task=registeredTask(desktop,"credential-quota-thread");var intent=credentialIntent(desktop,task,"ISSUE");String base=credentialBase(task);var c=data("POST",base+"/credential-challenges",desktop.token(),intent);
        for(int i=1;i<8;i++)data("POST",base+"/credential-challenges",desktop.token(),credentialIntent(desktop,task,"ISSUE"));assertEquals(429,request("POST",base+"/credential-challenges",desktop.token(),credentialIntent(desktop,task,"ISSUE")).status());
        assertEquals(c,data("POST",base+"/credential-challenges",desktop.token(),intent));assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update("update enterprise_ai_credential_challenge set expires_at=expires_at+interval '1 second' where id=?::uuid",c.get("challengeId")));
        assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update("update enterprise_ai_credential_challenge set consumed_at=clock_timestamp() where id=?::uuid",c.get("challengeId")));
        var taskCollision=new LinkedHashMap<>(taskIntent(desktop,"credential-new-thread"));taskCollision.put("operationId",intent.get("operationId"));assertEquals(409,request("POST","/desktop/ai/tasks/challenges",desktop.token(),taskCollision).status());
        var generationCollision=generationIntent(desktop,task);generationCollision.put("operationId",intent.get("operationId"));assertEquals(409,request("POST",generationPath(task)+"/challenges",desktop.token(),generationCollision).status());
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_credential_challenge where consumed_at is not null",Integer.class));assertNoTaskExecutionGrant();
    }
    @Test
    void credentialOriginalSessionRevocationCannotIssueOrConsumeItsChallenge() throws Exception {
        initialize();var desktop=taskDesktop("it.admin");var task=registeredTask(desktop,"credential-revoke-thread");var intent=credentialIntent(desktop,task,"ISSUE");String base=credentialBase(task);var c=data("POST",base+"/credential-challenges",desktop.token(),intent);
        jdbc.update("update enterprise_ai_desktop_session set revoked_at=clock_timestamp() where ref=?::uuid",desktop.proof().get("sessionRef"));assertEquals(401,request("POST",base+"/credentials:issue",desktop.token(),credentialBody(desktop,intent,c)).status());
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_credential_control_receipt",Integer.class));assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_credential_challenge where consumed_at is not null",Integer.class));assertNoTaskExecutionGrant();
    }
    @Test
    void credentialOriginalChallengeExpiresWithoutRefreshOrReceipt() throws Exception {
        initialize();var desktop=taskDesktop("it.admin");var task=registeredTask(desktop,"credential-expiry-thread");var intent=credentialIntent(desktop,task,"ISSUE");String base=credentialBase(task);var c=data("POST",base+"/credential-challenges",desktop.token(),intent);
        var expiry=java.time.Instant.parse(c.get("expiresAt").toString());while(java.time.Instant.now().isBefore(expiry.plusMillis(20)))Thread.sleep(100);
        assertEquals(c,data("POST",base+"/credential-challenges",desktop.token(),intent));assertEquals("CREDENTIAL_CHALLENGE_EXPIRED",request("POST",base+"/credentials:issue",desktop.token(),credentialBody(desktop,intent,c)).body().get("errorCode"));
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_credential_control_receipt",Integer.class));assertNoTaskExecutionGrant();
    }
    private String credentialBase(Map<String,Object> task){return "/desktop/ai/tasks/"+task.get("taskId");}
    @Test
    void signedCleanupUnknownSourceCommitsOnlyOriginalRefusalAndSupportsFreshOwnerRead() throws Exception {
        initialize();var desktop=taskDesktop("it.admin");var task=registeredTask(desktop,"cleanup-denial-thread");var intent=cleanupIntent(desktop,task);String base=credentialBase(task);
        var c=data("POST",base+"/credential-cleanup-challenges",desktop.token(),intent);assertEquals("DESKTOP_CREDENTIAL_CLEANUP_V1",c.get("profile"));assertEquals(c,data("POST",base+"/credential-cleanup-challenges",desktop.token(),intent));
        var body=cleanupBody(desktop,intent,c);var denied=request("POST",base+"/credentials:revoke",desktop.token(),body);assertEquals(410,denied.status());assertEquals("CREDENTIAL_SOURCE_UNAVAILABLE",denied.body().get("errorCode"));
        String get="/desktop/ai/credential-cleanups/"+intent.get("operationId");var receipt=data("GET",get,desktop.token(),null);assertEquals("REJECTED",receipt.get("state"));assertEquals(false,receipt.get("executionAuthorized"));assertEquals(intent.get("credentialOperationId"),receipt.get("credentialOperationId"));assertFalse(receipt.containsKey("credential"));
        assertEquals("CREDENTIAL_CLEANUP_SIGNATURE_REPLAYED",request("POST",base+"/credentials:revoke",desktop.token(),body).body().get("errorCode"));assertEquals(receipt,data("GET",get,desktop.token(),null));
        var fresh=taskDesktop("it.admin");assertEquals(receipt,data("GET",get,fresh.token(),null));var stale=request("POST",base+"/credentials:revoke",fresh.token(),body);assertEquals(404,stale.status());assertEquals("INSTANCE_PROOF_NOT_FOUND",stale.body().get("errorCode"));
        assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_ai_credential_cleanup_receipt",Integer.class));assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_ai_credential_cleanup_challenge where consumed_at is not null",Integer.class));assertNoTaskExecutionGrant();
    }
    @Test
    void cleanupRejectsRetargetingForgeryAndInjectedMaterialBeforeConsumption() throws Exception {
        initialize();var desktop=taskDesktop("it.admin");var task=registeredTask(desktop,"cleanup-bytes-thread");var intent=cleanupIntent(desktop,task);String base=credentialBase(task);var c=data("POST",base+"/credential-cleanup-challenges",desktop.token(),intent);
        for(String field:List.of("operationId","taskId","executionInstanceId","credentialOperationId")){
            var changed=cleanupBody(desktop,intent,c);changed.put(field,UUID.randomUUID().toString());var denied=request("POST",base+"/credentials:revoke",desktop.token(),changed);assertEquals(field.equals("executionInstanceId")?404:field.equals("taskId")?400:409,denied.status());
        }
        var forged=cleanupBody(desktop,intent,c);forged.put("signature",Base64.getEncoder().encodeToString(new byte[64]));assertEquals(400,request("POST",base+"/credentials:revoke",desktop.token(),forged).status());
        for(String field:List.of("credentialId","deliveryId","key","runtimeQualified","action")){var extra=cleanupBody(desktop,intent,c);extra.put(field,"untrusted");assertEquals(400,request("POST",base+"/credentials:revoke",desktop.token(),extra).status());}
        assertEquals(400,request("POST",base+"/credentials:revoke?actorId=1",desktop.token(),cleanupBody(desktop,intent,c)).status());
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_credential_cleanup_receipt",Integer.class));assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_credential_cleanup_challenge where consumed_at is not null",Integer.class));assertNoTaskExecutionGrant();
    }
    @Test
    void cleanupAuditFailureCannotLeaveAConsumedSignatureOrReceipt() throws Exception {
        initialize();var desktop=taskDesktop("it.admin");var task=registeredTask(desktop,"cleanup-audit-thread");var intent=cleanupIntent(desktop,task);String base=credentialBase(task);var c=data("POST",base+"/credential-cleanup-challenges",desktop.token(),intent);var body=cleanupBody(desktop,intent,c);
        jdbc.execute("create function cleanup_audit_failure() returns trigger language plpgsql as $$begin if new.action='REJECT_DESKTOP_CREDENTIAL_CLEANUP' then raise exception 'injected cleanup audit failure';end if;return new;end$$");jdbc.execute("create trigger cleanup_audit_failure before insert on enterprise_audit for each row execute function cleanup_audit_failure()");
        try{assertEquals(503,request("POST",base+"/credentials:revoke",desktop.token(),body).status());}finally{jdbc.execute("drop trigger cleanup_audit_failure on enterprise_audit");jdbc.execute("drop function cleanup_audit_failure()");}
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_credential_cleanup_receipt",Integer.class));assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_credential_cleanup_challenge where consumed_at is not null",Integer.class));
        assertEquals(410,request("POST",base+"/credentials:revoke",desktop.token(),body).status());assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_ai_credential_cleanup_receipt",Integer.class));assertNoTaskExecutionGrant();
    }
    @Test
    void signedCleanupOfUnsentInternalFixtureWorksFromFreshOwnerAfterOriginalLogoutAndLeaseRevocation() throws Exception {
        initialize();var desktop=taskDesktop("it.admin");var task=registeredTask(desktop,"cleanup-internal-source-fixture");var source=cleanupSourceFixture(desktop,task);
        new org.dromara.web.enterprise.gateway.GatewayBindingLeaseService(enterpriseStore,new org.dromara.web.enterprise.integration.AiJson(json)).revoke(source.get("lease_id").toString());
        assertEquals(200,request("POST","/desktop/auth/logout",desktop.token(),Map.of()).status());var fresh=taskDesktop("it.admin");
        var intent=cleanupIntent(fresh,task);intent.put("credentialOperationId",source.get("operationId"));String base=credentialBase(task);
        var c=data("POST",base+"/credential-cleanup-challenges",fresh.token(),intent);var receipt=data("POST",base+"/credentials:revoke",fresh.token(),cleanupBody(fresh,intent,c));
        assertEquals("ACCEPTED",receipt.get("state"));assertEquals(false,receipt.get("executionAuthorized"));var credential=map(receipt.get("credential"));
        assertEquals(source.get("credential_id").toString(),credential.get("id"));assertEquals("REVOKED",credential.get("state"));assertEquals("CONFIRMED",credential.get("cleanupState"));
        assertEquals(source.get("credential_id").toString(),jdbc.queryForObject("select after_value->>'nativeCredentialId' from enterprise_audit where action='REVOKE_DESKTOP_CREDENTIAL'",String.class));
        assertFalse(jdbc.queryForObject("select after_value ? 'credential' from enterprise_audit where action='REVOKE_DESKTOP_CREDENTIAL'",Boolean.class));
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_native_delivery",Integer.class));assertTrue(jdbc.queryForObject("select send_started_at is null and native_fingerprint is null from enterprise_ai_native_credential",Boolean.class));
        assertEquals("PENDING",jdbc.queryForObject("select state from enterprise_ai_binding",String.class));assertEquals("PREPARED",jdbc.queryForObject("select state from enterprise_ai_generation",String.class));
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_attempt",Integer.class));assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_task_attempt_call",Integer.class));
        assertEquals(receipt,data("GET","/desktop/ai/credential-cleanups/"+intent.get("operationId"),fresh.token(),null));
    }
    @Test
    void cleanupOwnerLossAtAuditCommitRollsBackSignatureRevocationAndReceipt() throws Exception {
        initialize();var desktop=taskDesktop("it.admin");var task=registeredTask(desktop,"cleanup-commit-owner-fixture");var source=cleanupSourceFixture(desktop,task);
        var intent=cleanupIntent(desktop,task);intent.put("credentialOperationId",source.get("operationId"));String base=credentialBase(task);var c=data("POST",base+"/credential-cleanup-challenges",desktop.token(),intent);var body=cleanupBody(desktop,intent,c);
        jdbc.execute("create function cleanup_late_owner() returns trigger language plpgsql as $$begin if new.action='REVOKE_DESKTOP_CREDENTIAL' then update sys_user set auth_version=auth_version+1 where user_id=new.actor_id;end if;return new;end$$");
        jdbc.execute("create trigger cleanup_late_owner before insert on enterprise_audit for each row execute function cleanup_late_owner()");
        try{assertEquals(503,request("POST",base+"/credentials:revoke",desktop.token(),body).status());}finally{jdbc.execute("drop trigger cleanup_late_owner on enterprise_audit");jdbc.execute("drop function cleanup_late_owner()");}
        assertEquals("ISSUING",jdbc.queryForObject("select state from enterprise_ai_native_credential",String.class));assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_credential_cleanup_receipt",Integer.class));assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_credential_cleanup_challenge where consumed_at is not null",Integer.class));
        assertEquals("ACCEPTED",data("POST",base+"/credentials:revoke",desktop.token(),body).get("state"));
    }
    /** Internal PG preparation/control fixture only: no qualification bean, Key creation, native thread or execution acceptance. */
    private Map<String,Object> cleanupSourceFixture(TaskDesktop desktop,Map<String,Object> task) {
        var aiJson=new org.dromara.web.enterprise.integration.AiJson(json);
        enterpriseStore.tx(()->{
            jdbc.update("insert into enterprise_ai_provider(id,name,current_config_version) values(20,'cleanup-internal-fixture',1)");
            jdbc.update("insert into enterprise_ai_provider_config_revision(provider_id,revision,protocol_profile_id,endpoint) values(20,1,'OPENAI_CHAT_COMPLETIONS_V1','https://provider.test/v1')");
            jdbc.update("insert into enterprise_ai_model(id,alias,display_name) values(100,'cleanup-internal-fixture','Internal cleanup fixture')");
            jdbc.update("insert into enterprise_ai_model_revision(model_id,revision,provider_id,provider_config_version,config_digest,snapshot) values(100,1,20,1,?,'{}')","a".repeat(64));
            jdbc.update("insert into enterprise_ai_price_revision(id,model_id,revision,model_revision,currency,effective_at,snapshot) values(1,100,1,1,'CNY',clock_timestamp(),'{}')");
            jdbc.update("update enterprise_ai_model set active_revision=1,active_price_revision=1,active_release_id=?::uuid where id=100",UUID.randomUUID().toString());return null;
        });
        return enterpriseStore.tx(()->{
            String taskId=task.get("taskId").toString(),session=desktop.proof().get("sessionRef").toString(),instance=desktop.proof().get("executionInstanceId").toString(),generationOp=UUID.randomUUID().toString();
            var control=jdbc.queryForMap("select policy_epoch,catalog_version from enterprise_ai_control_state where instance_id=1");var owner=jdbc.queryForMap("select actor_id,auth_version from enterprise_ai_desktop_session where ref=?::uuid",session);
            var input=new org.dromara.web.enterprise.execution.DesktopGenerationProof.Intent(1,generationOp,taskId,"1",instance,task.get("nativeThreadId").toString(),"REUSE",null,new org.dromara.web.enterprise.execution.DesktopGenerationProof.Selection("100","1","1",control.get("policy_epoch").toString(),control.get("catalog_version").toString(),"c".repeat(64)));
            jdbc.update("with moment as materialized(select clock_timestamp() now) insert into enterprise_ai_generation_challenge(id,operation_id,task_id,session_ref,execution_instance_id,actor_id,native_thread_id,expected_version,intent,body_hash,nonce,issued_at,expires_at) select ?::uuid,?::uuid,?::uuid,?::uuid,?::uuid,?,?,1,?::jsonb,?,?,now,now+interval '60 seconds' from moment",UUID.randomUUID().toString(),generationOp,taskId,session,instance,owner.get("actor_id"),input.nativeThreadId(),org.dromara.web.enterprise.execution.DesktopGenerationProof.canonical(input),org.dromara.web.enterprise.execution.DesktopGenerationProof.bodyHash(input),"a".repeat(64));
            jdbc.update("update enterprise_ai_generation_challenge set consumed_at=clock_timestamp() where operation_id=?::uuid",generationOp);
            var now=EnterpriseStore.instant(jdbc.queryForObject("select clock_timestamp()",java.sql.Timestamp.class));var evidence=new org.dromara.web.enterprise.execution.ExecutionRuntimeQualification.Evidence("http-cleanup-fixture:no-runtime-attestation","1",desktop.proof().get("enterpriseId").toString(),EnterpriseStore.number(owner.get("actor_id")),EnterpriseStore.number(owner.get("auth_version")),session,instance,desktop.proof().get("keyFingerprint").toString(),now,now.plusSeconds(3600));
            org.dromara.web.enterprise.execution.DesktopCredentialCleanupFixture.prepareCommit(enterpriseStore,aiJson,input,evidence);
            var source=jdbc.queryForMap("select * from enterprise_ai_generation_preparation where operation_id=?::uuid",generationOp);String operation=UUID.randomUUID().toString();
            var credentialIntent=new org.dromara.web.enterprise.execution.DesktopCredentialProof.Intent(1,operation,taskId,"2",instance,generationOp,"ISSUE");
            jdbc.update("with moment as materialized(select clock_timestamp() now) insert into enterprise_ai_credential_challenge(id,operation_id,task_id,session_ref,execution_instance_id,actor_id,preparation_operation_id,expected_version,action,intent,body_hash,nonce,issued_at,expires_at) select ?::uuid,?::uuid,?::uuid,?::uuid,?::uuid,?,?::uuid,2,'ISSUE',?::jsonb,?,?,now,now+interval '60 seconds' from moment",UUID.randomUUID().toString(),operation,taskId,session,instance,owner.get("actor_id"),generationOp,org.dromara.web.enterprise.execution.DesktopCredentialProof.canonical(credentialIntent),org.dromara.web.enterprise.execution.DesktopCredentialProof.bodyHash(credentialIntent),"b".repeat(64));
            jdbc.update("update enterprise_ai_credential_challenge set consumed_at=clock_timestamp() where operation_id=?::uuid",operation);
            jdbc.update("insert into enterprise_ai_credential_control_receipt(operation_id,task_id,task_version,action,state,http_status,preparation_operation_id,credential_id,delivery_id) values(?::uuid,?::uuid,2,'ISSUE','ACCEPTED',200,?::uuid,?::uuid,?::uuid)",operation,taskId,generationOp,source.get("credential_id").toString(),source.get("delivery_id").toString());source.put("operationId",operation);return source;
        });
    }
    private Map<String,Object> cleanupIntent(TaskDesktop desktop,Map<String,Object> task){var intent=new LinkedHashMap<String,Object>();intent.put("schemaVersion",1);intent.put("operationId",UUID.randomUUID().toString());intent.put("taskId",task.get("taskId"));intent.put("executionInstanceId",desktop.proof().get("executionInstanceId"));intent.put("credentialOperationId",UUID.randomUUID().toString());return intent;}
    private Map<String,Object> cleanupBody(TaskDesktop desktop,Map<String,Object> intent,Map<String,Object> c) throws Exception {
        var signer=java.security.Signature.getInstance("Ed25519");signer.initSign(desktop.key().getPrivate());signer.update(org.dromara.web.enterprise.execution.DesktopCredentialCleanupProof.payload(c.get("taskId").toString(),c.get("bodyHash").toString(),c.get("nonce").toString(),c.get("issuedAt").toString(),c.get("expiresAt").toString(),c.get("enterpriseId").toString(),c.get("sessionRef").toString(),c.get("executionInstanceId").toString(),c.get("keyFingerprint").toString(),c.get("challengeId").toString(),c.get("operationId").toString()));
        var body=new LinkedHashMap<>(intent);body.put("challengeId",c.get("challengeId"));body.put("signature",Base64.getEncoder().encodeToString(signer.sign()));return body;
    }
    private Map<String,Object> credentialIntent(TaskDesktop desktop,Map<String,Object> task,String action){var intent=new LinkedHashMap<String,Object>();intent.put("schemaVersion",1);intent.put("operationId",UUID.randomUUID().toString());intent.put("taskId",task.get("taskId"));intent.put("expectedVersion","1");intent.put("executionInstanceId",desktop.proof().get("executionInstanceId"));intent.put("preparationOperationId",UUID.randomUUID().toString());intent.put("action",action);return intent;}
    private Map<String,Object> credentialBody(TaskDesktop desktop,Map<String,Object> intent,Map<String,Object> c) throws Exception {
        var signer=java.security.Signature.getInstance("Ed25519");signer.initSign(desktop.key().getPrivate());signer.update(org.dromara.web.enterprise.execution.DesktopCredentialProof.payload(c.get("action").toString(),c.get("taskId").toString(),c.get("bodyHash").toString(),c.get("nonce").toString(),c.get("issuedAt").toString(),c.get("expiresAt").toString(),c.get("enterpriseId").toString(),c.get("sessionRef").toString(),c.get("executionInstanceId").toString(),c.get("keyFingerprint").toString(),c.get("challengeId").toString(),c.get("operationId").toString()));
        var body=new LinkedHashMap<>(intent);body.put("challengeId",c.get("challengeId"));body.put("signature",Base64.getEncoder().encodeToString(signer.sign()));return body;
    }
    private Map<String,Object> registeredTask(TaskDesktop desktop,String thread) throws Exception {var intent=taskIntent(desktop,thread);var challenge=data("POST","/desktop/ai/tasks/challenges",desktop.token(),intent);return data("POST","/desktop/ai/tasks",desktop.token(),taskBody(desktop,intent,challenge));}
    private String generationPath(Map<String,Object> task){return "/desktop/ai/tasks/"+task.get("taskId")+"/generations";}
    private Map<String,Object> generationIntent(TaskDesktop desktop,Map<String,Object> task) {
        var intent=new LinkedHashMap<String,Object>();intent.put("schemaVersion",1);intent.put("operationId",UUID.randomUUID().toString());intent.put("taskId",task.get("taskId"));intent.put("expectedVersion","1");intent.put("executionInstanceId",desktop.proof().get("executionInstanceId"));intent.put("nativeThreadId",task.get("nativeThreadId"));intent.put("contextMode","REUSE");intent.put("resumeFromGeneration",null);intent.put("selection",null);return intent;
    }
    private Map<String,Object> generationBody(TaskDesktop desktop,Map<String,Object> intent,Map<String,Object> c) throws Exception {
        var signer=java.security.Signature.getInstance("Ed25519");signer.initSign(desktop.key().getPrivate());
        signer.update(org.dromara.web.enterprise.execution.DesktopGenerationProof.payload(c.get("taskId").toString(),c.get("bodyHash").toString(),c.get("nonce").toString(),c.get("issuedAt").toString(),c.get("expiresAt").toString(),c.get("enterpriseId").toString(),c.get("sessionRef").toString(),c.get("executionInstanceId").toString(),c.get("keyFingerprint").toString(),c.get("challengeId").toString(),c.get("operationId").toString()));
        var body=new LinkedHashMap<>(intent);body.put("challengeId",c.get("challengeId"));body.put("signature",Base64.getEncoder().encodeToString(signer.sign()));return body;
    }
    private record TaskDesktop(String token,java.security.KeyPair key,Map<String,Object> proof) { }
    private TaskDesktop taskDesktop(String login) throws Exception {
        String token=data("POST","/desktop/auth/login",null,Map.of("login",login,"password",PASSWORD)).get("token").toString();var pair=java.security.KeyPairGenerator.getInstance("Ed25519").generateKeyPair();
        var challenge=data("POST","/desktop/ai/instances/challenges",token,Map.of("schemaVersion",1,"requestId",UUID.randomUUID().toString(),"publicKey",Base64.getEncoder().encodeToString(pair.getPublic().getEncoded())));
        var proof=data("POST","/desktop/ai/instances/registrations",token,Map.of("schemaVersion",1,"challengeId",challenge.get("challengeId"),"signature",instanceSignature(pair,challenge)));return new TaskDesktop(token,pair,proof);
    }
    private Map<String,Object> taskIntent(TaskDesktop desktop,String thread) {return Map.of("schemaVersion",1,"operationId",UUID.randomUUID().toString(),"executionInstanceId",desktop.proof().get("executionInstanceId"),"clientTaskId",UUID.randomUUID().toString(),"nativeThreadId",thread);}
    private Map<String,Object> taskBody(TaskDesktop desktop,Map<String,Object> intent,Map<String,Object> c) throws Exception {
        var signer=java.security.Signature.getInstance("Ed25519");signer.initSign(desktop.key().getPrivate());
        signer.update(org.dromara.web.enterprise.execution.DesktopTaskProof.payload(c.get("bodyHash").toString(),c.get("nonce").toString(),c.get("issuedAt").toString(),c.get("expiresAt").toString(),c.get("enterpriseId").toString(),c.get("sessionRef").toString(),c.get("executionInstanceId").toString(),c.get("keyFingerprint").toString(),c.get("challengeId").toString(),c.get("operationId").toString()));
        var body=new LinkedHashMap<>(intent);body.put("challengeId",c.get("challengeId"));body.put("signature",Base64.getEncoder().encodeToString(signer.sign()));return body;
    }
    private void assertNoTaskExecutionGrant() {
        for(String table:List.of("enterprise_ai_generation","enterprise_ai_binding","enterprise_ai_binding_lease","enterprise_ai_native_credential"))assertEquals(0,jdbc.queryForObject("select count(*) from "+table,Integer.class));
    }

    private static String instanceSignature(java.security.KeyPair pair,Map<String,Object> challenge) throws Exception {
        var signature=java.security.Signature.getInstance("Ed25519");signature.initSign(pair.getPrivate());
        signature.update(org.dromara.web.enterprise.execution.ExecutionProof.payload(challenge.get("challengeId").toString(),challenge.get("requestId").toString(),challenge.get("executionInstanceId").toString(),challenge.get("sessionRef").toString(),challenge.get("enterpriseId").toString(),challenge.get("keyFingerprint").toString(),challenge.get("nonce").toString(),challenge.get("issuedAt").toString(),challenge.get("expiresAt").toString()));
        return Base64.getEncoder().encodeToString(signature.sign());
    }

    @Test void aiRetirementHttpAcceptsAnAlreadyDrainedDraftAndReplaysItsOriginalReceipt() throws Exception {
        String admin=initialize();var model=retirementDraft(admin,"retire-draft");String id=model.get("id").toString();
        var preview=retirementPreview(admin,id,"1",model.get("version").toString());assertTrue(((List<?>)preview.get("blockedReasons")).isEmpty());
        var input=aiMutation(Map.of("expectedVersion",model.get("version"),"previewId",preview.get("previewId")));
        String path="/enterprise/ai/models/"+id+"/revisions/1/retire";
        var accepted=request("POST",path,admin,input);assertEquals(202,accepted.status());var receipt=map(accepted.body().get("data"));
        var complete=awaitRetirement(admin,receipt.get("operationId").toString(),"SUCCEEDED");assertEquals("NOT_REQUIRED",complete.get("cleanupState"));
        assertEquals("3",map(complete.get("result")).get("appliedVersion"));
        assertEquals(202,request("POST",path,admin,input).status());assertEquals(receipt,map(request("POST",path,admin,input).body().get("data")));
        assertEquals(receipt,data("GET","/enterprise/commands/"+input.get("commandId"),admin,null).get("result"));
        var retired=data("GET","/enterprise/ai/models/"+id+"/revisions/1",admin,null);assertNotNull(retired.get("retiredAt"));
        assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_ai_model_revision where model_id=?",Integer.class,Long.parseLong(id)));
        assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_audit where action='AI_REVISION_RETIRED'",Integer.class));
        assertEquals(false,data("GET","/enterprise/ai/models/"+id,admin,null).get("enabled"));
        assertNull(data("GET","/enterprise/ai/default-model",admin,null).get("modelId"));
        assertTrue(((List<?>)retirementPreview(admin,id,"1","3").get("blockedReasons")).contains("REVISION_ALREADY_RETIRED"));
        assertEquals(400,request("POST",path+"?force=true",admin,input).status());
        var invalid=new LinkedHashMap<>(input);invalid.put("commandId",UUID.randomUUID().toString());invalid.put("force",true);
        assertEquals(400,request("POST",path,admin,invalid).status());
    }
    @Test void aiRetirementHttpRejectsEnabledActiveAndClearsOnlyADrainedDisabledPointer() throws Exception {
        String admin=initialize();var model=retirementDraft(admin,"retire-disabled");String id=model.get("id").toString();long target=Long.parseLong(id);
        // Explicit catalog-only fixture. This does not establish an actually deployed or qualified active release.
        String release=UUID.randomUUID().toString();
        data("POST","/enterprise/ai/models/"+id+"/prices",admin,aiMutation(Map.of("expectedVersion","2","modelRevision","1","currency","USD",
            "items",List.of(Map.of("code","INPUT_TOKENS","applicability","APPLICABLE","unit","TOKEN","unitSize",1000000,"unitPrice","1")),
            "sourceRefs",List.of(Map.of("title","隔离测试价格记录","text","未用于 Provider 调用","capturedAt","2026-10-14T00:00:00Z")),"effectiveAt","2099-01-01T00:00:00Z","roundingProfile","PRICE_V1")));
        jdbc.update("update enterprise_ai_model set active_revision=1,active_price_revision=1,active_release_id=?::uuid,enabled=true where id=?",release,target);
        var blocked=retirementPreview(admin,id,"1","3");assertTrue(((List<?>)blocked.get("blockedReasons")).contains("ENABLED_ACTIVE_REVISION"));
        assertEquals(409,request("POST","/enterprise/ai/models/"+id+"/revisions/1/retire",admin,aiMutation(Map.of("expectedVersion","3","previewId",blocked.get("previewId")))).status());
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_operation",Integer.class));
        var disablePreview=data("POST","/enterprise/ai/impacts:preview",admin,Map.of("action","MODEL_DISABLE","targetId",id,"expectedVersion","3","proposed",Map.of()));
        data("POST","/enterprise/ai/models/"+id+"/disable",admin,aiMutation(Map.of("expectedVersion","3","previewId",disablePreview.get("previewId"))));
        var ready=retirementPreview(admin,id,"1","4");var input=aiMutation(Map.of("expectedVersion","4","previewId",ready.get("previewId")));
        var accepted=request("POST","/enterprise/ai/models/"+id+"/revisions/1/retire",admin,input);assertEquals(202,accepted.status());
        awaitRetirement(admin,map(accepted.body().get("data")).get("operationId").toString(),"SUCCEEDED");
        var current=data("GET","/enterprise/ai/models/"+id,admin,null);assertEquals(false,current.get("enabled"));assertNull(current.get("active"));assertEquals("5",current.get("version"));
        assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_ai_price_revision where model_id=?",Integer.class,target));
        assertEquals("1",jdbc.queryForObject("select previous_revision::text from enterprise_ai_operation where kind='REVISION_RETIRE'",String.class));
        assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update("update enterprise_ai_model set active_revision=1,active_price_revision=1,active_release_id=?::uuid where id=?",release,target));
    }
    @Test void aiRetirementHttpReportsRealGenerationAndRequestDependenciesAndRejectsStalePreview() throws Exception {
        String admin=initialize();var model=retirementDraft(admin,"retire-dependencies");String id=model.get("id").toString();long target=Long.parseLong(id);
        var early=retirementPreview(admin,id,"1","2");String task=UUID.randomUUID().toString(),binding=UUID.randomUUID().toString();
        jdbc.update("insert into enterprise_ai_task(id,instance_id,subject_type,subject_id,created_session_ref,created_instance_id) values(?::uuid,1,'SERVICE','retirement-record-fixture',?::uuid,?::uuid)",task,UUID.randomUUID().toString(),UUID.randomUUID().toString());
        long epoch=jdbc.queryForObject("select policy_epoch from enterprise_ai_control_state where instance_id=1",Long.class);
        jdbc.update("insert into enterprise_ai_generation(task_id,generation,session_ref,execution_instance_id,model_id,model_revision,policy_epoch,state) values(?::uuid,1,?::uuid,?::uuid,?,1,?,'READY')",task,UUID.randomUUID().toString(),UUID.randomUUID().toString(),target,epoch);
        jdbc.update("insert into enterprise_ai_binding(id,task_id,generation,model_id,model_revision,purpose,check_id,state) values(?::uuid,?::uuid,1,?,1,'DIAGNOSTIC',?::uuid,'ACTIVE')",binding,task,target,UUID.randomUUID().toString());
        var blocked=retirementPreview(admin,id,"1","2");assertEquals(1L,((Number)map(blocked.get("counts")).get("runningTaskCount")).longValue());
        assertTrue(((List<?>)blocked.get("blockedReasons")).containsAll(List.of("GENERATION_NOT_CLOSED","BINDING_NOT_REVOKED")));
        assertEquals(409,request("POST","/enterprise/ai/models/"+id+"/revisions/1/retire",admin,aiMutation(Map.of("expectedVersion","2","previewId",early.get("previewId")))).status());
        assertNull(jdbc.queryForObject("select retired_at from enterprise_ai_model_revision where model_id=?",java.sql.Timestamp.class,target));
        enterpriseStore.tx(()->{new org.dromara.web.enterprise.gateway.GatewayServiceIdentity(enterpriseStore).register(new org.dromara.web.enterprise.gateway.GatewayServiceIdentity.Registration("retirement-record-fixture","retirement-record-fixture","d".repeat(64)));return null;});
        jdbc.update("insert into enterprise_ai_request(id,gateway_id,exchange_id,task_id,generation,binding_id,purpose,model_id,model_revision,received_at,payload_hash,admission_hash,organization_snapshot) values(?::uuid,'retirement-record-fixture',?::uuid,?::uuid,1,?::uuid,'DIAGNOSTIC',?,1,now(),repeat('a',64),repeat('b',64),'{}')",UUID.randomUUID().toString(),UUID.randomUUID().toString(),task,binding,target);
        jdbc.update("update enterprise_ai_binding set state='REVOKED' where id=?::uuid",binding);jdbc.update("update enterprise_ai_generation set state='CLOSED' where task_id=?::uuid",task);
        assertTrue(((List<?>)retirementPreview(admin,id,"1","2").get("blockedReasons")).contains("EXECUTION_OR_ACCOUNTING_UNRESOLVED"));
        assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update("update enterprise_ai_model_revision set retired_at=now() where model_id=?",target));
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_operation",Integer.class));
    }
    @Test void aiRetirementHttpAuditFailureRollsBackAndReconcilesTheOriginalOperation() throws Exception {
        String admin=initialize();var model=retirementDraft(admin,"retire-atomic");String id=model.get("id").toString();long target=Long.parseLong(id);
        var preview=retirementPreview(admin,id,"1","2");var input=aiMutation(Map.of("expectedVersion","2","previewId",preview.get("previewId")));
        jdbc.execute("create function retirement_audit_fault() returns trigger language plpgsql as $$begin if new.action='AI_REVISION_RETIRED' then raise exception 'injected retirement audit failure'; end if; return new; end$$");
        jdbc.execute("create trigger retirement_audit_fault before insert on enterprise_audit for each row execute function retirement_audit_fault()");
        String operation;
        try {
            var accepted=request("POST","/enterprise/ai/models/"+id+"/revisions/1/retire",admin,input);assertEquals(202,accepted.status());operation=map(accepted.body().get("data")).get("operationId").toString();
            awaitRetirement(admin,operation,"UNKNOWN");assertEquals(2L,jdbc.queryForObject("select version from enterprise_ai_model where id=?",Long.class,target));
            assertNull(jdbc.queryForObject("select retired_at from enterprise_ai_model_revision where model_id=?",java.sql.Timestamp.class,target));
            String task=UUID.randomUUID().toString();
            jdbc.update("insert into enterprise_ai_task(id,instance_id,subject_type,subject_id,created_session_ref,created_instance_id) values(?::uuid,1,'SERVICE','retiring-admission-fixture',?::uuid,?::uuid)",task,UUID.randomUUID().toString(),UUID.randomUUID().toString());
            var rejected=assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update("insert into enterprise_ai_generation(task_id,generation,session_ref,execution_instance_id,model_id,model_revision,policy_epoch,state) select ?::uuid,1,?::uuid,?::uuid,?,1,policy_epoch,'READY' from enterprise_ai_control_state where instance_id=1",task,UUID.randomUUID().toString(),UUID.randomUUID().toString(),target));
            assertTrue(rejected.getMessage().contains("retired or retiring mapping"));
        }finally{jdbc.execute("drop trigger retirement_audit_fault on enterprise_audit; drop function retirement_audit_fault()");}
        var current=data("GET","/enterprise/ai/operations/"+operation,admin,null);
        assertEquals(202,request("POST","/enterprise/ai/operations/"+operation+"/recover",admin,aiMutation(Map.of("expectedVersion",current.get("version"),"mode","RECONCILE"))).status());
        awaitRetirement(admin,operation,"SUCCEEDED");assertEquals(3L,jdbc.queryForObject("select version from enterprise_ai_model where id=?",Long.class,target));
        assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_ai_operation where kind='REVISION_RETIRE'",Integer.class));
        assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_audit where action='AI_REVISION_RETIRED'",Integer.class));
    }
    @Test void aiRetirementHttpRevokedOriginRequiresFreshAuthorizationForTheSameOperation() throws Exception {
        String admin=initialize();var model=retirementDraft(admin,"retire-origin");String id=model.get("id").toString();
        var preview=retirementPreview(admin,id,"1","2");
        var accepted=request("POST","/enterprise/ai/models/"+id+"/revisions/1/retire",admin,aiMutation(Map.of("expectedVersion","2","previewId",preview.get("previewId"))));assertEquals(202,accepted.status());
        String operation=map(accepted.body().get("data")).get("operationId").toString();
        data("POST","/enterprise/auth/logout",admin,Map.of());String fresh=login("it.admin",PASSWORD);
        var blocked=awaitRetirement(fresh,operation,"RECOVERY_REQUIRED");assertEquals("ORIGIN_AUTHORIZATION_REVOKED",map(blocked.get("error")).get("code"));
        assertNull(jdbc.queryForObject("select retired_at from enterprise_ai_model_revision where model_id=?",java.sql.Timestamp.class,Long.parseLong(id)));
        assertEquals(202,request("POST","/enterprise/ai/operations/"+operation+"/recover",fresh,aiMutation(Map.of("expectedVersion",blocked.get("version"),"mode","RECONCILE"))).status());
        awaitRetirement(fresh,operation,"SUCCEEDED");
        assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_ai_operation_authorization a join enterprise_ai_operation o on o.id=a.operation_id where o.id=?::uuid and a.origin_session_ref<>o.origin_session_ref",Integer.class,operation));
        assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_audit where action='AI_REVISION_RETIRED'",Integer.class));
    }
    private Map<String,Object> retirementDraft(String admin,String alias) throws Exception {
        var provider=data("POST","/enterprise/ai/providers",admin,aiMutation(Map.of("name",alias,"protocolProfileId","OPENAI_CHAT_COMPLETIONS_V1","endpoint","https://api.provider.test/v1")));
        var model=data("POST","/enterprise/ai/models",admin,aiMutation(Map.of("alias",alias,"displayName",alias)));
        return map(data("POST","/enterprise/ai/models/"+model.get("id")+"/revisions",admin,aiMutation(Map.of("expectedVersion","1","providerId",provider.get("id"),"providerConfigVersion","1","inputTypes",List.of(),"requiredCapabilities",List.of()))).get("model"));
    }
    private Map<String,Object> retirementPreview(String admin,String id,String revision,String version) throws Exception {
        return data("POST","/enterprise/ai/impacts:preview",admin,Map.of("action","REVISION_RETIRE","targetId",id,"expectedVersion",version,"proposed",Map.of("revision",revision)));
    }
    private Map<String,Object> awaitRetirement(String admin,String operation,String state) throws Exception {
        long deadline=System.nanoTime()+Duration.ofSeconds(40).toNanos();Map<String,Object> current;
        do {current=data("GET","/enterprise/ai/operations/"+operation,admin,null);if(state.equals(current.get("state")))return current;Thread.sleep(100);}while(System.nanoTime()<deadline);
        fail("Retirement did not reach "+state+": "+current);return current;
    }
    private String initialize() throws Exception {
        data("POST", "/enterprise/setup", null, Map.of("enterpriseName", "集成测试企业", "login", "it.admin", "name", "集成测试管理员", "password", PASSWORD,
            "confirmPassword", PASSWORD, "commandId", UUID.randomUUID().toString()));
        return login("it.admin", PASSWORD);
    }

    private String login(String login, String password) throws Exception {
        return (String) data("POST", "/enterprise/auth/login", null, Map.of("login", login, "password", password)).get("token");
    }

    private Map<String, Object> department(String token, String code) throws Exception {
        return data("POST", "/enterprise/departments", token, mutation(Map.of("code", code, "name", code)));
    }

    private Map<String, Object> person(String token, String login, Map<String, Object> department) throws Exception {
        return data("POST", "/enterprise/people", token, mutation(Map.of("login", login, "name", login, "departmentId", department.get("id"))));
    }

    private Map<String, Object> importedObject(String token, String kind, Object id) throws Exception {
        if ("PEOPLE".equals(kind)) return data("GET", "/enterprise/people/" + id, token, null);
        return list(data("GET", "/enterprise/departments", token, null).get("items")).stream()
            .filter(row -> Objects.equals(row.get("id"), id)).findFirst().orElseThrow();
    }

    private String activate(String admin, Map<String, Object> person) throws Exception {
        var delivery = data("POST", "/enterprise/deliveries/" + person.get("deliveryId") + "/claim", admin, Map.of());
        String initial = (String) list(delivery.get("items")).getFirst().get("credential");
        String limited = login((String) person.get("login"), initial);
        assertEquals(403, request("GET", "/enterprise/profile", limited, null).status());
        return (String) data("POST", "/enterprise/auth/change-password", limited,
            Map.of("password", PASSWORD, "confirmPassword", PASSWORD, "commandId", UUID.randomUUID().toString())).get("token");
    }

    private Map<String, Object> preview(String token, List<List<String>> rows) throws Exception {
        return preview(token, rows, "PEOPLE", "ADD");
    }

    private Map<String, Object> preview(String token, List<List<String>> rows, String kind, String mode) throws Exception {
        byte[] workbook;
        try (var book = new XSSFWorkbook(); var output = new ByteArrayOutputStream()) {
            var sheet = book.createSheet(kind.toLowerCase(Locale.ROOT));
            var values = new ArrayList<List<String>>();
            values.add("PEOPLE".equals(kind) ? List.of("login", "name", "departmentCode", "jobNumber", "email") : List.of("code", "name", "parentCode")); values.addAll(rows);
            for (int i = 0; i < values.size(); i++) {
                var row = sheet.createRow(i);
                for (int j = 0; j < values.get(i).size(); j++) row.createCell(j).setCellValue(values.get(i).get(j));
            }
            book.write(output); workbook = output.toByteArray();
        }
        String boundary = "integration-" + UUID.randomUUID();
        var bytes = new ByteArrayOutputStream();
        bytes.write(("--" + boundary + "\r\nContent-Disposition: form-data; name=\"kind\"\r\n\r\n" + kind + "\r\n--" + boundary
            + "\r\nContent-Disposition: form-data; name=\"mode\"\r\n\r\n" + mode + "\r\n--" + boundary
            + "\r\nContent-Disposition: form-data; name=\"file\"; filename=\"people.xlsx\"\r\nContent-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet\r\n\r\n").getBytes(StandardCharsets.UTF_8));
        bytes.write(workbook); bytes.write(("\r\n--" + boundary + "--\r\n").getBytes(StandardCharsets.UTF_8));
        var request = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + "/enterprise/imports/preview"))
            .header("Authorization", "Bearer " + token).header("Content-Type", "multipart/form-data; boundary=" + boundary)
            .POST(HttpRequest.BodyPublishers.ofByteArray(bytes.toByteArray())).timeout(Duration.ofSeconds(60)).build();
        return successful(decode(http.send(request, HttpResponse.BodyHandlers.ofString())), "import preview");
    }

    private Map<String, Object> mutation(Map<String, Object> fields) {
        Map<String, Object> result = new LinkedHashMap<>(fields);
        result.put("commandId", UUID.randomUUID().toString()); result.put("reason", "集成测试");
        result.putIfAbsent("expectedVersion", 0); return result;
    }

    private Map<String, Object> data(String method, String path, String token, Object body) throws Exception {
        return successful(request(method, path, token, body), path);
    }

    private Map<String, Object> successful(Response response, String path) {
        assertEquals(200, response.status(), path + ": " + response.body().get("errorCode"));
        assertEquals(200, response.body().get("code"), path);
        return map(response.body().get("data"));
    }

    private Response uncheckedRequest(String method,String path,String token,Object body) {
        try {return request(method,path,token,body);}
        catch(Exception failure){throw new java.util.concurrent.CompletionException(failure);}
    }

    @Test void aiNativeModelCatalogReadHttpRequiresAnExplicitStrictContract() throws Exception {
        String admin=initialize();var dept=department(admin,"native-model-readers");String employee=activate(admin,person(admin,"native.model.employee",dept));
        var model=data("POST","/enterprise/ai/models",admin,aiMutation(Map.of("alias","native-http","displayName","原生目录测试")));
        String path="/enterprise/ai/models/"+model.get("id");
        for(String suffix:List.of("/revisions","/prices")){
            var page=nativeRead(path+suffix+"?page=1&pageSize=20",admin);assertEquals(200,page.status());assertEquals(0,map(page.body().get("data")).get("total"));
            assertEquals(403,nativeRead(path+suffix,employee).status());assertEquals(400,nativeRead(path+suffix+"?page=0",admin).status());
            assertEquals(400,nativeRead(path+suffix+"?pageSize=1",admin).status());assertEquals(400,nativeRead(path+suffix+"?nativeId=internal",admin).status());
            assertEquals(404,nativeRead(path+suffix+"/1",admin).status());assertEquals(404,nativeRead("/enterprise/ai/models/99999999"+suffix,admin).status());
        }
        assertEquals(400,nativeRead(path+"/prices?modelRevision=invalid",admin).status());
        assertEquals(0L,jdbc.queryForObject("select count(*) from enterprise_ai_native_model_intent",Long.class));
    }
    @Test void aiNativeModelCatalogWriteHttpRejectsLegacyFieldsAndUnavailableSources() throws Exception {
        String admin=initialize();var model=data("POST","/enterprise/ai/models",admin,aiMutation(Map.of("alias","native-http-write","displayName","原生目录写入")));
        var provider=data("POST","/enterprise/ai/providers",admin,aiMutation(Map.of("name","原生目录来源","protocolProfileId","OPENAI_CHAT_COMPLETIONS_V1","endpoint","https://api.provider.test/v1")));
        String path="/enterprise/ai/models/"+model.get("id");
        var mapping=aiMutation(Map.of("contractVersion","LITELLM_NATIVE_V1","executionBackend","LITELLM_DB_API","expectedVersion","1","providerId",provider.get("id"),"providerConfigVersion","1","credentialVersion","1","inputTypes",List.of("TEXT"),"requiredCapabilities",List.of()));
        assertEquals(400,request("POST",path+"/revisions",admin,mapping).status());
        var invalid=new LinkedHashMap<>(mapping);invalid.put("credentialName","internal");assertEquals(400,nativePost(path+"/revisions",admin,invalid).status());
        invalid=new LinkedHashMap<>(mapping);invalid.put("executionBackend","LEGACY_JAVA");assertEquals(400,nativePost(path+"/revisions",admin,invalid).status());
        var source=nativePost(path+"/revisions",admin,mapping);assertEquals(409,source.status());assertEquals("NATIVE_CREDENTIAL_SOURCE_UNAVAILABLE",source.body().get("errorCode"));
        var price=aiMutation(Map.of("contractVersion","LITELLM_NATIVE_V1","executionBackend","LITELLM_DB_API","expectedVersion","1","modelRevision","1","currency","CNY","fields",List.of(),"sourceRefs",List.of()));
        assertEquals(400,request("POST",path+"/prices",admin,price).status());
        var old=new LinkedHashMap<>(price);old.put("pricingMode","PRICE_V1");assertEquals(400,nativePost(path+"/prices",admin,old).status());
        assertEquals(404,nativePost(path+"/prices",admin,price).status());
        assertEquals(0L,jdbc.queryForObject("select count(*) from enterprise_ai_native_model_mapping",Long.class));assertEquals(0L,jdbc.queryForObject("select count(*) from enterprise_ai_native_model_intent",Long.class));
        assertEquals(0L,jdbc.queryForObject("select count(*) from enterprise_command where command_type like 'AI_NATIVE_MODEL_%'",Long.class));
    }
    @Test void nativeBudgetReadHasExactWebMethodHeaderAndScopeAuthority() throws Exception {
        String admin=initialize();var inside=department(admin,"budget-inside");var outside=department(admin,"budget-outside");
        var member=person(admin,"budget.member",inside);String employee=activate(admin,member);
        var manager=person(admin,"budget.manager",outside);activate(admin,manager);manager=data("GET","/enterprise/people/"+manager.get("id"),admin,null);
        data("PUT","/enterprise/people/"+manager.get("id")+"/role",admin,mutation(Map.of("expectedVersion",manager.get("version"),"role",EnterpriseActor.DEPARTMENT_ADMIN,
            "managementScopes",List.of(Map.of("departmentId",inside.get("id"),"includeChildren",false)))));
        String scoped=login("budget.manager",PASSWORD),base="/enterprise/ai/budgets/effective",target=base+"?subjectType=USER&subjectId="+member.get("id");
        var response=nativeRead(target,scoped);assertEquals(200,response.status());var view=map(response.body().get("data"));assertEquals("LITELLM_NATIVE_V1",view.get("contractVersion"));
        assertEquals("CURRENT",view.get("cycleMode"));assertEquals("UNKNOWN",view.get("evidenceStatus"));assertNull(view.get("watermark"));
        var layers=list(view.get("layers"));assertEquals(4,layers.size());assertNull(layers.getFirst().get("subjectId"));assertEquals("RESTRICTED",layers.getFirst().get("visibility"));
        var user=layers.getLast();assertEquals("RESTRICTED",user.get("spendVisibility"));assertNull(user.get("nativeSpend"));assertNull(user.get("nativeValues"));
        assertEquals(404,nativeRead(base+"?subjectType=DEPARTMENT&subjectId="+outside.get("id"),scoped).status());
        assertEquals(404,nativeRead(base+"?subjectType=ENTERPRISE&subjectId=1",scoped).status());
        assertEquals(403,request("GET",target,scoped,null).status());assertEquals(403,nativePost(base,scoped,Map.of()).status());
        assertEquals(403,nativeRead(base+"/extra?subjectType=USER&subjectId="+member.get("id"),scoped).status());
        for(String path:List.of("/enterprise/ai/models","/enterprise/ai/providers","/enterprise/ai/native-subjects"))assertEquals(403,nativeRead(path,scoped).status());
        assertEquals(403,nativeRead(target,employee).status());String desktop=data("POST","/desktop/auth/login",null,Map.of("login","it.admin","password",PASSWORD)).get("token").toString();
        assertEquals(403,nativeRead(target,desktop).status());assertEquals(401,nativeRead(target,"expired-session").status());
        jdbc.update("delete from enterprise_management_scope where user_id=?",Long.parseLong(manager.get("id").toString()));assertEquals(404,nativeRead(target,scoped).status());
        assertEquals(0L,jdbc.queryForObject("select count(*) from enterprise_ai_native_subject",Long.class));
    }
    @Test void nativeBudgetReadRejectsHistoricalAndAmbiguousFilters() throws Exception {
        String admin=initialize(),base="/enterprise/ai/budgets/effective?subjectType=ENTERPRISE&subjectId=1";
        assertEquals(200,nativeRead(base,admin).status());
        for(String field:List.of("period","startDate","endDate")){var response=nativeRead(base+"&"+field+"=2025-01",admin);assertEquals(422,response.status());assertEquals("UNSUPPORTED_FILTER",response.body().get("errorCode"));}
        for(String suffix:List.of("&nativeId=caller-controlled","&subjectId=2","&subjectType=USER"))assertEquals(400,nativeRead(base+suffix,admin).status());
        for(String value:List.of("0","01","-1","9223372036854775808"))assertEquals(400,nativeRead(base.replace("subjectId=1","subjectId="+value),admin).status());
        assertEquals(400,nativeRead(base.replace("ENTERPRISE","ORGANIZATION"),admin).status());assertEquals(400,request("GET",base,admin,null).status());
        for(String contract:List.of("LITELLM_NATIVE_V2","LEGACY_PACKAGE_V1")){
            var input=HttpRequest.newBuilder(URI.create("http://127.0.0.1:"+port+base)).timeout(Duration.ofSeconds(30)).header("Authorization","Bearer "+admin).header("X-Daswork-AI-Contract",contract).GET().build();
            var response=decode(http.send(input,HttpResponse.BodyHandlers.ofString()));assertEquals(400,response.status());assertEquals("AI_CONTRACT_REQUIRED",response.body().get("errorCode"));
        }
        assertEquals(0L,jdbc.queryForObject("select count(*) from enterprise_command where command_type like 'AI_NATIVE_BUDGET%'",Long.class));
    }
    @Test void nativeBudgetAdjustmentRequiresCurrentEnterpriseAdminWeb() throws Exception {
        String admin=initialize(),base="/enterprise/ai/budgets/ENTERPRISE/1";
        var proposal=Map.<String,Object>of("contractVersion","LITELLM_NATIVE_V1","executionBackend","LITELLM_DB_API","expectedVersion","1","action","LIMIT","maxBudget","100");
        var adjustment=aiMutation(Map.of("contractVersion","LITELLM_NATIVE_V1","executionBackend","LITELLM_DB_API","expectedVersion","1","action","LIMIT","maxBudget","100","previewId",UUID.randomUUID().toString()));
        assertEquals(409,nativeRead(base+"/control",admin).status());assertEquals(409,nativePost(base+":preview",admin,proposal).status());
        assertEquals(409,nativePost(base+":adjust",admin,adjustment).status());assertEquals(404,request("GET",base+"/control",admin,null).body().get("code"));
        String desktop=data("POST","/desktop/auth/login",null,Map.of("login","it.admin","password",PASSWORD)).get("token").toString();
        var dept=department(admin,"budget-writers");var person=person(admin,"budget.writer",dept);String employee=activate(admin,person);
        for(String token:List.of(desktop,employee)){
            assertEquals(403,nativeRead(base+"/control",token).status());assertEquals(403,nativePost(base+":preview",token,proposal).status());assertEquals(403,nativePost(base+":adjust",token,adjustment).status());
        }
        var current=data("GET","/enterprise/people/"+person.get("id"),admin,null);
        data("PUT","/enterprise/people/"+person.get("id")+"/role",admin,mutation(Map.of("expectedVersion",current.get("version"),"role",EnterpriseActor.DEPARTMENT_ADMIN,
            "managementScopes",List.of(Map.of("departmentId",dept.get("id"),"includeChildren",true)))));
        String manager=login("budget.writer",PASSWORD);assertEquals(403,nativeRead(base+"/control",manager).status());
        assertEquals(403,nativePost(base+":preview",manager,proposal).status());assertEquals(403,nativePost(base+":adjust",manager,adjustment).status());
        for(String token:List.of("expired-session",employee))assertEquals(401,nativePost(base+":adjust",token,adjustment).status());
        jdbc.update("update sys_user set auth_version=auth_version+1 where user_name='it.admin'");assertEquals(401,nativeRead(base+"/control",admin).status());
        assertEquals(401,nativePost(base+":preview",admin,proposal).status());assertEquals(401,nativePost(base+":adjust",admin,adjustment).status());
        assertEquals(0L,jdbc.queryForObject("select count(*) from enterprise_ai_native_budget_intent",Long.class));
        assertEquals(0L,jdbc.queryForObject("select count(*) from enterprise_command where command_type='AI_NATIVE_BUDGET_ADJUST'",Long.class));
    }
    @Test void nativeBudgetAdjustmentHttpRejectsUntrustedFieldsAndLegacyPreview() throws Exception {
        String admin=initialize(),base="/enterprise/ai/budgets/ENTERPRISE/1";
        var proposal=new LinkedHashMap<String,Object>(Map.of("contractVersion","LITELLM_NATIVE_V1","executionBackend","LITELLM_DB_API","expectedVersion","1","action","LIMIT","maxBudget","100"));
        for(String field:List.of("nativeId","tags","spend","resetAt","budgetDuration","budgetId")){
            var invalid=new LinkedHashMap<>(proposal);invalid.put(field,"untrusted");assertEquals(400,nativePost(base+":preview",admin,invalid).status());
        }
        for(Object amount:List.of(100,"1e2","-1"," 100","01")){
            var invalid=new LinkedHashMap<>(proposal);invalid.put("maxBudget",amount);assertEquals(400,nativePost(base+":preview",admin,invalid).status());
        }
        var zero=new LinkedHashMap<>(proposal);zero.put("maxBudget","0");var gap=nativePost(base+":preview",admin,zero);assertEquals(422,gap.status());assertEquals("REQUIREMENT_GAP",gap.body().get("errorCode"));
        var remove=new LinkedHashMap<>(proposal);remove.put("action","REMOVE");remove.put("maxBudget",null);assertEquals(400,nativePost(base+":preview",admin,remove).status());
        assertEquals(400,nativePost(base+":preview?nativeId=untrusted",admin,proposal).status());
        for(String id:List.of("0","01","-1","9223372036854775808"))assertEquals(400,nativeRead("/enterprise/ai/budgets/USER/"+id+"/control",admin).status());
        var legacy=Map.of("action","BUDGET_ADJUST","targetId","ENTERPRISE:1","expectedVersion","1","proposed",Map.of("subjectType","ENTERPRISE","subjectId","1","budgetAction","LIMIT","budgetAmount","100"));
        assertEquals(400,request("POST","/enterprise/ai/impacts:preview",admin,legacy).status());
        assertEquals(0L,jdbc.queryForObject("select count(*) from enterprise_ai_native_budget_intent",Long.class));
        assertEquals(0L,jdbc.queryForObject("select count(*) from enterprise_ai_operation where kind='BUDGET_ADJUST'",Long.class));
    }
    private Response nativePost(String path,String token,Object body) throws Exception {
        var input=HttpRequest.newBuilder(URI.create("http://127.0.0.1:"+port+path)).timeout(Duration.ofSeconds(30))
            .header("Authorization","Bearer "+token).header("Content-Type","application/json").header("X-Daswork-AI-Contract","LITELLM_NATIVE_V1")
            .POST(HttpRequest.BodyPublishers.ofString(json.writeValueAsString(body))).build();return decode(http.send(input,HttpResponse.BodyHandlers.ofString()));
    }
    private Response nativeRead(String path,String token) throws Exception {
        var request=HttpRequest.newBuilder(URI.create("http://127.0.0.1:"+port+path)).timeout(Duration.ofSeconds(30))
            .header("Authorization","Bearer "+token).header("X-Daswork-AI-Contract","LITELLM_NATIVE_V1").GET().build();
        var response=http.send(request,HttpResponse.BodyHandlers.ofString());return new Response(response.statusCode(),json.readValue(response.body(),Map.class));
    }
    private Response request(String method, String path, String token, Object body) throws Exception {
        var request = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + path)).timeout(Duration.ofSeconds(60));
        if (token != null) request.header("Authorization", "Bearer " + token);
        request.header("Content-Type", "application/json").header("clientid", "enterprise-web");
        request.method(method, body == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString(json.writeValueAsString(body)));
        return decode(http.send(request.build(), HttpResponse.BodyHandlers.ofString()));
    }

    private Response decode(HttpResponse<String> response) {
        var body = map(json.readValue(response.body(), Map.class));
        if (response.statusCode() >= 400) assertEquals(response.headers().firstValue("x-correlation-id").orElseThrow(), body.get("correlationId"));
        return new Response(response.statusCode(), body);
    }

    @SuppressWarnings("unchecked") private static Map<String, Object> map(Object value) { return (Map<String, Object>) value; }
    @SuppressWarnings("unchecked") private static List<Map<String, Object>> list(Object value) { return (List<Map<String, Object>>) value; }
    private record Response(int status, Map<String, Object> body) { }
    @Test void governanceExecutionLimitsHttpIsReadOnlyCurrentAdminOnlyAndHasNoSyntheticDefaults() throws Exception {
        String admin = initialize(), path = "/enterprise/ai/governance/execution-limits";
        var limits = data("GET", path, admin, null);
        assertEquals("NOT_CONFIGURED", limits.get("state")); assertNull(limits.get("digest")); assertNull(limits.get("revision"));
        assertNull(limits.get("measurement")); assertEquals(Map.of(), limits.get("ranges")); assertEquals(List.of(), limits.get("actions"));
        assertEquals(List.of("D06_EXECUTION_LIMITS_NOT_CONFIGURED"), limits.get("blockedReasons"));
        assertEquals(401, request("GET", path, null, null).status());
        for (String query : List.of("qualified=true", "enterpriseId=1", "path=/private/limits", "revision=1&revision=2"))
            assertEquals(400, request("GET", path + "?" + query, admin, null).status());
        var desktop = taskDesktop("it.admin");
        assertEquals(403, request("GET", path, desktop.token(), null).status());
        for (String method : List.of("POST", "PUT", "PATCH", "DELETE")) {
            var rejected = request(method, path, admin, Map.of("qualified", true, "ranges", Map.of()));
            assertEquals(405, rejected.status()); assertEquals("METHOD_NOT_ALLOWED", rejected.body().get("errorCode"));
        }
        var validation = data("POST", "/enterprise/ai/governance/policies", admin, Map.of("commandId", UUID.randomUUID().toString(), "reason", "创建", "name", "D06 HTTP", "description", "",
            "scope", Map.of("subjectType", "ENTERPRISE", "subjectId", "1", "actions", List.of("FILE_READ")), "content", org.dromara.web.enterprise.governance.GovernanceFixtures.content()));
        var checked = data("POST", "/enterprise/ai/governance/policies/" + validation.get("policyId") + "/validations", admin,
            Map.of("commandId", UUID.randomUUID().toString(), "reason", "校验", "expectedVersion", "1"));
        assertTrue(((List<?>)checked.get("blockedReasons")).contains("EXECUTION_LIMITS_NOT_CONFIGURED"));
        jdbc.update("update sys_user set auth_version=auth_version+1 where user_name='it.admin'");
        assertEquals(401, request("GET", path, admin, null).status());
        assertEquals(0, jdbc.queryForObject("select count(*) from enterprise_governance_published", Integer.class));
    }
    @Test void governanceDataCatalogHttpIsReadOnlyAdminOnlyAndMissingDeploymentRemainsUnknown() throws Exception {
        String admin = initialize(), path = "/enterprise/ai/governance/data-catalog";
        var catalog = data("GET", path, admin, null);
        assertEquals("NOT_CONFIGURED", catalog.get("state")); assertNull(catalog.get("digest")); assertNull(catalog.get("revision"));
        assertEquals(List.of(), catalog.get("resources")); assertEquals(List.of(), catalog.get("destinations"));
        assertEquals(List.of("D04_CATALOG_NOT_CONFIGURED"), catalog.get("blockedReasons"));
        assertEquals(400, request("GET", path + "?enterpriseId=1", admin, null).status());
        assertEquals(400, request("GET", path + "?path=/private/config", admin, null).status());
        var desktop = taskDesktop("it.admin");
        assertEquals(403, request("GET", path, desktop.token(), null).status());
        for (String method : List.of("POST", "PUT", "PATCH", "DELETE")) {
            var rejected = request(method, path, admin, Map.of("qualified", true));
            assertEquals(405, rejected.status()); assertEquals("METHOD_NOT_ALLOWED", rejected.body().get("errorCode"));
        }
        assertEquals(0, jdbc.queryForObject("select count(*) from enterprise_governance_published", Integer.class));
    }
    @Test void governanceDraftValidationAndPublishBlockersUseRealHttpAndDurableReceipts() throws Exception {
        String admin=initialize(),base="/enterprise/ai/governance/policies";
        var input=Map.of("commandId",UUID.randomUUID().toString(),"reason","创建治理草稿","name","HTTP 策略","description","公开合成样例",
            "scope",Map.of("subjectType","ENTERPRISE","subjectId","1","actions",List.of("FILE_READ")),
            "content",org.dromara.web.enterprise.governance.GovernanceFixtures.content());
        var draft=data("POST",base,admin,input);String path=base+"/"+draft.get("policyId");
        assertEquals(draft,data("POST",base,admin,input));assertEquals(draft,data("GET",path,admin,null));
        var validation=data("POST",path+"/validations",admin,Map.of("commandId",UUID.randomUUID().toString(),"reason","验证","expectedVersion","1"));
        assertTrue(((List<?>)validation.get("issues")).isEmpty());assertTrue(list(validation.get("samples")).stream().allMatch(sample->Boolean.TRUE.equals(sample.get("passed"))));
        assertEquals(8,((List<?>)validation.get("blockedReasons")).size());
        assertEquals(validation,data("GET",path+"/validations/"+validation.get("validationId"),admin,null));
        var preview=data("POST",path+"/preview",admin,Map.of("expectedVersion","1","validationId",validation.get("validationId")));
        var publish=request("POST",path+"/publications",admin,Map.of("commandId",UUID.randomUUID().toString(),"reason","不能跳过资格","expectedVersion","1","validationId",validation.get("validationId"),"previewId",preview.get("previewId")));
        assertEquals(409,publish.status());assertEquals("POLICY_PUBLICATION_BLOCKED",publish.body().get("errorCode"));assertFalse(((List<?>)publish.body().get("blockedReasons")).isEmpty());
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_governance_published",Integer.class));
        assertEquals(1,data("GET",base+"?page=1&pageSize=20",admin,null).get("total"));
    }
    @Test void governanceLoadMetadataUsesActualMainHttpAndAdminReadWithoutQualifyingRuntime() throws Exception {
        String admin = initialize(); var login = data("POST", "/desktop/auth/login", null, Map.of("login", "it.admin", "password", PASSWORD));
        var session = new LinkedHashMap<String, Object>(); session.put("baseUrl", "http://127.0.0.1:" + port); session.put("token", login.get("token"));
        for (String field : List.of("user", "purpose", "expiresAt", "sessionRef", "enterpriseId")) session.put(field, login.get(field));
        var observed = governanceMainBridge(Map.of("mode", "main", "session", session));
        assertEquals("FAILED", map(observed.get("status")).get("state")); assertFalse((Boolean) map(observed.get("currentProof")).get("runtimeQualified"));
        assertTrue(((List<?>) observed.get("receipts")).size() > 0); assertEquals(1, jdbc.queryForObject("select count(*) from enterprise_governance_load_report", Integer.class));
        var reports = data("GET", "/enterprise/ai/governance/load-reports", admin, null); assertEquals("UNKNOWN", reports.get("inventoryCoverage"));
        var row = list(map(reports.get("observedInstances")).get("items")).getFirst(); assertEquals("REPORTED_FAILED", row.get("alignment"));
        assertEquals("TRUSTED_MAIN_V1", map(row.get("receipt")).get("source")); assertEquals(false, map(row.get("receipt")).get("currentLoadedAtReceipt"));
        assertEquals(List.of("NO_PUBLISHED_POLICY"), row.get("blockedReasons")); assertEquals(0, jdbc.queryForObject("select count(*) from enterprise_ai_generation", Integer.class));
        assertEquals(0, jdbc.queryForObject("select count(*) from enterprise_governance_published", Integer.class));
    }
    @Test void governanceLoadHttpRejectsOtherAudienceSourceSignatureAndInjectedMetadata() throws Exception {
        String admin = initialize(); var desktop = taskDesktop("it.admin"); String path = "/desktop/ai/governance/load-reports";
        var jsonContract = new org.dromara.web.enterprise.integration.AiJson(json);
        var codec = new org.dromara.web.enterprise.governance.GovernanceLoadCodec(jsonContract, new org.dromara.web.enterprise.governance.GovernancePolicyCodec(jsonContract));
        var source = jdbc.queryForMap("select * from enterprise_ai_desktop_session where ref=?::uuid", desktop.proof().get("sessionRef"));
        var origin = new EnterpriseSessions.DesktopOrigin(desktop.proof().get("sessionRef").toString(), desktop.proof().get("enterpriseId").toString(), EnterpriseStore.number(source.get("actor_id")), EnterpriseStore.number(source.get("auth_version")), "NORMAL", EnterpriseStore.instant(source.get("expires_at")));
        var status = new org.dromara.web.enterprise.governance.GovernanceLoadContracts.Status("FAILED", null, List.of(), List.of("POLICY_LOAD_FAILED"));
        var unsigned = new org.dromara.web.enterprise.governance.GovernanceLoadContracts.Report(1, desktop.proof().get("executionInstanceId").toString(), "1", status, null);
        var signer = java.security.Signature.getInstance("Ed25519"); signer.initSign(desktop.key().getPrivate()); signer.update(codec.payload(unsigned, origin, desktop.proof().get("keyFingerprint").toString()));
        var report = jsonContract.map(new org.dromara.web.enterprise.governance.GovernanceLoadContracts.Report(1, unsigned.executionInstanceId(), "1", status, Base64.getEncoder().encodeToString(signer.sign())));
        var receipt = data("POST", path, desktop.token(), report); assertEquals(receipt, data("POST", path, desktop.token(), report));
        assertEquals(403, request("POST", path, admin, report).status()); assertEquals(403, request("GET", path, desktop.token(), null).status());
        assertEquals(403, request("GET", "/enterprise/ai/governance/load-reports", desktop.token(), null).status());
        assertEquals(400, request("POST", path + "?subjectId=1", desktop.token(), report).status());
        var invalid = new LinkedHashMap<>(report); invalid.put("document", Map.of()); assertEquals(400, request("POST", path, desktop.token(), invalid).status());
        invalid = new LinkedHashMap<>(report); invalid.put("sequence", "2"); assertEquals(400, request("POST", path, desktop.token(), invalid).status());
        var other = taskDesktop("it.admin"); assertEquals(404, request("POST", path, other.token(), report).status());
        assertEquals(400, request("GET", "/enterprise/ai/governance/load-reports?pageSize=1", admin, null).status());
        data("POST", "/desktop/auth/logout", desktop.token(), Map.of()); assertEquals(401, request("POST", path, desktop.token(), report).status());
        var listed = data("GET", "/enterprise/ai/governance/load-reports", admin, null);
        assertTrue(list(map(listed.get("observedInstances")).get("items")).stream().anyMatch(row -> row.get("executionInstanceId").equals(unsigned.executionInstanceId()) && row.get("alignment").equals("SOURCE_UNAVAILABLE")));
        assertEquals(1, jdbc.queryForObject("select count(*) from enterprise_governance_load_report", Integer.class));
    }
    private Map<String, Object> governanceMainBridge(Map<String, Object> input) throws Exception {
        var process = new ProcessBuilder(System.getProperty("governance.test.node", "node"), Path.of("../../testing/governance-load-main.mjs").toAbsolutePath().normalize().toString()).start();
        try {
            process.getOutputStream().write(json.writeValueAsBytes(input)); process.getOutputStream().close();
            var output = CompletableFuture.supplyAsync(() -> { try { return process.getInputStream().readAllBytes(); } catch (java.io.IOException failure) { throw new RuntimeException(failure); } });
            var error = CompletableFuture.supplyAsync(() -> { try { return process.getErrorStream().readAllBytes(); } catch (java.io.IOException failure) { throw new RuntimeException(failure); } });
            assertTrue(process.waitFor(30, java.util.concurrent.TimeUnit.SECONDS)); assertEquals(0, process.exitValue(), new String(error.get(), StandardCharsets.UTF_8));
            return json.readValue(output.get(), Map.class);
        } finally { process.descendants().forEach(ProcessHandle::destroyForcibly); if (process.isAlive()) process.destroyForcibly(); process.waitFor(5, java.util.concurrent.TimeUnit.SECONDS); }
    }
    @Test void governanceCurrentTargetsRequireActualDesktopSessionAndNeverReportEmptyAsLoaded() throws Exception {
        String admin=initialize(),path="/desktop/ai/governance/current";
        var desktopLogin=data("POST","/desktop/auth/login",null,Map.of("login","it.admin","password",PASSWORD));String desktop=desktopLogin.get("token").toString();
        var current=data("GET",path,desktop,null);assertEquals(desktopLogin.get("enterpriseId"),current.get("enterpriseId"));assertEquals(desktopLogin.get("sessionRef"),current.get("sessionRef"));
        assertEquals(List.of(),current.get("targets"));assertEquals(List.of("NO_PUBLISHED_POLICY"),current.get("blockedReasons"));assertFalse(current.containsKey("loaded"));
        assertEquals(403,request("GET",path,admin,null).status());assertEquals(403,request("POST",path,desktop,Map.of()).status());
        assertEquals(400,request("GET",path+"?subjectId=999",desktop,null).status());assertEquals(403,request("GET","/enterprise/ai/governance/policies",desktop,null).status());
        data("POST","/desktop/auth/logout",desktop,Map.of());assertEquals(401,request("GET",path,desktop,null).status());
    }
    @Test void governanceInvalidStorageTextIsRejectedBeforeDraftOrCommandPersistence() throws Exception {
        String admin=initialize(),base="/enterprise/ai/governance/policies";
        var fields=new LinkedHashMap<String,Object>(Map.of("commandId",UUID.randomUUID().toString(),"reason","草稿","name","严格输入","description","",
            "scope",Map.of("subjectType","ENTERPRISE","subjectId","1","actions",List.of("FILE_READ")),"content",org.dromara.web.enterprise.governance.GovernanceFixtures.content()));
        for(String field:List.of("name","description","reason")) {
            Object previous=fields.put(field,"bad"+(char)0);
            assertEquals(400,request("POST",base,admin,fields).status());fields.put(field,previous);
        }
        var content=org.dromara.web.enterprise.governance.GovernanceFixtures.content();
        var rule=new org.dromara.web.enterprise.governance.GovernanceContracts.Rule("NUL",List.of("TOOL_PRE"),Map.of(),"ALLOW","bad"+(char)0,null);
        fields.put("content",new org.dromara.web.enterprise.governance.GovernanceContracts.Content(1,content.adapter(),content.combination(),content.limits(),List.of(rule),content.samples()));
        assertEquals(400,request("POST",base,admin,fields).status());
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_governance_policy",Integer.class));
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_command where command_id=?",Integer.class,fields.get("commandId")));
    }
    @Test void governanceCatalogHttpUsesClosedReadOnlyQueriesAndCurrentManagementAuthority() throws Exception {
        String admin=initialize(),base="/enterprise/ai/governance/policies",catalog="/enterprise/ai/governance/policy-catalog";
        var fields=new LinkedHashMap<String,Object>(Map.of("commandId",UUID.randomUUID().toString(),"reason","草稿","name","Catalog needle","description","",
            "scope",Map.of("subjectType","ENTERPRISE","subjectId","1","actions",List.of("FILE_READ")),"content",org.dromara.web.enterprise.governance.GovernanceFixtures.content()));
        var draft=data("POST",base,admin,fields);
        var result=data("GET",catalog+"?search=needle&scopeType=ENTERPRISE&scopeId=1&status=DRAFT",admin,null);
        assertEquals(1,((Number)result.get("total")).intValue());
        var row=(Map<?,?>)((List<?>)result.get("items")).getFirst();assertEquals("DRAFT",row.get("status"));assertEquals("1",row.get("draftVersion"));assertNull(row.get("revision"));
        for(String query:List.of("?qualified=true","?search=a&search=b","?status=bad","?scopeId=1","?scopeType=USER&scopeId=0","?pageSize=1"))
            assertEquals(400,request("GET",catalog+query,admin,null).status());
        String publication=base+"/"+draft.get("policyId")+"/publications/9007199254740993";
        assertEquals(404,request("GET",publication,admin,null).status());
        assertEquals(400,request("GET",publication+"?qualified=true",admin,null).status());
        for(String route:List.of(catalog,publication))for(String method:List.of("POST","PUT","PATCH","DELETE"))assertEquals(405,request(method,route,admin,Map.of()).status());
        var member=person(admin,"catalog.member",department(admin,"catalog"));String employee=activate(admin,member);
        assertEquals(403,request("GET",catalog,employee,null).status());assertEquals(403,request("GET",publication,employee,null).status());
        data("POST","/enterprise/auth/logout",admin,Map.of());assertEquals(401,request("GET",catalog,admin,null).status());
    }
    @Test void governanceHttpRejectsInjectedQualificationAndStaleDraftUpdates() throws Exception {
        String admin=initialize(),base="/enterprise/ai/governance/policies";
        var fields=new LinkedHashMap<String,Object>(Map.of("commandId",UUID.randomUUID().toString(),"reason","草稿","name","严格输入","description","",
            "scope",Map.of("subjectType","ENTERPRISE","subjectId","1","actions",List.of("FILE_READ")),"content",org.dromara.web.enterprise.governance.GovernanceFixtures.content()));
        fields.put("qualified",true);assertEquals(400,request("POST",base,admin,fields).status());fields.remove("qualified");
        var draft=data("POST",base,admin,fields);String path=base+"/"+draft.get("policyId");
        fields.put("commandId",UUID.randomUUID().toString());fields.put("expectedVersion","1");fields.put("name","编辑后");
        assertEquals("2",data("PUT",path,admin,fields).get("version"));fields.put("commandId",UUID.randomUUID().toString());
        var conflict=request("PUT",path,admin,fields);assertEquals(409,conflict.status());assertEquals("VERSION_CONFLICT",conflict.body().get("errorCode"));
        assertEquals(400,request("GET",base+"?pageSize=1",admin,null).status());assertEquals(400,request("GET",base+"?nativeId=raw",admin,null).status());
        var member=person(admin,"governance.member",department(admin,"governance"));String employee=activate(admin,member);
        assertEquals(403,request("GET",base,employee,null).status());assertEquals(403,request("POST",path+"/validations",employee,Map.of()).status());
        data("POST","/enterprise/auth/logout",admin,Map.of());assertEquals(401,request("GET",path,admin,null).status());
    }

}
