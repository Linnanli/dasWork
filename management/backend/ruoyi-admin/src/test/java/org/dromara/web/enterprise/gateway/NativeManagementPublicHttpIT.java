package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseActor;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseStore;
import org.dromara.web.enterprise.deployment.DeploymentTestTls;
import org.dromara.web.enterprise.model.AiGrantContracts.Subject;
import org.dromara.web.enterprise.model.AiGrantContracts.SubjectType;
import org.dromara.web.enterprise.model.NativeModelPermissionRepository;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.condition.EnabledIfSystemProperty;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.ApplicationContext;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.Network;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.utility.MountableFile;
import tools.jackson.databind.json.JsonMapper;

import java.io.ByteArrayOutputStream;
import java.math.BigDecimal;
import java.net.URI;
import java.net.http.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.security.cert.CertificateFactory;
import java.security.cert.X509Certificate;
import java.time.Duration;
import java.util.*;
import java.util.function.Consumer;

import static org.junit.jupiter.api.Assertions.*;

/** Real public Spring HTTP and pinned native HTTPS, independent databases and Redis sessions. */
@Tag("integration")
@EnabledIfSystemProperty(named="daswork.native.public-http",matches="true")
@Testcontainers
@ActiveProfiles({"management","enterprise","enterprise-native"})
@SpringBootTest(classes=org.dromara.DromaraApplication.class,webEnvironment=SpringBootTest.WebEnvironment.RANDOM_PORT)
@DirtiesContext(classMode=DirtiesContext.ClassMode.AFTER_CLASS)
class NativeManagementPublicHttpIT {
    private static final String SERVICE_PASSWORD=UUID.randomUUID().toString();
    private static final String ADMIN_PASSWORD="隔离公共 HTTP 8Q!mZn7#rT4";
    private static final String MASTER="sk-"+UUID.randomUUID();
    private static final String SYNTHETIC_UPSTREAM_KEY = "native-price-fixture";
    private static final DeploymentTestTls TLS=new DeploymentTestTls();
    private static final NativeHttpFaults FAULTS=new NativeHttpFaults(TLS, NativeManagementPublicHttpIT::nativeOrigin);
    private static final Network NETWORK=Network.newNetwork();
    private static final JsonMapper JSON=JsonMapper.builder().build();
    private static final Path DATABASE=Path.of("../../database/enterprise").toAbsolutePath().normalize();
    private static final String CATALOG = "/enterprise/ai/catalog/native";
    private static final String DEPLOYMENTS = CATALOG + "/deployments";

    @Container static final GenericContainer<?> postgres=loopback(new GenericContainer<>("postgres:17-alpine"),5432)
        .withNetwork(NETWORK).withNetworkAliases("native-postgres")
        .withEnv("POSTGRES_DB","native_keys").withEnv("POSTGRES_USER","native_keys").withEnv("POSTGRES_PASSWORD",SERVICE_PASSWORD)
        .withCopyToContainer(MountableFile.forHostPath(DATABASE),"/opt/enterprise-database")
        .withCopyToContainer(MountableFile.forHostPath(businessBootstrap(),0755),"/docker-entrypoint-initdb.d/000-business-http.sh")
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n",2));
    @Container static final GenericContainer<?> redis=redis();
    @Container static final GenericContainer<?> deliveryRedis=redis();
    @Container static final GenericContainer<?> litellm=loopback(CommunityRuntimeTestImage.container(),4000)
        .withImagePullPolicy(ignored->false).withNetwork(NETWORK).dependsOn(postgres)
        .withExtraHost("api.provider.test", "127.0.0.1")
        .withEnv("DATABASE_URL","postgresql://native_keys:"+SERVICE_PASSWORD+"@native-postgres:5432/native_keys")
        .withEnv("STORE_MODEL_IN_DB","True").withEnv("LITELLM_MASTER_KEY",MASTER).withEnv("LITELLM_SALT_KEY",UUID.randomUUID().toString())
        .withEnv("LITELLM_LOCAL_MODEL_COST_MAP","True").withEnv("LITELLM_TELEMETRY","False")
        .withEnv("CONFIG_FILE_PATH","/tests/config.yaml")
        .withEnv("SSL_CERT_FILE", "/tests/upstream.crt")
        .withCopyToContainer(MountableFile.forHostPath(upstreamCertificate()), "/tests/upstream.crt")
        .withCopyToContainer(MountableFile.forHostPath(TLS.root.resolve("upstream.key")), "/tests/upstream.key")
        .withCopyToContainer(MountableFile.forClasspathResource("enterprise/litellm-session-chain-upstream.py"), "/tests/upstream.py")
        .withCopyToContainer(MountableFile.forHostPath(TLS.root.resolve("ca.crt")),"/tests/ca.crt")
        .withCopyToContainer(MountableFile.forHostPath(configuration()),"/tests/config.yaml")
        .withCopyToContainer(MountableFile.forHostPath(TLS.root.resolve("server.key")),"/tests/server.key")
        .withCopyToContainer(MountableFile.forHostPath(TLS.root.resolve("server.crt")),"/tests/server.crt")
        .withCreateContainerCmdModifier(c -> c.withEntrypoint("sh", "-c", "python /tests/upstream.py & exec litellm \"$@\"", "--"))
        .withCommand("--config","/tests/config.yaml","--host","0.0.0.0","--port","4000","--num_workers","1","--ssl_keyfile_path","/tests/server.key","--ssl_certfile_path","/tests/server.crt")
        .waitingFor(Wait.forLogMessage(".*Application startup complete.*\\n",1).withStartupTimeout(Duration.ofMinutes(3)));

    private static GenericContainer<?> loopback(GenericContainer<?> container,int port){
        return container.withExposedPorts(port).withCreateContainerCmdModifier(c->c.getHostConfig().withPortBindings(
            new com.github.dockerjava.api.model.PortBinding(com.github.dockerjava.api.model.Ports.Binding.bindIpAndPort("127.0.0.1",0),new com.github.dockerjava.api.model.ExposedPort(port))));
    }
    private static GenericContainer<?> redis(){
        return loopback(new GenericContainer<>("redis:7.4-alpine"),6379)
            .withCommand("redis-server","--requirepass",SERVICE_PASSWORD,"--appendonly","no","--save","")
            .waitingFor(Wait.forLogMessage(".*Ready to accept connections.*\\n",1));
    }
    @DynamicPropertySource static void services(DynamicPropertyRegistry properties){
        properties.add("spring.datasource.dynamic.datasource.master.url",()->databaseUrl("enterprise_http"));
        properties.add("spring.datasource.dynamic.datasource.master.username",()->"native_keys");
        properties.add("spring.datasource.dynamic.datasource.master.password",()->SERVICE_PASSWORD);
        properties.add("spring.data.redis.host",redis::getHost);
        properties.add("spring.data.redis.port",()->redis.getMappedPort(6379));
        properties.add("spring.data.redis.password",()->SERVICE_PASSWORD);
        properties.add("MANAGEMENT_JWT_SECRET",()->SERVICE_PASSWORD+SERVICE_PASSWORD);
        properties.add("ENTERPRISE_COMMAND_KEY_ID",()->"http-command");
        properties.add("ENTERPRISE_COMMAND_KEYS",()->"http-command:"+testKey(1));
        properties.add("ENTERPRISE_DELIVERY_KEY",()->testKey(2));
        properties.add("ENTERPRISE_DELIVERY_REDIS_PASSWORD",()->SERVICE_PASSWORD);
        properties.add("enterprise.delivery.redis.host",deliveryRedis::getHost);
        properties.add("enterprise.delivery.redis.port",()->deliveryRedis.getMappedPort(6379));
        properties.add("enterprise.import.validated",()->true);
        properties.add("enterprise.ai.allowed-provider-hosts",()->"api.provider.test");
        properties.add("enterprise.ai.settlement-currency",()->"CNY");
        properties.add("enterprise.ai.native-management.exclusive-enterprise",()->true);
        properties.add("enterprise.native-secret-content.current-key-id",()->"http-native");
        properties.add("enterprise.native-secret-content.keys",()->"http-native:"+testKey(3));
        properties.add("enterprise.ai.secrets.root",()->TLS.root.resolve("legacy-secrets").toString());
        properties.add("enterprise.ai.secrets.encryption-key-id",()->"http-legacy");
        properties.add("enterprise.ai.secrets.encryption-keys",()->"http-legacy:"+testKey(4));
        properties.add("enterprise.ai.secrets.fingerprint-key-id",()->"http-fingerprint");
        properties.add("enterprise.ai.secrets.fingerprint-keys",()->"http-fingerprint:"+testKey(5));
        for (String channel : List.of("native-management", "native-credential")) {
            String prefix = "enterprise.ai." + channel + ".";
            properties.add(prefix + "admin-origin", () -> FAULTS.uri().toString());
            properties.add(prefix + "admin-certificate-sha256", NativeManagementPublicHttpIT::certificatePin);
            properties.add(prefix + "admin-trust-store", () -> TLS.trust.toString());
            properties.add(prefix + "admin-trust-store-password", () -> TLS.password);
            properties.add(prefix + "admin-master-key", () -> MASTER);
        }
        properties.add("ENTERPRISE_NATIVE_LEGACY_GATEWAY_ENABLED", () -> "false");
        properties.add("ENTERPRISE_NATIVE_SERVICE_IDENTITIES", () -> "public-http:fixture-gateway:" + "a".repeat(64));
        properties.add("ENTERPRISE_NATIVE_GATEWAY_SERVICE_ID", () -> "public-http");
        properties.add("ENTERPRISE_NATIVE_INFERENCE_BASE_URL", () -> "https://inference.fixture.invalid/v1");
        properties.add("enterprise.ai.native-credential.delivery.redis-address", () ->
            "redis://" + deliveryRedis.getHost() + ":" + deliveryRedis.getMappedPort(6379));
    }
    @AfterAll static void close() throws Exception {FAULTS.close();litellm.stop();postgres.stop();redis.stop();deliveryRedis.stop();NETWORK.close();TLS.close();}

    @Autowired JdbcTemplate jdbc;
    @Autowired ApplicationContext application;
    @Autowired EnterpriseStore store;
    @Autowired NativeSubjectService subjects;
    @Autowired NativeKeyBindingResolver bindings;
    @Value("${local.server.port}") int port;
    private final HttpClient http=HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build();

