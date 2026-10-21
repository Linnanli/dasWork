package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseActor;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseStore;
import org.dromara.web.enterprise.deployment.DeploymentTestTls;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.condition.EnabledIfSystemProperty;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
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

import java.math.BigDecimal;
import java.net.URI;
import java.net.http.*;
import java.nio.file.*;
import java.security.cert.CertificateFactory;
import java.security.cert.X509Certificate;
import java.time.Duration;
import java.util.*;

import static org.junit.jupiter.api.Assertions.*;

/** Real public Spring HTTP and pinned native HTTPS, independent databases, Redis sessions, no license mock or inference. */
@Tag("integration")
@EnabledIfSystemProperty(named="daswork.native.public-http",matches="true")
@Testcontainers
@ActiveProfiles({"management","enterprise"})
@SpringBootTest(classes=org.dromara.DromaraApplication.class,webEnvironment=SpringBootTest.WebEnvironment.RANDOM_PORT)
@DirtiesContext(classMode=DirtiesContext.ClassMode.AFTER_CLASS)
class NativeManagementPublicHttpIT {
    private static final String SERVICE_PASSWORD=UUID.randomUUID().toString();
    private static final String ADMIN_PASSWORD="隔离公共 HTTP 8Q!mZn7#rT4";
    private static final String MASTER="sk-"+UUID.randomUUID();
    private static final String IMAGE=System.getProperty("daswork.native.public-http.image","daswork/litellm-native-runtime:246c0e12-cost-replay-v1");
    private static final DeploymentTestTls TLS=new DeploymentTestTls();
    private static final Network NETWORK=Network.newNetwork();
    private static final JsonMapper JSON=JsonMapper.builder().build();
    private static final Path DATABASE=Path.of("../../database/enterprise").toAbsolutePath().normalize();

