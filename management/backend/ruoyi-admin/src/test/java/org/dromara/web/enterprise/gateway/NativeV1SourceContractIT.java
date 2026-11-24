package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.deployment.DeploymentTestTls;
import org.dromara.web.enterprise.integration.*;
import org.dromara.web.enterprise.credential.*;
import org.dromara.web.enterprise.model.*;
import org.dromara.web.enterprise.command.CommandDigest;
import cn.hutool.extra.spring.SpringUtil;
import org.springframework.beans.factory.support.DefaultListableBeanFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.*;
import org.junit.jupiter.api.*;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.Network;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.junit.jupiter.*;
import org.testcontainers.utility.MountableFile;
import tools.jackson.databind.json.JsonMapper;
import com.sun.net.httpserver.*;
import javax.net.ssl.*;
import java.net.*;
import java.net.http.*;
import java.nio.file.*;
import java.security.KeyStore;
import java.time.*;
import java.util.*;
import java.util.concurrent.atomic.*;
import static org.dromara.web.enterprise.gateway.LiteLlmAdminAdapter.*;
import static org.junit.jupiter.api.Assertions.*;

/** Original HTTP/PG source-overlay/target contracts; legacy registration setup is a historical fixture, not current-chain acceptance. */
@Tag("integration") @Testcontainers @TestMethodOrder(MethodOrderer.OrderAnnotation.class)
@org.junit.jupiter.api.condition.EnabledIfSystemProperty(named="daswork.native.source",matches="true")
class NativeV1SourceContractIT {
    private static final boolean TARGET_RUNTIME=Boolean.getBoolean("daswork.native.target-runtime");
    private static final boolean COST_REPLAY_PATCH=Boolean.getBoolean("daswork.native.cost-replay-patch");
    private static final DeploymentTestTls TLS=new DeploymentTestTls();
    private static final String PASSWORD=UUID.randomUUID().toString(),MASTER="sk-"+UUID.randomUUID().toString(),SALT=UUID.randomUUID().toString();
    private static final JsonMapper MAPPER=JsonMapper.builder().build();private static final AiJson JSON=new AiJson(MAPPER);
    private static final Network NETWORK=Network.newNetwork();
    @Container static final GenericContainer<?> postgres=new GenericContainer<>("postgres:17-alpine").withNetwork(NETWORK).withNetworkAliases("key-postgres").withExposedPorts(5432)
        .withEnv("POSTGRES_DB","native_keys").withEnv("POSTGRES_USER","native_keys").withEnv("POSTGRES_PASSWORD",PASSWORD)
        .withCreateContainerCmdModifier(c->c.getHostConfig().withPortBindings(new com.github.dockerjava.api.model.PortBinding(com.github.dockerjava.api.model.Ports.Binding.bindIpAndPort("127.0.0.1",0),new com.github.dockerjava.api.model.ExposedPort(5432))))
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise").toAbsolutePath().normalize()),"/opt/enterprise-database")
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n",2));
    @Container static final GenericContainer<?> litellm=new GenericContainer<>(TARGET_RUNTIME?(COST_REPLAY_PATCH?"daswork/litellm-native-runtime:246c0e12-off-peak-dates-v1":"daswork/litellm-native-runtime:246c0e12-unpatched"):(COST_REPLAY_PATCH?"daswork/litellm-native-source-contract:246c0e12-off-peak-dates-v1":"daswork/litellm-native-source-contract:246c0e12"))
        .withNetwork(NETWORK).dependsOn(postgres).withExposedPorts(4000)
        .withCreateContainerCmdModifier(c->c.getHostConfig().withPortBindings(new com.github.dockerjava.api.model.PortBinding(com.github.dockerjava.api.model.Ports.Binding.bindIpAndPort("127.0.0.1",0),new com.github.dockerjava.api.model.ExposedPort(4000))))
        .withEnv("DATABASE_URL","postgresql://native_keys:"+PASSWORD+"@key-postgres:5432/native_keys")
        .withEnv("STORE_MODEL_IN_DB","True").withEnv("LITELLM_MASTER_KEY",MASTER).withEnv("LITELLM_SALT_KEY",SALT).withEnv("LITELLM_LOCAL_MODEL_COST_MAP","True").withEnv("LITELLM_TELEMETRY","False")
        .withCopyToContainer(MountableFile.forHostPath(configuration()),"/tests/config.yaml")
        .withCopyToContainer(MountableFile.forHostPath(TLS.root.resolve("server.key")),"/tests/server.key")
        .withCopyToContainer(MountableFile.forHostPath(TLS.root.resolve("server.crt")),"/tests/server.crt")
        .withCreateContainerCmdModifier(c->c.withEntrypoint("sh","-c","prisma db push --schema="+(TARGET_RUNTIME?"/app/schema.prisma":"/snapshot/schema.prisma")+" --skip-generate && exec "+(TARGET_RUNTIME?"litellm":"python /test-fixture/start_proxy.py")+" \"$@\"","--"))
        .withCommand("--config","/tests/config.yaml","--host","0.0.0.0","--port","4000","--num_workers","1","--ssl_keyfile_path","/tests/server.key","--ssl_certfile_path","/tests/server.crt")
        .waitingFor(Wait.forLogMessage(".*Application startup complete.*\\n",1).withStartupTimeout(Duration.ofMinutes(3)));