    @Test void publicNativeManagementAndDesktopBootstrapEnforceBoundaries() throws Exception {
        CommunityRuntimeTestImage.verifyPinned(litellm);
        assertEquals("enterprise_http",jdbc.queryForObject("select current_database()",String.class));
        var nativeJdbc=new JdbcTemplate(new DriverManagerDataSource(databaseUrl("native_keys"),"native_keys",SERVICE_PASSWORD));
        assertNull(jdbc.queryForObject("select to_regclass('\"LiteLLM_CredentialsTable\"')::text",String.class));
        assertNull(nativeJdbc.queryForObject("select to_regclass('enterprise_ai_provider')::text",String.class));

        data("POST","/enterprise/setup",null,mutation(Map.of("enterpriseName","原生公共 HTTP 测试","login","http.admin","name","测试管理员","password",ADMIN_PASSWORD,"confirmPassword",ADMIN_PASSWORD)),false);
        assertEquals(jdbc.queryForObject("select organization_version from enterprise_instance where id=1",Long.class),
            jdbc.queryForObject("select organization_version from enterprise_ai_control_state where instance_id=1",Long.class));
        String admin=data("POST","/enterprise/auth/login",null,Map.of("login","http.admin","password",ADMIN_PASSWORD),false).get("token").toString();
        verifyCurrentDesktopBootstrapWithHistoricalTransportDisabled();
        assertEquals(Map.of("owner", "LITELLM", "manageGateway", true, "hasMigration", false),
            data("GET", CATALOG + "/owner", admin, null, true));
        assertEquals(404, request("GET", CATALOG + "/migration", admin, null, true).status());
        verifyRetiredCatalogRoutes(admin);

        String credential = "native-catalog-fixture";
        String secret = "synthetic-public-http-" + UUID.randomUUID();
        String path = CATALOG + "/credentials";
        var input = Map.of("reason", "首次创建凭证", "input", Map.of("credential_name", credential,
            "credential_info", Map.of("custom_llm_provider", "openai"), "credential_values", Map.of("api_key", secret)));
        assertEquals(401, request("POST", path, null, input, true).status());
        assertEquals(404, request("POST", path, admin, input, false).status());
        var invalid = Map.of("reason", "拒绝额外字段", "input", Map.of("credential_name", credential, "unexpected", "value"));
        assertEquals(400, request("POST", path, admin, invalid, true).status());
        var saved = request("POST", path, admin, input, true);
        assertEquals(200, saved.status());
        var updated = request("PATCH", path + "?name=" + credential, admin, Map.of("reason", "替换原生凭证值",
            "input", Map.of("credential_values", Map.of("api_key", SYNTHETIC_UPSTREAM_KEY))), true);
        assertEquals(200, updated.status());
        assertEquals(1L, nativeJdbc.queryForObject("select count(*) from \"LiteLLM_CredentialsTable\"", Long.class));
        assertEquals(credential, nativeJdbc.queryForObject("select credential_name from \"LiteLLM_CredentialsTable\"", String.class));
        String encrypted = nativeJdbc.queryForObject("select credential_values->>'api_key' from \"LiteLLM_CredentialsTable\"", String.class);
        assertNotNull(encrypted);
        assertFalse(encrypted.contains(secret));
        assertFalse(encrypted.contains(SYNTHETIC_UPSTREAM_KEY));
        var observed = data("GET", path + "/observation?name=" + credential, admin, null, true);
        assertEquals(List.of("api_key"), map(observed.get("credential")).get("fields"));
        for (Object response : List.of(saved.body(), updated.body(), observed)) {
            String encoded = JSON.writeValueAsString(response);
            assertFalse(encoded.contains(secret));
            assertFalse(encoded.contains(SYNTHETIC_UPSTREAM_KEY));
            assertFalse(encoded.contains("credential_values"));
            assertFalse(encoded.contains("****"));
        }
        for (String table : List.of("enterprise_command", "enterprise_command_claim", "enterprise_ai_operation",
            "enterprise_ai_integration_outbox", "enterprise_ai_impact_preview", "enterprise_audit", "sys_oper_log")) {
            String records = jdbc.queryForObject("select coalesce(json_agg(t)::text,'[]') from " + table + " t", String.class);
            assertFalse(records.contains(secret), table);
            assertFalse(records.contains(SYNTHETIC_UPSTREAM_KEY), table);
        }
        try (var files = Files.walk(Path.of("logs"))) {
            for (Path file : files.filter(Files::isRegularFile).filter(log -> log.getFileName().toString().endsWith(".log")).toList()) {
                String log = Files.readString(file);
                assertFalse(log.contains(secret), "Application log must not contain credential material");
                assertFalse(log.contains(SYNTHETIC_UPSTREAM_KEY), "Application log must not contain credential material");
            }
        }
        if (Files.exists(TLS.root.resolve("legacy-secrets"))) {
            try (var files = Files.walk(TLS.root.resolve("legacy-secrets"))) {
                assertTrue(files.noneMatch(file -> file.getFileName().toString().endsWith(".secret")));
            }
        }

        String group = "native-catalog-original";
        String original = verifyNativePricing(admin, nativeJdbc, group, credential);
        routing(admin, original, true);
        assertFalse(nativeVisible(group));
        for (String table : List.of("enterprise_ai_provider", "enterprise_ai_named_credential", "enterprise_ai_model",
            "enterprise_ai_operation", "enterprise_ai_native_provider_credential", "enterprise_ai_native_model_configuration")) {
            assertEquals(0L, jdbc.queryForObject("select count(*) from " + table, Long.class), table);
        }

        verifyNativeSubjectProvisioningAndQueryOnlyReconcile(admin, nativeJdbc);
        var employee = verifyTransferRecovery(admin, nativeJdbc);
        verifyNativeCatalogLifecycle(admin, nativeJdbc, original, group, credential, employee);
    }

    private void verifyRetiredCatalogRoutes(String admin) throws Exception {
        assertEquals(404, request("GET", "/enterprise/ai/models", admin, null, true).status());
        assertEquals(404, request("POST", "/enterprise/ai/models", admin, Map.of(), true).status());
        assertEquals(404, request("POST", "/enterprise/ai/providers", admin, Map.of(), true).status());
        assertEquals(404, request("POST", "/enterprise/ai/models/1/disable", admin, Map.of(), true).status());
        assertEquals(404, request("POST", "/enterprise/ai/providers/1/enable", admin, Map.of(), true).status());
        assertEquals(404, request("PUT", "/enterprise/ai/models/1/configuration", admin, Map.of(), true).status());
        assertEquals(404, request("PUT", "/enterprise/ai/providers/1/credentials", admin, Map.of(), true).status());
        assertEquals(404, request("POST", "/enterprise/ai/catalog/credentials", admin, Map.of(), true).status());
        assertEquals(404, request("PUT", "/enterprise/ai/catalog/deployments/1/routing", admin, Map.of(), true).status());
        for (String action : List.of("MODEL_DISABLE", "PROVIDER_DISABLE", "PROVIDER_CONFIG", "PROVIDER_DELETE",
            "CREDENTIAL_REPLACE", "MODEL_ACTIVATE")) {
            var retired = request("POST", "/enterprise/ai/impacts:preview", admin,
                Map.of("action", action, "targetId", "1", "expectedVersion", "1", "proposed", Map.of()), false);
            assertEquals(410, retired.status(), action);
            assertEquals("LEGACY_AI_IMPACT_RETIRED", retired.body().get("errorCode"));
        }
        assertEquals(0L, jdbc.queryForObject("select count(*) from enterprise_ai_impact_preview", Long.class));
    }

    private void verifyCurrentDesktopBootstrapWithHistoricalTransportDisabled() throws Exception {
        assertTrue(application.getBeansOfType(GatewayTlsTransport.class).isEmpty());
        assertEquals("fixture-gateway", jdbc.queryForObject(
            "select gateway_id from enterprise_ai_gateway_service_identity where id='public-http' and state='LIVE'", String.class));
        var login = data("POST", "/desktop/auth/login", null, Map.of("login", "http.admin", "password", ADMIN_PASSWORD), false);
        String endpoint = "/desktop/ai/native-bootstrap-config?schemaVersion=3&creationOperationId="
            + UUID.randomUUID() + "&clientTaskId=" + UUID.randomUUID();
        var bootstrap = data("GET", endpoint, login.get("token").toString(), null, false);
        assertEquals(3, ((Number) bootstrap.get("schemaVersion")).intValue());
        assertEquals("public-http", bootstrap.get("serviceId"));
        assertEquals("fixture-gateway", bootstrap.get("gatewayId"));
        assertEquals("https://inference.fixture.invalid/v1", bootstrap.get("inferenceBaseUrl"));
        assertEquals(login.get("sessionRef"), bootstrap.get("sessionRef"));
    }

    private String verifyNativePricing(String admin, JdbcTemplate nativeJdbc, String group, String credential) throws Exception {
        var schema = data("GET", "/enterprise/ai/catalog/pricing-schema", admin, null, true);
        assertEquals(NativeCostSchema.CATALOG_SHA256, schema.get("catalogSha256"));
        assertEquals(false, schema.get("offPeakDatesSupported"));
        String cacheField = "explicit_cache_read_input_token_cost";
        String searchField = "search_queries_cost_per_query";
        assertTrue(((List<?>) schema.get("fields")).contains(cacheField));

        String id = UUID.randomUUID().toString();
        var initial = new LinkedHashMap<>(nativeDeployment(id, group, credential));
        initial.put("price_edit", Map.of("currency", "CNY", "changes", Map.of(
            "input_cost_per_token", Map.of("action", "SET", "unit", "CNY_PER_MILLION_TOKENS", "amount", "2"),
            "output_cost_per_token", Map.of("action", "SET", "unit", "CNY_PER_MILLION_TOKENS", "amount", "4"),
            "cache_read_input_token_cost", Map.of("action", "SET", "unit", "CNY_PER_MILLION_TOKENS", "amount", "0"),
            cacheField, Map.of("action", "SET", "unit", "NATIVE", "value", "0.000001"),
            searchField, Map.of("action", "SET", "unit", "NATIVE", "value", Map.of("search_context_size_low", "0.005")))));
        assertEquals(List.of(id), createDeployments(admin, initial).get("completed"));
        assertEquals(0, new BigDecimal("0.000001").compareTo(nativeJdbc.queryForObject(
            "select (litellm_params->>?)::numeric from \"LiteLLM_ProxyModelTable\" where model_id=?", BigDecimal.class, cacheField, id)));
        assertEquals(0, new BigDecimal("0.005").compareTo(nativeJdbc.queryForObject(
            "select (litellm_params->?->>'search_context_size_low')::numeric from \"LiteLLM_ProxyModelTable\" where model_id=?", BigDecimal.class, searchField, id)));
        var edits = Map.of("reason", "按原生参数更新人民币费率", "input", Map.of("price_edit", Map.of("currency", "CNY", "changes", Map.of(
            "input_cost_per_token", Map.of("action", "SET", "unit", "CNY_PER_MILLION_TOKENS", "amount", "5"),
            "output_cost_per_token", Map.of("action", "KEEP"),
            "cache_read_input_token_cost", Map.of("action", "INHERIT_INPUT")))));
        assertEquals(200, request("PATCH", DEPLOYMENTS + "/" + id, admin, edits, true).status());
        var prices = map(deployment(admin, id).get("pricing"));
        assertEquals("0.000005", prices.get("input_cost_per_token"));
        assertEquals("0.000004", prices.get("output_cost_per_token"));
        assertEquals("0.000005", prices.get("cache_read_input_token_cost"));
        assertEquals(1L, nativeJdbc.queryForObject("select count(*) from \"LiteLLM_ProxyModelTable\"", Long.class));
        return id;
    }

