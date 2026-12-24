package org.dromara.web.enterprise;

import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.utility.MountableFile;
import tools.jackson.databind.json.JsonMapper;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.file.Path;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.*;

/** Guards the original template mode with its real schema, permissions and push channel. */
@Tag("integration")
@Testcontainers
@ActiveProfiles("management")
@SpringBootTest(classes = org.dromara.DromaraApplication.class, webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class TemplateContractIT {
    private static final String CLIENT = "e5cd7e4891bf95d1d19206ce24a7b32e";
    private static final String SERVICE_PASSWORD = UUID.randomUUID().toString();
    @Container
    static final GenericContainer<?> postgres = new GenericContainer<>("postgres:17-alpine")
        .withEnv("POSTGRES_DB", "template_test").withEnv("POSTGRES_USER", "template_test")
        .withEnv("POSTGRES_PASSWORD", SERVICE_PASSWORD).withExposedPorts(5432)
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../script/sql/postgres/postgres_ry_vue.sql")), "/docker-entrypoint-initdb.d/010.sql")
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/020-management.sql")), "/docker-entrypoint-initdb.d/020.sql")
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise/migrations/V075__remove_unused_template_menus.sql")), "/docker-entrypoint-initdb.d/030.sql")
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n", 2));
    @Container
    static final GenericContainer<?> redis = new GenericContainer<>("redis:7.4-alpine").withExposedPorts(6379)
        .withCommand("redis-server", "--requirepass", SERVICE_PASSWORD, "--appendonly", "no", "--save", "")
        .waitingFor(Wait.forLogMessage(".*Ready to accept connections.*\\n", 1));

    @DynamicPropertySource
    static void services(DynamicPropertyRegistry properties) {
        properties.add("spring.datasource.dynamic.datasource.master.url", () -> "jdbc:postgresql://" + postgres.getHost() + ":" + postgres.getMappedPort(5432) + "/template_test");
        properties.add("spring.datasource.dynamic.datasource.master.username", () -> "template_test");
        properties.add("spring.datasource.dynamic.datasource.master.password", () -> SERVICE_PASSWORD);
        properties.add("spring.data.redis.host", redis::getHost);
        properties.add("spring.data.redis.port", () -> redis.getMappedPort(6379));
        properties.add("spring.data.redis.password", () -> SERVICE_PASSWORD);
        properties.add("MANAGEMENT_JWT_SECRET", () -> SERVICE_PASSWORD + SERVICE_PASSWORD);
        properties.add("captcha.enable", () -> false);
        properties.add("logging.file.path", () -> "target/template-integration-logs");
    }

    @Value("${local.server.port}") int port;
    private final JsonMapper json = JsonMapper.builder().build();
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build();

    @Test
    void originalCrudDataScopeSseAndLogoutRemainFunctional() throws Exception {
        String admin = login("admin", "admin123");
        assertEquals("admin", map(data("GET", "/system/user/getInfo", admin, null).get("user")).get("userName"));
        String suffix = UUID.randomUUID().toString().substring(0, 8);
        var departments = new ArrayList<String>();
        for (String label : List.of("a", "b")) {
            var body = new LinkedHashMap<String, Object>(Map.of("parentId", "1761000000000000100", "deptName", "it_" + suffix + label, "orderNum", 1, "status", "0"));
            data("POST", "/system/dept", admin, body);
            var department = rows(data("GET", "/system/dept/list", admin, null)).stream().filter(value -> body.get("deptName").equals(value.get("deptName"))).findFirst().orElseThrow();
            String id = String.valueOf(department.get("deptId")); departments.add(id);
            body.put("deptId", id); body.put("deptName", "it_" + suffix + label + "_edit");
            data("PUT", "/system/dept", admin, body);
            assertEquals(body.get("deptName"), data("GET", "/system/dept/" + id, admin, null).get("deptName"));
            assertRejected("POST", "/system/dept", admin, body);
        }
        var menu = new LinkedHashMap<String, Object>(Map.of("parentId", 0, "menuName", "it_" + suffix, "orderNum", 1,
            "menuType", "F", "path", "", "isFrame", "N", "isCache", "N", "visible", "1", "status", "0", "perms", "it:test:query"));
        data("POST", "/system/menu", admin, menu);
        var menus = rows(data("GET", "/system/menu/list", admin, null));
        var removed = Set.of("系统工具", "测试菜单", "PLUS官网", "AI会话", "任务调度中心", "AI控制台");
        assertTrue(menus.stream().noneMatch(value -> removed.contains(value.get("menuName"))));
        var createdMenu = menus.stream().filter(value -> menu.get("menuName").equals(value.get("menuName"))).findFirst().orElseThrow();
        menu.put("menuId", createdMenu.get("menuId")); menu.put("menuName", "it_" + suffix + "_edit");
        data("PUT", "/system/menu", admin, menu);
        assertEquals(menu.get("menuName"), data("GET", "/system/menu/" + createdMenu.get("menuId"), admin, null).get("menuName"));
        assertNull(data("GET", "/system/menu/999999999999999", admin, null));
        var permissions = Set.of("system:user:list", "system:user:query", "system:dept:list", "system:dept:query");
        var role = new LinkedHashMap<String, Object>(Map.of("roleName", "it_" + suffix, "roleKey", "it_" + suffix, "roleSort", 1,
            "dataScope", "2", "menuCheckStrictly", true, "deptCheckStrictly", true, "status", "0",
            "menuIds", menus.stream().filter(value -> value.get("perms") != null && permissions.contains(value.get("perms"))).map(value -> value.get("menuId")).toList(), "deptIds", departments.subList(0, 1)));
        data("POST", "/system/role", admin, role);
        var createdRole = rows(data("GET", "/system/role/list?pageSize=100", admin, null)).stream().filter(value -> role.get("roleKey").equals(value.get("roleKey"))).findFirst().orElseThrow();
        String roleId = String.valueOf(createdRole.get("roleId")); role.put("roleId", roleId); role.put("roleName", "it_" + suffix + "_edit");
        data("PUT", "/system/role", admin, role); data("PUT", "/system/role/permission", admin, role);
        assertEquals(role.get("roleName"), data("GET", "/system/role/" + roleId, admin, null).get("roleName"));
        assertRejected("POST", "/system/role", admin, role);
        String password = "Template_" + suffix + "_Pwd!";
        var users = new ArrayList<String>();
        Map<String, Object> user = null;
        for (int i = 0; i < 2; i++) {
            user = new LinkedHashMap<>(Map.of("userName", "it" + suffix + i, "nickName", "模板测试用户" + i, "deptId", departments.get(i),
                "password", password, "status", "0", "roleIds", List.of(roleId), "postIds", List.of(), "email", "", "phoneNumber", ""));
            data("POST", "/system/user", admin, user);
            String account = (String) user.get("userName");
            var created = rows(data("GET", "/system/user/list?pageSize=100", admin, null)).stream().filter(value -> account.equals(value.get("userName"))).findFirst().orElseThrow();
            String id = String.valueOf(created.get("userId")); users.add(id);
            user.put("userId", id); user.put("nickName", "已编辑" + i); user.remove("password");
            data("PUT", "/system/user", admin, user);
            assertEquals(user.get("nickName"), map(data("GET", "/system/user/" + id, admin, null).get("user")).get("nickName"));
        }
        assertRejected("POST", "/system/user", admin, user);
        String scoped = login("it" + suffix + "0", password);
        var visible = rows(data("GET", "/system/user/list?pageSize=100", scoped, null));
        assertFalse(visible.isEmpty());
        assertTrue(visible.stream().allMatch(value -> departments.getFirst().equals(String.valueOf(value.get("deptId")))));
        assertRejected("GET", "/system/user/" + users.get(1), scoped, null);
        assertRejected("PUT", "/system/user", scoped, user);
        assertRejected("GET", "/system/user/list", null, null);
        var stream = http.send(builder("GET", "/resource/message", admin, null).build(), HttpResponse.BodyHandlers.ofInputStream());
        try (var reader = new BufferedReader(new InputStreamReader(stream.body()))) {
            assertEquals(200, stream.statusCode());
            assertTrue(stream.headers().firstValue("content-type").orElseThrow().startsWith("text/event-stream"));
            String title = "SSE_it_" + suffix;
            data("POST", "/system/notice", admin, Map.of("noticeTitle", title, "noticeType", "1", "noticeContent", "真实消息通道", "status", "0"));
            var received = CompletableFuture.supplyAsync(() -> {
                try { for (String line; (line = reader.readLine()) != null;) if (line.startsWith("data:") && line.contains(title)) return true; }
                catch (Exception ignored) { return false; } return false;
            });
            assertTrue(received.get(15, TimeUnit.SECONDS), "Real notice event reaches the SSE stream");
            data("GET", "/resource/message/close", admin, null);
            var notice = rows(data("GET", "/system/notice/list?pageSize=100", admin, null)).stream().filter(value -> title.equals(value.get("noticeTitle"))).findFirst().orElseThrow();
            data("DELETE", "/system/notice/" + notice.get("noticeId"), admin, null);
        }
        for (String status : List.of("1", "0")) {
            data("PUT", "/system/user/changeStatus", admin, Map.of("userId", users.get(1), "status", status));
            assertEquals(status, map(data("GET", "/system/user/" + users.get(1), admin, null).get("user")).get("status"));
        }
        data("POST", "/auth/logout", scoped, Map.of());
        for (String id : users) data("DELETE", "/system/user/" + id, admin, null);
        data("DELETE", "/system/role/" + roleId, admin, null);
        data("DELETE", "/system/menu/" + createdMenu.get("menuId"), admin, null);
        for (String id : departments) data("DELETE", "/system/dept/" + id, admin, null);
        data("POST", "/auth/logout", admin, Map.of());
        assertRejected("GET", "/system/user/getInfo", admin, null);
    }

    private String login(String account, String password) throws Exception {
        return (String) data("POST", "/auth/login", null, Map.of("username", account, "password", password, "code", "", "clientId", CLIENT, "grantType", "password")).get("access_token");
    }
    private Map<String, Object> response(String method, String path, String token, Object body) throws Exception {
        return map(json.readValue(http.send(builder(method, path, token, body).build(), HttpResponse.BodyHandlers.ofString()).body(), Map.class));
    }
    private HttpRequest.Builder builder(String method, String path, String token, Object body) {
        var request = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + path)).timeout(Duration.ofSeconds(30))
            .header("Content-Type", "application/json").header("clientid", CLIENT);
        if (token != null) request.header("Authorization", "Bearer " + token);
        return request.method(method, body == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString(json.writeValueAsString(body)));
    }
    private Map<String, Object> data(String method, String path, String token, Object body) throws Exception {
        var result = response(method, path, token, body);
        assertEquals(200, result.get("code"), method + " " + path);
        Object value = result.get("data");
        return value instanceof List<?> ? Map.of("rows", value) : map(value);
    }
    private void assertRejected(String method, String path, String token, Object body) throws Exception {
        assertNotEquals(200, response(method, path, token, body).get("code"), method + " " + path);
    }
    @SuppressWarnings("unchecked") private static Map<String, Object> map(Object value) { return (Map<String, Object>) value; }
    @SuppressWarnings("unchecked") private static List<Map<String, Object>> rows(Object value) {
        return value instanceof List<?> ? (List<Map<String, Object>>) value : (List<Map<String, Object>>) map(value).get("rows");
    }
}
