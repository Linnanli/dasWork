package org.dromara.web.enterprise;

import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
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
        properties.add("spring.datasource.dynamic.datasource.master.url", () -> "jdbc:postgresql://" + postgres.getHost() + ":" + postgres.getMappedPort(5432) + "/enterprise_test");
        properties.add("spring.datasource.dynamic.datasource.master.username", () -> "enterprise_test");
        properties.add("spring.datasource.dynamic.datasource.master.password", () -> SERVICE_PASSWORD);
        properties.add("spring.data.redis.host", redis::getHost);
        properties.add("spring.data.redis.port", () -> redis.getMappedPort(6379));
        properties.add("spring.data.redis.password", () -> SERVICE_PASSWORD);
        properties.add("MANAGEMENT_JWT_SECRET", () -> SERVICE_PASSWORD + SERVICE_PASSWORD);
        properties.add("ENTERPRISE_DELIVERY_KEY", () -> Base64.getEncoder().encodeToString(new byte[32]));
        properties.add("ENTERPRISE_DELIVERY_REDIS_PASSWORD", () -> SERVICE_PASSWORD);
        properties.add("enterprise.delivery.redis.host", deliveryRedis::getHost);
        properties.add("enterprise.delivery.redis.port", () -> deliveryRedis.getMappedPort(6379));
        properties.add("enterprise.import.validated", () -> true);
        properties.add("logging.file.path", () -> "target/integration-logs");
    }

    @Autowired JdbcTemplate jdbc;
    @Value("${local.server.port}") int port;
    private final JsonMapper json = JsonMapper.builder().build();
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build();

    @BeforeEach
    void reset() throws Exception {
        assertEquals(7, jdbc.queryForObject("select count(*) from enterprise_schema_history", Integer.class));
        jdbc.execute("""
            truncate enterprise_management_scope,enterprise_delivery,
              enterprise_command,enterprise_command_claim,enterprise_audit,enterprise_import_batch,
              sys_user_role,sys_user_post,sys_user,sys_post,sys_dept,sys_oper_log,sys_login_info restart identity cascade
            """);
        jdbc.update("update enterprise_instance set state='NOT_INITIALIZED',first_admin_id=null,root_dept_id=null,organization_version=1,version=1,initialized_at=null where id=1");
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
        var result = data("POST", path, admin, command);
        assertEquals(Map.of("added", 1, "updated", 0, "moved", 0, "errors", 2), result.get("counts"));
        assertEquals(List.of("SAVED", "FAILED", "FAILED"), list(result.get("rows")).stream().map(row -> row.get("state")).toList());
        assertEquals(result, data("POST", path, admin, command));
        assertEquals(result, data("POST", path, admin, mutation(Map.of("expectedVersion", batch.get("version")))));
        assertEquals(1, jdbc.queryForObject("select count(*) from sys_user where user_name='row.first'", Integer.class));
        assertEquals("00123", jdbc.queryForObject("select job_number from sys_user where user_name='row.first'", String.class));
        assertEquals(1, jdbc.queryForObject("select count(*) from enterprise_delivery", Integer.class));
        assertEquals(3, jdbc.queryForObject("select count(*) from enterprise_import_row", Integer.class));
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

    private Response request(String method, String path, String token, Object body) throws Exception {
        var request = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + path)).timeout(Duration.ofSeconds(60));
        if (token != null) request.header("Authorization", "Bearer " + token);
        request.header("Content-Type", "application/json").header("clientid", "enterprise-web");
        request.method(method, body == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString(json.writeValueAsString(body)));
        return decode(http.send(request.build(), HttpResponse.BodyHandlers.ofString()));
    }

    private Response decode(HttpResponse<String> response) {
        var body = map(json.readValue(response.body(), Map.class));
        if (response.statusCode() != 200) assertEquals(response.headers().firstValue("x-correlation-id").orElseThrow(), body.get("correlationId"));
        return new Response(response.statusCode(), body);
    }

    @SuppressWarnings("unchecked") private static Map<String, Object> map(Object value) { return (Map<String, Object>) value; }
    @SuppressWarnings("unchecked") private static List<Map<String, Object>> list(Object value) { return (List<Map<String, Object>>) value; }
    private record Response(int status, Map<String, Object> body) { }
}