    @Container static final GenericContainer<?> postgres=loopback(new GenericContainer<>("postgres:17-alpine"),5432)
        .withNetwork(NETWORK).withNetworkAliases("native-postgres")
        .withEnv("POSTGRES_DB","native_keys").withEnv("POSTGRES_USER","native_keys").withEnv("POSTGRES_PASSWORD",SERVICE_PASSWORD)
        .withCopyToContainer(MountableFile.forHostPath(DATABASE),"/opt/enterprise-database")
        .withCopyToContainer(MountableFile.forHostPath(businessBootstrap(),0755),"/docker-entrypoint-initdb.d/000-business-http.sh")
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n",2));
    @Container static final GenericContainer<?> redis=redis();
    @Container static final GenericContainer<?> deliveryRedis=redis();
    @Container static final GenericContainer<?> litellm=loopback(new GenericContainer<>(IMAGE),4000)
        .withNetwork(NETWORK).dependsOn(postgres)
        .withEnv("DATABASE_URL","postgresql://native_keys:"+SERVICE_PASSWORD+"@native-postgres:5432/native_keys")
        .withEnv("STORE_MODEL_IN_DB","True").withEnv("LITELLM_MASTER_KEY",MASTER).withEnv("LITELLM_SALT_KEY",UUID.randomUUID().toString())
        .withEnv("LITELLM_LOCAL_MODEL_COST_MAP","True").withEnv("LITELLM_TELEMETRY","False")
        .withCopyToContainer(MountableFile.forHostPath(configuration()),"/tests/config.yaml")
        .withCopyToContainer(MountableFile.forHostPath(TLS.root.resolve("server.key")),"/tests/server.key")
        .withCopyToContainer(MountableFile.forHostPath(TLS.root.resolve("server.crt")),"/tests/server.crt")
        .withCreateContainerCmdModifier(c->c.withEntrypoint("sh","-c","prisma db push --schema=/app/schema.prisma --skip-generate && exec litellm \"$@\"","--"))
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
        properties.add("enterprise.native-secret-content.current-key-id",()->"http-native");
        properties.add("enterprise.native-secret-content.keys",()->"http-native:"+testKey(3));
        properties.add("enterprise.ai.secrets.root",()->TLS.root.resolve("legacy-secrets").toString());
        properties.add("enterprise.ai.secrets.encryption-key-id",()->"http-legacy");
        properties.add("enterprise.ai.secrets.encryption-keys",()->"http-legacy:"+testKey(4));
        properties.add("enterprise.ai.secrets.fingerprint-key-id",()->"http-fingerprint");
        properties.add("enterprise.ai.secrets.fingerprint-keys",()->"http-fingerprint:"+testKey(5));
        properties.add("enterprise.ai.native-management.enabled",()->true);
        properties.add("enterprise.ai.native-management.admin-origin",()->nativeOrigin().toString());
        properties.add("enterprise.ai.native-management.admin-certificate-sha256",NativeManagementPublicHttpIT::certificatePin);
        properties.add("enterprise.ai.native-management.admin-trust-store",()->TLS.trust.toString());
        properties.add("enterprise.ai.native-management.admin-trust-store-password",()->TLS.password);
        properties.add("enterprise.ai.native-management.admin-master-key",()->MASTER);
    }
    @AfterAll static void close() throws Exception {litellm.stop();postgres.stop();redis.stop();deliveryRedis.stop();NETWORK.close();TLS.close();}

    @Autowired JdbcTemplate jdbc;
    @Autowired EnterpriseStore store;
    @Autowired NativeSubjectService subjects;
    @Autowired NativeKeyBindingResolver bindings;
    @Value("${local.server.port}") int port;
    private final HttpClient http=HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build();

    @Test void publicNativeWritesKeepOriginalReceiptsAndUnverifiedAdoption() throws Exception {
        var inspection=litellm.getDockerClient().inspectContainerCmd(litellm.getContainerId()).exec();
        String expectedImage=System.getProperty("daswork.native.expected-image-id","");
        assertTrue(expectedImage.matches("sha256:[0-9a-f]{64}"),"Explicit immutable runtime image identity is required");
        assertEquals(expectedImage,inspection.getImageId());
        assertEquals("246c0e126b6ef09654af058a9f0cb966ad78c18d",inspection.getConfig().getLabels().get("org.daswork.source-commit"));
        assertEquals("LITELLM_NATIVE_RUNTIME_V1",inspection.getConfig().getLabels().get("org.daswork.profile"));
        var manifest=litellm.execInContainer("python","/app/daswork/verify-runtime.py");
        assertEquals(0,manifest.getExitCode());assertTrue(manifest.getStdout().contains("\"status\": \"PASS\""));
        assertEquals("enterprise_http",jdbc.queryForObject("select current_database()",String.class));
        var nativeJdbc=new JdbcTemplate(new DriverManagerDataSource(databaseUrl("native_keys"),"native_keys",SERVICE_PASSWORD));
        assertNull(jdbc.queryForObject("select to_regclass('\"LiteLLM_CredentialsTable\"')::text",String.class));
        assertNull(nativeJdbc.queryForObject("select to_regclass('enterprise_ai_provider')::text",String.class));

        data("POST","/enterprise/setup",null,mutation(Map.of("enterpriseName","原生公共 HTTP 测试","login","http.admin","name","测试管理员","password",ADMIN_PASSWORD,"confirmPassword",ADMIN_PASSWORD)),false);
        assertEquals(jdbc.queryForObject("select organization_version from enterprise_instance where id=1",Long.class),
            jdbc.queryForObject("select organization_version from enterprise_ai_control_state where instance_id=1",Long.class));
        String admin=data("POST","/enterprise/auth/login",null,Map.of("login","http.admin","password",ADMIN_PASSWORD),false).get("token").toString();
        var provider=data("POST","/enterprise/ai/providers",admin,mutation(Map.of("name","原生公共 HTTP 来源","protocolProfileId","OPENAI_CHAT_COMPLETIONS_V1","endpoint","https://api.provider.test/v1")),false);
        String providerId=provider.get("id").toString(),providerPath="/enterprise/ai/providers/"+providerId;
        var model=data("POST","/enterprise/ai/models",admin,mutation(Map.of("alias","native-public-http","displayName","原生公共 HTTP 候选")),false);
        String modelId=model.get("id").toString(),modelPath="/enterprise/ai/models/"+modelId;
        var preview=data("POST","/enterprise/ai/impacts:preview",admin,Map.of("action","CREDENTIAL_REPLACE","targetId",providerId,"expectedVersion","1","proposed",Map.of("fields",List.of(Map.of("name","apiKey","action","REPLACE")))),false);
        String secret="synthetic-public-http-"+UUID.randomUUID();
        var credential=versioned(Map.of("expectedVersion","1","previewId",preview.get("previewId"),"fields",List.of(Map.of("name","apiKey","action","REPLACE","value",secret))));
        String replace=providerPath+"/credentials:replace";
        assertEquals(401,request("POST",replace,null,credential,true).status());
        assertEquals(400,request("POST",replace,admin,credential,false).status());
        var invalid=new LinkedHashMap<>(credential);invalid.put("credentialName","caller-controlled");
        assertEquals(400,request("POST",replace,admin,invalid,true).status());
        var accepted=request("POST",replace,admin,credential,true);assertEquals(202,accepted.status());
        String operationId=map(accepted.body().get("data")).get("operationId").toString();
        var credentialOperation=awaitRecovery(admin,operationId,"NATIVE_ADOPTION_UNVERIFIED");
        assertEquals("VERIFYING_NATIVE",credentialOperation.get("phase"));assertNull(credentialOperation.get("result"));
        assertEquals(accepted,request("POST",replace,admin,credential,true));
        var credentialVersions=data("GET",providerPath+"/credential-versions",admin,null,true);
        var nativeCredential=list(credentialVersions.get("items")).getFirst();
        assertEquals(1,((Number)credentialVersions.get("total")).intValue());
        assertEquals("ADOPTION_UNVERIFIED",nativeCredential.get("state"));assertEquals(true,nativeCredential.get("writeAcknowledged"));
        assertEquals("PRESENT",map(nativeCredential.get("nativeObservation")).get("presence"));assertEquals("UNVERIFIED",nativeCredential.get("adoptionState"));
        assertEquals("1",nativeCredential.get("providerConfigVersion"));assertEquals(false,map(nativeCredential.get("references")).get("complete"));
        assertEquals(0,((Number)data("GET",providerPath+"/credential-versions",admin,null,false).get("total")).intValue());
        assertNull(jdbc.queryForObject("select current_credential_version from enterprise_ai_provider where id=?",Long.class,Long.valueOf(providerId)));

        var mapping=versioned(Map.of("expectedVersion","1","providerId",providerId,"providerConfigVersion","1","credentialVersion",nativeCredential.get("credentialVersion"),
            "upstreamModel","offline-contract-fixture","upstreamVersionOrAlias","fixture-1","inputTypes",List.of("TEXT"),"contextTokens",32768,"maxOutputTokens",4096,"requiredCapabilities",List.of()));
        assertEquals(400,request("POST",modelPath+"/revisions",admin,mapping,false).status());
        var revision=data("POST",modelPath+"/revisions",admin,mapping,true);assertEquals("2",revision.get("modelVersion"));
        assertEquals(revision,data("POST",modelPath+"/revisions",admin,mapping,true));
        var detail=data("GET",modelPath+"/revisions/1",admin,null,true);
        assertEquals(List.of(),detail.get("missingFields"));assertEquals("ACKNOWLEDGED_ADOPTION_UNVERIFIED",detail.get("credentialSourceState"));
        assertEquals(0,((Number)data("GET",modelPath+"/revisions",admin,null,false).get("total")).intValue());

        var price=versioned(Map.of("expectedVersion","2","modelRevision","1","currency","CNY","costCatalogId",NativeCostSchema.CATALOG_ID,
            "costCatalogVersion",NativeCostSchema.CATALOG_VERSION,"costCatalogDigest",NativeCostSchema.CATALOG_SHA256,
            "fields",List.of(cost("input_cost_per_token","0.000001"),cost("output_cost_per_token","0.000002"),cost("cache_read_input_token_cost","0.0000001")),
            "sourceRefs",List.of(Map.of("title","合成公共 HTTP 价格","text","隔离开发联调数据，不证明真实人民币定价。","sourceUrl","https://offline-contract.invalid/pricing","capturedAt","2026-10-01T00:00:00Z")),"effectiveAt","2026-10-16T00:00:00Z"));
        assertEquals(400,request("POST",modelPath+"/prices",admin,price,false).status());
        var priceAccepted=request("POST",modelPath+"/prices",admin,price,true);assertEquals(202,priceAccepted.status(),"Native price response: "+priceAccepted.body().get("errorCode"));
        String priceOperation=map(priceAccepted.body().get("data")).get("operationId").toString();
        var registration=awaitRecovery(admin,priceOperation,"NATIVE_MODEL_CNY_SOURCE_UNVERIFIED");assertNull(registration.get("result"));
        assertEquals(priceAccepted,request("POST",modelPath+"/prices",admin,price,true));
        var observed=data("GET",modelPath+"/prices/1",admin,null,true);var sample=map(observed.get("nativeCostObservation"));
        assertEquals("CNY",observed.get("currency"));assertEquals("PROVIDED_UNVERIFIED",observed.get("evidenceStatus"));assertEquals("DECLARED_UNVERIFIED",observed.get("costCatalogState"));
        assertEquals(true,sample.get("declaredRatesMatch"));assertEquals(true,sample.get("catalogDeclarationMatches"));
        assertEquals("UNVERIFIED",sample.get("currencyEvidence"));assertEquals("UNVERIFIED",sample.get("freezeState"));
        assertEquals("0.000001",map(sample.get("pricing")).get("input_cost_per_token"));
        assertEquals(0,((Number)data("GET",modelPath+"/prices",admin,null,false).get("total")).intValue());
        assertEquals(1L,((Number)map(list(data("GET",providerPath+"/credential-versions",admin,null,true).get("items")).getFirst().get("references")).get("nativeModelMappings")).longValue());
        var current=data("GET",modelPath,admin,null,false);assertEquals(false,current.get("enabled"));assertNull(current.get("active"));
        assertEquals(503,request("POST",modelPath+"/activate",admin,Map.of(),false).status());

        assertEquals(2L,jdbc.queryForObject("select count(*) from enterprise_ai_operation",Long.class));
        assertEquals(1L,nativeJdbc.queryForObject("select count(*) from \"LiteLLM_CredentialsTable\"",Long.class));
        assertEquals(1L,nativeJdbc.queryForObject("select count(*) from \"LiteLLM_ProxyModelTable\"",Long.class));
        assertEquals(1L,jdbc.queryForObject("select count(*) from enterprise_ai_native_model_cost_sample",Long.class));
        assertNull(jdbc.queryForObject("select to_regclass(\'public.enterprise_ai_price_item\')",String.class));
        assertNull(jdbc.queryForObject("select to_regclass(\'public.enterprise_ai_provider_secret_version\')",String.class));
        String nativeName=nativeJdbc.queryForObject("select credential_name from \"LiteLLM_CredentialsTable\"",String.class);
        String encrypted=nativeJdbc.queryForObject("select credential_values->>'api_key' from \"LiteLLM_CredentialsTable\"",String.class);
        assertNotNull(encrypted);assertFalse(encrypted.contains(secret));
        for(Object response:List.of(accepted.body(),credentialOperation,credentialVersions,revision,detail,priceAccepted.body(),registration,observed,current)){
            String encoded=JSON.writeValueAsString(response);assertFalse(encoded.contains(secret));assertFalse(encoded.contains(nativeName));
        }
        for(String table:List.of("enterprise_command","enterprise_command_claim","enterprise_ai_operation","enterprise_ai_integration_outbox","enterprise_ai_impact_preview","enterprise_ai_native_provider_credential","enterprise_ai_native_model_intent","enterprise_audit","sys_oper_log"))
            assertFalse(jdbc.queryForObject("select coalesce(json_agg(t)::text,'[]') from "+table+" t",String.class).contains(secret),table+" must not store credential material");
        try(var files=Files.walk(Path.of("logs"))){for(Path file:files.filter(Files::isRegularFile).filter(p->p.getFileName().toString().endsWith(".log")).toList())assertFalse(Files.readString(file).contains(secret),"Application log must not contain credential material");}
        if(Files.exists(TLS.root.resolve("legacy-secrets")))try(var files=Files.walk(TLS.root.resolve("legacy-secrets"))){assertTrue(files.noneMatch(p->p.getFileName().toString().endsWith(".secret")),"Native credential flow must leave legacy secret records empty");}
        var unlicensed=TLS.client(null).send(HttpRequest.newBuilder(nativeOrigin().resolve("/organization/new")).header("Authorization","Bearer "+MASTER).header("Content-Type","application/json")
            .POST(HttpRequest.BodyPublishers.ofString("{\"organization_alias\":\"public-http-unlicensed\",\"organization_id\":\"dw-public-http-unlicensed\"}")).timeout(Duration.ofSeconds(15)).build(),HttpResponse.BodyHandlers.ofString());
        assertEquals(403,unlicensed.statusCode());assertTrue(unlicensed.body().toLowerCase(Locale.ROOT).contains("enterprise"));
        verifyNativeSubjectAssemblyAndQueryOnlyRecovery(admin,nativeJdbc);
    }

    /** Public subject management against real fixed native HTTPS. Organization authorization remains enforced. */
    private void verifyNativeSubjectAssemblyAndQueryOnlyRecovery(String admin,JdbcTemplate nativeJdbc) throws Exception {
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
        long before=organizationCreateRequests();
        var provision=versioned(Map.of("expectedVersion","1"));
        var receipt=request("POST",subjectPath+":provision",admin,provision,true);assertEquals(202,receipt.status());
        assertEquals(original,JSON.convertValue(map(data("GET",subjectPath,admin,null,true).get("subject")),NativeSubjectService.Mapping.class));
        assertEquals(receipt,request("POST",subjectPath+":provision",admin,provision,true));
        var writes=new NativeWriteCoordinator(store);
        assertEquals(NativeWriteCoordinator.Outcome.OBSERVED,writes.state(original.id(),NativeWriteCoordinator.Action.CREATE_BUDGET));
        assertEquals(NativeWriteCoordinator.Outcome.UNKNOWN,writes.state(original.id(),NativeWriteCoordinator.Action.CREATE_ENTITY));
        assertEquals(1L,nativeJdbc.queryForObject("select count(*) from \"LiteLLM_BudgetTable\" where budget_id=?",Long.class,original.budgetId()));
        var nativeBudget=nativeJdbc.queryForMap("select max_budget,budget_duration,budget_reset_at at time zone 'UTC' as budget_reset_at from \"LiteLLM_BudgetTable\" where budget_id=?",original.budgetId());
        assertEquals(0,limit.compareTo(new BigDecimal(nativeBudget.get("max_budget").toString())));assertEquals("1mo",nativeBudget.get("budget_duration"));
        assertEquals(java.time.Instant.parse(original.initialResetAt()),EnterpriseStore.instant(nativeBudget.get("budget_reset_at")));
        assertEquals(0L,nativeJdbc.queryForObject("select count(*) from \"LiteLLM_OrganizationTable\"",Long.class));
        long entityVersion=jdbc.queryForObject("select version from enterprise_ai_native_write where subject_ref=?::uuid and action='CREATE_ENTITY'",Long.class,original.id());
        var recovery=versioned(Map.of("expectedVersion","1"));assertEquals(202,request("POST",subjectPath+":reconcile",admin,recovery,true).status());
        assertEquals(original,JSON.convertValue(map(data("GET",subjectPath,admin,null,true).get("subject")),NativeSubjectService.Mapping.class));
        assertEquals(entityVersion,jdbc.queryForObject("select version from enterprise_ai_native_write where subject_ref=?::uuid and action='CREATE_ENTITY'",Long.class,original.id()));
        assertEquals(created,request("POST",endpoint,admin,create,true));
        var changed=new LinkedHashMap<>(create);changed.put("commandId",UUID.randomUUID().toString());changed.put("initialLimit","200");
        var conflict=request("POST",endpoint,admin,changed,true);assertEquals(409,conflict.status());assertEquals("NATIVE_SUBJECT_INTENT_CONFLICT",conflict.body().get("errorCode"));
        var altered=new LinkedHashMap<>(provision);altered.put("expectedVersion","2");assertEquals(409,request("POST",subjectPath+":provision",admin,altered,true).status());
        assertEquals(map(receipt.body().get("data")),data("GET","/enterprise/commands/"+provision.get("commandId"),admin,null,false).get("result"));
        var effective=data("GET","/enterprise/ai/budgets/effective?subjectType=ENTERPRISE&subjectId=1",admin,null,true);
        assertEquals("UNKNOWN",effective.get("evidenceStatus"));assertEquals("CURRENT",effective.get("cycleMode"));
        var budgetLayer=map(((List<?>)effective.get("layers")).getFirst());assertNull(budgetLayer.get("maxBudget"));assertNull(budgetLayer.get("nativeValues"));
        assertTrue(((List<?>)budgetLayer.get("reasonCodes")).contains("NATIVE_MAPPING_UNVERIFIED"));assertNull(effective.get("availableAmount"));assertNull(effective.get("watermark"));
        assertEquals("NATIVE_SUBJECT_NOT_READY",assertThrows(EnterpriseException.class,()->bindings.resolve(userId)).code());
        long deadline=System.nanoTime()+Duration.ofSeconds(5).toNanos();
        while(organizationCreateRequests()<before+1 && System.nanoTime()<deadline)Thread.sleep(50);
        assertEquals(before+1,organizationCreateRequests(),"Recovery must never resend organization creation");
        assertEquals(1L,jdbc.queryForObject("select count(*) from enterprise_ai_native_subject",Long.class));
        assertEquals(1L,jdbc.queryForObject("select count(*) from enterprise_command where command_type='AI_NATIVE_SUBJECT_PLAN'",Long.class));
        assertEquals(1L,nativeJdbc.queryForObject("select count(*) from \"LiteLLM_BudgetTable\"",Long.class));
        assertEquals(0L,nativeJdbc.queryForObject("select count(*) from \"LiteLLM_VerificationToken\"",Long.class));
    }
    private static long organizationCreateRequests(){return litellm.getLogs().lines().filter(line->line.contains("POST /organization/new HTTP/1.1")).count();}

    private Map<String,Object> awaitRecovery(String admin,String id,String error) throws Exception {
        long deadline=System.nanoTime()+Duration.ofSeconds(45).toNanos();Map<String,Object> view;
        do{view=data("GET","/enterprise/ai/operations/"+id,admin,null,false);if("RECOVERY_REQUIRED".equals(view.get("state"))){assertEquals(error,map(view.get("error")).get("code"));return view;}Thread.sleep(100);}while(System.nanoTime()<deadline);
        fail("Native operation did not reach queryable recovery state: "+view.get("state")+"/"+view.get("phase"));return null;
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
    private static Map<String,Object> cost(String name,String amount){return Map.of("name",name,"unit","CNY_PER_TOKEN","amount",amount,"sourceIndex",0);}
    private static String testKey(int marker){byte[] bytes=new byte[32];Arrays.fill(bytes,(byte)marker);return Base64.getEncoder().encodeToString(bytes);}
    private static String databaseUrl(String name){return "jdbc:postgresql://"+postgres.getHost()+":"+postgres.getMappedPort(5432)+"/"+name;}
    private static URI nativeOrigin(){return URI.create("https://localhost:"+litellm.getMappedPort(4000));}
    private static String certificatePin(){try(var input=Files.newInputStream(TLS.root.resolve("server.crt"))){return GatewayServiceIdentity.fingerprint((X509Certificate)CertificateFactory.getInstance("X.509").generateCertificate(input));}catch(Exception failure){throw new IllegalStateException("Test TLS certificate unavailable",failure);}}
    private static Path businessBootstrap(){return write("business-http.sh","#!/usr/bin/env bash\nset -euo pipefail\ncreatedb --username=\"$POSTGRES_USER\" enterprise_http\nPOSTGRES_DB=enterprise_http bash /opt/enterprise-database/bootstrap.sh\n");}
    private static Path configuration(){return write("native-http.yaml","""
        model_list: []
        general_settings:
          master_key: os.environ/LITELLM_MASTER_KEY
          background_health_checks: false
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
    private static Path write(String name,String value){try{return Files.writeString(TLS.root.resolve(name),value);}catch(Exception failure){throw new IllegalStateException("Cannot initialize native HTTP test fixture",failure);}}
    @SuppressWarnings("unchecked") private static Map<String,Object> map(Object value){return (Map<String,Object>)value;}
    @SuppressWarnings("unchecked") private static List<Map<String,Object>> list(Object value){return (List<Map<String,Object>>)value;}
    private record Response(int status,Map<String,Object> body) { }
}
