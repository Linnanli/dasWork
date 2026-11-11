package org.dromara.web.enterprise.gateway;

import com.sun.net.httpserver.*;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.deployment.DeploymentTestTls;
import org.dromara.web.enterprise.integration.AiJson;
import org.dromara.web.enterprise.model.AiCatalogPolicy;
import org.junit.jupiter.api.*;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import tools.jackson.databind.json.JsonMapper;
import javax.net.ssl.*;
import java.math.BigDecimal;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.security.KeyStore;
import java.time.*;
import java.util.*;
import java.util.concurrent.atomic.*;
import static org.junit.jupiter.api.Assertions.*;

/** Actual TLS parsing and request boundaries; all values remain unqualified development evidence. */
class NativeModelCostApiAdapterTest {
    private static final AiJson JSON=new AiJson(JsonMapper.builder().build());private static final Instant NOW=Instant.parse("2026-10-15T00:00:00Z");
    private static DeploymentTestTls tls;private HttpsServer server;private LiteLlmAdminAdapter transport;private NativeModelCostApiAdapter adapter;
    @BeforeAll static void certificates(){tls=new DeploymentTestTls();}
    @AfterAll static void closeCertificates() throws Exception {tls.close();}
    @AfterEach void close(){if(transport!=null)transport.close();if(server!=null)server.stop(0);}
    private static String uuid(){return UUID.randomUUID().toString();}
    private static NativeModelApiAdapter.Specification specification(){return new NativeModelApiAdapter.Specification(
        new NativeModelApiAdapter.Identity(43,2,7,uuid(),uuid(),uuid()),3,AiCatalogPolicy.PROTOCOL,"https://offline-contract.invalid/v1","openai/offline-contract-fixture",
        new NativeCredentialApiAdapter.Reference(42,8,uuid(),uuid()),new NativeModelApiAdapter.CostConfiguration(NativeCostSchema.CATALOG_ID,NativeCostSchema.CATALOG_VERSION,NativeCostSchema.CATALOG_SHA256,"CNY",
        Map.of("input_cost_per_token",new BigDecimal("0.000001"),"output_cost_per_token",new BigDecimal("0.000002"),"cache_read_input_token_cost",new BigDecimal("0.0000001"))));}
    private static Map<String,Object> source(){return new LinkedHashMap<>(Map.of("source","local","is_env_forced",true,"source_revision",NativeCostSchema.CATALOG_VERSION,"loaded_at",NOW.toString()));}
    private static Map<String,Object> info(NativeModelApiAdapter.Specification spec){var row=new LinkedHashMap<String,Object>(spec.metadata());row.putAll(spec.cost().fields());row.put("key",spec.identity().deploymentId());return row;}
    private void endpoint(NativeModelApiAdapter.Specification spec,Map<String,Object> raw) throws Exception {
        start(exchange->{assertEquals("GET",exchange.getRequestMethod());reply(exchange,200,exchange.getRequestURI().getPath().equals("/model/cost_map/source")?source():Map.of("model",spec.identity().deploymentId(),"model_info",raw));});
    }
    @Test void readsOnlyThreeGetSamplesAndDoesNotGrantCurrencyOrFreeze() throws Exception {
        var spec=specification();var paths=new ArrayList<String>();var raw=info(spec);raw.put("provider_api_key","never-retain-this");
        start(exchange->{assertEquals("GET",exchange.getRequestMethod());paths.add(exchange.getRequestURI().toString());reply(exchange,200,paths.size()==2?Map.of("model",spec.identity().deploymentId(),"model_info",raw):source());});
        var sample=adapter.observe(spec);assertEquals(List.of("/model/cost_map/source","/utils/model_info?model="+spec.identity().deploymentId(),"/model/cost_map/source"),paths);
        assertTrue(sample.catalogDeclarationMatches());assertTrue(sample.declaredRatesMatch());assertTrue(sample.undeclaredFields().isEmpty());assertEquals(NOW,sample.observedAt());
        assertEquals("MANAGEMENT_CHANNEL_SAMPLE",sample.scope());assertEquals("UNVERIFIED",sample.evidence().get("currencyEvidence"));assertEquals("UNVERIFIED",sample.evidence().get("freezeState"));
        assertFalse(JSON.write(sample.evidence()).contains("never-retain"));assertFalse(JSON.write(sample.evidence()).contains(spec.credential().name()));
    }
    private static NativeModelApiAdapter.ManagedSpecification managed(){
        return new NativeModelApiAdapter.ManagedSpecification(new NativeModelApiAdapter.ManagedIdentity(43,uuid(),"dw-model-43"),2,uuid(),
            "https://offline-contract.invalid/v1","openai/offline-contract-fixture",NativeCredentialApiAdapter.ManagedReference.forProvider(42),
            NativeModelPricing.resolve(new NativeModelPricing.Edit("CNY",Map.of(
                "input_cost_per_token",new NativeModelPricing.Change(NativeModelPricing.Action.SET,NativeModelPricing.Unit.CNY_PER_MILLION_TOKENS,"2",null),
                "cache_read_input_token_cost",new NativeModelPricing.Change(NativeModelPricing.Action.SET,NativeModelPricing.Unit.CNY_PER_MILLION_TOKENS,"0",null))),Map.of()));
    }
    private static NativeModelCostApiAdapter.ManagedObservation observed(NativeModelApiAdapter.ManagedSpecification spec){
        return new NativeModelCostApiAdapter.ManagedObservation(spec.identity(),spec.commandId(),NativeCostSchema.normalize(spec.pricing().parameters()),NOW);
    }
    @Test void currentSampleSeparatesOverridesFromFallbackAndRetainsZeroWithoutCurrencyClaim() throws Exception {
        var spec=managed();var raw=new LinkedHashMap<String,Object>(spec.metadata());raw.putAll(spec.pricing().parameters());raw.put("key",spec.identity().deploymentId());
        raw.put("dw_model_id",43);raw.put("dw_mapping_revision",2);raw.put("output_cost_per_token",new BigDecimal("0.000004"));raw.put("provider_api_key","never-retain-current");
        var paths=new ArrayList<String>();start(exchange->{assertEquals("GET",exchange.getRequestMethod());paths.add(exchange.getRequestURI().toString());
            reply(exchange,200,exchange.getRequestURI().getPath().equals("/model/cost_map/source")?source():Map.of("model",spec.identity().deploymentId(),"model_info",raw));});
        var sample=adapter.observeManaged(spec,observed(spec));
        assertEquals(List.of("/model/cost_map/source","/utils/model_info?model="+spec.identity().deploymentId(),"/model/cost_map/source"),paths);
        assertEquals("EXPLICIT_OVERRIDE",sample.sources().get("cache_read_input_token_cost"));assertEquals(BigDecimal.ZERO,sample.pricing().get("cache_read_input_token_cost"));
        assertEquals("NATIVE_FALLBACK",sample.sources().get("output_cost_per_token"));assertEquals("UNVERIFIED",sample.currencyEvidence());
        assertFalse(JSON.write(sample).contains("never-retain"));assertFalse(JSON.write(sample).contains(spec.credential().name()));
        assertThrows(UnsupportedOperationException.class,()->sample.sources().clear());assertEquals(NOW,sample.observedAt());
    }
    @Test void currentSampleRejectsStaleCommandChangedOverrideMissingOverrideAndReload() throws Exception {
        var spec=managed();var raw=new LinkedHashMap<String,Object>(spec.metadata());raw.putAll(spec.pricing().parameters());raw.put("key",spec.identity().deploymentId());
        var loaded=new AtomicReference<>(NOW);var gets=new AtomicInteger();var reload=new AtomicBoolean();
        start(exchange->{var src=source();int n=gets.incrementAndGet();if(reload.get() && n==3)loaded.set(NOW.plusSeconds(1));src.put("loaded_at",loaded.get().toString());
            reply(exchange,200,exchange.getRequestURI().getPath().equals("/model/cost_map/source")?src:Map.of("model",spec.identity().deploymentId(),"model_info",raw));});
        raw.put("dw_configuration_command_id",uuid());unknown(()->adapter.observeManaged(spec,observed(spec)));raw.put("dw_configuration_command_id",spec.commandId());
        raw.put("input_cost_per_token",new BigDecimal("0.000003"));unknown(()->adapter.observeManaged(spec,observed(spec)));raw.put("input_cost_per_token",new BigDecimal("0.000002"));
        raw.remove("cache_read_input_token_cost");unknown(()->adapter.observeManaged(spec,observed(spec)));raw.put("cache_read_input_token_cost",BigDecimal.ZERO);
        raw.put("dw_mapping_revision",new BigDecimal("2.1"));unknown(()->adapter.observeManaged(spec,observed(spec)));raw.put("dw_mapping_revision",2);
        gets.set(0);reload.set(true);unknown(()->adapter.observeManaged(spec,observed(spec)));assertEquals(3,gets.get());
    }
    @Test void retainsNestedTiersOffPeakAndAdditionalCatalogFeeFields() throws Exception {
        var spec=specification();var raw=info(spec);
        raw.put("tiered_pricing",List.of(Map.of("range",Arrays.asList(200000,null),"input_cost_per_token",new BigDecimal("0.000003"))));
        raw.put("off_peak_pricing",Map.of("input_cost_per_token",new BigDecimal("0.0000005"),"windows",List.of(Map.of("hours_utc",List.of("00:00-06:00"),"weekdays",List.of(1,7)))));
        raw.put("input_cost_per_audio_token_priority",new BigDecimal("0.00001234567890123456789"));raw.put("search_context_cost_per_query",Map.of("search_context_size_low",new BigDecimal("0.01")));
        raw.put("guardrail_cost_per_unit",Map.of("wordPolicyUnits",new BigDecimal("0.15")));raw.put("web_search_billing_unit","per_query");endpoint(spec,raw);
        var sample=adapter.observe(spec);assertTrue(sample.declaredRatesMatch());assertEquals(6,sample.undeclaredFields().size());assertTrue(sample.pricing().containsKey("tiered_pricing"));
        assertEquals(new BigDecimal("0.00001234567890123456789"),sample.pricing().get("input_cost_per_audio_token_priority"));
        assertThrows(UnsupportedOperationException.class,()->sample.pricing().clear());assertTrue(NativeCostSchema.display(sample.pricing()).toString().contains("0.00001234567890123456789"));
    }
    @Test void sourceReloadBetweenRequestsCannotProduceOneSample() throws Exception {
        var spec=specification();var calls=new AtomicInteger();start(exchange->{var src=source();if(calls.incrementAndGet()==3)src.put("loaded_at",NOW.plusSeconds(1).toString());reply(exchange,200,calls.get()==2?Map.of("model",spec.identity().deploymentId(),"model_info",info(spec)):src);});
        unknown(()->adapter.observe(spec));assertEquals(3,calls.get());
    }
    @Test void remoteCatalogWrongContentAndFallbackAreRejected() throws Exception {
        var spec=specification();var src=new AtomicReference<>(source());var calls=new AtomicInteger();start(exchange->{calls.incrementAndGet();reply(exchange,200,src.get());});
        for(var mutation:List.<Map<String,Object>>of(Map.of("source","remote"),Map.of("source_revision","a".repeat(40)),Map.of("is_env_forced",false),Map.of("fallback_reason","unavailable"),Map.of("url","https://source.invalid"))){var data=source();data.putAll(mutation);src.set(data);unknown(()->adapter.observe(spec));}
        assertEquals(5,calls.get());
    }
    @Test void differentDeploymentAndOriginalAssociationAreRejected() throws Exception {
        var spec=specification();var raw=info(spec);endpoint(spec,raw);raw.put("key",uuid());unknown(()->adapter.observe(spec));raw.put("key",spec.identity().deploymentId());raw.put("dw_effective_cost_digest","b".repeat(64));unknown(()->adapter.observe(spec));
    }
    @Test void rawCostMapNumericBusinessReferencesMustMatchExactly() throws Exception {
        var spec=specification();var raw=info(spec);
        for(String key:Set.of("dw_model_id","dw_model_revision","dw_price_revision","dw_provider_id","dw_provider_config_version","dw_credential_version"))raw.put(key,new BigDecimal(raw.get(key).toString()));
        endpoint(spec,raw);assertTrue(adapter.observe(spec).declaredRatesMatch());raw.put("dw_model_id",new BigDecimal("43.1"));unknown(()->adapter.observe(spec));raw.put("dw_model_id",44);unknown(()->adapter.observe(spec));
    }
    @Test void missingRatesAreNotSynthesizedAndChangedRatesStayExplicit() throws Exception {
        var spec=specification();var raw=info(spec);raw.remove("cache_read_input_token_cost");endpoint(spec,raw);var missing=adapter.observe(spec);assertFalse(missing.declaredRatesMatch());assertFalse(missing.pricing().containsKey("cache_read_input_token_cost"));
        raw.put("cache_read_input_token_cost",BigDecimal.ZERO);assertFalse(adapter.observe(spec).declaredRatesMatch());
    }
    @Test void declaredCatalogIdentityDoesNotOverrideNativeContentIdentity() throws Exception {
        var spec=specification();var wrong=new NativeModelApiAdapter.Specification(spec.identity(),spec.providerConfigVersion(),spec.protocolProfileId(),spec.apiBase(),spec.upstreamModel(),spec.credential(),new NativeModelApiAdapter.CostConfiguration("synthetic","1","c".repeat(64),"CNY",spec.cost().fields()));
        endpoint(wrong,info(wrong));assertFalse(adapter.observe(wrong).catalogDeclarationMatches());
    }
    @Test void unknownCostAndUnsupportedNestedStructuresFailClosed() throws Exception {
        var spec=specification();var raw=info(spec);endpoint(spec,raw);
        for(var entry:List.<Map.Entry<String,Object>>of(Map.entry("future_cost_per_token",1),Map.entry("tiered_pricing",List.of(Map.of("new_dimension",1))),Map.entry("off_peak_pricing",Map.of("windows",List.of(Map.of("hours_utc","25:00-06:00")))),Map.entry("guardrail_cost_per_unit",Map.of("unknownUnits",1)),Map.entry("web_search_billing_unit","per_session"),Map.entry("input_cost_per_token","0.000001"))){Object previous=raw.put(entry.getKey(),entry.getValue());unknown(()->adapter.observe(spec));if(previous==null)raw.remove(entry.getKey());else raw.put(entry.getKey(),previous);}
    }
    @Test void httpFailuresAreRedactedAndNeverRetried() throws Exception {
        var spec=specification();var calls=new AtomicInteger();start(exchange->{calls.incrementAndGet();reply(exchange,503,Map.of("error","sk-private-value"));});var error=unknown(()->adapter.observe(spec));assertFalse(error.getMessage().contains("private"));assertEquals(1,calls.get());
    }
    @Test void databaseTransactionForbidsNetworkSampling() throws Exception {
        var spec=specification();var calls=new AtomicInteger();start(exchange->{calls.incrementAndGet();reply(exchange,200,source());});TransactionSynchronizationManager.setActualTransactionActive(true);
        try{assertThrows(IllegalStateException.class,()->adapter.observe(spec));}finally{TransactionSynchronizationManager.setActualTransactionActive(false);}assertEquals(0,calls.get());
    }
    @Test void canonicalDigestPreservesNestedOrderAndExactDecimals(){
        var a=NativeCostSchema.normalize(Map.of("input_cost_per_token",new BigDecimal("0.00000100"),"tiered_pricing",List.of(Map.of("range",Arrays.asList(0,null),"input_cost_per_token",new BigDecimal("0.00000200")))));
        var b=NativeCostSchema.normalize(Map.of("tiered_pricing",List.of(Map.of("input_cost_per_token",new BigDecimal("0.000002"),"range",Arrays.asList(0,null))),"input_cost_per_token",new BigDecimal("0.000001")));
        assertEquals(NativeCostSchema.pricingDigest(a),NativeCostSchema.pricingDigest(b));assertEquals(146,NativeCostSchema.fields().size());
        assertThrows(UnsupportedOperationException.class,()->((Map<?,?>)((List<?>)a.get("tiered_pricing")).getFirst()).clear());
    }
    private static EnterpriseException unknown(Runnable action){var error=assertThrows(EnterpriseException.class,action::run);assertEquals("NATIVE_MODEL_COST_UNVERIFIED",error.code());return error;}
    private void start(HttpHandler handler) throws Exception {
        KeyStore keys=KeyStore.getInstance("PKCS12");try(var input=Files.newInputStream(tls.server)){keys.load(input,tls.password.toCharArray());}
        var managers=KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm());managers.init(keys,tls.password.toCharArray());var ssl=SSLContext.getInstance("TLS");ssl.init(managers.getKeyManagers(),null,null);
        server=HttpsServer.create(new InetSocketAddress("localhost",0),0);server.setHttpsConfigurator(new HttpsConfigurator(ssl));server.createContext("/",handler);server.start();
        try(var input=Files.newInputStream(tls.root.resolve("server.crt"))){var cert=(java.security.cert.X509Certificate)java.security.cert.CertificateFactory.getInstance("X.509").generateCertificate(input);
            transport=new LiteLlmAdminAdapter(URI.create("https://localhost:"+server.getAddress().getPort()),tls.client(null).sslContext(),GatewayServiceIdentity.fingerprint(cert),("sk-"+"m".repeat(32)).toCharArray(),JSON);}
        adapter=new NativeModelCostApiAdapter(transport,Clock.fixed(NOW,ZoneOffset.UTC));
    }
    private static void reply(HttpExchange exchange,int status,Object value) throws java.io.IOException{byte[] bytes=JSON.write(value).getBytes(StandardCharsets.UTF_8);exchange.getResponseHeaders().set("Content-Type","application/json");exchange.sendResponseHeaders(status,bytes.length);exchange.getResponseBody().write(bytes);exchange.close();}
}