    /** Public subject management against real fixed native HTTPS. Organization authorization remains enforced. */
    private void verifyNativeSubjectProvisioningAndQueryOnlyReconcile(String admin,JdbcTemplate nativeJdbc) throws Exception {
        long userId=jdbc.queryForObject("select first_admin_id from enterprise_instance where id=1",Long.class);
        var user=store.user(userId);
        var actor=new EnterpriseActor(userId,user.get("user_name").toString(),EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,
            EnterpriseStore.number(user.get("auth_version")),EnterpriseActor.WEB);
        var desktop=new EnterpriseActor(actor.userId(),actor.login(),actor.role(),actor.purpose(),actor.authVersion(),EnterpriseActor.DESKTOP);
        String commandId=UUID.randomUUID().toString();var limit=new BigDecimal("100.01");
        assertEquals(0L,nativeJdbc.queryForObject("select count(*) from \"LiteLLM_BudgetTable\"",Long.class));
        assertEquals("WEB_SESSION_REQUIRED",assertThrows(EnterpriseException.class,()->subjects.plan(desktop,commandId,NativeV1Contracts.Subject.ORGANIZATION,1,limit,"隔离主体恢复验证")).code());
        String endpoint="/enterprise/ai/native-subjects";
        var create=versioned(Map.of("subject","ORGANIZATION","subjectId","1","initialBudgetAction","LIMIT","initialLimit","100.01"));create.put("commandId",commandId);
        assertEquals(401,request("POST",endpoint,null,create,true).status());
        assertNotEquals(201,request("POST",endpoint,admin,create,false).status());
        var forbidden=new LinkedHashMap<>(create);forbidden.put("nativeId","caller-controlled");assertEquals(400,request("POST",endpoint,admin,forbidden,true).status());
        forbidden=new LinkedHashMap<>(create);forbidden.put("initialLimit",100.01);assertEquals(400,request("POST",endpoint,admin,forbidden,true).status());
        var created=request("POST",endpoint,admin,create,true);assertEquals(201,created.status());
        var original=JSON.convertValue(map(created.body().get("data")),NativeSubjectService.Mapping.class);
        assertEquals(created,request("POST",endpoint,admin,create,true));
        assertEquals(1,((Number)data("GET",endpoint+"?subject=ORGANIZATION&subjectId=1",admin,null,true).get("total")).intValue());
        assertEquals(400,request("GET",endpoint+"?nativeId=caller-controlled",admin,null,true).status());
        assertEquals(404,request("GET",endpoint+"/"+UUID.randomUUID(),admin,null,true).status());
        String subjectPath=endpoint+"/"+original.id();
        var untouched=versioned(Map.of("expectedVersion","1"));assertEquals(202,request("POST",subjectPath+":reconcile",admin,untouched,true).status());
        assertEquals(0L,nativeJdbc.queryForObject("select count(*) from \"LiteLLM_BudgetTable\"",Long.class));
        assertEquals("PLANNED",original.state());
        assertEquals("WEB_SESSION_REQUIRED",assertThrows(EnterpriseException.class,()->subjects.provision(desktop,original.id())).code());
        String effectivePath="/enterprise/ai/budgets/effective?subjectType=ENTERPRISE&subjectId=1";
        var unverified=data("GET",effectivePath,admin,null,true);
        assertEquals("UNKNOWN",unverified.get("evidenceStatus"));assertEquals("CURRENT",unverified.get("cycleMode"));
        var unverifiedLayer=map(((List<?>)unverified.get("layers")).getFirst());
        assertNull(unverifiedLayer.get("maxBudget"));assertNull(unverifiedLayer.get("nativeValues"));
        assertTrue(((List<?>)unverifiedLayer.get("reasonCodes")).contains("NATIVE_MAPPING_UNVERIFIED"));
        assertEquals("NATIVE_SUBJECT_NOT_READY",assertThrows(EnterpriseException.class,()->bindings.resolve(userId)).code());
        long before=organizationCreateRequests();
        var provision=versioned(Map.of("expectedVersion","1"));
        var receipt=request("POST",subjectPath+":provision",admin,provision,true);assertEquals(202,receipt.status());
        var provisioned=JSON.convertValue(map(data("GET",subjectPath,admin,null,true).get("subject")),NativeSubjectService.Mapping.class);
        assertEquals("VERIFIED",provisioned.state());assertEquals("2",provisioned.version());
        assertEquals(original.nativeId(),provisioned.nativeId());assertEquals(original.budgetId(),provisioned.budgetId());
        assertEquals(receipt,request("POST",subjectPath+":provision",admin,provision,true));
        var writes=new NativeWriteCoordinator(store);
        assertEquals(NativeWriteCoordinator.Outcome.OBSERVED,writes.state(original.id(),NativeWriteCoordinator.Action.CREATE_BUDGET));
        assertEquals(NativeWriteCoordinator.Outcome.OBSERVED,writes.state(original.id(),NativeWriteCoordinator.Action.CREATE_ENTITY));
        assertEquals(1L,nativeJdbc.queryForObject("select count(*) from \"LiteLLM_BudgetTable\" where budget_id=?",Long.class,original.budgetId()));
        var nativeBudget=nativeJdbc.queryForMap("select max_budget,budget_duration,budget_reset_at at time zone 'UTC' as budget_reset_at from \"LiteLLM_BudgetTable\" where budget_id=?",original.budgetId());
        assertEquals(0,limit.compareTo(new BigDecimal(nativeBudget.get("max_budget").toString())));assertEquals("1mo",nativeBudget.get("budget_duration"));
        assertEquals(java.time.Instant.parse(original.initialResetAt()),EnterpriseStore.instant(nativeBudget.get("budget_reset_at")));
        assertEquals(original.budgetId(),nativeJdbc.queryForObject("select budget_id from \"LiteLLM_OrganizationTable\" where organization_id=?",String.class,original.nativeId()));
        long entityVersion=jdbc.queryForObject("select version from enterprise_ai_native_write where subject_ref=?::uuid and action='CREATE_ENTITY'",Long.class,original.id());
        var recovery=versioned(Map.of("expectedVersion",provisioned.version()));assertEquals(202,request("POST",subjectPath+":reconcile",admin,recovery,true).status());
        assertEquals(provisioned,JSON.convertValue(map(data("GET",subjectPath,admin,null,true).get("subject")),NativeSubjectService.Mapping.class));
        assertEquals(entityVersion,jdbc.queryForObject("select version from enterprise_ai_native_write where subject_ref=?::uuid and action='CREATE_ENTITY'",Long.class,original.id()));
        assertEquals(created,request("POST",endpoint,admin,create,true));
        var changed=new LinkedHashMap<>(create);changed.put("commandId",UUID.randomUUID().toString());changed.put("initialLimit","200");
        var conflict=request("POST",endpoint,admin,changed,true);assertEquals(409,conflict.status());assertEquals("NATIVE_SUBJECT_INTENT_CONFLICT",conflict.body().get("errorCode"));
        var altered=new LinkedHashMap<>(provision);altered.put("expectedVersion","2");assertEquals(409,request("POST",subjectPath+":provision",admin,altered,true).status());
        assertEquals(map(receipt.body().get("data")),data("GET","/enterprise/commands/"+provision.get("commandId"),admin,null,false).get("result"));
        var effective=data("GET",effectivePath,admin,null,true);
        assertEquals("PARTIAL",effective.get("evidenceStatus"));assertEquals("CURRENT",effective.get("cycleMode"));
        var budgetLayer=map(((List<?>)effective.get("layers")).getFirst());assertNull(budgetLayer.get("maxBudget"));
        assertEquals(0,limit.compareTo(new BigDecimal(map(budgetLayer.get("nativeValues")).get("maxBudget").toString())));
        assertNull(effective.get("availableAmount"));assertNull(effective.get("watermark"));
        assertEquals("NATIVE_SUBJECT_NOT_READY",assertThrows(EnterpriseException.class,()->bindings.resolve(userId)).code());
        long deadline=System.nanoTime()+Duration.ofSeconds(5).toNanos();
        while(organizationCreateRequests()<before+1 && System.nanoTime()<deadline)Thread.sleep(50);
        assertEquals(before+1,organizationCreateRequests(),"Reconcile and command replay must never resend organization creation");
        assertEquals(1L,jdbc.queryForObject("select count(*) from enterprise_ai_native_subject",Long.class));
        assertEquals(1L,jdbc.queryForObject("select count(*) from enterprise_command where command_type='AI_NATIVE_SUBJECT_PLAN'",Long.class));
        assertEquals(1L,nativeJdbc.queryForObject("select count(*) from \"LiteLLM_BudgetTable\"",Long.class));
        assertEquals(0L,nativeJdbc.queryForObject("select count(*) from \"LiteLLM_VerificationToken\"",Long.class));
    }
    private static long organizationCreateRequests(){return litellm.getLogs().lines().filter(line->line.contains("POST /organization/new HTTP/1.1")).count();}