    @AfterAll static void close() throws Exception {litellm.stop();postgres.stop();TLS.close();NETWORK.close();}
    @Test @Order(1) void importsAreFixedSourceAndOrganizationLicenseCheckRemainsIntact() throws Exception {
        var labels=litellm.getDockerClient().inspectContainerCmd(litellm.getContainerId()).exec().getConfig().getLabels();
        assertEquals("246c0e126b6ef09654af058a9f0cb966ad78c18d",labels.get("org.daswork.source-commit"));
        if(COST_REPLAY_PATCH)assertEquals("daswork-router-cost-replay-off-peak-dates-v1",labels.get("org.daswork.runtime-patch"));
        else assertTrue(labels.get("org.daswork.runtime-patch")==null || "none".equals(labels.get("org.daswork.runtime-patch")));
        if(TARGET_RUNTIME){
            assertEquals("LITELLM_NATIVE_RUNTIME_V1",labels.get("org.daswork.profile"));
            var verified=litellm.execInContainer("python","/app/daswork/verify-runtime.py");
            assertEquals(0,verified.getExitCode(),"The installed target runtime must match its baked manifest");
            assertTrue(verified.getStdout().contains("\"status\": \"PASS\""));
            var nativeCall=litellm.execInContainer("python","-c","""
                from litellm.rust_bridge import get_native_bridge
                stats=get_native_bridge().gil_stats()
                if not isinstance(stats,dict) or type(stats.get('releases')) is not int or stats['releases']<0:
                    raise RuntimeError('Invalid compiled Rust diagnostics result')
                print('DASWORK_NATIVE_FFI_SMOKE_PASS')
                """);
            assertEquals(0,nativeCall.getExitCode(),"The installed Rust bridge must execute a real native function");
            assertTrue(nativeCall.getStdout().contains("DASWORK_NATIVE_FFI_SMOKE_PASS"));
        }else{
            var probe=litellm.execInContainer("python","-c","import litellm, litellm_enterprise, litellm_proxy_extras; print(litellm.__file__); print(litellm_enterprise.__file__); print(litellm_proxy_extras.__file__)");
            assertEquals(0,probe.getExitCode());assertTrue(probe.getStdout().contains("/snapshot/litellm/__init__.py"));
            assertTrue(probe.getStdout().contains("/snapshot/enterprise/litellm_enterprise/__init__.py"));
            assertTrue(probe.getStdout().contains("/snapshot/litellm-proxy-extras/litellm_proxy_extras/__init__.py"));
        }
        var response=call("POST","/organization/new",Map.of("organization_alias","unlicensed-fixture","organization_id","dw-unlicensed"));
        assertEquals(403,response.statusCode());assertTrue(response.body().toLowerCase(Locale.ROOT).contains("enterprise"));
    }
    @Test @Order(1) void explicitBudgetInitializationAndUserPeriodUseTheRealNativeEndpoints() throws Exception {
        Instant intent=Instant.now();String budget="dw-budget-"+UUID.randomUUID(),user="dw-user-"+UUID.randomUUID();
        try(var transport=transport()) {
            var adapter=new NativeV1AdminAdapter(transport,JSON,Clock.systemUTC());
            adapter.createBudget(budget,new java.math.BigDecimal("100"),NativeV1Contracts.Subject.ORGANIZATION,intent);
            adapter.verifyBudget(budget,new java.math.BigDecimal("100"),NativeV1Contracts.nextReset(intent));
            adapter.createUser(user);var before=adapter.observeBudget(NativeV1Contracts.Subject.USER,user);
            assertNull(before.limit());assertEquals(NativeV1Contracts.nextReset(intent),before.resetAt());assertEquals("1mo",before.duration());
            var changed=adapter.adjustBudget(user,new NativeV1Contracts.BudgetChange(NativeV1Contracts.Subject.USER,NativeV1Contracts.BudgetAction.LIMIT,new java.math.BigDecimal("100")));
            assertEquals(before.resetAt(),changed.resetAt());assertEquals(before.spend(),changed.spend());
            var removed=adapter.adjustBudget(user,new NativeV1Contracts.BudgetChange(NativeV1Contracts.Subject.USER,NativeV1Contracts.BudgetAction.REMOVE,null));
            assertNull(removed.limit());assertEquals(before.resetAt(),removed.resetAt());
        }
    }
    @Test @Order(1) void fixedSpendApiFindsPolicyCallIdAndRejectsAmbiguousNativeRows() throws Exception {
        String callId=UUID.randomUUID().toString(),nativeRequestId="native-"+UUID.randomUUID();
        String deployment=UUID.randomUUID().toString(),fingerprint="a".repeat(64);
        Instant now=Instant.now().truncatedTo(java.time.temporal.ChronoUnit.SECONDS);
        var binding=new NativeV1Contracts.KeyBinding("dw-org-fixture","dw-user-fixture","dw-team-fixture",
            List.of("dw-root-fixture"),1,1);
        var specification=new NativeDiagnosticKeyContract.Specification(UUID.randomUUID().toString(),
            "dw-model-1-r1-p1",LiteLlmAdminAdapter.Protocol.RESPONSES,binding,"native-fixed-api","1",7,
            now.plusSeconds(60),new java.math.BigDecimal("1.00"));
        var jdbc=new JdbcTemplate(new DriverManagerDataSource("jdbc:postgresql://"+postgres.getHost()+":"
            +postgres.getMappedPort(5432)+"/native_keys","native_keys",PASSWORD));
        jdbc.update("""
            insert into "LiteLLM_SpendLogs"(request_id,call_type,api_key,spend,"startTime","endTime",
                model_id,model_group,"user",team_id,organization_id,status,litellm_call_id)
            values(?,?,?,?,?,?,?,?,?,?,?,?,?)
            """,nativeRequestId,"acompletion",fingerprint,0.0125,
            java.sql.Timestamp.valueOf(java.time.LocalDateTime.ofInstant(now,ZoneOffset.UTC)),
            java.sql.Timestamp.valueOf(java.time.LocalDateTime.ofInstant(now.plusSeconds(1),ZoneOffset.UTC)),deployment,
            specification.route(),binding.userId(),binding.teamId(),binding.organizationId(),"success",callId);
        try(var transport=transport()) {
            var adapter=new NativeV1AdminAdapter(transport,JSON,Clock.systemUTC());
            var found=adapter.observeDiagnosticSpendByPolicyCallId(specification,fingerprint,deployment,callId).orElseThrow();
            assertEquals(nativeRequestId,found.requestId());
            assertEquals(callId,found.litellmCallId());
            assertEquals("UNVERIFIED",found.currencyEvidence());
            assertEquals(0,new java.math.BigDecimal("0.0125").compareTo(found.rawSpend()));
            assertTrue(adapter.observeDiagnosticSpendByPolicyCallId(specification,fingerprint,deployment,
                UUID.randomUUID().toString()).isEmpty());

            jdbc.update("""
                insert into "LiteLLM_SpendLogs"(request_id,call_type,api_key,spend,"startTime","endTime",
                    model_id,model_group,"user",team_id,organization_id,status,litellm_call_id)
                values(?,?,?,?,?,?,?,?,?,?,?,?,?)
                ""","native-"+UUID.randomUUID(),"acompletion",fingerprint,0.01,
                java.sql.Timestamp.valueOf(java.time.LocalDateTime.ofInstant(now,ZoneOffset.UTC)),
                java.sql.Timestamp.valueOf(java.time.LocalDateTime.ofInstant(now.plusSeconds(1),ZoneOffset.UTC)),deployment,
                specification.route(),binding.userId(),binding.teamId(),binding.organizationId(),"success",callId);
            assertEquals("NATIVE_RESULT_UNKNOWN",assertThrows(EnterpriseException.class,
                ()->adapter.observeDiagnosticSpendByPolicyCallId(specification,fingerprint,deployment,callId)).code());
        }
    }
    @Test @Order(1) void nativeProviderIntentCrossesIndependentBusinessAndLiteLlmDatabasesWithoutJavaSecretStorage() throws Exception {
        String business="business_"+UUID.randomUUID().toString().replace("-","");
        assertEquals(0,postgres.execInContainer("createdb","-U","native_keys",business).getExitCode());
        assertEquals(0,postgres.execInContainer("env","POSTGRES_DB="+business,"bash","/opt/enterprise-database/bootstrap.sh").getExitCode(),"Business metadata bootstrap failed");
        var source=new DriverManagerDataSource("jdbc:postgresql://"+postgres.getHost()+":"+postgres.getMappedPort(5432)+"/"+business,"native_keys",PASSWORD);
        var jdbc=new JdbcTemplate(source);var beans=new DefaultListableBeanFactory();beans.registerSingleton("jsonMapper",MAPPER);new SpringUtil().postProcessBeanFactory(beans);
        String key=Base64.getEncoder().encodeToString(new byte[32]),session=UUID.randomUUID().toString();
        var digest=new CommandDigest(MAPPER,"test-outer","test-outer:"+key);var store=new EnterpriseStore(jdbc,new DataSourceTransactionManager(source),digest);
        var control=new AiControlService(jdbc);store.setOrganizationListeners(List.of(control));
        jdbc.update("insert into sys_user(user_id,user_name,nick_name,account_status) values(1,'fixture.admin','管理员','ACTIVE')");
        jdbc.update("insert into sys_user_role(user_id,role_id) select 1,role_id from sys_role where role_key='ENTERPRISE_ADMIN'");
        jdbc.update("insert into enterprise_ai_origin_session(ref,token_fingerprint,actor_id,auth_version,expires_at,last_activity) values(?::uuid,repeat('a',64),1,1,now()+interval '1 hour',now())",session);
        store.tx(()->{jdbc.update("insert into enterprise_ai_provider(id,name,current_config_version) values(20,'native-provider',1)");
            jdbc.update("insert into enterprise_ai_provider_config_revision(provider_id,revision,protocol_profile_id,endpoint) values(20,1,'OPENAI_CHAT_COMPLETIONS_V1','https://api.provider.test/v1')");return null;});
        var admin=new EnterpriseActor(1,"fixture.admin",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.WEB);
        var sessions=org.mockito.Mockito.spy(new EnterpriseSessions(store));org.mockito.Mockito.doReturn(admin).when(sessions).requireAiOrigin(1,1,session);
        var metadata=new NativeProviderCredentialQueryService(store);var impacts=new AiImpactService(store,JSON,digest,List.of(new ProviderCredentialImpactSource(store,JSON,new AiCatalogPolicy("api.provider.test","CNY"),metadata)));
        var previewInput=JSON.read(JSON.write(Map.of("action","CREDENTIAL_REPLACE","targetId","20","expectedVersion","1","proposed",Map.of("fields",List.of(Map.of("name","apiKey","action","REPLACE"))))),AiContracts.PreviewRequest.class);
        String preview=impacts.preview(admin,previewInput).previewId(),command=UUID.randomUUID().toString(),secret="synthetic-native-operation-"+UUID.randomUUID();
        try(var transport=transport()){
            var api=new NativeCredentialApiAdapter(transport,JSON,Clock.systemUTC());beans.registerSingleton("nativeProviderApi",api);
            var modelApi=new NativeModelApiAdapter(transport,JSON,new AiCatalogPolicy("api.provider.test","CNY"),Clock.systemUTC());beans.registerSingleton("nativeModelApi",modelApi);
            var modelIntents=new NativeModelIntentRepository(store,sessions,JSON);
            var cost=new NativeModelCostApiAdapter(transport,Clock.systemUTC());
            var intents=new NativeCredentialIntentRepository(store,JSON);var operations=new AiOperationService(store,sessions,JSON,List.of(new NativeProviderCredentialHandler(intents,beans.getBeanProvider(NativeCredentialApiAdapter.class)),new org.dromara.web.enterprise.model.HistoricalModelRegistrationFixture(store,modelIntents,beans.getBeanProvider(NativeModelApiAdapter.class),cost::observe)));
            var credentials=new HistoricalNativeProviderCredentialServiceFixture(store,JSON,sessions,impacts,operations,new NativeSecretContentHmac("test-native","test-native:"+key),intents,beans.getBeanProvider(NativeCredentialApiAdapter.class));
            var input=new NativeProviderCredentialContracts.Replace(NativeV1Contracts.VERSION,NativeV1Contracts.ExecutionBackend.LITELLM_DB_API,command,"验证原生凭据持久意图","1",null,preview,
                List.of(new NativeProviderCredentialContracts.Field("apiKey",AiContracts.FieldAction.REPLACE,secret.toCharArray())));
            var receipt=credentials.replace(admin,session,"20",input);assertTrue(allCleared(input.fields().getFirst().value()));
            try(var worker=new AiOperationWorker(operations)){for(int i=0;i<8;i++){var work=operations.claim(UUID.randomUUID());if(work.isPresent())worker.process(work.get());}}
            var plan=intents.get(receipt.operationId());assertNotNull(plan.writeAckAt());assertEquals("PRESENT",plan.observedPresence());
            var view=operations.get(admin,receipt.operationId());assertEquals(AiContracts.State.RECOVERY_REQUIRED,view.state());assertEquals(AiContracts.Phase.VERIFYING_NATIVE,view.phase());assertEquals("NATIVE_ADOPTION_UNVERIFIED",view.error().code());
            assertNull(jdbc.queryForObject("select current_credential_version from enterprise_ai_provider",Long.class));assertNull(jdbc.queryForObject("select to_regclass(\'public.enterprise_ai_provider_secret_version\')",String.class));
            String metadataText=jdbc.queryForObject("select to_jsonb(x)::text from enterprise_ai_native_provider_credential x",String.class);assertFalse(metadataText.contains(secret));assertFalse(JSON.write(view).contains(plan.stamp().hash()));
            var nativeVersions=new NativeProviderCredentialQueryService(store).list(admin,"20",1,20);assertEquals(1L,nativeVersions.total());
            var nativeVersion=nativeVersions.items().getFirst();assertEquals(NativeProviderCredentialContracts.VersionState.ADOPTION_UNVERIFIED,nativeVersion.state());
            assertEquals("1",nativeVersion.providerConfigVersion());assertTrue(nativeVersion.writeAcknowledged());assertEquals("PRESENT",nativeVersion.nativeObservation().presence());assertEquals("UNVERIFIED",nativeVersion.adoptionState());
            assertFalse(nativeVersion.references().complete());assertEquals(0L,nativeVersion.references().nativeModelMappings());assertNull(nativeVersion.references().runtimeUses());
            assertFalse(JSON.write(nativeVersions).contains(secret));assertFalse(JSON.write(nativeVersions).contains(plan.stamp().hash()));assertFalse(JSON.write(nativeVersions).contains(plan.reference().name()));
            var nativeJdbc=new JdbcTemplate(new DriverManagerDataSource("jdbc:postgresql://"+postgres.getHost()+":"+postgres.getMappedPort(5432)+"/native_keys","native_keys",PASSWORD));
            String encrypted=nativeJdbc.queryForObject("select credential_values->>'api_key' from \"LiteLLM_CredentialsTable\" where credential_name=?",String.class,plan.reference().name());assertNotNull(encrypted);assertFalse(encrypted.contains(secret));
            var replay=new NativeProviderCredentialContracts.Replace(NativeV1Contracts.VERSION,NativeV1Contracts.ExecutionBackend.LITELLM_DB_API,command,"验证原生凭据持久意图","1",null,preview,
                List.of(new NativeProviderCredentialContracts.Field("apiKey",AiContracts.FieldAction.REPLACE,secret.toCharArray())));
            assertEquals(receipt,credentials.replace(admin,session,"20",replay));assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_ai_operation",Integer.class));
            assertEquals(1,nativeJdbc.queryForObject("select count(*) from \"LiteLLM_CredentialsTable\" where credential_name=?",Integer.class,plan.reference().name()));
            store.tx(()->{store.lockInstance();jdbc.update("insert into enterprise_ai_model(id,alias,display_name) values(901,'native-source-model','原生注册源码测试')");return null;});
            var models=new HistoricalNativeModelRegistrationServiceFixture(store,sessions,JSON,operations,modelIntents);
            var catalog=new NativeModelCatalogService(store,sessions,JSON,new AiCatalogPolicy("api.provider.test","CNY"),digest,control);
            var historicalCatalog=new HistoricalNativeModelCatalogFixture(store,sessions,JSON,new AiCatalogPolicy("api.provider.test","CNY"),digest,control,models,new NativeModelCredentialReferences(store));
            var mappingRequest=new NativeModelCatalogContracts.CreateRevision(NativeV1Contracts.VERSION,NativeV1Contracts.ExecutionBackend.LITELLM_DB_API,UUID.randomUUID().toString(),"核对原生公开映射合同","1",null,"20","1",String.valueOf(plan.reference().credentialVersion()),"offline-contract-fixture","fixture-1",List.of("TEXT"),32768L,4096L,List.of());
            var mappingResult=historicalCatalog.addRevision(admin,session,"901",mappingRequest);assertEquals("2",mappingResult.modelVersion());assertEquals(mappingResult,historicalCatalog.addRevision(admin,session,"901",mappingRequest));
            assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_native_model_intent",Integer.class));
            assertEquals(1L,new NativeProviderCredentialQueryService(store).list(admin,"20",1,20).items().getFirst().references().nativeModelMappings());
            var modelRequest=new NativeModelCatalogContracts.CreatePrice(NativeV1Contracts.VERSION,NativeV1Contracts.ExecutionBackend.LITELLM_DB_API,UUID.randomUUID().toString(),"核对跨数据库原生价格受理","2","1","CNY",NativeCostSchema.CATALOG_ID,NativeCostSchema.CATALOG_VERSION,NativeCostSchema.CATALOG_SHA256,List.of(
                new NativeModelCatalogContracts.CostField("input_cost_per_token","CNY_PER_TOKEN","0.000001",0,null),new NativeModelCatalogContracts.CostField("output_cost_per_token","CNY_PER_TOKEN","0.000002",0,null),new NativeModelCatalogContracts.CostField("cache_read_input_token_cost","CNY_PER_TOKEN","0.0000001",0,null)),
                List.of(new AiCatalogContracts.SourceInput(null,"合成源码合同价格","仅用于隔离开发联调，不证明真实人民币定价。","https://offline-contract.invalid/pricing","2026-10-01T00:00:00Z")),"2026-10-16T00:00:00Z");
            var modelReceipt=historicalCatalog.addPrice(admin,session,"901",modelRequest);
            var price=catalog.getPrice(admin,"901","1");assertEquals("CNY",price.currency());assertEquals("PROVIDED_UNVERIFIED",price.evidenceStatus());assertEquals("DECLARED_UNVERIFIED",price.costCatalogState());
            assertEquals(3,price.fields().size());assertNull(jdbc.queryForObject("select to_regclass(\'public.enterprise_ai_price_item\')",String.class));
            try(var worker=new AiOperationWorker(operations)){for(int i=0;i<8;i++){var work=operations.claim(UUID.randomUUID());if(work.isPresent())worker.process(work.get());}}
            var modelPlan=modelIntents.get(modelReceipt.operationId());assertNotNull(modelPlan.writeAckAt());assertNotNull(modelPlan.observedAt());
            var modelView=operations.get(admin,modelReceipt.operationId());assertEquals(AiContracts.State.RECOVERY_REQUIRED,modelView.state());
            assertEquals("NATIVE_MODEL_CNY_SOURCE_UNVERIFIED",modelView.error().code());assertNull(modelView.result());
            assertNull(jdbc.queryForObject("select active_revision from enterprise_ai_model where id=901",Long.class));assertFalse(jdbc.queryForObject("select enabled from enterprise_ai_model where id=901",Boolean.class));
            var sampledPrice=catalog.getPrice(admin,"901","1");assertNotNull(sampledPrice.nativeCostObservation());assertTrue(sampledPrice.nativeCostObservation().declaredRatesMatch());assertTrue(sampledPrice.nativeCostObservation().catalogDeclarationMatches());assertEquals("UNVERIFIED",sampledPrice.nativeCostObservation().currencyEvidence());assertEquals("0.000001",sampledPrice.nativeCostObservation().pricing().get("input_cost_per_token"));
            assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_ai_native_model_cost_sample",Integer.class));
            assertEquals(modelReceipt,historicalCatalog.addPrice(admin,session,"901",modelRequest));
            assertEquals(price.effectiveCostDigest(),modelPlan.specification().cost().effectiveDigest());
            assertEquals(1,nativeJdbc.queryForObject("select count(*) from \"LiteLLM_ProxyModelTable\" where model_id=?",Integer.class,modelPlan.specification().identity().deploymentId()));
            assertFalse(jdbc.queryForObject("select to_jsonb(x)::text from enterprise_ai_native_model_intent x",String.class).contains(secret));
            assertEquals(1L,new NativeProviderCredentialQueryService(store).list(admin,"20",1,20).items().getFirst().references().nativeModelMappings());
        }
    }
    @Test @Order(1) void realCredentialCreateMasksLookupAndEncryptsTheDatabaseValue() throws Exception {
        var reference=new NativeCredentialApiAdapter.Reference(42,7,UUID.randomUUID().toString(),UUID.randomUUID().toString());
        String name=reference.name(),secret="synthetic-"+UUID.randomUUID();char[] material=secret.toCharArray();
        try(var transport=transport()){
            var adapter=new NativeCredentialApiAdapter(transport,JSON,Clock.systemUTC());
            var acknowledged=adapter.createApiKey(reference,material);assertEquals(reference,acknowledged.reference());
            var found=adapter.lookup(reference).orElseThrow();assertEquals(List.of("api_key"),found.nativeFieldNames());assertFalse(found.toString().contains(secret));
            var stored=postgres.execInContainer("psql","-U","native_keys","-d","native_keys","-tAc","SELECT credential_values->>'api_key' FROM \"LiteLLM_CredentialsTable\" WHERE credential_name='"+name+"'");
            assertEquals(0,stored.getExitCode());assertFalse(stored.getStdout().isBlank());assertFalse(stored.getStdout().contains(secret));
            assertTrue(adapter.delete(reference).locallyAbsent());assertTrue(adapter.lookup(reference).isEmpty());
        }finally{Arrays.fill(material,'\0');}
    }
    @Test @Order(2) void independentDatabaseModelPricesCoexistAndTagBudgetKeepsItsOriginalCycle() throws Exception {
        var credential=new NativeCredentialApiAdapter.Reference(43,8,UUID.randomUUID().toString(),UUID.randomUUID().toString());
        try(var transport=transport()){
            var credentials=new NativeCredentialApiAdapter(transport,JSON,Clock.systemUTC());char[] material=("synthetic-"+UUID.randomUUID()).toCharArray();
            try{credentials.createApiKey(credential,material);}finally{Arrays.fill(material,'\0');}
            String first=UUID.randomUUID().toString(),second=UUID.randomUUID().toString();
            var models=new NativeModelApiAdapter(transport,JSON,new AiCatalogPolicy("offline-contract.invalid","CNY"),Clock.systemUTC());
            var observations=new NativeModelCostApiAdapter(transport,Clock.systemUTC());
            var candidates=new ArrayList<NativeModelApiAdapter.Specification>();
            for(var candidate:List.of(Map.entry(first,1),Map.entry(second,2))){
                int price=candidate.getValue();var identity=new NativeModelApiAdapter.Identity(43,1,price,candidate.getKey(),UUID.randomUUID().toString(),UUID.randomUUID().toString());
                var cost=new NativeModelApiAdapter.CostConfiguration(NativeCostSchema.CATALOG_ID,NativeCostSchema.CATALOG_VERSION,NativeCostSchema.CATALOG_SHA256,"CNY",Map.of(
                    "input_cost_per_token",new java.math.BigDecimal("0.000001").multiply(java.math.BigDecimal.valueOf(price)),
                    "output_cost_per_token",new java.math.BigDecimal("0.000002").multiply(java.math.BigDecimal.valueOf(price)),
                    "cache_read_input_token_cost",new java.math.BigDecimal("0.0000001").multiply(java.math.BigDecimal.valueOf(price))),price==1?Map.of():Map.of(
                    "input_cost_per_token",new java.math.BigDecimal("0.0000005"),"output_cost_per_token",new java.math.BigDecimal("0.000001"),
                    "cache_read_input_token_cost",new java.math.BigDecimal("0.00000002"),"windows",List.of(Map.of("hours_utc",List.of("00:00-06:00"),"weekdays",List.of(1,2,3,4,5)))));
                var specification=new NativeModelApiAdapter.Specification(identity,1,AiCatalogPolicy.PROTOCOL,"https://offline-contract.invalid/v1","openai/gpt-5",credential,cost);
                candidates.add(specification);assertEquals(identity,models.create(specification).identity());
            }
            var sampled=new ArrayList<NativeModelCostApiAdapter.Sample>();
            for(var candidate:candidates){
                var observed=models.lookup(candidate);assertEquals(candidate.identity(),observed.identity());assertEquals("PROCESS_LOCAL",observed.scope());
                assertEquals(candidate.cost().effectiveDigest(),observed.effectiveCostDigest());
                var sample=observations.observe(candidate);assertTrue(sample.declaredRatesMatch(),()->"Declared pricing="+NativeCostSchema.writeValues(candidate.cost().pricing())+"; observed pricing="+NativeCostSchema.writeValues(sample.pricing()));assertTrue(sample.undeclaredFields().contains("input_cost_per_token_flex"));assertTrue(sample.undeclaredFields().contains("output_cost_per_token_priority"));assertEquals("UNVERIFIED",sample.evidence().get("currencyEvidence"));sampled.add(sample);
            }
            assertNotEquals(sampled.get(0).pricingDigest(),sampled.get(1).pricingDigest());
            assertEquals(candidates.get(1).cost().offPeakPricing(),sampled.get(1).pricing().get("off_peak_pricing"));assertFalse(sampled.get(1).undeclaredFields().contains("off_peak_pricing"));
            var budgets=new NativeV1AdminAdapter(transport,JSON,Clock.systemUTC());String tag="dw-tag-"+UUID.randomUUID(),budget="dw-budget-"+UUID.randomUUID();Instant intent=Instant.now();
            budgets.requireDepartmentManagementReady();budgets.createBudget(budget,null,NativeV1Contracts.Subject.DEPARTMENT,intent);
            assertEquals(200, call("POST", "/tag/new", Map.of("name", tag, "budget_id", budget)).statusCode());
            var before=budgets.observeBudget(NativeV1Contracts.Subject.DEPARTMENT,tag);assertNull(before.spend());
            assertEquals(budget, before.budgetId());
            assertEquals(NativeV1Contracts.Presence.SOURCE_UNAVAILABLE,before.spendPresence());
            var changed=budgets.adjustBudget(tag,new NativeV1Contracts.BudgetChange(NativeV1Contracts.Subject.DEPARTMENT,NativeV1Contracts.BudgetAction.LIMIT,new java.math.BigDecimal("100")));
            assertEquals(before.resetAt(),changed.resetAt());assertEquals(before.budgetId(),changed.budgetId());
            var removed=budgets.adjustBudget(tag,new NativeV1Contracts.BudgetChange(NativeV1Contracts.Subject.DEPARTMENT,NativeV1Contracts.BudgetAction.REMOVE,null));
            assertNull(removed.limit());assertEquals(before.resetAt(),removed.resetAt());
            assertEquals(200,call("POST","/reload/model_cost_map",Map.of()).statusCode());
            var probe=new LinkedHashMap<String,Object>();probe.put("scope",TARGET_RUNTIME?"TARGET_RUNTIME_CONTRACT_PROBE":"DEVELOPMENT_RUNTIME_PROBE");probe.put("runtimeProfile",TARGET_RUNTIME?"LITELLM_NATIVE_RUNTIME_V1":"SOURCE_OVERLAY");probe.put("runtimePatch",COST_REPLAY_PATCH?"daswork-router-cost-replay-off-peak-dates-v1":"none");
            var reloadedSource=JSON.read(call("GET","/model/cost_map/source",null).body(),Map.class);assertEquals(NativeCostSchema.CATALOG_VERSION,reloadedSource.get("source_revision"));assertNotEquals(sampled.getFirst().catalog().loadedAt(),Instant.parse(reloadedSource.get("loaded_at").toString()));
            var afterReload=probeCosts(observations,candidates,sampled);probe.put("afterReload",afterReload);
            if(COST_REPLAY_PATCH)assertEquals(List.of("MATCHED_MANAGEMENT_SAMPLE","MATCHED_MANAGEMENT_SAMPLE"),afterReload);
            // An absent cost entry is a failed qualification, never permission to reuse a previous sample.
            var nativeLogs=litellm.getLogs();probe.put("targetRustModuleFailureLogged",nativeLogs.contains("No module named 'litellm_rust"));
            probe.put("portBeforeRestart",origin().getPort());litellm.getDockerClient().restartContainerCmd(litellm.getContainerId()).exec();
            boolean restarted=false;
            for(int attempt=0;attempt<90;attempt++){
                try{if(call("GET","/health/liveliness",null).statusCode()==200){restarted=true;break;}}catch(Exception starting){/* Isolated process may still be starting. */}Thread.sleep(500);
            }
            probe.put("managementRestartReady",restarted);probe.put("portAfterRestart",origin().getPort());
            if(COST_REPLAY_PATCH || TARGET_RUNTIME)assertTrue(restarted,"Selected isolated runtime must restart before this contract can pass");
            if(restarted){try(var afterRestart=transport()){
                var restartedObservations=new NativeModelCostApiAdapter(afterRestart,Clock.systemUTC());
                var afterRestartCosts=probeCosts(restartedObservations,candidates,sampled);probe.put("afterRestart",afterRestartCosts);
                assertEquals(200,call("POST","/reload/model_cost_map",Map.of()).statusCode());var afterRestartReload=probeCosts(restartedObservations,candidates,sampled);probe.put("afterRestartReload",afterRestartReload);
                if(COST_REPLAY_PATCH){
                    assertEquals(List.of("MATCHED_MANAGEMENT_SAMPLE","MATCHED_MANAGEMENT_SAMPLE"),afterRestartCosts);
                    assertEquals(List.of("MATCHED_MANAGEMENT_SAMPLE","MATCHED_MANAGEMENT_SAMPLE"),afterRestartReload);
                    for(var candidate:candidates)assertEquals(200,call("POST","/model/delete",Map.of("id",candidate.identity().deploymentId())).statusCode());
                    assertEquals(200,call("POST","/reload/model_cost_map",Map.of()).statusCode());
                    for(var candidate:candidates)assertEquals(404,call("GET","/utils/model_info?model="+candidate.identity().deploymentId(),null).statusCode());
                    probe.put("deletedCostsStayAbsentAfterReload",true);
                }
            }}else{probe.put("afterRestart",List.of("NOT_ATTEMPTED_RUNTIME_UNAVAILABLE"));probe.put("afterRestartReload",List.of("NOT_ATTEMPTED_RUNTIME_UNAVAILABLE"));}
            probe.put("targetRustModuleFailureLogged",litellm.getLogs().contains("No module named 'litellm_rust"));
            if(TARGET_RUNTIME)assertEquals(false,probe.get("targetRustModuleFailureLogged"),"Target runtime must retain its compiled Rust module after restart");
            var processState=litellm.getDockerClient().inspectContainerCmd(litellm.getContainerId()).exec().getState();probe.put("containerExitCode",processState.getExitCodeLong());probe.put("containerRunning",processState.getRunning());
            probe.put("currencyEvidence","UNVERIFIED");probe.put("freezeState","UNVERIFIED");System.out.println("DASWORK_NATIVE_COST_PROBE "+JSON.write(probe));
        }
    }
    @Test @Order(1) void exactDeploymentDeleteKeepsSameRouteSuccessorAndSeparatesAckFromLocalVisibility() throws Exception {
        var credential=new NativeCredentialApiAdapter.Reference(44,9,UUID.randomUUID().toString(),UUID.randomUUID().toString());
        try(var transport=transport()){
            var credentials=new NativeCredentialApiAdapter(transport,JSON,Clock.systemUTC());char[] material=("synthetic-"+UUID.randomUUID()).toCharArray();
            try{credentials.createApiKey(credential,material);}finally{Arrays.fill(material,'\0');}
            var models=new NativeModelApiAdapter(transport,JSON,new AiCatalogPolicy("offline-contract.invalid","CNY"),Clock.systemUTC());
            var observations=new NativeModelCostApiAdapter(transport,Clock.systemUTC());
            var cost=new NativeModelApiAdapter.CostConfiguration(NativeCostSchema.CATALOG_ID,NativeCostSchema.CATALOG_VERSION,NativeCostSchema.CATALOG_SHA256,"CNY",Map.of(
                "input_cost_per_token",new java.math.BigDecimal("0.000001"),"output_cost_per_token",new java.math.BigDecimal("0.000002"),"cache_read_input_token_cost",new java.math.BigDecimal("0.0000001")));
            var candidates=new ArrayList<NativeModelApiAdapter.Specification>();
            for(int i=0;i<2;i++){
                var identity=new NativeModelApiAdapter.Identity(44,1,1,UUID.randomUUID().toString(),UUID.randomUUID().toString(),UUID.randomUUID().toString());
                var candidate=new NativeModelApiAdapter.Specification(identity,1,AiCatalogPolicy.PROTOCOL,"https://offline-contract.invalid/v1","openai/gpt-5",credential,cost);
                candidates.add(candidate);assertEquals(identity,models.create(candidate).identity());assertEquals(identity,models.lookup(candidate).identity());
            }
            var original=candidates.getFirst();var successor=candidates.getLast();assertEquals(original.identity().route(),successor.identity().route());assertNotEquals(original.identity().deploymentId(),successor.identity().deploymentId());
            var nativeJdbc=new JdbcTemplate(new DriverManagerDataSource("jdbc:postgresql://"+postgres.getHost()+":"+postgres.getMappedPort(5432)+"/native_keys","native_keys",PASSWORD));
            assertEquals(2,nativeJdbc.queryForObject("select count(*) from \"LiteLLM_ProxyModelTable\" where model_name=?",Integer.class,original.identity().route()));
            var successorCost=observations.observe(successor);assertTrue(successorCost.declaredRatesMatch());
            var ack=models.delete(original);assertEquals(original.identity(),ack.identity());assertEquals(cost.effectiveDigest(),ack.effectiveCostDigest());
            var observation=models.observeDeletion(original);assertEquals("NOT_VISIBLE",observation.visibility());assertEquals("PROCESS_LOCAL",observation.scope());assertEquals(original.identity(),observation.identity());
            assertEquals(0,nativeJdbc.queryForObject("select count(*) from \"LiteLLM_ProxyModelTable\" where model_id=?",Integer.class,original.identity().deploymentId()));
            assertEquals(1,nativeJdbc.queryForObject("select count(*) from \"LiteLLM_ProxyModelTable\" where model_id=?",Integer.class,successor.identity().deploymentId()));
            assertEquals(successor.identity(),models.lookup(successor).identity());assertEquals("PRESENT",models.observeDeletion(successor).visibility());
            var successorCostAfterDelete=observations.observe(successor);assertTrue(successorCostAfterDelete.declaredRatesMatch());assertEquals(successorCost.pricingDigest(),successorCostAfterDelete.pricingDigest());
            assertEquals("NATIVE_MODEL_RESULT_UNKNOWN",assertThrows(EnterpriseException.class,()->models.delete(original)).code());
            assertEquals(successor.identity(),models.lookup(successor).identity());
            assertEquals(successor.identity(),models.delete(successor).identity());assertEquals("NOT_VISIBLE",models.observeDeletion(successor).visibility());
            assertTrue(credentials.delete(credential).locallyAbsent());
            System.out.println("DASWORK_NATIVE_DELETE_PROBE "+JSON.write(Map.of("exactDeploymentDeleted",true,"sameRouteSuccessorPreserved",true,"successorEffectiveCostPreserved",true,"deleteAckSeparateFromLocalVisibility",true,"observationScope","PROCESS_LOCAL","retirementPermission","NOT_GRANTED","inferenceCalls",0)));
        }
    }
    @Test @Order(1) void currentModelUpdatesKeepIdentityAndRoundTripPriceIntentsWithoutInference() throws Exception {
        assertTrue(TARGET_RUNTIME && COST_REPLAY_PATCH,"This case qualifies only the installed pinned runtime profile");
        assertEquals("sha256:d28bef044eefe86d97ea3ffa3669e62ca15e2dd063ad63497864b4a10195ef12",litellm.getDockerClient().inspectContainerCmd(litellm.getContainerId()).exec().getImageId());
        assertEquals(0,litellm.execInContainer("python","/app/daswork/verify-runtime.py").getExitCode());
        var identity=new NativeModelApiAdapter.ManagedIdentity(99501,UUID.randomUUID().toString(),"dw-model-99501");
        var credential=new NativeCredentialApiAdapter.ManagedReference(99502,"dw-provider-99502-managed");
        try(var transport=transport()){
            var credentials=new NativeCredentialApiAdapter(transport,JSON,Clock.systemUTC());
            credentials.saveApiKey(credential,"synthetic-native-current-model-key".toCharArray());
            var models=new NativeModelApiAdapter(transport,JSON,new AiCatalogPolicy("api.provider.test","CNY"),Clock.systemUTC());
            var observations=new NativeModelCostApiAdapter(transport,Clock.systemUTC());
            var initial=NativeModelPricing.resolve(new NativeModelPricing.Edit("CNY",Map.of(
                "input_cost_per_token",new NativeModelPricing.Change(NativeModelPricing.Action.SET,NativeModelPricing.Unit.CNY_PER_MILLION_TOKENS,"2",null),
                "output_cost_per_token",new NativeModelPricing.Change(NativeModelPricing.Action.SET,NativeModelPricing.Unit.CNY_PER_MILLION_TOKENS,"4",null),
                "cache_read_input_token_cost",new NativeModelPricing.Change(NativeModelPricing.Action.SET,NativeModelPricing.Unit.CNY_PER_MILLION_TOKENS,"0",null),
                "cache_creation_input_token_cost",new NativeModelPricing.Change(NativeModelPricing.Action.SET,NativeModelPricing.Unit.CNY_PER_MILLION_TOKENS,"3",null),
                "input_cost_per_second",new NativeModelPricing.Change(NativeModelPricing.Action.SET,NativeModelPricing.Unit.CNY_PER_SECOND,"0.25",null))),Map.of());
            var original=new NativeModelApiAdapter.ManagedSpecification(identity,1,UUID.randomUUID().toString(),"https://api.provider.test/v1","openai/offline-contract-fixture",credential,initial);
            assertEquals(identity,models.createManaged(original).identity());
            var before=observations.observeManaged(original);assertEquals(new java.math.BigDecimal("0.000002"),before.overrides().get("input_cost_per_token"));
            assertEquals(java.math.BigDecimal.ZERO,before.overrides().get("cache_read_input_token_cost"));
            var edit=NativeModelPricing.resolve(new NativeModelPricing.Edit("CNY",Map.of(
                "input_cost_per_token",new NativeModelPricing.Change(NativeModelPricing.Action.SET,NativeModelPricing.Unit.CNY_PER_MILLION_TOKENS,"5",null),
                "output_cost_per_token",new NativeModelPricing.Change(NativeModelPricing.Action.KEEP,null,null,null),
                "cache_read_input_token_cost",new NativeModelPricing.Change(NativeModelPricing.Action.INHERIT_INPUT,null,null,null),
                "cache_creation_input_token_cost",new NativeModelPricing.Change(NativeModelPricing.Action.CLEAR,null,null,null))),before.overrides());
            var updated=new NativeModelApiAdapter.ManagedSpecification(identity,1,UUID.randomUUID().toString(),original.apiBase(),original.upstreamModel(),credential,edit);
            assertEquals(identity,models.updateManaged(updated).identity());
            var after=observations.observeManaged(updated);assertEquals(new java.math.BigDecimal("0.000005"),after.overrides().get("input_cost_per_token"));
            assertEquals(before.overrides().get("output_cost_per_token"),after.overrides().get("output_cost_per_token"));
            assertEquals(new java.math.BigDecimal("0.000005"),after.overrides().get("cache_read_input_token_cost"));
            assertFalse(after.overrides().containsKey("cache_creation_input_token_cost"));
            assertEquals(before.overrides().get("input_cost_per_second"),after.overrides().get("input_cost_per_second"));
            var jdbc=new JdbcTemplate(new DriverManagerDataSource("jdbc:postgresql://"+postgres.getHost()+":"+postgres.getMappedPort(5432)+"/native_keys","native_keys",PASSWORD));
            assertEquals(1,jdbc.queryForObject("select count(*) from \"LiteLLM_ProxyModelTable\" where model_id=?",Integer.class,identity.deploymentId()));
            assertEquals(1,jdbc.queryForObject("select count(*) from \"LiteLLM_ProxyModelTable\" where model_name=?",Integer.class,identity.route()));
            System.out.println("DASWORK_NATIVE_CURRENT_MODEL_PRICING "+JSON.write(Map.of("sameNativeModelId",true,"sameRoute",true,"zeroExplicit",true,"clearRemovedOverride",true,"keepPreserved",true,"inheritInputExplicit",true,"secondsUnconverted",true,"inferenceCalls",0,"formalCnyAcceptance",false)));
        }
    }

