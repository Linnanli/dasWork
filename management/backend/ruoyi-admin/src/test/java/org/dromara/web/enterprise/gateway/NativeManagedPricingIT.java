package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.deployment.DeploymentTestTls;
import org.dromara.web.enterprise.integration.AiJson;
import org.dromara.web.enterprise.model.AiCatalogPolicy;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.condition.EnabledIfSystemProperty;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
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
import java.time.*;
import java.util.*;

import static org.awaitility.Awaitility.await;
import static org.junit.jupiter.api.Assertions.*;
import static org.dromara.web.enterprise.gateway.NativeModelPricing.*;

/** Pinned native pricing and actual spend writes with synthetic HTTPS usage, no license mock or paid provider. */
@Tag("integration") @Testcontainers
@EnabledIfSystemProperty(named="daswork.native.current-pricing",matches="true")
class NativeManagedPricingIT {
    private static final DeploymentTestTls TLS=new DeploymentTestTls();
    private static final Network NETWORK=Network.newNetwork();
    private static final AiJson JSON=new AiJson(JsonMapper.builder().build());
    private static final String PASSWORD=UUID.randomUUID().toString(),MASTER="sk-"+UUID.randomUUID();
    @Container static final GenericContainer<?> postgres=loopback(new GenericContainer<>("postgres:17-alpine"),5432)
        .withNetwork(NETWORK).withNetworkAliases("native-pricing-postgres")
        .withEnv("POSTGRES_DB","native_keys").withEnv("POSTGRES_USER","native_keys").withEnv("POSTGRES_PASSWORD",PASSWORD)
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n",2));
    @Container static final GenericContainer<?> nativeService=loopback(new GenericContainer<>("daswork/litellm-native-runtime:246c0e12-off-peak-dates-v1"),4000)
        .withNetwork(NETWORK).dependsOn(postgres).withExtraHost("api.provider.test","127.0.0.1")
        .withEnv("DATABASE_URL","postgresql://native_keys:"+PASSWORD+"@native-pricing-postgres:5432/native_keys")
        .withEnv("STORE_MODEL_IN_DB","True").withEnv("LITELLM_MASTER_KEY",MASTER).withEnv("LITELLM_SALT_KEY",UUID.randomUUID().toString())
        .withEnv("LITELLM_LOCAL_MODEL_COST_MAP","True").withEnv("LITELLM_TELEMETRY","False").withEnv("SSL_CERT_FILE","/tests/upstream.crt")
        .withCopyToContainer(MountableFile.forHostPath(configuration()),"/tests/config.yaml")
        .withCopyToContainer(MountableFile.forHostPath(upstreamCertificate()),"/tests/upstream.crt")
        .withCopyToContainer(MountableFile.forHostPath(TLS.root.resolve("upstream.key")),"/tests/upstream.key")
        .withCopyToContainer(MountableFile.forClasspathResource("enterprise/litellm-pricing-upstream.py"),"/tests/upstream.py")
        .withCopyToContainer(MountableFile.forHostPath(TLS.root.resolve("server.key")),"/tests/server.key")
        .withCopyToContainer(MountableFile.forHostPath(TLS.root.resolve("server.crt")),"/tests/server.crt")
        .withCreateContainerCmdModifier(c->c.withEntrypoint("sh","-c","python /tests/upstream.py & prisma db push --schema=/app/schema.prisma --skip-generate && exec litellm \"$@\"","--"))
        .withCommand("--config","/tests/config.yaml","--host","0.0.0.0","--port","4000","--num_workers","1","--ssl_keyfile_path","/tests/server.key","--ssl_certfile_path","/tests/server.crt")
        .waitingFor(Wait.forLogMessage(".*Application startup complete.*\\n",1).withStartupTimeout(Duration.ofMinutes(3)));