    private CatalogEmployee verifyTransferRecovery(String admin, JdbcTemplate nativeJdbc) throws Exception {
        var root = data("GET", "/enterprise/departments", admin, null, false);
        var rootId = map(((List<?>) root.get("items")).getFirst()).get("id").toString();
        provision(admin, "DEPARTMENT", rootId);
        String old = data("POST", "/enterprise/departments", admin, mutation(Map.of("code", "TRANSFER-OLD", "name", "原部门")), false).get("id").toString();
        String target = data("POST", "/enterprise/departments", admin, mutation(Map.of("code", "TRANSFER-NEXT", "name", "目标部门")), false).get("id").toString();
        String oldTeam = provision(admin, "DEPARTMENT", old).get("teamId").toString();
        String targetTeam = provision(admin, "DEPARTMENT", target).get("teamId").toString();
        var person = data("POST", "/enterprise/people", admin, mutation(Map.of("login", "transfer.employee", "name", "原员工", "departmentId", old)), false);
        String personId = person.get("id").toString();
        String personPath = "/enterprise/people/" + personId;
        String gatewayUser = provision(admin, "USER", personId).get("nativeId").toString();
        var claim = data("POST", "/enterprise/deliveries/" + person.get("deliveryId") + "/claim", admin, Map.of(), false);
        var initial = map(((List<?>) claim.get("items")).getFirst()).get("credential");
        var pending = data("POST", "/desktop/auth/login", null, Map.of("login", "transfer.employee", "password", initial), false);
        var password = "隔离员工登录 !9Qv2rYt4";
        data("POST", "/desktop/auth/change-password", pending.get("token").toString(),
            Map.of("password", password, "confirmPassword", password, "commandId", UUID.randomUUID().toString()), false);
        awaitCurrentSessionScope(personId, old);
        var first = desktopLogin("transfer.employee", password);
        var second = desktopLogin("transfer.employee", password);
        var baseline = sessionKeys(nativeJdbc, gatewayUser);
        assertTrue(baseline.size() >= 2);
        assertTrue(baseline.values().stream().allMatch(key -> oldTeam.equals(key.get("team_id"))));
        // Password activation can leave another valid session. Inject the fault after every preceding Key in the native plan.
        String firstRef = baseline.firstKey().substring("dw-session-".length());
        String lastRef = baseline.lastKey().substring("dw-session-".length());
        String lastFingerprint = baseline.lastEntry().getValue().get("token").toString();

        // A PG failure after the business update rolls back both the business change and its outbox.
        var failedCommit = movePayload(admin, personPath, target, "应原子撤回");
        jdbc.execute("""
            create function fixture_reject_transfer_outbox() returns trigger language plpgsql as $$
            begin
                if new.kind='PERSON_TRANSFER' then raise exception 'isolated test outbox unavailable'; end if;
                return new;
            end $$
            """);
        jdbc.execute("create constraint trigger fixture_transfer_outbox after insert on enterprise_ai_operation deferrable initially deferred for each row execute function fixture_reject_transfer_outbox()");
        try {
            var failed = request("PUT", personPath, admin, failedCommit, false);
            assertTrue(failed.status() >= 500);
            assertEquals(old, data("GET", personPath, admin, null, false).get("departmentId"));
            assertEquals(0L, jdbc.queryForObject("select count(*) from enterprise_command where command_id=?", Long.class, failedCommit.get("commandId")));
            assertEquals(0L, jdbc.queryForObject("select count(*) from enterprise_ai_operation where origin_command_id=?", Long.class, failedCommit.get("commandId")));
            assertKeys(baseline, sessionKeys(nativeJdbc, gatewayUser), oldTeam, true);
        } finally {
            jdbc.execute("drop trigger fixture_transfer_outbox on enterprise_ai_operation");
            jdbc.execute("drop function fixture_reject_transfer_outbox()");
        }

        // The failed request reaches native FastAPI validation after at least one Key has moved.
        int count = FAULTS.count();
        FAULTS.next(lastFingerprint, NativeHttpFaults.Fault.REJECT_REQUEST, 1);
        var rejectedCommand = movePayload(admin, personPath, target, "应撤回的资料");
        String rejected = submitTransfer(admin, personPath, rejectedCommand);
        var restored = awaitOperation(admin, rejected, "FAILED");
        assertEquals(count + 1, FAULTS.count());
        assertEquals("NATIVE_WRITE_REJECTED_BEFORE_COMMIT", map(restored.get("error")).get("code"));
        String compensation = map(restored.get("writeRecovery")).get("compensationId").toString();
        assertNotEquals(rejected, compensation);
        assertEquals(rejected, map(awaitOperation(admin, compensation, "SUCCEEDED").get("writeRecovery")).get("originalOperationId"));
        assertEquals("1", jdbc.queryForObject("select write_steps->?->>'writes' from enterprise_ai_operation where id=?::uuid", String.class, "KEY:" + firstRef, rejected));
        var original = data("GET", personPath, admin, null, false);
        assertEquals(old, original.get("departmentId"));
        assertEquals("原员工", original.get("name"));
        assertKeys(baseline, sessionKeys(nativeJdbc, gatewayUser), oldTeam, true);
        assertMembership(nativeJdbc, gatewayUser, oldTeam, 1);
        assertMembership(nativeJdbc, gatewayUser, targetTeam, 0);

        // Fail TCP/TLS before a request can be sent. Backoff and the three write attempts are persisted.
        count = FAULTS.count();
        FAULTS.next(lastRef, NativeHttpFaults.Fault.REJECT_HANDSHAKE, 3);
        var retries = movePayload(admin, personPath, target, "限次重试");
        String exhausted = submitTransfer(admin, personPath, retries);
        assertEquals(exhausted, submitTransfer(admin, personPath, retries));
        var exhaustedResult = awaitOperation(admin, exhausted, "FAILED");
        assertEquals("NATIVE_REQUEST_NOT_SENT", map(exhaustedResult.get("error")).get("code"));
        assertEquals(count + 3, FAULTS.count());
        assertEquals("3", jdbc.queryForObject("select write_steps->?->>'writes' from enterprise_ai_operation where id=?::uuid", String.class, "KEY:" + lastRef, exhausted));
        assertKeys(baseline, sessionKeys(nativeJdbc, gatewayUser), oldTeam, true);

        count = FAULTS.count();
        FAULTS.next(lastRef, NativeHttpFaults.Fault.REJECT_HANDSHAKE, 1);
        String retried = submitTransfer(admin, personPath, movePayload(admin, personPath, target, "瞬时故障后的调岗"));
        awaitOperation(admin, retried, "SUCCEEDED");
        assertEquals(count + 1, FAULTS.count());
        assertEquals("2", jdbc.queryForObject("select write_steps->?->>'writes' from enterprise_ai_operation where id=?::uuid", String.class, "KEY:" + lastRef, retried));
        assertKeys(baseline, sessionKeys(nativeJdbc, gatewayUser), targetTeam, false);
        awaitOperation(admin, submitTransfer(admin, personPath, movePayload(admin, personPath, old, "再次经过原部门")), "SUCCEEDED");
        assertKeys(baseline, sessionKeys(nativeJdbc, gatewayUser), oldTeam, true);

        // A lost acknowledgment cannot cause a native resend. The first read sees the committed Key.
        count = FAULTS.count();
        FAULTS.next(lastFingerprint, NativeHttpFaults.Fault.LOSE_ACK, 1);
        var successful = movePayload(admin, personPath, target, "响应丢失后的调岗");
        String moved = submitTransfer(admin, personPath, successful);
        awaitOperation(admin, moved, "SUCCEEDED");
        assertEquals(count + 1, FAULTS.count());
        assertEquals("1", jdbc.queryForObject("select write_steps->?->>'writes' from enterprise_ai_operation where id=?::uuid", String.class, "KEY:" + lastRef, moved));
        assertEquals(rejected, submitTransfer(admin, personPath, rejectedCommand));
        assertEquals(target, data("GET", personPath, admin, null, false).get("departmentId"));
        assertKeys(baseline, sessionKeys(nativeJdbc, gatewayUser), targetTeam, false);
        assertMembership(nativeJdbc, gatewayUser, oldTeam, 0);
        assertMembership(nativeJdbc, gatewayUser, targetTeam, 1);

        // Hold the original request at the HTTP boundary until all observations of the old value are exhausted.
        FAULTS.next(lastFingerprint, NativeHttpFaults.Fault.DELAY_SEND, 1);
        String unknown = submitTransfer(admin, personPath, movePayload(admin, personPath, old, "待核对调岗"));
        var unknownResult = awaitOperation(admin, unknown, "UNKNOWN");
        assertEquals("1", jdbc.queryForObject("select write_steps->?->>'writes' from enterprise_ai_operation where id=?::uuid", String.class, "KEY:" + lastRef, unknown));
        var conflicting = request("PUT", personPath, admin, movePayload(admin, personPath, target, "冲突调岗"), false);
        assertEquals(409, conflicting.status());
        assertEquals("OPERATION_IN_PROGRESS", conflicting.body().get("errorCode"));
        FAULTS.deliverDelayed();
        assertKeys(baseline, sessionKeys(nativeJdbc, gatewayUser), oldTeam, true);
        var recovery = request("POST", "/enterprise/ai/operations/" + unknown + "/recover", admin,
            mutation(Map.of("expectedVersion", unknownResult.get("version"), "mode", "RECONCILE")), false);
        assertEquals(202, recovery.status());
        assertEquals("ACCEPTED", map(recovery.body().get("data")).get("state"));
        assertEquals(unknown, map(recovery.body().get("data")).get("operationId"));
        awaitOperation(admin, unknown, "SUCCEEDED");
        assertEquals("1", jdbc.queryForObject("select write_steps->?->>'writes' from enterprise_ai_operation where id=?::uuid", String.class, "KEY:" + lastRef, unknown));
        assertKeys(baseline, sessionKeys(nativeJdbc, gatewayUser), oldTeam, true);

        verifyFailedCompensation(admin, nativeJdbc, personPath, personId, old, target, oldTeam, targetTeam, gatewayUser,
            lastFingerprint, baseline, second.get("sessionRef").toString(), second.get("token").toString());
        return new CatalogEmployee(personId, old, oldTeam, gatewayUser, first);
    }

    private void verifyFailedCompensation(String admin, JdbcTemplate nativeJdbc, String personPath, String personId,
                                          String old, String target, String oldTeam, String targetTeam, String gatewayUser,
                                          String fingerprint, Map<String, Map<String, Object>> baseline,
                                          String revokedRef, String revokedToken) throws Exception {
        long originalPost = store.nextId(), destinationPost = store.nextId();
        jdbc.update("insert into sys_post(post_id,dept_id,post_code,post_name,post_sort,status) values(?,?,'OLD-POST','原岗位',1,'0'),(?,?,'NEXT-POST','目标岗位',1,'0')",
            originalPost, Long.parseLong(old), destinationPost, Long.parseLong(target));
        var original = movePayload(admin, personPath, old, "补偿前的员工资料");
        original.put("postIds", List.of(Long.toString(originalPost)));
        assertEquals(200, request("PUT", personPath, admin, original, false).status());
        String transfer;
        String compensation;
        Map<String, Object> pending;
        jdbc.execute("""
            create function fixture_reject_person_restore() returns trigger language plpgsql as $$
            begin
                if old.dept_id=%s and new.dept_id=%s and old.user_id=%s then
                    raise exception 'isolated test business restore unavailable';
                end if;
                return new;
            end $$
            """.formatted(target, old, personId));
        jdbc.execute("create trigger fixture_person_restore before update on sys_user for each row execute function fixture_reject_person_restore()");
        try {
            var forward = movePayload(admin, personPath, target, "补偿失败期间的员工资料");
            forward.put("postIds", List.of(Long.toString(destinationPost)));
            FAULTS.next(fingerprint, NativeHttpFaults.Fault.REJECT_REQUEST, 1);
            transfer = submitTransfer(admin, personPath, forward);
            var parent = awaitOperation(admin, transfer, "RECOVERY_REQUIRED");
            compensation = map(parent.get("writeRecovery")).get("compensationId").toString();
            pending = awaitOperation(admin, compensation, "RECOVERY_REQUIRED");
            assertEquals("RESTORING", pending.get("phase"));
            var changed = data("GET", personPath, admin, null, false);
            assertEquals(target, changed.get("departmentId"));
            assertEquals(List.of(Long.toString(destinationPost)), changed.get("postIds"));
            assertTrue(sessionKeys(nativeJdbc, gatewayUser).values().stream().anyMatch(row -> targetTeam.equals(row.get("team_id"))));
        } finally {
            jdbc.execute("drop trigger fixture_person_restore on sys_user");
            jdbc.execute("drop function fixture_reject_person_restore()");
        }

        assertEquals(200, request("POST", "/desktop/auth/logout", revokedToken, Map.of(), false).status());
        var survivors = new TreeMap<>(baseline);
        String revokedAlias = "dw-session-" + revokedRef;
        survivors.remove(revokedAlias);
        await(() -> !sessionKeys(nativeJdbc, gatewayUser).containsKey(revokedAlias));
        var resume = request("POST", "/enterprise/ai/operations/" + compensation + "/recover", admin,
            mutation(Map.of("expectedVersion", pending.get("version"), "mode", "RETRY")), false);
        assertEquals(202, resume.status());
        awaitOperation(admin, compensation, "SUCCEEDED");
        awaitOperation(admin, transfer, "FAILED");
        var restored = data("GET", personPath, admin, null, false);
        assertEquals(old, restored.get("departmentId"));
        assertEquals("补偿前的员工资料", restored.get("name"));
        assertEquals(List.of(Long.toString(originalPost)), restored.get("postIds"));
        assertKeys(survivors, sessionKeys(nativeJdbc, gatewayUser), oldTeam, true);
        assertMembership(nativeJdbc, gatewayUser, targetTeam, 0);
    }