    @Test @Order(1) void currentAdvancedPricingRoundTripsAtNativeLocationsWithoutInference() throws Exception {
        assertTrue(TARGET_RUNTIME && COST_REPLAY_PATCH);
        assertEquals("sha256:d28bef044eefe86d97ea3ffa3669e62ca15e2dd063ad63497864b4a10195ef12",litellm.getDockerClient().inspectContainerCmd(litellm.getContainerId()).exec().getImageId());
        var identity=new NativeModelApiAdapter.ManagedIdentity(99511,UUID.randomUUID().toString(),"dw-model-99511");
        var credential=NativeCredentialApiAdapter.ManagedReference.forProvider(99512);
        try(var transport=transport()){
            new NativeCredentialApiAdapter(transport,JSON,Clock.systemUTC()).saveApiKey(credential,"synthetic-native-advanced-price-key".toCharArray());
            var models=new NativeModelApiAdapter(transport,JSON,new AiCatalogPolicy("api.provider.test","CNY"),Clock.systemUTC());
            var observations=new NativeModelCostApiAdapter(transport,Clock.systemUTC());
            var offPeak=Map.of("windows",List.of(Map.of("hours_utc",List.of("00:00-06:00"),"weekdays",List.of(1,2,3,4,5))),
                "weekday_timezone","Asia/Shanghai","cache_creation_input_token_cost","0.000001","output_cost_per_reasoning_token","0.000002");
            var tiers=List.of(Map.of("range",Arrays.asList(0,128000),"input_cost_per_token","0.000002"),Map.of("range",Arrays.asList(128000,256000),"input_cost_per_token","0.000004"));
            var pricing=NativeModelPricing.resolve(new NativeModelPricing.Edit("CNY",Map.of(
                "input_cost_per_token",new NativeModelPricing.Change(NativeModelPricing.Action.SET,NativeModelPricing.Unit.CNY_PER_MILLION_TOKENS,"2",null),
                "output_cost_per_token",new NativeModelPricing.Change(NativeModelPricing.Action.SET,NativeModelPricing.Unit.CNY_PER_MILLION_TOKENS,"4",null),
                "input_cost_per_token_above_128k_tokens",new NativeModelPricing.Change(NativeModelPricing.Action.SET,NativeModelPricing.Unit.NATIVE,null,"0.000004"),
                "tiered_pricing",new NativeModelPricing.Change(NativeModelPricing.Action.SET,NativeModelPricing.Unit.NATIVE,null,tiers),
                "off_peak_pricing",new NativeModelPricing.Change(NativeModelPricing.Action.SET,NativeModelPricing.Unit.NATIVE,null,offPeak))),Map.of());
            var spec=new NativeModelApiAdapter.ManagedSpecification(identity,1,UUID.randomUUID().toString(),"https://api.provider.test/v1","openai/offline-contract-fixture",credential,pricing);
            models.createManaged(spec);
            var raw=JSON.read(call("GET","/model/info?litellm_model_id="+identity.deploymentId(),null).body(),Map.class);
            var row=(Map<?,?>)((List<?>)raw.get("data")).getFirst();var params=(Map<?,?>)row.get("litellm_params");var info=(Map<?,?>)row.get("model_info");
            var safePricing=new TreeMap<String,Object>();for(String field:pricing.parameters().keySet())safePricing.put(field,params.get(field));
            System.out.println("DASWORK_NATIVE_ADVANCED_READBACK "+JSON.write(safePricing));
            for(var field:pricing.parameters().entrySet())assertEquals(NativeCostSchema.normalize(Map.of(field.getKey(),field.getValue())),NativeCostSchema.normalize(Map.of(field.getKey(),params.get(field.getKey()))),"native field "+field.getKey());
            assertEquals(pricing.modelInfo(),NativeCostSchema.normalize(Map.of("off_peak_pricing",info.get("off_peak_pricing"))),"off_peak_pricing location");
            var before=observations.observeManaged(spec);
            assertEquals(pricing.modelInfo().get("off_peak_pricing"),before.overrides().get("off_peak_pricing"));
            assertEquals(pricing.parameters().get("tiered_pricing"),before.overrides().get("tiered_pricing"));
            assertEquals(new java.math.BigDecimal("0.000004"),before.overrides().get("input_cost_per_token_above_128k_tokens"));
            var edit=NativeModelPricing.resolve(new NativeModelPricing.Edit("CNY",Map.of("tiered_pricing",new NativeModelPricing.Change(NativeModelPricing.Action.CLEAR,null,null,null))),before.overrides());
            var changed=new NativeModelApiAdapter.ManagedSpecification(identity,1,UUID.randomUUID().toString(),spec.apiBase(),spec.upstreamModel(),credential,edit);
            models.updateManaged(changed);var after=observations.observeManaged(changed);assertFalse(after.overrides().containsKey("tiered_pricing"));
            assertEquals(before.overrides().get("off_peak_pricing"),after.overrides().get("off_peak_pricing"));
            System.out.println("DASWORK_NATIVE_CURRENT_ADVANCED_PRICING "+JSON.write(Map.of("sameNativeModelId",true,"offPeakModelInfo",true,"thresholdAndTierParams",true,"tierClear",true,"inferenceCalls",0,"feeCalculationVerified",false)));
        }
    }

