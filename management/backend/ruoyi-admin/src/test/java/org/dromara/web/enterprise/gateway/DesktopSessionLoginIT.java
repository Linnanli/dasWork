package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.AiContentHash;
import org.dromara.web.enterprise.integration.AiJson;
import org.dromara.web.enterprise.deployment.DeploymentTestTls;
import org.dromara.web.enterprise.execution.NativeThreadBootstrapController;
import org.dromara.web.enterprise.execution.NativeThreadBootstrapService;
import org.dromara.web.enterprise.execution.ExecutionInstanceService;
import org.dromara.common.redis.utils.RedisUtils;
import org.junit.jupiter.api.*;
import org.redisson.Redisson;
import org.redisson.api.RedissonClient;
import org.redisson.config.Config;
import org.springframework.beans.factory.annotation.*;
import org.springframework.boot.test.context.*;
import org.springframework.context.annotation.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.*;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.junit.jupiter.*;
import org.testcontainers.utility.MountableFile;
import tools.jackson.databind.json.JsonMapper;

import java.net.URI;
import java.net.http.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.time.*;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

/** Actual Java HTTP login, Sa-Token, PG association and encrypted Redis. Only native API and D01 are fixtures. */
@Tag("integration") @Testcontainers @ActiveProfiles({"management", "enterprise"})
@SpringBootTest(classes=org.dromara.DromaraApplication.class,webEnvironment=SpringBootTest.WebEnvironment.RANDOM_PORT)
@Import(DesktopSessionLoginIT.NativeFixture.class)
class DesktopSessionLoginIT {
    private static final String PASSWORD = "测试 密码 8Q!mZn7#rT4-Star";
    private static final String SERVICE_PASSWORD = UUID.randomUUID().toString();
    private static final Path DATABASE = Path.of("../../database/enterprise").toAbsolutePath().normalize();
    @Container static final GenericContainer<?> postgres = local(new GenericContainer<>("postgres:17-alpine"), 5432)
        .withEnv("POSTGRES_DB", "session_login").withEnv("POSTGRES_USER", "session_login").withEnv("POSTGRES_PASSWORD", SERVICE_PASSWORD)
        .withCopyToContainer(MountableFile.forHostPath(DATABASE), "/opt/enterprise-database")
        .withCopyToContainer(MountableFile.forHostPath(DATABASE.resolve("bootstrap.sh")), "/docker-entrypoint-initdb.d/000-bootstrap.sh")
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n", 2));
    @Container static final GenericContainer<?> redis = local(new GenericContainer<>("redis:7.4-alpine"), 6379)
        .withCommand("redis-server", "--requirepass", SERVICE_PASSWORD);
    @Container static final GenericContainer<?> delivery = local(new GenericContainer<>("redis:7.4-alpine"), 6379)
        .withCommand("redis-server", "--requirepass", SERVICE_PASSWORD);
    private static GenericContainer<?> local(GenericContainer<?> container, int port) {
        return container.withExposedPorts(port).withLabel("daswork.validation", "mig01-session-login-20261031")
            .withLabel("com.daswork.test-run", System.getProperty("daswork.test.run-id", "session-login-it"))
            .withCreateContainerCmdModifier(command -> command.getHostConfig().withPortBindings(new com.github.dockerjava.api.model.PortBinding(
                com.github.dockerjava.api.model.Ports.Binding.bindIpAndPort("127.0.0.1", 0), new com.github.dockerjava.api.model.ExposedPort(port))));
    }
    @DynamicPropertySource static void properties(DynamicPropertyRegistry p) {
        p.add("spring.datasource.dynamic.datasource.master.url", () -> "jdbc:postgresql://" + postgres.getHost() + ":" + postgres.getMappedPort(5432) + "/session_login");
        p.add("spring.datasource.dynamic.datasource.master.username", () -> "session_login");
        p.add("spring.datasource.dynamic.datasource.master.password", () -> SERVICE_PASSWORD);
        p.add("spring.data.redis.host", redis::getHost); p.add("spring.data.redis.port", () -> redis.getMappedPort(6379));
        p.add("spring.data.redis.password", () -> SERVICE_PASSWORD);
        p.add("MANAGEMENT_JWT_SECRET", () -> SERVICE_PASSWORD + SERVICE_PASSWORD);
        p.add("ENTERPRISE_COMMAND_KEY_ID", () -> "it-session-login");
        p.add("ENTERPRISE_COMMAND_KEYS", () -> "it-session-login:" + Base64.getEncoder().encodeToString(new byte[32]));
        p.add("ENTERPRISE_DELIVERY_KEY", () -> Base64.getEncoder().encodeToString(new byte[32]));
        p.add("ENTERPRISE_DELIVERY_REDIS_PASSWORD", () -> SERVICE_PASSWORD);
        p.add("enterprise.delivery.redis.host", delivery::getHost); p.add("enterprise.delivery.redis.port", () -> delivery.getMappedPort(6379));
        p.add("enterprise.import.validated", () -> true);
        p.add("enterprise.ai.settlement-currency", () -> "USD");
        p.add("enterprise.native-secret-content.current-key-id", () -> "it-session-content");
        p.add("enterprise.native-secret-content.keys", () -> "it-session-content:" + Base64.getEncoder().encodeToString(new byte[32]));
        p.add("logging.file.path", () -> "target/integration-logs");
    }
    @TestConfiguration(proxyBeanMethods=false) static class NativeFixture {
        @Bean(destroyMethod="close") FixtureRuntime fixtureRuntime() { return new FixtureRuntime(); }
        @Bean NativeThreadBootstrapController sessionBootstrap(EnterpriseStore store,EnterpriseSessions sessions){
            var ownership=new GatewayCredentialOwnership(store,"session-bootstrap","https://admin.fixture.invalid","a".repeat(64));
            return new NativeThreadBootstrapController(new NativeThreadBootstrapService(store,sessions,new ExecutionInstanceService(store,sessions),ownership,
                "https://inference.fixture.invalid/v1",NativeThreadBootstrapService.SESSION_ADMISSION));
        }
        @Bean NativeSessionKeyService sessionKeys(FixtureRuntime fixture, EnterpriseStore store, EnterpriseSessions sessions, AiJson json) {
            return new NativeSessionKeyService(new NativeSessionKeyRepository(store, sessions, json), fixture.api,
                new GatewayCredentialDeliveryStore(fixture.cache, new byte[32]), (origin, duration) -> {
                    assertTrue(TransactionSynchronizationManager.isActualTransactionActive());
                    return new NativeSessionKeyContract.Specification(origin.reference(), duration,
                        new NativeV1Contracts.KeyBinding("dw-org-1", "dw-user-" + origin.userId(), "dw-team-100", List.of("dw-tag-100"), 1, 1),
                        List.of("dw-model-1-r1-p1", "dw-model-2-r1-p1"));
                }, mock(NativeSessionAccessService.class), Clock.systemUTC());
        }
    }
    static final class FixtureRuntime implements AutoCloseable {
        final NativeV1AdminAdapter api = mock(NativeV1AdminAdapter.class);
        final RedissonClient cache;
        final AtomicInteger sends = new AtomicInteger();
        final Map<String, LiteLlmAdminAdapter.NativeKey> keys = new ConcurrentHashMap<>();
        volatile boolean loseCreateResponse;
        FixtureRuntime() {
            var config = new Config(); config.useSingleServer().setAddress("redis://" + delivery.getHost() + ":" + delivery.getMappedPort(6379))
                .setPassword(SERVICE_PASSWORD).setConnectionMinimumIdleSize(1).setConnectionPoolSize(4).setRetryAttempts(0).setTimeout(2000);
            cache = Redisson.create(config);
            doAnswer(call -> {
                assertFalse(TransactionSynchronizationManager.isActualTransactionActive()); sends.incrementAndGet();
                var spec = call.getArgument(0, NativeSessionKeyContract.Specification.class);
                String material = "sk-" + spec.sessionRef().replace("-", "");
                var metadata = new LiteLlmAdminAdapter.NativeKey(AiContentHash.sha256(material.getBytes(StandardCharsets.US_ASCII)), spec.alias(), Instant.now().plusSeconds(spec.durationSeconds()));
                keys.put(spec.alias(), metadata);
                if (loseCreateResponse) throw new EnterpriseException("NATIVE_CREATE_RESULT_UNKNOWN", 503, "fixture-create-reply-lost");
                char[] secret = material.toCharArray();
                try { call.getArgument(1, LiteLlmAdminAdapter.KeyConsumer.class).accept(metadata, secret); }
                finally { Arrays.fill(secret, '\0'); }
                return null;
            }).when(api).generateSession(any(), any());
            when(api.lookupSession(any())).thenAnswer(call -> Optional.ofNullable(keys.get(call.getArgument(0, NativeSessionKeyContract.Specification.class).alias())));
        }
        @Override public void close() { cache.shutdown(0, 2, java.util.concurrent.TimeUnit.SECONDS); }
    }
    @Autowired JdbcTemplate jdbc;
    @Autowired EnterpriseStore store;
    @Autowired EnterpriseSessions sessions;
    @Autowired AiJson strictJson;
    @Autowired FixtureRuntime fixture;
    @Value("${local.server.port}") int port;
    private final JsonMapper json = JsonMapper.builder().build();
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build();
    @BeforeEach void reset() throws Exception {
        jdbc.execute("truncate enterprise_ai_task,enterprise_ai_control_outbox,enterprise_ai_operation,enterprise_ai_model,enterprise_ai_provider,enterprise_command,enterprise_command_claim,enterprise_audit,enterprise_import_batch,enterprise_delivery,sys_user_role,sys_user_post,sys_user,sys_post,sys_dept,sys_oper_log,sys_login_info restart identity cascade");
        jdbc.update("update enterprise_instance set state='NOT_INITIALIZED',first_admin_id=null,root_dept_id=null,organization_version=1,version=1,initialized_at=null where id=1");
        jdbc.update("update enterprise_ai_control_state set version=1,policy_epoch=1,catalog_version=1,organization_version=1 where instance_id=1");
        for (var container : List.of(redis, delivery)) assertEquals(0, container.execInContainer("redis-cli", "-a", SERVICE_PASSWORD, "FLUSHDB").getExitCode());
        fixture.keys.clear(); fixture.sends.set(0); fixture.loseCreateResponse = false;
        data("POST", "/enterprise/setup", null, Map.of("enterpriseName", "会话交付集成企业", "login", "it.admin", "name", "管理员", "password", PASSWORD, "confirmPassword", PASSWORD, "commandId", UUID.randomUUID().toString()));
    }
    @Test void realLoginImmediatelyCreatesAndRepeatDeliveryPreservesTheOriginalKeyAndDeadlines() throws Exception {
        var login = data("POST", "/desktop/auth/login", null, Map.of("login", "it.admin", "password", PASSWORD));
        var credential = map(login.get("modelCredential")); assertEquals("READY", credential.get("state")); assertTrue(credential.containsKey("key"));
        assertEquals(1, fixture.sends.get()); assertNotEquals(login.get("expiresAt"), credential.get("expiresAt"));
        assertEquals(86400, jdbc.queryForObject("select (specification->>'durationSeconds')::integer from enterprise_ai_session_key where session_ref=?::uuid", Integer.class, login.get("sessionRef")));
        assertEquals(1, jdbc.queryForObject("select count(*) from enterprise_ai_session_key", Integer.class));
        assertFalse(jdbc.queryForObject("select row_to_json(k)::text from enterprise_ai_session_key k", String.class).contains(credential.get("key").toString()));
        String path = "/desktop/ai/session-key"; String token = login.get("token").toString();
        var status = data("GET", path, token, null); assertEquals("READY", status.get("state")); assertFalse(status.containsKey("key"));
        var again = data("POST", path + ":deliver", token, Map.of()); assertEquals(credential.get("key"), again.get("key")); assertEquals(credential.get("expiresAt"), again.get("expiresAt"));
        assertEquals(login.get("expiresAt"), data("GET", "/desktop/auth/me", token, null).get("expiresAt")); assertEquals(1, fixture.sends.get());
        data("POST", "/desktop/auth/logout", token, Map.of());
        assertEquals(401, request("POST", path + ":deliver", token, Map.of()).statusCode());
        assertEquals(1, jdbc.queryForObject("select count(*) from enterprise_ai_session_key", Integer.class));
    }
    @Test void sessionBootstrapUsesTheRealLoginWithoutCreatingLegacyProofsOrRequestState() throws Exception {
        var identities=new GatewayServiceIdentity(store);
        store.tx(()->{identities.register(new GatewayServiceIdentity.Registration("session-bootstrap","session-bootstrap-gateway","a".repeat(64)));return null;});
        var login=data("POST","/desktop/auth/login",null,Map.of("login","it.admin","password",PASSWORD));
        String token=login.get("token").toString(),creation=UUID.randomUUID().toString(),clientTask=UUID.randomUUID().toString();
        String path="/desktop/ai/native-bootstrap-config?schemaVersion=3&creationOperationId="+creation+"&clientTaskId="+clientTask;
        var config=data("GET",path,token,null);
        assertEquals(3,((Number)config.get("schemaVersion")).intValue());assertEquals(NativeThreadBootstrapService.SESSION_PROFILE,config.get("profile"));
        assertEquals(NativeThreadBootstrapService.SESSION_ADMISSION,config.get("requestAdmissionProfile"));assertEquals("LITELLM_SESSION_V1",config.get("credentialContract"));
        assertEquals(login.get("enterpriseId"),config.get("enterpriseId"));assertEquals(map(login.get("user")).get("id"),config.get("subjectId"));
        assertEquals(login.get("sessionRef"),config.get("sessionRef"));assertEquals(login.get("expiresAt"),config.get("sessionExpiresAt"));
        assertEquals(creation,config.get("creationOperationId"));assertEquals(clientTask,config.get("clientTaskId"));
        assertEquals("https://inference.fixture.invalid/v1",config.get("inferenceBaseUrl"));assertEquals(false,config.get("executionAuthorized"));
        long lifetime=Duration.between(Instant.parse(config.get("issuedAt").toString()),Instant.parse(config.get("expiresAt").toString())).toMillis();
        assertTrue(lifetime>0&&lifetime<=60_000);
        for(String field:List.of("executionInstanceId","proofKeyFingerprint","key","models","taskId","generationId","maySend"))assertFalse(config.containsKey(field));
        assertEquals(400,request("GET",path+"&executionInstanceId="+UUID.randomUUID(),token,null).statusCode());
        String legacy="/desktop/ai/native-bootstrap-config?schemaVersion=2&creationOperationId="+creation+"&clientTaskId="+clientTask+"&executionInstanceId="+UUID.randomUUID();
        assertEquals(503,request("GET",legacy,token,null).statusCode());
        String web=data("POST","/enterprise/auth/login",null,Map.of("login","it.admin","password",PASSWORD)).get("token").toString();
        assertEquals(403,request("GET",path,web,null).statusCode());
        data("POST","/desktop/auth/logout",token,Map.of());assertEquals(401,request("GET",path,token,null).statusCode());
        for(String table:List.of("enterprise_ai_execution_instance","enterprise_ai_native_request_registration","enterprise_ai_native_request_hold","enterprise_ai_task"))
            assertEquals(0,jdbc.queryForObject("select count(*) from "+table,Integer.class));
        assertEquals(1,fixture.sends.get());
    }
    @Test void realInitialAndOwnPasswordChangesDeliverOnlyForTheNewNormalSession() throws Exception {
        String admin = data("POST", "/enterprise/auth/login", null, Map.of("login", "it.admin", "password", PASSWORD)).get("token").toString();
        var department = data("POST", "/enterprise/departments", admin, Map.of("code", "KEYS", "name", "KEYS", "commandId", UUID.randomUUID().toString(), "reason", "夹具部门"));
        var person = data("POST", "/enterprise/people", admin, Map.of("login", "key.member", "name", "员工", "departmentId", department.get("id"), "commandId", UUID.randomUUID().toString(), "reason", "夹具员工"));
        var items = (List<?>) data("POST", "/enterprise/deliveries/" + person.get("deliveryId") + "/claim", admin, Map.of()).get("items");
        String initial = map(items.getFirst()).get("credential").toString();
        var limited = data("POST", "/desktop/auth/login", null, Map.of("login", "key.member", "password", initial));
        assertEquals("PASSWORD_CHANGE", limited.get("purpose")); assertFalse(limited.containsKey("modelCredential")); assertEquals(0, fixture.sends.get());
        for (String path : LegacyExecutionEntryGateTest.DESKTOP_WRITES)
            assertEquals(403, request("POST", path, limited.get("token").toString(), Map.of()).statusCode());
        var normal = data("POST", "/desktop/auth/change-password", limited.get("token").toString(), Map.of("password", PASSWORD, "confirmPassword", PASSWORD, "commandId", UUID.randomUUID().toString()));
        assertEquals("READY", map(normal.get("modelCredential")).get("state")); assertEquals(1, fixture.sends.get());
        assertEquals(401, request("GET", "/desktop/auth/me", limited.get("token").toString(), null).statusCode());
        var own = data("POST", "/desktop/auth/own-password", normal.get("token").toString(), Map.of("oldPassword", PASSWORD, "password", PASSWORD + "New", "commandId", UUID.randomUUID().toString(), "expectedVersion", map(normal.get("user")).get("version").toString()));
        assertEquals("READY", map(own.get("modelCredential")).get("state")); assertEquals(2, fixture.sends.get());
        assertNotEquals(normal.get("sessionRef"), own.get("sessionRef")); assertNotEquals(map(normal.get("modelCredential")).get("key"), map(own.get("modelCredential")).get("key"));
        assertEquals(401, request("GET", "/desktop/auth/me", normal.get("token").toString(), null).statusCode());
        assertEquals(2, jdbc.queryForObject("select count(*) from enterprise_ai_session_key", Integer.class));
    }
    @Test void oldExecutionWritesAreGoneWhileCurrentDeliveryAndOriginalQueriesRemainAvailable() throws Exception {
        var login = data("POST", "/desktop/auth/login", null, Map.of("login", "it.admin", "password", PASSWORD));
        String token = login.get("token").toString();
        String web = data("POST", "/enterprise/auth/login", null, Map.of("login", "it.admin", "password", PASSWORD)).get("token").toString();
        for (String path : LegacyExecutionEntryGateTest.DESKTOP_WRITES) {
            var reply = request("POST", path, token, Map.of("key", "fixture-do-not-echo", "maySend", true));
            assertEquals(410, reply.statusCode(), path);
            assertEquals("LEGACY_EXECUTION_WRITE_RETIRED", map(json.readValue(reply.body(), Map.class)).get("errorCode"));
            assertFalse(reply.body().contains("fixture-do-not-echo")); assertFalse(reply.body().contains("maySend"));
            assertEquals("no-store", reply.headers().firstValue("Cache-Control").orElseThrow());
            assertTrue(reply.headers().firstValue("X-Correlation-Id").isPresent());
            assertEquals(403, request("POST", path, web, Map.of()).statusCode());
        }
        for (String resource : List.of("tasks", "operations", "credential-operations", "credential-cleanups",
            "credential-replacements", "replacement-key-operations")) {
            var reply = request("GET", "/desktop/ai/" + resource + "/" + LegacyExecutionEntryGateTest.ID, token, null);
            assertEquals(404, reply.statusCode(), resource);
            assertEquals("TASK_NOT_FOUND", map(json.readValue(reply.body(), Map.class)).get("errorCode"));
        }
        // Exact-target cleanup remains routed to the original strict controller; invalid input cannot revoke or create anything.
        for (String suffix : List.of("/credential-cleanup-challenges", "/credentials:revoke"))
            assertEquals(400, request("POST", LegacyExecutionEntryGateTest.TASK + suffix, token, Map.of()).statusCode());
        var credential = map(login.get("modelCredential"));
        assertEquals("READY", data("GET", "/desktop/ai/session-key", token, null).get("state"));
        var delivered = data("POST", "/desktop/ai/session-key:deliver", token, Map.of());
        assertEquals(credential.get("key"), delivered.get("key")); assertEquals(credential.get("expiresAt"), delivered.get("expiresAt"));
        assertEquals(login.get("expiresAt"), data("GET", "/desktop/auth/me", token, null).get("expiresAt"));
        assertEquals(1, fixture.sends.get()); assertNoLegacyExecutionState();
        data("POST", "/desktop/auth/logout", token, Map.of());
        for (String path : LegacyExecutionEntryGateTest.DESKTOP_WRITES) assertEquals(401, request("POST", path, token, Map.of()).statusCode());
        assertEquals(1, fixture.sends.get()); assertNoLegacyExecutionState();
    }
    @Test void deferredDiagnosticsCannotCreateDeliverOrAuthorizeNewWorkButOriginalResultIntakeRemains() throws Exception {
        var login = data("POST", "/desktop/auth/login", null, Map.of("login", "it.admin", "password", PASSWORD));
        String token = login.get("token").toString();
        String web = data("POST", "/enterprise/auth/login", null, Map.of("login", "it.admin", "password", PASSWORD)).get("token").toString();
        for (var entry : DiagnosticRetirementGateTest.DESKTOP_ENTRIES) {
            var reply = request(entry.getKey(), entry.getValue(), token, entry.getKey().equals("GET") ? null : Map.of());
            assertEquals(410, reply.statusCode(), entry.getValue());
            assertEquals("NATIVE_DIAGNOSTIC_EXECUTION_RETIRED", map(json.readValue(reply.body(), Map.class)).get("errorCode"));
            assertEquals(403, request(entry.getKey(), entry.getValue(), web, entry.getKey().equals("GET") ? null : Map.of()).statusCode());
        }
        assertEquals(410, request("POST", DiagnosticRetirementGateTest.WEB_COMMAND, web, Map.of()).statusCode());
        assertEquals(403, request("POST", DiagnosticRetirementGateTest.WEB_COMMAND, token, Map.of()).statusCode());
        // The original strict result controller remains reachable; an empty body is rejected, never treated as a result.
        assertEquals(400, request("POST", "/desktop/ai/native-diagnostic-results/" + DiagnosticRetirementGateTest.ID, token, Map.of()).statusCode());
        assertEquals("READY", data("GET", "/desktop/ai/session-key", token, null).get("state"));
        assertEquals(1, fixture.sends.get());
        assertEquals(0, jdbc.queryForObject("select count(*) from enterprise_ai_native_model_check_intent", Integer.class));
        assertEquals(0, jdbc.queryForObject("select count(*) from enterprise_ai_native_model_check_key_ack", Integer.class));
        data("POST", "/desktop/auth/logout", token, Map.of());
        for (var entry : DiagnosticRetirementGateTest.DESKTOP_ENTRIES)
            assertEquals(401, request(entry.getKey(), entry.getValue(), token, entry.getKey().equals("GET") ? null : Map.of()).statusCode());
        assertEquals(401, request("POST", DiagnosticRetirementGateTest.WEB_COMMAND, null, Map.of()).statusCode());
    }
    @Test void physicalGatewayRetirementCannotBeReachedWithWebHeadersAndDoesNotBreakSessionAdmission() throws Exception {
        try (var tls = new DeploymentTestTls()) {
            var identities = new GatewayServiceIdentity(store);
            String service = "retired-write-" + UUID.randomUUID();
            String pin = GatewayServiceIdentity.fingerprint(tls.certificate("worker"));
            store.tx(() -> { identities.register(new GatewayServiceIdentity.Registration(service, "retired-write-gateway", pin)); return null; });
            withSessionHook(tls, identities, (base, plain, legacy) -> {
                var login = data("POST", "/desktop/auth/login", null, Map.of("login", "it.admin", "password", PASSWORD));
                for (String path : java.util.stream.Stream.concat(LegacyExecutionEntryGateTest.GATEWAY_WRITES.stream(), DiagnosticRetirementGateTest.GATEWAY_WRITES.stream()).toList()) {
                    URI trusted = URI.create(legacy).resolve(path), untrusted = URI.create(plain).resolve(path);
                    var input = HttpRequest.newBuilder(trusted).timeout(Duration.ofSeconds(10)).header("Content-Type", "application/json")
                        .POST(HttpRequest.BodyPublishers.ofString("{\"key\":\"fixture-do-not-echo\"}")).build();
                    var reply = tls.client("worker").send(input, HttpResponse.BodyHandlers.ofString());
                    assertEquals(410, reply.statusCode(), path); assertTrue(reply.body().contains(path.contains("native-diagnostic") ? "NATIVE_DIAGNOSTIC_EXECUTION_RETIRED" : "LEGACY_EXECUTION_WRITE_RETIRED"));
                    assertFalse(reply.body().contains("fixture-do-not-echo")); assertEquals("no-store", reply.headers().firstValue("Cache-Control").orElseThrow());
                    String parameters = path.replace("native-request-holds", "native-request-holds;retired=1")
                        .replace("native-request-registrations", "native-request-registrations;retired=1")
                        .replace("native-diagnostic-holds", "native-diagnostic-holds;retired=1");
                    var parameterRequest = HttpRequest.newBuilder(URI.create(legacy).resolve(parameters)).timeout(Duration.ofSeconds(10))
                        .header("Content-Type", "application/json").POST(HttpRequest.BodyPublishers.ofString("{}")).build();
                    assertEquals(410, tls.client("worker").send(parameterRequest, HttpResponse.BodyHandlers.ofString()).statusCode());
                    assertEquals(401, tls.client("outsider").send(input, HttpResponse.BodyHandlers.ofString()).statusCode());
                    assertThrows(java.io.IOException.class, () -> tls.client(null).send(input, HttpResponse.BodyHandlers.ofString()));
                    var forged = HttpRequest.newBuilder(untrusted).header("Content-Type", "application/json")
                        .header("Authorization", "Bearer " + login.get("token")).header("X-SSL-Client-Verify", "SUCCESS")
                        .POST(HttpRequest.BodyPublishers.ofString("{}")).build();
                    assertEquals(403, http.send(forged, HttpResponse.BodyHandlers.ofString()).statusCode());
                }
                assertEquals(200, hook(tls.client(null), base, fingerprint(login)).statusCode());
                assertNoLegacyExecutionState(); assertEquals(1, fixture.sends.get());
                store.tx(() -> { identities.revoke(service); return null; });
                var afterRevocation = HttpRequest.newBuilder(URI.create(legacy).resolve(LegacyExecutionEntryGateTest.GATEWAY_WRITES.getFirst()))
                    .header("Content-Type", "application/json").POST(HttpRequest.BodyPublishers.ofString("{}")).build();
                assertEquals(401, tls.client("worker").send(afterRevocation, HttpResponse.BodyHandlers.ofString()).statusCode());
            });
        }
    }
    private void assertNoLegacyExecutionState() {
        for (String table : List.of("enterprise_ai_task", "enterprise_ai_task_create_challenge", "enterprise_ai_generation",
            "enterprise_ai_generation_challenge", "enterprise_ai_binding", "enterprise_ai_binding_lease", "enterprise_ai_native_credential",
            "enterprise_ai_credential_challenge", "enterprise_ai_generation_preparation", "enterprise_ai_native_credential_replacement",
            "enterprise_ai_native_request_registration", "enterprise_ai_native_request_admission", "enterprise_ai_native_request_hold"))
            assertEquals(0, jdbc.queryForObject("select count(*) from " + table, Integer.class), table);
    }
    @Test void lostNativeResponseKeepsSuccessfulAccountLoginWithoutInventingDeliveredMaterial() throws Exception {
        fixture.loseCreateResponse = true;
        var login = data("POST", "/desktop/auth/login", null, Map.of("login", "it.admin", "password", PASSWORD));
        assertEquals("NORMAL", login.get("purpose")); assertEquals("UNAVAILABLE", map(login.get("modelCredential")).get("state"));
        assertFalse(map(login.get("modelCredential")).containsKey("key"));
        assertEquals(login.get("sessionRef"), data("GET", "/desktop/auth/me", login.get("token").toString(), null).get("sessionRef"));
        var again = data("POST", "/desktop/ai/session-key:deliver", login.get("token").toString(), Map.of());
        assertEquals("UNAVAILABLE", again.get("state")); assertFalse(again.containsKey("key")); assertEquals(1, fixture.sends.get());
        assertNotNull(jdbc.queryForObject("select native_fingerprint from enterprise_ai_session_key", String.class));
    }
    @Test void physicalSessionHookDerivesOwnershipAndRejectsLogoutAccountChangeAndMissingLiveSession() throws Exception {
        try (var tls = new DeploymentTestTls()) {
            var identities = new GatewayServiceIdentity(store);
            String servicePin = GatewayServiceIdentity.fingerprint(tls.certificate("worker"));
            store.tx(() -> { identities.register(new GatewayServiceIdentity.Registration("session-hook", "session-hook-gateway", servicePin)); return null; });
            withSessionHook(tls, identities, (base, plain, legacy) -> {
                var login = data("POST", "/desktop/auth/login", null, Map.of("login", "it.admin", "password", PASSWORD));
                String fingerprint = fingerprint(login), ref = login.get("sessionRef").toString();
                String initialFingerprint = fingerprint;
                assertEquals(200, hook(tls.client(null), base, fingerprint).statusCode());
                assertEquals(403, hook(tls.client("worker"), legacy, initialFingerprint).statusCode());
                assertThrows(java.io.IOException.class, () -> hook(tls.client(null), legacy, initialFingerprint));
                var wrongMethod = HttpRequest.newBuilder(URI.create(base)).GET().build();
                assertEquals(403, tls.client(null).send(wrongMethod, HttpResponse.BodyHandlers.ofString()).statusCode());
                var wrongRoute = HttpRequest.newBuilder(URI.create(base).resolve("/actuator/health")).GET().build();
                assertEquals(403, tls.client(null).send(wrongRoute, HttpResponse.BodyHandlers.ofString()).statusCode());
                var pathAlias = HttpRequest.newBuilder(URI.create(base + ";test=1")).POST(HttpRequest.BodyPublishers.noBody()).build();
                assertEquals(403, tls.client(null).send(pathAlias, HttpResponse.BodyHandlers.ofString()).statusCode());
                var forged = HttpRequest.newBuilder(URI.create(plain)).header("Content-Type", "application/json")
                    .header("Authorization", "Bearer " + login.get("token")).header("X-SSL-Client-Verify", "SUCCESS")
                    .POST(HttpRequest.BodyPublishers.ofString(hookInput(fingerprint))).build();
                assertEquals(403, http.send(forged, HttpResponse.BodyHandlers.ofString()).statusCode());
                assertEquals(403, hook(tls.client(null), base, "f".repeat(64)).statusCode());
                data("POST", "/desktop/auth/logout", login.get("token").toString(), Map.of());
                assertEquals(401, hook(tls.client(null), base, fingerprint).statusCode());

                login = data("POST", "/desktop/auth/login", null, Map.of("login", "it.admin", "password", PASSWORD));
                fingerprint = fingerprint(login); ref = login.get("sessionRef").toString();
                RedisUtils.deleteObject("enterprise:desktop-origin:" + ref);
                assertEquals(401, hook(tls.client(null), base, fingerprint).statusCode());
                login = data("POST", "/desktop/auth/login", null, Map.of("login", "it.admin", "password", PASSWORD));
                fingerprint = fingerprint(login);
                jdbc.update("update sys_user set auth_version=auth_version+1 where user_id=(select actor_id from enterprise_ai_desktop_session where ref=?::uuid)", login.get("sessionRef"));
                assertEquals(401, hook(tls.client(null), base, fingerprint).statusCode());
                login = data("POST", "/desktop/auth/login", null, Map.of("login", "it.admin", "password", PASSWORD));
                fingerprint = fingerprint(login);
                jdbc.update("update sys_user set account_status='DISABLED' where user_id=(select actor_id from enterprise_ai_desktop_session where ref=?::uuid)", login.get("sessionRef"));
                assertTrue(hook(tls.client(null), base, fingerprint).statusCode() >= 400);
                assertEquals(0, jdbc.queryForObject("select count(*) from enterprise_ai_native_request_registration", Integer.class));
                assertEquals(0, jdbc.queryForObject("select count(*) from enterprise_ai_native_request_hold", Integer.class));
            });
        }
    }
    @Test void javaSessionCanExpireWhileItsOriginalNativeKeyIsStillValid() throws Exception {
        var login = data("POST", "/desktop/auth/login", null, Map.of("login", "it.admin", "password", PASSWORD));
        try (var tls = new DeploymentTestTls()) {
            var identities = new GatewayServiceIdentity(store);
            String servicePin = GatewayServiceIdentity.fingerprint(tls.certificate("worker"));
            store.tx(() -> { identities.register(new GatewayServiceIdentity.Registration("session-expiry", "session-expiry-gateway", servicePin)); return null; });
            withSessionHook(tls, identities, (base, plain, legacy) -> {
                long userId = jdbc.queryForObject("select actor_id from enterprise_ai_desktop_session where ref=?::uuid", Long.class, login.get("sessionRef"));
                var original = strictJson.read(jdbc.queryForObject("select specification::text from enterprise_ai_session_key where session_ref=?::uuid", String.class,
                    login.get("sessionRef")), NativeSessionKeyContract.Specification.class);
                var previous = org.springframework.web.context.request.RequestContextHolder.getRequestAttributes();
                Map<String, Object> shortLogin;
                try {
                    var issuanceRequest = new org.springframework.mock.web.MockHttpServletRequest();
                    issuanceRequest.addHeader("User-Agent", "Mozilla/5.0 Daswork-Session-Hook-Test");
                    org.springframework.web.context.request.RequestContextHolder.setRequestAttributes(new org.springframework.web.context.request.ServletRequestAttributes(
                        issuanceRequest, new org.springframework.mock.web.MockHttpServletResponse()));
                    cn.dev33.satoken.context.SaTokenContextForThreadLocalStaff.setModelBox(
                        new cn.dev33.satoken.servlet.model.SaRequestForServlet(issuanceRequest),
                        new cn.dev33.satoken.servlet.model.SaResponseForServlet(new org.springframework.mock.web.MockHttpServletResponse()),
                        new cn.dev33.satoken.servlet.model.SaStorageForServlet(issuanceRequest));
                    // Issue a real short trusted-duration session; no existing deadline is rewritten.
                    shortLogin = new EnterpriseSessions(store, 4).issueDesktop(store.user(userId), EnterpriseActor.NORMAL);
                } finally {
                    cn.dev33.satoken.context.SaTokenContextForThreadLocalStaff.clearModelBox();
                    org.springframework.web.context.request.RequestContextHolder.setRequestAttributes(previous);
                }
                Instant expiry = Instant.parse(shortLogin.get("expiresAt").toString());
                String ref = shortLogin.get("sessionRef").toString(), fingerprint = "e".repeat(64);
                var origin = new EnterpriseSessions.DesktopOrigin(ref, shortLogin.get("enterpriseId").toString(), userId,
                    jdbc.queryForObject("select auth_version from enterprise_ai_desktop_session where ref=?::uuid", Long.class, ref), EnterpriseActor.NORMAL, expiry);
                var repository = new NativeSessionKeyRepository(store, sessions, strictJson);
                repository.claim(origin, (current, duration) -> new NativeSessionKeyContract.Specification(ref, duration,
                    original.binding(), original.routes()));
                repository.observe(ref, new LiteLlmAdminAdapter.NativeKey(fingerprint, "dw-session-" + ref, Instant.now().plusSeconds(86400)));
                assertEquals(200, hook(tls.client(null), base, fingerprint).statusCode());
                while (Instant.now().isBefore(expiry.plusMillis(30))) Thread.sleep(20);
                assertEquals(401, hook(tls.client(null), base, fingerprint).statusCode());
                assertTrue(jdbc.queryForObject("select native_expires_at>clock_timestamp() from enterprise_ai_session_key where session_ref=?::uuid", Boolean.class, ref));
            });
        }
    }
    private String fingerprint(Map<String, Object> login) {
        return AiContentHash.sha256(map(login.get("modelCredential")).get("key").toString().getBytes(StandardCharsets.US_ASCII));
    }
    private String hookInput(String fingerprint) {
        return json.writeValueAsString(new NativeSessionAdmissionController.Input(NativeSessionAdmissionService.CONTRACT, fingerprint, UUID.randomUUID().toString()));
    }
    private HttpResponse<String> hook(HttpClient client, String base, String fingerprint) throws Exception {
        return client.send(HttpRequest.newBuilder(URI.create(base)).timeout(Duration.ofSeconds(10)).header("Content-Type", "application/json")
            .POST(HttpRequest.BodyPublishers.ofString(hookInput(fingerprint))).build(), HttpResponse.BodyHandlers.ofString());
    }
    @FunctionalInterface private interface SessionHookAction { void run(String base, String plain, String legacy) throws Exception; }
    private void withSessionHook(DeploymentTestTls tls, GatewayServiceIdentity identities, SessionHookAction action) throws Exception {
        var transport = new GatewayTlsTransport("127.0.0.1", 0, tls.server.toString(), tls.password, tls.trust.toString(), tls.password);
        var loopback = java.net.NetworkInterface.getByInetAddress(java.net.InetAddress.getByName("127.0.0.1"));
        var hookTransport = new SessionHookTlsTransport(loopback.getName(), 0, tls.server.toString(), tls.password);
        var application = new org.springframework.web.context.support.AnnotationConfigWebApplicationContext();
        application.getEnvironment().getPropertySources().addFirst(new org.springframework.core.env.MapPropertySource("session-hook", Map.of("enterprise.enabled", "true", "enterprise.ai.gateway.enabled", "true")));
        application.addBeanFactoryPostProcessor(beans -> {
            beans.registerSingleton("sessionAdmission", new NativeSessionAdmissionService(store, sessions));
            beans.registerSingleton("strictJson", strictJson);
        });
        application.register(SessionHookHttpConfiguration.class);
        var factory = new org.springframework.boot.jetty.servlet.JettyServletWebServerFactory(); factory.setPort(0); factory.setAddress(java.net.InetAddress.getLoopbackAddress());
        factory.addServerCustomizers(transport::install, hookTransport::install);
        var server = factory.getWebServer(context -> {
            application.setServletContext(context);
            var servlet = context.addServlet("session-hook", new org.springframework.web.servlet.DispatcherServlet(application)); servlet.setLoadOnStartup(1); servlet.addMapping("/");
            var filter = context.addFilter("session-tls", new GatewayServiceFilter(transport, identities, hookTransport)); filter.setAsyncSupported(true);
            filter.addMappingForUrlPatterns(EnumSet.of(jakarta.servlet.DispatcherType.REQUEST), false, "/*");
            var gate = context.addFilter("enterprise-gate", new EnterpriseGateFilter(mock(EnterpriseAuthService.class), sessions)); gate.setAsyncSupported(true);
            gate.addMappingForUrlPatterns(EnumSet.of(jakarta.servlet.DispatcherType.REQUEST), true, "/*");
        });
        try {
            server.start();
            action.run("https://localhost:" + hookTransport.localPort() + NativeSessionAdmissionController.PATH,
                "http://127.0.0.1:" + server.getPort() + NativeSessionAdmissionController.PATH,
                "https://localhost:" + transport.localPort() + NativeSessionAdmissionController.PATH);
        } finally { server.stop(); application.close(); }
    }
    @TestConfiguration(proxyBeanMethods=false) @org.springframework.web.servlet.config.annotation.EnableWebMvc
    @Import({NativeSessionAdmissionController.class, EnterpriseGateConfig.Errors.class})
    static class SessionHookHttpConfiguration { }
    private HttpResponse<String> request(String method, String path, String token, Object body) throws Exception {
        var request = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + path)).timeout(Duration.ofSeconds(60)).header("Content-Type", "application/json");
        if (token != null) request.header("Authorization", "Bearer " + token);
        if (path.startsWith("/desktop/ai/session-key")) request.header("X-Daswork-AI-Contract", NativeSessionKeyContract.VERSION);
        request.method(method, body == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString(json.writeValueAsString(body)));
        return http.send(request.build(), HttpResponse.BodyHandlers.ofString());
    }
    private Map<String, Object> data(String method, String path, String token, Object body) throws Exception {
        var reply = request(method, path, token, body);
        var envelope = map(json.readValue(reply.body(), Map.class));
        assertEquals(200, reply.statusCode(), () -> method + " " + path + " code=" + envelope.get("errorCode"));
        return map(envelope.get("data"));
    }
    @SuppressWarnings("unchecked") private static Map<String, Object> map(Object value) { return (Map<String, Object>) value; }
}