    private void awaitCurrentSessionScope(String personId, String department) throws Exception {
        await(() -> Boolean.TRUE.equals(jdbc.queryForObject("""
            select exists(select 1 from enterprise_ai_native_permission_head h
                join enterprise_ai_native_permission_batch b on b.id=h.batch_id
                join enterprise_ai_control_state c on c.instance_id=h.instance_id
                join enterprise_ai_native_permission_scope s on s.batch_id=b.id
                join enterprise_ai_native_subject t on t.instance_id=h.instance_id
                join enterprise_ai_native_permission_scope d on d.batch_id=b.id and d.subject_type=t.subject_type and d.subject_id=t.subject_id
                where (b.control_version,b.policy_epoch,b.organization_version)=(c.version,c.policy_epoch,c.organization_version)
                    and s.subject_type='USER' and s.subject_id=? and not s.removed
                    and t.subject_type='DEPARTMENT' and t.subject_id=? and t.team_access_state='APPLIED'
                    and t.team_access_routes=(select coalesce(jsonb_agg(enterprise_ai_native_permission_route(value)
                        order by enterprise_ai_native_permission_route(value)),'[]'::jsonb) from jsonb_array_elements(d.models)))
            """, Boolean.class, Long.valueOf(personId), Long.valueOf(department))));
    }

    private record CatalogEmployee(String id, String department, String team, String gatewayUser, Map<String, Object> session) {
        String token() { return session.get("token").toString(); }
        String key() { return map(session.get("modelCredential")).get("key").toString(); }
    }

    private void verifyNativeCatalogLifecycle(String admin, JdbcTemplate nativeJdbc, String original, String group,
                                              String credential, CatalogEmployee allowed) throws Exception {
        assertTrue(litellm.getLogs().contains("DASWORK_SESSION_SYNTHETIC_READY"));
        var denied = catalogEmployee(admin, allowed.department(), allowed.team(), "catalog.denied");
        var savedKeys = sessionKeys(nativeJdbc, allowed.gatewayUser());
        String groupId = deployment(admin, original).get("enterpriseGroupId").toString();

        changeGrant(admin, CATALOG + "/grants/ENTERPRISE/1", "EXPLICIT", List.of(groupId), List.of());
        changeGrant(admin, CATALOG + "/grants/USER/" + denied.id(), "INHERIT", List.of(), List.of(groupId));
        var upstreamSecret = SYNTHETIC_UPSTREAM_KEY;
        var listedCredentials = data("GET", CATALOG + "/credentials", admin, null, true);
        assertTrue(((List<?>) listedCredentials.get("items")).stream().map(NativeManagementPublicHttpIT::map)
            .map(row -> map(row.get("credential"))).anyMatch(row -> credential.equals(row.get("name")) && "DB".equals(row.get("source"))));
        assertFalse(JSON.writeValueAsString(listedCredentials).contains(upstreamSecret));
        assertFalse(JSON.writeValueAsString(listedCredentials).contains("****"));

        String sibling = "native-catalog-sibling";
        assertEquals(List.of(sibling), createDeployments(admin, nativeDeployment(sibling, group, credential)).get("completed"));
        var createdDeployment = deployment(admin, sibling);
        assertFalse((Boolean) createdDeployment.get("paused"));
        assertEquals(true, createdDeployment.get("useChatCompletions"));
        assertEquals(groupId, createdDeployment.get("enterpriseGroupId"));
        var defaults = data("GET", "/enterprise/ai/default-model", admin, null, false);
        var proposal = Map.of("action", "DEFAULT_SET", "targetId", "1", "expectedVersion", defaults.get("version"),
            "proposed", Map.of("modelId", groupId));
        var impact = data("POST", "/enterprise/ai/impacts:preview", admin, proposal, false);
        assertEquals(groupId, data("PUT", "/enterprise/ai/default-model", admin,
            mutation(Map.of("expectedVersion", defaults.get("version"), "previewId", impact.get("previewId"), "modelId", groupId)),
            false).get("modelId"));
        assertEquals(groupId, awaitDesktopRoute(allowed, group).get("defaultModelId"));
        var response = assertCanRespond(allowed, group);
        assertBlocked(denied, group);
        assertFalse(desktopRoutes(denied).contains(group));
        String callId = response.headers().firstValue("x-litellm-call-id").orElseThrow();
        String spendQuery = "select spend from \"LiteLLM_SpendLogs\" where litellm_call_id=?";
        var spend = await(() -> nativeJdbc.queryForList(spendQuery, BigDecimal.class, callId),
            found -> !found.isEmpty()).getFirst();
        assertEquals(new BigDecimal("0.0000400000"), spend.setScale(10, java.math.RoundingMode.HALF_EVEN));

        routing(admin, sibling, true);
        assertFalse(nativeVisible(group));
        assertFalse(desktopRoutes(allowed).contains(group));
        assertNull(data("GET", "/desktop/ai/models", allowed.token(), null, false).get("defaultModelId"));
        String embedding = "native-catalog-embedding";
        assertEquals(List.of(embedding), createDeployments(admin, Map.of("model_name", group,
            "model_info", Map.of("id", embedding, "mode", "embedding"),
            "litellm_params", Map.of("model", "openai/text-embedding-3-small", "litellm_credential_name", credential))).get("completed"));
        assertTrue(nativeVisible(group));
        assertFalse(desktopRoutes(allowed).contains(group));
        routing(admin, original, false);
        assertEquals(groupId, awaitDesktopRoute(allowed, group).get("defaultModelId"));
        untilDrained("DELETE", DEPLOYMENTS + "/" + embedding, admin, Map.of("reason", "删除组内嵌入部署"));
        routing(admin, sibling, false);
        routing(admin, original, true);
        assertTrue(nativeVisible(group));
        assertCanRespond(allowed, group);

        var split = "native-catalog-split";
        routing(admin, original, false);
        String discarded = "native-catalog-discarded";
        var pending = request("PATCH", DEPLOYMENTS + "/" + sibling, admin, editModel(discarded), true);
        assertEquals("NATIVE_GROUP_DRAINING", pending.body().get("errorCode"), pending.body().toString());
        assertEquals(discarded, deployment(admin, sibling).get("pendingRename"));
        assertEquals(200, request("DELETE", DEPLOYMENTS + "/" + sibling + "/pending-rename", admin,
            Map.of("reason", "取消未发送的改名", "destination", discarded), true).status());
        assertEquals(group, deployment(admin, sibling).get("group"));
        assertEquals(groupId, awaitDesktopRoute(allowed, group).get("defaultModelId"));

        untilDrained("PATCH", DEPLOYMENTS + "/" + sibling, admin, editModel(split));
        assertDenied(allowed, split);
        assertBlocked(denied, split);
        assertEquals(groupId, deployment(admin, original).get("enterpriseGroupId"));
        assertNotEquals(groupId, deployment(admin, sibling).get("enterpriseGroupId"));
        assertCanRespond(allowed, group);
        assertModelDenied(inference(allowed, split));
        untilDrained("PATCH", DEPLOYMENTS + "/" + sibling, admin, editModel(group));
        assertEquals(groupId, deployment(admin, sibling).get("enterpriseGroupId"));
        assertCanRespond(allowed, group);

        String wildcard = "native-catalog-hidden-*";
        untilDrained("PATCH", DEPLOYMENTS + "/" + sibling, admin, editModel(wildcard));
        var hidden = deployment(admin, sibling);
        assertEquals(wildcard, hidden.get("group"));
        assertNull(hidden.get("enterpriseGroupId"));
        assertEquals(groupId, deployment(admin, original).get("enterpriseGroupId"));
        assertEquals(groupId, awaitDesktopRoute(allowed, group).get("defaultModelId"));
        untilDrained("PATCH", DEPLOYMENTS + "/" + sibling, admin, editModel(group));

        untilDrained("DELETE", DEPLOYMENTS + "/" + original, admin, Map.of("reason", "删除组内一个部署"));
        assertEquals(groupId, deployment(admin, sibling).get("enterpriseGroupId"));
        String renamed = "native-catalog-renamed";
        untilDrained("PATCH", DEPLOYMENTS + "/" + sibling, admin, editModel(renamed));
        assertBlocked(denied, renamed);
        assertEquals(groupId, deployment(admin, sibling).get("enterpriseGroupId"));
        assertEquals(groupId, awaitDesktopRoute(allowed, renamed).get("defaultModelId"));
        assertCanRespond(allowed, renamed);
        untilDrained("DELETE", DEPLOYMENTS + "/" + sibling, admin, Map.of("reason", "删除组的最后一个部署"));
        String recreated = UUID.randomUUID().toString();
        var replacement = nativeDeployment(recreated, renamed, credential);
        var recreatedGroup = await(() -> createDeployments(admin, replacement), result -> {
            if (result.get("failure") == null) return true;
            assertEquals("NATIVE_GROUP_DRAINING", map(result.get("failure")).get("code"), result.toString());
            assertEquals(List.of(), result.get("completed"));
            return false;
        });
        assertEquals(List.of(recreated), recreatedGroup.get("completed"));
        String newGroup = deployment(admin, recreated).get("enterpriseGroupId").toString();
        assertNotEquals(groupId, newGroup);
        assertBlocked(allowed, renamed);
        var recreatedCatalog = awaitDesktopCatalog(allowed, catalog -> true);
        assertFalse(routes(recreatedCatalog).contains(renamed));
        assertNull(recreatedCatalog.get("defaultModelId"));

        String enterpriseGrant = CATALOG + "/grants/ENTERPRISE/1";
        var grant = map(data("GET", enterpriseGrant, admin, null, true).get("rules"));
        var changed = request("PUT", enterpriseGrant, admin, mutation(Map.of("mode", "EXPLICIT", "allow", List.of(newGroup),
            "deny", List.of(), "expectedVersion", grant.get("version"))), true);
        assertEquals(202, changed.status(), changed.body().toString());
        awaitOperation(admin, map(changed.body().get("data")).get("operationId").toString(), "SUCCEEDED");
        // The deny protects the retired identity. The new group becomes available only under the new explicit grant.
        assertCanRespond(allowed, renamed);
        assertCanRespond(denied, renamed);
        var sameKeys = sessionKeys(nativeJdbc, allowed.gatewayUser());
        for (var entry : savedKeys.entrySet()) {
            assertEquals(entry.getValue().get("token"), sameKeys.get(entry.getKey()).get("token"));
            assertEquals(entry.getValue().get("expires"), sameKeys.get(entry.getKey()).get("expires"));
        }
        assertEquals(spend, nativeJdbc.queryForObject(spendQuery, BigDecimal.class, callId));

        String successful = UUID.randomUUID().toString(), rejected = UUID.randomUUID().toString(), skipped = UUID.randomUUID().toString();
        var invalid = Map.of("model_name", "native-catalog-invalid", "model_info", Map.of("id", rejected),
            "litellm_params", Map.of("model", "openai/gpt-4o-mini", "rpm", "invalid"));
        var batch = createDeployments(admin, nativeDeployment(successful, "native-catalog-mixed", credential), invalid,
            nativeDeployment(skipped, "native-catalog-skipped", credential));
        assertEquals(List.of(successful), batch.get("completed"));
        assertEquals(2, ((Number) map(batch.get("failure")).get("index")).intValue());
        assertEquals(0L, nativeJdbc.queryForObject("select count(*) from \"LiteLLM_ProxyModelTable\" where model_id in (?,?)", Long.class, rejected, skipped));
        assertTrue(nativeVisible("native-catalog-mixed"));
        assertEquals(Set.of("DB", "CONFIG"), new HashSet<>(((List<?>) data("GET", DEPLOYMENTS, admin, null, true).get("items")).stream()
            .map(NativeManagementPublicHttpIT::map).filter(row -> "native-catalog-mixed".equals(row.get("group"))).map(row -> row.get("source")).toList()));

        String lost = UUID.randomUUID().toString();
        int faults = FAULTS.count();
        FAULTS.loseCreationAcknowledgment(lost);
        var unknown = createDeployments(admin, nativeDeployment(lost, "native-catalog-lost", credential));
        assertEquals("NATIVE_RESULT_UNKNOWN", map(unknown.get("failure")).get("code"));
        assertEquals(lost, map(unknown.get("failure")).get("deployment"));
        assertEquals(faults + 1, FAULTS.count());
        assertEquals(lost, deployment(admin, lost).get("id"));
        assertEquals("NATIVE_DEPLOYMENT_ID_IN_USE", map(createDeployments(admin, nativeDeployment(lost, "native-catalog-lost", credential)).get("failure")).get("code"));
        assertEquals(1L, nativeJdbc.queryForObject("select count(*) from \"LiteLLM_ProxyModelTable\" where model_id=?", Long.class, lost));

        verifyNativeCredentialWrites(admin, lost);
        verifyDepartmentAndImport(admin, nativeJdbc, allowed, newGroup, renamed);

        String otherRoute = "native-catalog-unrelated";
        String otherDeployment = UUID.randomUUID().toString();
        assertEquals(List.of(otherDeployment), createDeployments(admin, nativeDeployment(otherDeployment, otherRoute, credential)).get("completed"));
        String otherGroup = deployment(admin, otherDeployment).get("enterpriseGroupId").toString();
        changeGrant(admin, enterpriseGrant, "EXPLICIT", List.of(newGroup, otherGroup), List.of());
        assertAll("Standard deployment authorization and recovery",
            () -> verifyFirstTeamReadback(admin, nativeJdbc, otherGroup, otherRoute),
            () -> verifyRenameWhileUnrelatedTeamIsPending(admin, allowed, recreated, renamed, otherGroup),
            () -> verifyGrantRevocationWithOriginalKey(admin, nativeJdbc, allowed, otherRoute));
    }