    @AfterAll static void close() throws Exception {nativeService.stop();postgres.stop();NETWORK.close();TLS.close();}
    @BeforeAll static void verifyRuntime() throws Exception {
        assertEquals("sha256:d28bef044eefe86d97ea3ffa3669e62ca15e2dd063ad63497864b4a10195ef12",nativeService.getDockerClient().inspectContainerCmd(nativeService.getContainerId()).exec().getImageId());
        assertEquals(0,nativeService.execInContainer("python","/app/daswork/verify-runtime.py").getExitCode());
        assertTrue(nativeService.getLogs().contains("DASWORK_SYNTHETIC_USAGE_HTTPS_READY"));
        assertEquals(403,call("POST","/organization/new",Map.of("organization_alias","unlicensed","organization_id","dw-no-license")).statusCode());
    }
    private record Run(String requestId,BigDecimal amount,int promptTokens,BigDecimal nativeDurationMs) { }

    @Test void currentPricesComputeNativeSpendAndEditingPreservesHistoricalAmounts() throws Exception {
        try(var transport=transport()){
            var models=models(transport);var observations=new NativeModelCostApiAdapter(transport,Clock.systemUTC());var initial=spec(99601,"offline-current-price",rates("2","4","0","3","6"));
            install(models,transport,initial);var before=observations.observeManaged(initial,observations.observeManaged(initial));
            assertEquals("EXPLICIT_OVERRIDE",before.sources().get("cache_read_input_token_cost"));assertEquals("UNVERIFIED",before.currencyEvidence());
            var first=run(initial,"normal",new BigDecimal("0.00214"));
            var edit=resolve(new Edit("CNY",Map.of("input_cost_per_token",million("5"),"cache_read_input_token_cost",new Change(Action.INHERIT_INPUT,null,null,null),
                "cache_creation_input_token_cost",million("7"))),observations.observeManaged(initial).overrides());
            var updated=new NativeModelApiAdapter.ManagedSpecification(initial.identity(),1,UUID.randomUUID().toString(),initial.apiBase(),initial.upstreamModel(),initial.credential(),edit);
            models.updateManaged(updated);observations.observeManaged(updated);var second=run(updated,"normal",new BigDecimal("0.00564"));
            assertAmount(first.amount(),new BigDecimal(log(first.requestId()).get("spend").toString()));
            assertNotEquals(first.amount(),second.amount());assertEquals(1,jdbc().queryForObject("select count(*) from \"LiteLLM_ProxyModelTable\" where model_id=?",Integer.class,initial.identity().deploymentId()));
            proof("CURRENT_TOKEN_SPEND",Map.of("sameModelId",true,"oldSpendUnchanged",true,"zeroReadPrice",true,"inheritInput",true,"nativeRequestCount",2));
        }
    }
    @Test void missingAndClearedCachePricesRemainVisibleNativeFallbackWithoutCnyClaim() throws Exception {
        try(var transport=transport()){
            var models=models(transport);var observations=new NativeModelCostApiAdapter(transport,Clock.systemUTC());var config=spec(99611,"gpt-4.1-mini",rates("2","4",null,"3","6"));
            install(models,transport,config);var sample=observations.observeManaged(config,observations.observeManaged(config));
            assertEquals("NATIVE_FALLBACK",sample.sources().get("cache_read_input_token_cost"));assertEquals("UNVERIFIED",sample.currencyEvidence());
            var fallback=(BigDecimal)sample.pricing().get("cache_read_input_token_cost");assertNotNull(fallback);
            run(config,"normal",new BigDecimal("0.00214").add(fallback.multiply(new BigDecimal("200"))));
            var zero=edit(config,Map.of("cache_read_input_token_cost",million("0")),observations);models.updateManaged(zero);
            run(zero,"normal",new BigDecimal("0.00214"));
            var clear=edit(zero,Map.of("cache_read_input_token_cost",new Change(Action.CLEAR,null,null,null)),observations);models.updateManaged(clear);
            var observed=observations.observeManaged(clear);assertFalse(observed.overrides().containsKey("cache_read_input_token_cost"));
            var after=observations.observeManaged(clear,observed);assertEquals("NATIVE_FALLBACK",after.sources().get("cache_read_input_token_cost"));
            var clearedFallback=(BigDecimal)after.pricing().get("cache_read_input_token_cost");assertNotNull(clearedFallback);
            run(clear,"normal",new BigDecimal("0.00214").add(clearedFallback.multiply(new BigDecimal("200"))));
            proof("NATIVE_CACHE_FALLBACK",Map.of("before",fallback.toPlainString(),"afterClear",clearedFallback.toPlainString(),"source","NATIVE_FALLBACK","currencyEvidence","UNVERIFIED","nativeRequestCount",3));
        }
    }
    @Test void tieredAndOffPeakRatesDriveNativeSpendAndTokenPricingPrecedesSeconds() throws Exception {
        try(var transport=transport()){
            var models=models(transport);var changes=new LinkedHashMap<>(rates("2","4","1","3","6"));
            changes.put("tiered_pricing",nativeValue(List.of(
                Map.of("range",List.of(0,128000),"input_cost_per_token","0.000002","output_cost_per_token","0.000004","cache_read_input_token_cost","0.000001","cache_creation_input_token_cost","0.000003","output_cost_per_reasoning_token","0.000006"),
                Map.of("range",List.of(128000,256000),"input_cost_per_token","0.000006","output_cost_per_token","0.000008","cache_read_input_token_cost","0.000002","cache_creation_input_token_cost","0.000007","output_cost_per_reasoning_token","0.00001"))));
            var tiered=spec(99621,"offline-tier-price",changes);install(models,transport,tiered);run(tiered,"long",new BigDecimal("0.90014"));
            var offPeak=new LinkedHashMap<>(rates("2","4","1","3","6"));
            offPeak.put("off_peak_pricing",nativeValue(Map.of("hours_utc",List.of("00:00-00:00"),"input_cost_per_token","0.000001","output_cost_per_token","0.000003",
                "cache_read_input_token_cost","0","cache_creation_input_token_cost","0.000002","output_cost_per_reasoning_token","0.000005")));
            var off=spec(99622,"offline-off-peak-price",offPeak);install(models,transport,off);run(off,"normal",new BigDecimal("0.00124"));
            var tokenAndSecond=new LinkedHashMap<>(rates("2","4","0","3","6"));tokenAndSecond.put("input_cost_per_second",new Change(Action.SET,Unit.CNY_PER_SECOND,"25",null));
            var token=spec(99623,"offline-token-priority",tokenAndSecond);install(models,transport,token);run(token,"normal",new BigDecimal("0.00214"));
            proof("ADVANCED_TOKEN_SPEND",Map.of("tiered",true,"offPeak",true,"reasoning",true,"tokenPrecedesSeconds",true,"nativeRequestCount",3));
        }
    }
    @Test void pureSecondsUseNativeElapsedTimeAndPriceEditsReachTheWarmRouter() throws Exception {
        try(var transport=transport()){
            var models=models(transport);var observations=new NativeModelCostApiAdapter(transport,Clock.systemUTC());var initial=spec(99631,"offline-seconds",Map.of(
                "input_cost_per_second",new Change(Action.SET,Unit.CNY_PER_SECOND,"0.02",null),
                "output_cost_per_second",new Change(Action.SET,Unit.CNY_PER_SECOND,"0.09",null)));
            install(models,transport,initial);
            var first=run(initial,"seconds");assertSecondRate(first,"0.02");
            var updated=edit(initial,Map.of("input_cost_per_second",new Change(Action.SET,Unit.CNY_PER_SECOND,"0.04",null)),observations);
            models.updateManaged(updated);
            var observed=observations.observeManaged(updated);var sample=observations.observeManaged(updated,observed);
            assertEquals(new BigDecimal("0.04"),sample.pricing().get("input_cost_per_second"));
            var second=run(updated,"seconds");assertSecondRate(second,"0.04");
            var repeated=run(updated,"seconds");assertSecondRate(repeated,"0.04");
            assertAmount(first.amount(),new BigDecimal(log(first.requestId()).get("spend").toString()));
            proof("PURE_SECONDS_WARM_UPDATE",Map.of("sameModelId",true,"inputPrecedesOutput",true,
                "nativeSamples",List.of(secondsEvidence(first,"0.02"),secondsEvidence(second,"0.04"),secondsEvidence(repeated,"0.04")),"nativeRequestCount",3));
        }
    }
    @Test void contextThresholdIsStrictAndWarmUpdatesKeepBelowThresholdRates() throws Exception {
        try(var transport=transport()){
            var models=models(transport);var observations=new NativeModelCostApiAdapter(transport,Clock.systemUTC());var prices=new LinkedHashMap<>(rates("2","4","1","3",null));
            prices.put("input_cost_per_token_above_128k_tokens",nativeValue("0.000006"));
            prices.put("output_cost_per_token_above_128k_tokens",nativeValue("0.000008"));
            var initial=spec(99641,"offline-threshold",prices);install(models,transport,initial);
            run(initial,"threshold-edge",new BigDecimal("0.2563"));
            var above=run(initial,"threshold-crossed",new BigDecimal("0.767506"));
            var updated=edit(initial,Map.of("input_cost_per_token_above_128k_tokens",nativeValue("0.000010"),
                "output_cost_per_token_above_128k_tokens",nativeValue("0.000012")),observations);models.updateManaged(updated);
            run(updated,"threshold-crossed",new BigDecimal("1.27871"));
            run(updated,"threshold-edge",new BigDecimal("0.2563"));
            assertAmount(above.amount(),new BigDecimal(log(above.requestId()).get("spend").toString()));
            proof("STRICT_THRESHOLD_WARM_UPDATE",Map.of("threshold",128000,"atBoundaryUsesBase",true,
                "aboveBoundaryUsesThreshold",true,"sameModelId",true,"oldSpendUnchanged",true,"nativeRequestCount",4));
        }
    }
    @Test void audioAndOtherModalityUsageUseExplicitUnitsAndWarmPriceUpdates() throws Exception {
        try(var transport=transport()){
            var models=models(transport);var observations=new NativeModelCostApiAdapter(transport,Clock.systemUTC());var prices=new LinkedHashMap<>(rates("2","4","1","3","6"));
            Map.of("input_cost_per_audio_token","0.000008","output_cost_per_audio_token","0.000010",
                "cache_read_input_audio_token_cost","0.000002","output_cost_per_image_token","0.000009",
                "output_cost_per_video_token","0.000010","input_cost_per_audio_per_second","0.5",
                "input_cost_per_video_per_second","0.6","input_cost_per_image","0.7",
                "input_cost_per_query","0.8","input_cost_per_character","0.01").forEach((field,amount)->prices.put(field,nativeValue(amount)));
            var initial=spec(99651,"offline-modalities",prices);install(models,transport,initial);
            run(initial,"audio-tokens",new BigDecimal("0.00312"));
            var before=run(initial,"modalities",new BigDecimal("6.70234"));
            var updated=edit(initial,Map.of("input_cost_per_query",nativeValue("0.2"),"input_cost_per_audio_per_second",nativeValue("0")),observations);
            models.updateManaged(updated);var sample=observations.observeManaged(updated,observations.observeManaged(updated));
            assertEquals(BigDecimal.ZERO,sample.pricing().get("input_cost_per_audio_per_second"));
            run(updated,"modalities",new BigDecimal("3.90234"));
            assertAmount(before.amount(),new BigDecimal(log(before.requestId()).get("spend").toString()));
            proof("MODALITY_UNITS_WARM_UPDATE",Map.of("audioTokens",true,"audioSeconds",true,"videoSeconds",true,
                "images",true,"queries",true,"characters",true,"explicitZero",true,"sameModelId",true,"nativeRequestCount",3));
        }
    }
    private static void assertSecondRate(Run run,String rate){
        assertNotNull(run.nativeDurationMs());assertTrue(run.nativeDurationMs().compareTo(new BigDecimal("50"))>=0);
        assertAmount(new BigDecimal(rate).multiply(run.nativeDurationMs()).movePointLeft(3),run.amount());
    }
    private static Map<String,Object> secondsEvidence(Run run,String rate){return Map.of("requestId",run.requestId(),"ratePerSecond",rate,"nativeDurationMs",run.nativeDurationMs().toPlainString(),"nativeSpend",run.amount().toPlainString());}
    @Test void manualDeletionRemovesExactNativeModelAndRetainsSharedCredentialWithoutInference() throws Exception {
        try(var transport=transport()){
            var models=models(transport);var configuration=spec(99681,"offline-manual-delete",rates("2","4",null,null,null));
            install(models,transport,configuration);var credentials=new NativeCredentialApiAdapter(transport,JSON,Clock.systemUTC());
            assertTrue(credentials.inspect(configuration.credential()).present());
            int spendBefore=jdbc().queryForObject("select count(*) from \"LiteLLM_SpendLogs\"",Integer.class);
            var ack=models.deleteManaged(configuration.identity());assertEquals(configuration.identity(),ack.identity());
            assertEquals(0,jdbc().queryForObject("select count(*) from \"LiteLLM_ProxyModelTable\" where model_id=?",Integer.class,configuration.identity().deploymentId()));
            assertEquals("NOT_VISIBLE",models.observeManagedDeletion(configuration.identity()).visibility());
            assertTrue(credentials.inspect(configuration.credential()).present());
            assertEquals("NATIVE_MODEL_DELETE_NOT_SENT",assertThrows(org.dromara.web.enterprise.EnterpriseException.class,()->models.deleteManaged(configuration.identity())).code());
            assertEquals(spendBefore,jdbc().queryForObject("select count(*) from \"LiteLLM_SpendLogs\"",Integer.class));
            proof("MANUAL_MODEL_DELETE",Map.of("exactModelDeleted",true,"sharedCredentialRetained",true,"nativeInferenceCalls",0,"repeatDeleteNotSent",true,"observationScope","PROCESS_LOCAL"));
        }
    }
    @Test void manualCredentialDeletionAcknowledgesExactTargetAndDoesNotInvokeInference() throws Exception {
        try(var transport=transport()){
            var credentials=new NativeCredentialApiAdapter(transport,JSON,Clock.systemUTC());var target=NativeCredentialApiAdapter.ManagedReference.forProvider(99682);
            credentials.saveApiKey(target,"native-credential-deletion-fixture".toCharArray());assertTrue(credentials.inspect(target).present());
            int before=jdbc().queryForObject("select count(*) from \"LiteLLM_SpendLogs\"",Integer.class);
            var ack=credentials.deleteManaged(target);assertEquals(target,ack.reference());assertNotNull(ack.acknowledgedAt());assertFalse(credentials.inspect(target).present());
            assertEquals("NATIVE_CREDENTIAL_DELETE_NOT_SENT",assertThrows(org.dromara.web.enterprise.EnterpriseException.class,()->credentials.deleteManaged(target)).code());
            assertEquals(before,jdbc().queryForObject("select count(*) from \"LiteLLM_SpendLogs\"",Integer.class));
            credentials.saveApiKey(target,"native-credential-recreation-fixture".toCharArray());assertTrue(credentials.inspect(target).present());
            proof("MANUAL_CREDENTIAL_DELETE",Map.of("exactCredentialDeleted",true,"explicitRecreationSupported",true,"nativeInferenceCalls",0,"repeatDeleteNotSent",true,"observationScope","WORKER_LOCAL"));
        }
    }
    private static Map<String,Change> rates(String input,String output,String read,String write,String reasoning){
        var values=new LinkedHashMap<String,Change>();values.put("input_cost_per_token",million(input));values.put("output_cost_per_token",million(output));
        if(read!=null)values.put("cache_read_input_token_cost",million(read));if(write!=null)values.put("cache_creation_input_token_cost",million(write));
        if(reasoning!=null)values.put("output_cost_per_reasoning_token",nativeValue(new BigDecimal(reasoning).movePointLeft(6).toPlainString()));return values;
    }
    private static Change million(String value){return new Change(Action.SET,Unit.CNY_PER_MILLION_TOKENS,value,null);}
    private static Change nativeValue(Object value){return new Change(Action.SET,Unit.NATIVE,null,value);}
    private static NativeModelApiAdapter.ManagedSpecification spec(long id,String upstream,Map<String,Change> rates){
        return new NativeModelApiAdapter.ManagedSpecification(new NativeModelApiAdapter.ManagedIdentity(id,UUID.randomUUID().toString(),"dw-model-"+id),1,UUID.randomUUID().toString(),
            "https://api.provider.test/v1","openai/"+upstream,NativeCredentialApiAdapter.ManagedReference.forProvider(id),resolve(new Edit("CNY",rates),Map.of()));
    }
    private static NativeModelApiAdapter.ManagedSpecification edit(NativeModelApiAdapter.ManagedSpecification previous,Map<String,Change> changes,NativeModelCostApiAdapter observations){
        return new NativeModelApiAdapter.ManagedSpecification(previous.identity(),1,UUID.randomUUID().toString(),previous.apiBase(),previous.upstreamModel(),previous.credential(),resolve(new Edit("CNY",changes),observations.observeManaged(previous).overrides()));
    }
    private static void install(NativeModelApiAdapter models,LiteLlmAdminAdapter transport,NativeModelApiAdapter.ManagedSpecification spec){
        new NativeCredentialApiAdapter(transport,JSON,Clock.systemUTC()).saveApiKey(spec.credential(),"native-price-fixture".toCharArray());models.createManaged(spec);
    }
    private static NativeModelApiAdapter models(LiteLlmAdminAdapter transport){return new NativeModelApiAdapter(transport,JSON,new AiCatalogPolicy("api.provider.test","CNY"),Clock.systemUTC());}
    private static Run run(NativeModelApiAdapter.ManagedSpecification spec,String usageCase,BigDecimal expected) throws Exception {
        var result=run(spec,usageCase);assertAmount(expected,result.amount());return result;
    }
    private static Run run(NativeModelApiAdapter.ManagedSpecification spec,String usageCase) throws Exception {
        var response=call("POST","/v1/chat/completions",Map.of("model",spec.identity().route(),"messages",List.of(Map.of("role","user","content",usageCase)),"stream",false));
        assertEquals(200,response.statusCode(),"Synthetic HTTPS upstream must succeed; native status="+response.statusCode());
        var body=JSON.read(response.body(),Map.class);String id=body.get("id").toString();
        var header=new BigDecimal(response.headers().firstValue("x-litellm-response-cost").orElseThrow());
        await().atMost(Duration.ofSeconds(45)).pollInterval(Duration.ofMillis(500)).untilAsserted(()->assertEquals(1,jdbc().queryForObject("select count(*) from \"LiteLLM_SpendLogs\" where request_id=?",Integer.class,id)));
        var row=log(id);assertEquals(spec.identity().deploymentId(),row.get("model_id"));assertEquals(spec.identity().route(),row.get("model_group"));
        assertAmount(header,new BigDecimal(row.get("spend").toString()));assertEquals(100,((Number)row.get("completion_tokens")).intValue());
        int prompt=switch(usageCase){case "long"->150000;case "threshold-edge"->128000;case "threshold-crossed"->128001;default->1000;};assertEquals(prompt,((Number)row.get("prompt_tokens")).intValue());
        var day=LocalDate.now(ZoneOffset.UTC);
        // Native v2 parses a date-only upper bound as 00:00 UTC, rather than the entire day.
        var read=call("GET","/spend/logs/v2?start_date="+day+"&end_date="+day.plusDays(1)+"&request_id="+id+"&model_id="+spec.identity().deploymentId()+"&page=1&page_size=2",null);
        assertEquals(200,read.statusCode());var root=JSON.read(read.body(),Map.class);var logs=(List<?>)root.get("data");assertEquals(1,logs.size());
        var nativeLog=(Map<?,?>)logs.getFirst();assertEquals(id,nativeLog.get("request_id"));assertAmount(header,new BigDecimal(nativeLog.get("spend").toString()));
        var duration=response.headers().firstValue("x-litellm-response-duration-ms").filter(value->!"None".equals(value)).map(BigDecimal::new).orElse(null);
        return new Run(id,header,prompt,duration);
    }
    private static Map<String,Object> log(String id){return jdbc().queryForMap("select request_id,model_id,model_group,prompt_tokens,completion_tokens,spend from \"LiteLLM_SpendLogs\" where request_id=?",id);}
    private static JdbcTemplate jdbc(){return new JdbcTemplate(new DriverManagerDataSource("jdbc:postgresql://"+postgres.getHost()+":"+postgres.getMappedPort(5432)+"/native_keys","native_keys",PASSWORD));}
    private static void assertAmount(BigDecimal expected,BigDecimal actual){assertTrue(expected.subtract(actual).abs().compareTo(new BigDecimal("0.000000000001"))<=0,()->"expected="+expected+", actual="+actual);}
    private static void proof(String name,Map<String,Object> checks){System.out.println("DASWORK_MANAGED_PRICING_"+name+" "+JSON.write(Map.of("checks",checks,"supplierUsage","SYNTHETIC_HTTPS_FIXTURE","formalSupplierCnyAcceptance",false,"licenseMock",false,"paidInferenceCalls",0)));}
    private static GenericContainer<?> loopback(GenericContainer<?> container,int port){return container.withExposedPorts(port).withCreateContainerCmdModifier(c->c.getHostConfig().withPortBindings(new com.github.dockerjava.api.model.PortBinding(com.github.dockerjava.api.model.Ports.Binding.bindIpAndPort("127.0.0.1",0),new com.github.dockerjava.api.model.ExposedPort(port))));}
    private static URI origin(){return URI.create("https://localhost:"+nativeService.getMappedPort(4000));}
    private static LiteLlmAdminAdapter transport() throws Exception {try(var input=Files.newInputStream(TLS.root.resolve("server.crt"))){var cert=(java.security.cert.X509Certificate)java.security.cert.CertificateFactory.getInstance("X.509").generateCertificate(input);return new LiteLlmAdminAdapter(origin(),TLS.client(null).sslContext(),GatewayServiceIdentity.fingerprint(cert),MASTER.toCharArray(),JSON);}}
    private static HttpResponse<String> call(String method,String path,Map<String,?> body) throws Exception {return TLS.client(null).send(HttpRequest.newBuilder(origin().resolve(path)).header("Authorization","Bearer "+MASTER).header("Content-Type","application/json").timeout(Duration.ofSeconds(30)).method(method,body==null?HttpRequest.BodyPublishers.noBody():HttpRequest.BodyPublishers.ofString(NativeCostSchema.writeValues(body))).build(),HttpResponse.BodyHandlers.ofString());}
    private static Path configuration(){try{Path path=TLS.root.resolve("native-pricing.yaml");Files.writeString(path,"model_list: []\ngeneral_settings:\n  master_key: os.environ/LITELLM_MASTER_KEY\n  proxy_batch_write_at: 1\n  background_health_checks: false\n  store_prompts_in_spend_logs: false\nlitellm_settings:\n  num_retries: 0\n  telemetry: false\n");return path;}catch(Exception failure){throw new IllegalStateException("Cannot create pricing configuration",failure);}}
    private static Path upstreamCertificate(){try{var process=new ProcessBuilder("openssl","req","-x509","-newkey","rsa:2048","-nodes","-keyout","upstream.key","-out","upstream.crt","-subj","/CN=api.provider.test","-days","1","-addext","subjectAltName=DNS:api.provider.test").directory(TLS.root.toFile()).redirectErrorStream(true).redirectOutput(ProcessBuilder.Redirect.DISCARD).start();if(process.waitFor()!=0)throw new IllegalStateException("Certificate generation failed");return TLS.root.resolve("upstream.crt");}catch(Exception failure){throw new IllegalStateException("Cannot create synthetic upstream TLS",failure);}}
}