    private static List<String> probeCosts(NativeModelCostApiAdapter observations,List<NativeModelApiAdapter.Specification> candidates,List<NativeModelCostApiAdapter.Sample> original){
        var results=new ArrayList<String>();
        for(int i=0;i<candidates.size();i++){
            try{var actual=observations.observe(candidates.get(i));assertEquals(original.get(i).pricingDigest(),actual.pricingDigest());results.add("MATCHED_MANAGEMENT_SAMPLE");}
            catch(EnterpriseException unavailable){assertEquals("NATIVE_MODEL_COST_UNVERIFIED",unavailable.code());results.add("UNAVAILABLE_QUALIFICATION_REFUSED");}
        }return results;
    }
    private static boolean allCleared(char[] material){for(char value:material)if(value!='\0')return false;return true;}
    private static URI origin(){
        // HostPort=0 can be reassigned by Docker restart; Testcontainers keeps its initial inspection cached.
        var current=litellm.getDockerClient().inspectContainerCmd(litellm.getContainerId()).exec();
        var bindings=current.getNetworkSettings().getPorts().getBindings().get(new com.github.dockerjava.api.model.ExposedPort(4000));
        if(bindings==null || bindings.length!=1)throw new IllegalStateException("Isolated native management port unavailable");
        return URI.create("https://localhost:"+bindings[0].getHostPortSpec());
    }
    private static LiteLlmAdminAdapter transport() throws Exception {try(var input=Files.newInputStream(TLS.root.resolve("server.crt"))){var certificate=java.security.cert.CertificateFactory.getInstance("X.509").generateCertificate(input);
        return new LiteLlmAdminAdapter(origin(),TLS.client(null).sslContext(),GatewayServiceIdentity.fingerprint((java.security.cert.X509Certificate)certificate),MASTER.toCharArray(),JSON);}}
    private static HttpResponse<String> call(String method,String path,Map<String,?> body) throws Exception {
        return TLS.client(null).send(HttpRequest.newBuilder(origin().resolve(path)).header("Authorization","Bearer "+MASTER).header("Content-Type","application/json").timeout(Duration.ofSeconds(15))
            .method(method,body==null?HttpRequest.BodyPublishers.noBody():HttpRequest.BodyPublishers.ofString(JSON.write(body))).build(),HttpResponse.BodyHandlers.ofString());
    }
    private static Path configuration(){try {Path path=TLS.root.resolve("native-source-config.yaml");Files.writeString(path,"""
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
        """);return path;}catch(Exception failure){throw new IllegalStateException("Cannot create isolated fixed-source configuration");}}
}