    private void verifyFirstTeamReadback(String admin, JdbcTemplate nativeJdbc, String group, String route) throws Exception {
        String department = departmentWithUnrelatedGrant(admin, "LOST-TEAM-REPLY", group);
        int faults = FAULTS.count();
        var mapping = provision(admin, "DEPARTMENT", department, row ->
            FAULTS.firstTeamUpdate(row.get("teamId").toString(), NativeHttpFaults.Fault.LOSE_ACK));
        String team = mapping.get("teamId").toString();
        await(() -> FAULTS.count() == faults + 1 && "UNKNOWN".equals(teamAccessState(team)));
        assertEquals(Boolean.FALSE, nativeJdbc.queryForObject("""
            select blocked from "LiteLLM_TeamTable" where team_id=? and models=array[?]::text[]
            """, Boolean.class, team, route));

        String login = "team.readback.employee";
        var person = addCatalogEmployee(admin, department, login);
        String id = person.get("id").toString();
        String user = provision(admin, "USER", id).get("nativeId").toString();
        String password = activateCatalogEmployee(admin, login, person);
        var projection = application.getBean(NativeModelPermissionRepository.class);
        await(() -> projection.desired(new Subject(SubjectType.USER, id)).isPresent());
        var employee = new CatalogEmployee(id, department, team, user, desktopLogin(login, password));
        assertEquals("APPLIED", teamAccessState(team));
        assertEquals(1, FAULTS.teamUpdates(team), "The missing Team outcome must be read back without a second write");
        assertCanRespond(employee, route);
    }

    private void verifyRenameWhileUnrelatedTeamIsPending(String admin, CatalogEmployee allowed, String deployment,
                                                        String original, String group) throws Exception {
        String department = departmentWithUnrelatedGrant(admin, "UNRELATED-TEAM", group);
        var mapping = provision(admin, "DEPARTMENT", department, row ->
            FAULTS.firstTeamUpdate(row.get("teamId").toString(), NativeHttpFaults.Fault.REJECT_REQUEST));
        String team = mapping.get("teamId").toString();
        await(() -> "FAILED".equals(teamAccessState(team)));
        assertCanRespond(allowed, original);
        String renamed = original + "-drained";
        untilDrained("PATCH", DEPLOYMENTS + "/" + deployment, admin, editModel(renamed));
        assertEquals("FAILED", teamAccessState(team));
        assertFalse(nativeVisible(original));
        assertCanRespond(allowed, renamed);
    }

    private void verifyGrantRevocationWithOriginalKey(String admin, JdbcTemplate nativeJdbc, CatalogEmployee allowed,
                                                      String route) throws Exception {
        assertCanRespond(allowed, route);
        String alias = "dw-session-" + allowed.session().get("sessionRef");
        var before = sessionKeys(nativeJdbc, allowed.gatewayUser()).get(alias);
        String userGrant = CATALOG + "/grants/USER/" + allowed.id();
        int faults = FAULTS.count();
        FAULTS.next(allowed.session().get("sessionRef").toString(), NativeHttpFaults.Fault.REJECT_HANDSHAKE, 3);
        var revocation = setGrant(admin, userGrant, "EXPLICIT", List.of(), List.of());
        assertEquals(202, revocation.status());
        String revocationId = map(revocation.body().get("data")).get("operationId").toString();
        var waiting = awaitOperation(admin, revocationId, "RECOVERY_REQUIRED");
        assertEquals("NATIVE_REQUEST_NOT_SENT", map(waiting.get("error")).get("code"));
        assertEquals(faults + 3, FAULTS.count());
        assertTrue(((List<?>) waiting.get("allowedActions")).contains("RETRY"));
        assertEquals(202, request("POST", "/enterprise/ai/operations/" + revocationId + "/recover", admin,
            mutation(Map.of("mode", "RETRY", "expectedVersion", waiting.get("version"))), false).status());
        awaitOperation(admin, revocationId, "SUCCEEDED");
        assertBlocked(allowed, route);
        var blocked = sessionKeys(nativeJdbc, allowed.gatewayUser()).get(alias);
        assertEquals(before.get("token"), blocked.get("token"));
        assertEquals(before.get("expires"), blocked.get("expires"));

        changeGrant(admin, userGrant, "INHERIT", List.of(), List.of());
        assertCanRespond(allowed, route);
        String incomplete = data("POST", "/enterprise/departments", admin, mutation(Map.of("code", "NOT-PROVISIONED",
            "name", "尚未开通原生 Team", "parentId", allowed.department())), false).get("id").toString();
        var person = addCatalogEmployee(admin, incomplete, "incomplete.department.employee");
        String user = provision(admin, "USER", person.get("id").toString()).get("nativeId").toString();
        activateCatalogEmployee(admin, "incomplete.department.employee", person);
        assertTrue(sessionKeys(nativeJdbc, user).isEmpty());

        var accepted = setGrant(admin, CATALOG + "/grants/DEPARTMENT/" + allowed.department(), "EXPLICIT", List.of(), List.of());
        assertEquals(202, accepted.status());
        String id = map(accepted.body().get("data")).get("operationId").toString();
        var outcome = await(() -> data("GET", "/enterprise/ai/operations/" + id, admin, null, false),
            operation -> !Set.of("ACCEPTED", "RUNNING").contains(operation.get("state")));
        var response = inference(allowed, route);
        assertEquals("SUCCEEDED", outcome.get("state"),
            () -> "Department revocation ended in " + outcome.get("state") + ", error " + outcome.get("error")
                + ", the original Key returned HTTP " + response.statusCode());
        assertBlocked(response);
        var after = sessionKeys(nativeJdbc, allowed.gatewayUser()).get(alias);
        assertEquals(before.get("token"), after.get("token"));
        assertEquals(before.get("expires"), after.get("expires"));
    }

    private String departmentWithUnrelatedGrant(String admin, String code, String group) throws Exception {
        String department = data("POST", "/enterprise/departments", admin,
            mutation(Map.of("code", code, "name", code)), false).get("id").toString();
        var response = setGrant(admin, CATALOG + "/grants/DEPARTMENT/" + department, "EXPLICIT", List.of(group), List.of());
        assertEquals(200, response.status(), response.body().toString());
        return department;
    }

    private String teamAccessState(String team) {
        return jdbc.queryForObject("select team_access_state from enterprise_ai_native_subject where team_id=?", String.class, team);
    }

    private void changeGrant(String admin, String path, String mode, List<String> allow, List<String> deny) throws Exception {
        var changed = setGrant(admin, path, mode, allow, deny);
        assertEquals(202, changed.status(), changed.body().toString());
        awaitOperation(admin, map(changed.body().get("data")).get("operationId").toString(), "SUCCEEDED");
    }

    private Response setGrant(String admin, String path, String mode, List<String> allow, List<String> deny) throws Exception {
        var rules = map(data("GET", path, admin, null, true).get("rules"));
        return request("PUT", path, admin,
            mutation(Map.of("mode", mode, "allow", allow, "deny", deny, "expectedVersion", rules.get("version"))), true);
    }

    private void verifyNativeCredentialWrites(String admin, String deployment) throws Exception {
        String name = "native-catalog-managed";
        String path = CATALOG + "/credentials";
        var create = Map.of("reason", "原生具名凭证管理", "input", Map.of("credential_name", name,
            "credential_info", Map.of("custom_llm_provider", "openai"), "credential_values", Map.of("api_key", SYNTHETIC_UPSTREAM_KEY)));
        assertEquals(200, request("POST", path, admin, create, true).status());
        String byName = path + "?name=" + name;
        assertEquals(200, request("PATCH", byName, admin, Map.of("reason", "保留原认证内容", "input", Map.of("display_name", "验收共享凭证")), true).status());
        var bind = Map.of("reason", "按网关凭证名改绑", "input", Map.of("litellm_params", Map.of("litellm_credential_name", name)));
        assertEquals(200, request("PATCH", DEPLOYMENTS + "/" + deployment, admin, bind, true).status());
        var observed = data("GET", path + "/observation?name=" + name, admin, null, true);
        var metadata = map(observed.get("credential"));
        assertEquals("验收共享凭证", metadata.get("displayName"));
        assertEquals(List.of(deployment), observed.get("deployments"));
        assertFalse(JSON.writeValueAsString(observed).contains(SYNTHETIC_UPSTREAM_KEY));
        assertEquals(200, request("DELETE", byName, admin, Map.of("reason", "按固定版原生删除行为"), true).status());
        assertEquals(404, request("GET", path + "/observation?name=" + name, admin, null, true).status());
        assertEquals(name, deployment(admin, deployment).get("credential"));
    }

    private void verifyDepartmentAndImport(String admin, JdbcTemplate nativeJdbc, CatalogEmployee allowed,
                                           String groupId, String route) throws Exception {
        String restricted = data("POST", "/enterprise/departments", admin,
            mutation(Map.of("code", "RESTRICTED", "name", "限制分部")), false).get("id").toString();
        provision(admin, "DEPARTMENT", restricted);
        var grantPath = CATALOG + "/grants/DEPARTMENT/" + restricted;
        var grant = map(data("GET", grantPath, admin, null, true).get("rules"));
        var restrictedGrant = request("PUT", grantPath, admin, mutation(Map.of("mode", "INHERIT", "allow", List.of(),
            "deny", List.of(groupId), "expectedVersion", grant.get("version"))), true);
        assertEquals(202, restrictedGrant.status());
        awaitOperation(admin, map(restrictedGrant.body().get("data")).get("operationId").toString(), "SUCCEEDED");

        var child = data("POST", "/enterprise/departments", admin, mutation(Map.of("code", "MOVED-CHILD", "name", "限制分部的子部门",
            "parentId", restricted)), false);
        String childId = child.get("id").toString();
        String team = provision(admin, "DEPARTMENT", childId).get("teamId").toString();
        var employee = catalogEmployee(admin, childId, team, "department.move");
        var initialKeys = sessionKeys(nativeJdbc, employee.gatewayUser());
        var employeeAlias = "dw-session-" + employee.session().get("sessionRef");
        String fingerprint = initialKeys.get(employeeAlias).get("token").toString();
        assertBlocked(employee, route);
        assertEquals(true, nativeJdbc.queryForObject("select blocked from \"LiteLLM_TeamTable\" where team_id=?", Boolean.class, team));

        FAULTS.next(fingerprint, NativeHttpFaults.Fault.REJECT_REQUEST, 1);
        var accepted = request("PUT", "/enterprise/departments/" + childId, admin,
            mutation(Map.of("parentId", allowed.department(), "name", "应还原的分部", "expectedVersion", child.get("version"))), false);
        assertEquals(202, accepted.status(), accepted.body().toString());
        String move = map(accepted.body().get("data")).get("operationId").toString();
        var restored = awaitOperation(admin, move, "FAILED");
        assertEquals("1", jdbc.queryForObject("select write_steps->?->>'writes' from enterprise_ai_operation where id=?::uuid", String.class, "TEAM:" + childId, move));
        var compensation = map(restored.get("writeRecovery")).get("compensationId").toString();
        awaitOperation(admin, compensation, "SUCCEEDED");
        assertEquals("1", jdbc.queryForObject("select write_steps->?->>'writes' from enterprise_ai_operation where id=?::uuid", String.class, "TEAM:" + childId, compensation));
        assertEquals(restricted, department(admin, childId).get("parentId"));
        assertEquals("限制分部的子部门", department(admin, childId).get("name"));
        assertKeys(initialKeys, sessionKeys(nativeJdbc, employee.gatewayUser()), team, true);
        assertBlocked(employee, route);

        byte[] workbook;
        try (var file = new XSSFWorkbook(); var output = new ByteArrayOutputStream()) {
            var sheet = file.createSheet("departments");
            var values = List.of(List.of("code", "name", "parentCode"),
                List.of("MOVED-CHILD", "失败后还原的导入行", "TRANSFER-OLD"),
                List.of("TRANSFER-NEXT", "独立成功的导入行", ""));
            for (int row = 0; row < values.size(); row++) {
                var cells = sheet.createRow(row);
                for (int col = 0; col < values.get(row).size(); col++) cells.createCell(col).setCellValue(values.get(row).get(col));
            }
            file.write(output);
            workbook = output.toByteArray();
        }
        var preview = previewDepartments(admin, workbook);
        assertEquals("VALIDATED", preview.get("state"), preview.toString());
        var importPath = "/enterprise/imports/" + preview.get("batchId");
        var command = mutation(Map.of("expectedVersion", preview.get("version")));
        FAULTS.next(fingerprint, NativeHttpFaults.Fault.REJECT_REQUEST, 1);
        var committed = request("POST", importPath + "/commit", admin, command, false);
        assertEquals(202, committed.status(), committed.body().toString());
        var imported = (List<?>) map(committed.body().get("data")).get("rows");
        String rowOperation = map(imported.getFirst()).get("operationId").toString();
        assertEquals("SAVED", map(imported.getLast()).get("state"));
        awaitOperation(admin, rowOperation, "FAILED");
        var batch = map(data("GET", importPath, admin, null, false).get("result"));
        assertEquals(1, map(batch.get("counts")).get("updated"));
        assertEquals(1, map(batch.get("counts")).get("failedRestored"));
        var rows = (List<?>) batch.get("rows");
        assertEquals("FAILED_RESTORED", map(rows.getFirst()).get("state"));
        assertEquals(rowOperation, map(rows.getFirst()).get("operationId"));
        assertEquals("SAVED", map(rows.getLast()).get("state"));
        assertEquals("独立成功的导入行", department(admin, map(rows.getLast()).get("id").toString()).get("name"));
        assertEquals(restricted, department(admin, childId).get("parentId"));
        assertEquals(batch, data("POST", importPath + "/commit", admin, command, false));
        assertKeys(initialKeys, sessionKeys(nativeJdbc, employee.gatewayUser()), team, true);
    }

    private Map<String, Object> department(String admin, String id) throws Exception {
        return ((List<?>) data("GET", "/enterprise/departments", admin, null, false).get("items")).stream()
            .map(NativeManagementPublicHttpIT::map).filter(row -> id.equals(row.get("id"))).findFirst().orElseThrow();
    }

    private Map<String, Object> previewDepartments(String admin, byte[] workbook) throws Exception {
        var boundary = "daswork-import-" + UUID.randomUUID();
        var body = HttpRequest.BodyPublishers.concat(
            HttpRequest.BodyPublishers.ofString("--" + boundary + "\r\nContent-Disposition: form-data; name=\"file\"; filename=\"departments.xlsx\"\r\n"
                + "Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet\r\n\r\n", StandardCharsets.US_ASCII),
            HttpRequest.BodyPublishers.ofByteArray(workbook), HttpRequest.BodyPublishers.ofString("\r\n--" + boundary + "--\r\n"));
        var request = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + "/enterprise/imports/preview?kind=DEPARTMENTS&mode=UPDATE"))
            .timeout(Duration.ofSeconds(30)).header("Authorization", "Bearer " + admin).header("clientid", "enterprise-web")
            .header("Content-Type", "multipart/form-data; boundary=" + boundary).POST(body).build();
        var response = http.send(request, HttpResponse.BodyHandlers.ofString());
        assertEquals(200, response.statusCode(), response.body());
        return map(map(JSON.readValue(response.body(), Map.class)).get("data"));
    }

    private CatalogEmployee catalogEmployee(String admin, String department, String team, String login) throws Exception {
        var person = addCatalogEmployee(admin, department, login);
        String id = person.get("id").toString();
        String nativeUser = provision(admin, "USER", id).get("nativeId").toString();
        String password = activateCatalogEmployee(admin, login, person);
        awaitCurrentSessionScope(id, department);
        return new CatalogEmployee(id, department, team, nativeUser, desktopLogin(login, password));
    }

    private Map<String, Object> addCatalogEmployee(String admin, String department, String login) throws Exception {
        return data("POST", "/enterprise/people", admin,
            mutation(Map.of("login", login, "name", "目录验收员工", "departmentId", department)), false);
    }

    private String activateCatalogEmployee(String admin, String login, Map<String, Object> person) throws Exception {
        var claim = data("POST", "/enterprise/deliveries/" + person.get("deliveryId") + "/claim", admin, Map.of(), false);
        Object initial = map(((List<?>) claim.get("items")).getFirst()).get("credential");
        var pending = data("POST", "/desktop/auth/login", null, Map.of("login", login, "password", initial), false);
        var password = "目录员工验收!9Qv2rYt4";
        data("POST", "/desktop/auth/change-password", pending.get("token").toString(),
            Map.of("password", password, "confirmPassword", password, "commandId", UUID.randomUUID().toString()), false);
        return password;
    }

    private Response untilDrained(String method, String path, String admin, Object body) throws Exception {
        return await(() -> request(method, path, admin, body, true), result -> {
            if (result.status() == 200) return true;
            assertEquals("NATIVE_GROUP_DRAINING", result.body().get("errorCode"), result.body().toString());
            return false;
        });
    }

    private static Map<String, Object> editModel(String group) {
        return Map.of("reason", "按原生 ID 编辑调用名", "input", Map.of("model_name", group,
            "litellm_params", Map.of(), "model_info", Map.of()));
    }

    private static Map<String, Object> nativeDeployment(String id, String group, String credential) {
        return Map.of("model_name", group, "model_info", Map.of("id", id, "mode", "chat"),
            "litellm_params", Map.of("model", "openai/gpt-4o-mini", "api_base", "https://api.provider.test/v1",
                "use_chat_completions_api", true, "litellm_credential_name", credential,
                "input_cost_per_token", 0.000002, "output_cost_per_token", 0.000004));
    }

    @SafeVarargs
    private final Map<String, Object> createDeployments(String admin, Map<String, Object>... inputs) throws Exception {
        return data("POST", DEPLOYMENTS, admin, Map.of("deployments", List.of(inputs), "reason", "按原生顺序保存部署"), true);
    }

    private Map<String, Object> deployment(String admin, String id) throws Exception {
        return ((List<?>) data("GET", DEPLOYMENTS, admin, null, true).get("items")).stream().map(NativeManagementPublicHttpIT::map)
            .filter(row -> id.equals(row.get("id"))).findFirst().orElseThrow();
    }

    private void routing(String admin, String id, boolean pause) throws Exception {
        assertEquals(200, request("PUT", DEPLOYMENTS + "/" + id + "/routing", admin, Map.of("paused", pause, "reason", "验证原生暂停恢复"), true).status());
        assertEquals(pause, deployment(admin, id).get("paused"));
    }

    private List<?> desktopRoutes(CatalogEmployee employee) throws Exception {
        return routes(data("GET", "/desktop/ai/models", employee.token(), null, false));
    }

    private Map<String, Object> awaitDesktopRoute(CatalogEmployee employee, String group) throws Exception {
        return awaitDesktopCatalog(employee, catalog -> routes(catalog).contains(group));
    }

    private Map<String, Object> awaitDesktopCatalog(CatalogEmployee employee,
                                                     java.util.function.Predicate<Map<String, Object>> ready) throws Exception {
        var response = await(() -> request("GET", "/desktop/ai/models", employee.token(), null, false), result -> {
            if (result.status() == 200) return ready.test(map(result.body().get("data")));
            assertEquals(409, result.status());
            assertEquals("NATIVE_PERMISSION_SOURCE_UNAVAILABLE", result.body().get("errorCode"));
            return false;
        });
        return map(response.body().get("data"));
    }

    private static List<?> routes(Map<String, Object> catalog) {
        return ((List<?>) catalog.get("models")).stream().map(NativeManagementPublicHttpIT::map).map(row -> row.get("route")).toList();
    }

    private boolean nativeVisible(String group) throws Exception {
        var response = nativeRequest("GET", "/v1/models", MASTER, null);
        assertEquals(200, response.statusCode());
        return ((List<?>) map(JSON.readValue(response.body(), Map.class)).get("data")).stream().map(NativeManagementPublicHttpIT::map)
            .anyMatch(row -> group.equals(row.get("id")));
    }

    private HttpResponse<String> assertCanRespond(CatalogEmployee employee, String group) throws Exception {
        awaitDesktopRoute(employee, group);
        await(() -> Boolean.TRUE.equals(jdbc.queryForObject("""
            select exists(select 1 from enterprise_ai_session_key k where k.session_ref=?::uuid
                and (k.access_state is null or k.access_state='APPLIED')
                and jsonb_exists(coalesce(k.access_applied,k.specification)->'routes', ?))
            """, Boolean.class, employee.session().get("sessionRef"), group)));
        var response = inference(employee, group);
        assertEquals(200, response.statusCode(), response.body());
        assertTrue(response.body().contains("session-chain-ok"), response.body());
        return response;
    }

    private void assertDenied(CatalogEmployee employee, String group) throws Exception {
        var response = inference(employee, group);
        if (response.statusCode() == 401) assertBlocked(response);
        else assertModelDenied(response);
    }

    private void assertBlocked(CatalogEmployee employee, String group) throws Exception {
        assertBlocked(inference(employee, group));
    }

    private void assertBlocked(HttpResponse<String> response) throws Exception {
        assertEquals(401, response.statusCode(), response.body());
        var error = map(map(JSON.readValue(response.body(), Map.class)).get("error"));
        assertEquals("auth_error", error.get("type"));
        assertTrue(error.get("message").toString().contains("Key is blocked"));
    }

    private void assertModelDenied(HttpResponse<String> response) throws Exception {
        assertEquals(403, response.statusCode(), response.body());
        var error = map(map(JSON.readValue(response.body(), Map.class)).get("error"));
        assertTrue(Set.of("team_model_access_denied", "key_model_access_denied").contains(error.get("type")), response.body());
    }

    private HttpResponse<String> inference(CatalogEmployee employee, String group) throws Exception {
        return nativeRequest("POST", "/v1/responses", employee.key(), Map.of("model", group, "input", "verify the original session key"));
    }

    private static HttpResponse<String> nativeRequest(String method, String path, String key, Map<String, ?> body) throws Exception {
        try (var client = TLS.client(null)) {
            return client.send(HttpRequest.newBuilder(nativeOrigin().resolve(path)).timeout(Duration.ofSeconds(30))
                .header("Authorization", "Bearer " + key).header("Content-Type", "application/json")
                .method(method, body == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString(JSON.writeValueAsString(body))).build(),
                HttpResponse.BodyHandlers.ofString());
        }
    }

    private Map<String, Object> desktopLogin(String login, String password) throws Exception {
        var result = data("POST", "/desktop/auth/login", null, Map.of("login", login, "password", password), false);
        var credential = map(result.get("modelCredential"));
        assertEquals("READY", credential.get("state"), () -> "Desktop Key delivery: " + credential.get("reasonCode"));
        assertNotNull(credential.get("key"));
        return result;
    }

    private Map<String, Object> provision(String admin, String type, String id) throws Exception {
        return provision(admin, type, id, row -> { });
    }

    private Map<String, Object> provision(String admin, String type, String id,
                                          Consumer<Map<String, Object>> beforeProvision) throws Exception {
        String base = "/enterprise/ai/native-subjects";
        var created = request("POST", base, admin, versioned(Map.of("subject", type, "subjectId", id, "initialBudgetAction", "REMOVE")), true);
        assertEquals(201, created.status(), () -> "Provision " + type + ": " + created.body().get("errorCode"));
        var row = map(created.body().get("data"));
        beforeProvision.accept(row);
        String path = base + "/" + row.get("id");
        var submitted = request("POST", path + ":provision", admin, versioned(Map.of("expectedVersion", row.get("version"))), true);
        assertEquals(202, submitted.status(), () -> "Provision " + type + ": " + submitted.body().get("errorCode"));
        return await(() -> {
            var actual = map(data("GET", path, admin, null, true).get("subject"));
            return "VERIFIED".equals(actual.get("state")) ? actual : null;
        }, Objects::nonNull);
    }

    private Map<String, Object> movePayload(String admin, String path, String department, String name) throws Exception {
        return mutation(Map.of("expectedVersion", data("GET", path, admin, null, false).get("version"), "departmentId", department,
            "name", name, "postIds", List.of()));
    }

    private String submitTransfer(String admin, String path, Map<String, Object> command) throws Exception {
        var response = request("PUT", path, admin, command, false);
        assertEquals(202, response.status(), () -> "Transfer admission: " + response.body().get("errorCode"));
        return map(response.body().get("data")).get("operationId").toString();
    }

    private Map<String, Object> awaitOperation(String admin, String id, String state) throws Exception {
        return await(() -> data("GET", "/enterprise/ai/operations/" + id, admin, null, false),
            operation -> {
                String current = operation.get("state").toString();
                if (state.equals(current)) return true;
                assertTrue(Set.of("ACCEPTED", "RUNNING").contains(current), () -> "Operation " + id + " expected " + state + " and reached " + operation);
                return false;
            });
    }

    private static NavigableMap<String, Map<String, Object>> sessionKeys(JdbcTemplate nativeJdbc, String user) {
        var keys = new TreeMap<String, Map<String, Object>>();
        nativeJdbc.queryForList("""
            select key_alias, token, team_id, expires, models::text, blocked, metadata->'tags' as tags from "LiteLLM_VerificationToken" where user_id=?
            """, user).forEach(row -> keys.put(row.get("key_alias").toString(), row));
        return keys;
    }

    private static void assertKeys(Map<String, Map<String, Object>> before, Map<String, Map<String, Object>> after, String team, boolean previous) {
        assertEquals(before.keySet(), after.keySet());
        before.forEach((key, old) -> {
            var current = after.get(key);
            assertEquals(team, current.get("team_id"));
            for (String field : List.of("token", "expires", "models", "blocked")) assertEquals(old.get(field), current.get(field), field);
            if (previous) assertEquals(old.get("tags"), current.get("tags"));
            else assertNotEquals(old.get("tags"), current.get("tags"));
        });
    }

    private static void assertMembership(JdbcTemplate nativeJdbc, String user, String team, long count) {
        assertEquals(count, nativeJdbc.queryForObject("select count(*) from \"LiteLLM_TeamMembership\" where user_id=? and team_id=?", Long.class, user, team));
    }

    @FunctionalInterface private interface Check<T> { T read() throws Exception; }

    private static void await(Check<Boolean> check) throws Exception { await(check, Boolean.TRUE::equals); }

    private static <T> T await(Check<T> check, java.util.function.Predicate<T> condition) throws Exception {
        long deadline = System.nanoTime() + Duration.ofSeconds(40).toNanos();
        do {
            T value = check.read();
            if (condition.test(value)) return value;
            Thread.sleep(250);
        } while (System.nanoTime() < deadline);
        throw new AssertionError("Timed out waiting for the isolated business operation");
    }

    private Response request(String method,String path,String token,Object body,boolean nativeContract) throws Exception {
        var input=HttpRequest.newBuilder(URI.create("http://127.0.0.1:"+port+path)).timeout(Duration.ofSeconds(60)).header("Content-Type","application/json").header("clientid","enterprise-web");
        if(token!=null)input.header("Authorization","Bearer "+token);if(nativeContract)input.header("X-Daswork-AI-Contract","LITELLM_NATIVE_V1");
        var raw=http.send(input.method(method,body==null?HttpRequest.BodyPublishers.noBody():HttpRequest.BodyPublishers.ofString(JSON.writeValueAsString(body))).build(),HttpResponse.BodyHandlers.ofString());
        var decoded=map(JSON.readValue(raw.body(),Map.class));if(raw.statusCode()>=400)assertEquals(raw.headers().firstValue("x-correlation-id").orElseThrow(),decoded.get("correlationId"));
        return new Response(raw.statusCode(),decoded);
    }
    private Map<String,Object> data(String method,String path,String token,Object body,boolean nativeContract) throws Exception {
        var response=request(method,path,token,body,nativeContract);assertEquals(200,response.status(),path+": "+response.body().get("errorCode"));assertEquals(200,response.body().get("code"));return map(response.body().get("data"));
    }
    private static Map<String,Object> mutation(Map<String,Object> fields){var result=new LinkedHashMap<>(fields);result.put("commandId",UUID.randomUUID().toString());result.put("reason","原生公共 HTTP 隔离联调");return result;}
    private static Map<String,Object> versioned(Map<String,Object> fields){var result=mutation(fields);result.put("contractVersion","LITELLM_NATIVE_V1");result.put("executionBackend","LITELLM_DB_API");return result;}
    private static String testKey(int marker){byte[] bytes=new byte[32];Arrays.fill(bytes,(byte)marker);return Base64.getEncoder().encodeToString(bytes);}
    private static String databaseUrl(String name){return "jdbc:postgresql://"+postgres.getHost()+":"+postgres.getMappedPort(5432)+"/"+name;}
    private static URI nativeOrigin(){return URI.create("https://localhost:"+litellm.getMappedPort(4000));}
    private static String certificatePin(){try(var input=Files.newInputStream(TLS.root.resolve("server.crt"))){return GatewayServiceIdentity.fingerprint((X509Certificate)CertificateFactory.getInstance("X.509").generateCertificate(input));}catch(Exception failure){throw new IllegalStateException("Test TLS certificate unavailable",failure);}}
    private static Path businessBootstrap(){return write("business-http.sh","#!/usr/bin/env bash\nset -euo pipefail\ncreatedb --username=\"$POSTGRES_USER\" enterprise_http\nPOSTGRES_DB=enterprise_http bash /opt/enterprise-database/bootstrap.sh\n");}
    private static Path configuration(){return write("native-http.yaml","""
        model_list:
          - model_name: native-catalog-mixed
            litellm_params:
              model: openai/gpt-4o-mini
              api_base: https://api.provider.test/v1
              api_key: synthetic-config-model-key
            model_info:
              id: synthetic-config-deployment
        general_settings:
          master_key: os.environ/LITELLM_MASTER_KEY
          background_health_checks: false
          proxy_batch_write_at: 1
          store_prompts_in_spend_logs: false
          apply_user_budget_to_team_keys: true
          fail_closed_budget_enforcement: true
          disable_budget_reservation: false
          disable_reset_budget: false
        litellm_settings:
          num_retries: 0
          telemetry: false
          timezone: Asia/Shanghai
          budget_reset_time: "00:00"
        """);}
    private static Path upstreamCertificate() {
        try {
            var command = new ProcessBuilder("openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", "upstream.key",
                "-out", "upstream.crt", "-subj", "/CN=api.provider.test", "-days", "1", "-addext", "subjectAltName=DNS:api.provider.test")
                .directory(TLS.root.toFile()).redirectErrorStream(true).redirectOutput(ProcessBuilder.Redirect.DISCARD).start();
            if (command.waitFor() != 0) throw new IllegalStateException("Synthetic TLS generation failed");
            return TLS.root.resolve("upstream.crt");
        } catch (Exception failure) { throw new IllegalStateException("Cannot configure synthetic TLS", failure); }
    }
    private static Path write(String name,String value){try{return Files.writeString(TLS.root.resolve(name),value);}catch(Exception failure){throw new IllegalStateException("Cannot initialize native HTTP test fixture",failure);}}
    @SuppressWarnings("unchecked") private static Map<String,Object> map(Object value){return (Map<String,Object>)value;}
    private record Response(int status,Map<String,Object> body) { }
}
