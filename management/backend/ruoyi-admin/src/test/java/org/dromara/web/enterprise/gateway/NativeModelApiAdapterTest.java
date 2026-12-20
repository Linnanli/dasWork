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

/** Real TLS requests with injected response loss/drift; actual source HTTP coverage lives in NativeV1SourceContractIT. */
class NativeModelApiAdapterTest {
    private static final AiJson JSON=new AiJson(JsonMapper.builder().build());private static final Instant NOW=Instant.parse("2026-10-15T00:00:00Z");
    private static DeploymentTestTls tls;private HttpsServer server;private LiteLlmAdminAdapter transport;private NativeModelApiAdapter adapter;
    private static NativeModelApiAdapter.Specification specification(){
        return new NativeModelApiAdapter.Specification(new NativeModelApiAdapter.Identity(43,2,7,uuid(),uuid(),uuid()),3,AiCatalogPolicy.PROTOCOL,
            "https://offline-contract.invalid/v1","openai/offline-contract-fixture",new NativeCredentialApiAdapter.Reference(42,8,uuid(),uuid()),cost(Map.of(
                "input_cost_per_token",new BigDecimal("0.000001"),"output_cost_per_token",new BigDecimal("0.000002"),"cache_read_input_token_cost",new BigDecimal("0.0000001"))));
    }
    private static NativeModelApiAdapter.CostConfiguration cost(Map<String,BigDecimal> fields){return new NativeModelApiAdapter.CostConfiguration("fixture/catalog","1","c".repeat(64),"CNY",fields);}
    private static String uuid(){return UUID.randomUUID().toString();}
    @BeforeAll static void certificates(){tls=new DeploymentTestTls();}
    @AfterAll static void closeCertificates() throws Exception {tls.close();}
    @AfterEach void close(){if(transport!=null)transport.close();if(server!=null)server.stop(0);}

    @Test void nativeCatalogPreservesNumericOffPeakRatesAndWeekdaysOnCreateAndEdit() throws Exception {
        var received = new java.util.concurrent.ConcurrentLinkedQueue<Map<String, Object>>();
        start(exchange -> {
            received.add(body(exchange));
            reply(exchange, 200, Map.of());
        });
        var publicJson = new AiJson(JsonMapper.builder()
            .addModule(new org.dromara.common.json.config.JacksonConfig().registerJavaTimeModule()).build());
        var catalog = new NativeCatalogApiAdapter(transport, publicJson);
        var params = new HashMap<String, Object>();
        var info = new HashMap<String, Object>();
        DeepSeekFlashPricing.supplyRates(params, info);
        Map<String, Object> payload = Map.of("litellm_params", params, "model_info", info);
        catalog.createDeployment(payload);
        catalog.patchDeployment(uuid(), payload);
        assertEquals(2, received.size());
        for (var request : received) {
            var rates = (Map<?, ?>) ((Map<?, ?>) request.get("model_info")).get("off_peak_pricing");
            var windows = (List<?>) rates.get("windows");
            assertEquals(List.of(6, 7), ((Map<?, ?>) windows.getLast()).get("weekdays"));
            assertInstanceOf(Number.class, rates.get("input_cost_per_token"));
            assertInstanceOf(Number.class, ((Map<?, ?>) request.get("litellm_params")).get("output_cost_per_token"));
        }
    }

    @Test void createAcceptsOnlyOriginalDatabaseRowAndSendsNamedCredentialWithoutSecret() throws Exception {
        var spec=specification();var captured=new AtomicReference<Map<String,Object>>();var writes=new AtomicInteger();
        start(exchange->{writes.incrementAndGet();assertEquals("/model/new",exchange.getRequestURI().toString());assertEquals("POST",exchange.getRequestMethod());captured.set(body(exchange));
            reply(exchange,200,Map.of("model_id",spec.identity().deploymentId(),"model_name",spec.identity().route(),"litellm_params","encrypted-return-must-not-be-retained","model_info",spec.metadata()));});
        var publicJson=new AiJson(JsonMapper.builder().addModule(new org.dromara.common.json.config.JacksonConfig().registerJavaTimeModule()).build());
        adapter=new NativeModelApiAdapter(transport,publicJson,new AiCatalogPolicy("offline-contract.invalid","CNY"),Clock.fixed(NOW,ZoneOffset.UTC));
        var ack=adapter.create(spec);assertEquals(spec.identity(),ack.identity());assertEquals(NOW,ack.acknowledgedAt());assertEquals(spec.cost().effectiveDigest(),ack.effectiveCostDigest());
        assertEquals(1,writes.get());assertEquals(spec.identity().route(),captured.get().get("model_name"));var params=(Map<?,?>)captured.get().get("litellm_params");
        assertEquals(spec.credential().name(),params.get("litellm_credential_name"));assertFalse(params.containsKey("api_key"));
        spec.cost().fields().forEach((name,value)->{assertInstanceOf(Number.class,params.get(name));assertEquals(0,value.compareTo(new BigDecimal(params.get(name).toString())));});
        assertFalse(ack.toString().contains("encrypted-return"));assertFalse(ack.toString().contains(spec.credential().name()));
    }
    @Test void prismaJsonStringMetadataIsVerifiedWithoutDecodingEncryptedParameters() throws Exception {
        var spec=specification();start(exchange->{body(exchange);reply(exchange,200,Map.of("model_id",spec.identity().deploymentId(),"model_name",spec.identity().route(),
            "model_info",JSON.write(spec.metadata()),"litellm_params","encrypted-return-must-not-be-parsed"));});
        assertEquals(spec.identity(),adapter.create(spec).identity());
    }
    @Test void offPeakConfigurationIsSentAsNativeNumbersAndScheduleDriftIsRejected() throws Exception {
        var base=specification();var offPeak=new LinkedHashMap<String,Object>();offPeak.putAll(base.cost().fields());
        offPeak.put("windows",new ArrayList<>(List.of(new LinkedHashMap<>(Map.of("hours_utc",List.of("00:00-06:00"),"weekdays",List.of(1,2,3,4,5))))));
        offPeak.put("weekday_timezone","Asia/Shanghai");
        var cost=new NativeModelApiAdapter.CostConfiguration("fixture/catalog","1","c".repeat(64),"CNY",base.cost().fields(),offPeak);
        var spec=new NativeModelApiAdapter.Specification(base.identity(),base.providerConfigVersion(),base.protocolProfileId(),base.apiBase(),base.upstreamModel(),base.credential(),cost);
        var response=new AtomicReference<Object>(visible(spec));var captured=new AtomicReference<Map<String,Object>>();
        start(exchange->{if("POST".equals(exchange.getRequestMethod())){captured.set(body(exchange));reply(exchange,200,Map.of("model_id",spec.identity().deploymentId(),"model_name",spec.identity().route(),"model_info",spec.metadata()));}
            else reply(exchange,200,response.get());});
        adapter.create(spec);assertEquals(spec.identity(),adapter.lookup(spec).identity());
        var params=(Map<?,?>)captured.get().get("litellm_params");assertFalse(params.containsKey("off_peak_pricing"));
        var schedule=(Map<?,?>)((Map<?,?>)captured.get().get("model_info")).get("off_peak_pricing");assertInstanceOf(Number.class,schedule.get("input_cost_per_token"));
        assertEquals("Asia/Shanghai",schedule.get("weekday_timezone"));
        assertNotEquals(base.cost().effectiveDigest(),cost.effectiveDigest());offPeak.clear();assertFalse(cost.offPeakPricing().isEmpty());
        var changed=new LinkedHashMap<>(cost.offPeakPricing());changed.put("windows",List.of(Map.of("hours_utc",List.of("01:00-06:00"),"weekdays",List.of(1,2,3,4,5))));
        var row=row(spec);var drift=new LinkedHashMap<>(spec.metadata());drift.put("off_peak_pricing",changed);row.put("model_info",drift);response.set(Map.of("data",List.of(row)));unknown(()->adapter.lookup(spec));
        assertNotEquals(cost.effectiveDigest(),new NativeModelApiAdapter.CostConfiguration(cost.catalogId(),cost.catalogVersion(),cost.catalogDigest(),"CNY",cost.fields(),changed).effectiveDigest());
        assertThrows(UnsupportedOperationException.class,()->((List<?>)cost.offPeakPricing().get("windows")).clear());
        changed=new LinkedHashMap<>(cost.offPeakPricing());changed.put("weekday_timezone","UTC");
        drift=new LinkedHashMap<>(spec.metadata());drift.put("off_peak_pricing",changed);row=row(spec);row.put("model_info",drift);
        response.set(Map.of("data",List.of(row)));unknown(()->adapter.lookup(spec));
        assertNotEquals(cost.effectiveDigest(),new NativeModelApiAdapter.CostConfiguration(cost.catalogId(),cost.catalogVersion(),cost.catalogDigest(),"CNY",cost.fields(),changed).effectiveDigest());
        for(Object zone:List.of("Asia/Tokyo","Asia/shanghai","",42)){
            var invalid=new LinkedHashMap<>(cost.offPeakPricing());invalid.put("weekday_timezone",zone);
            assertThrows(EnterpriseException.class,()->new NativeModelApiAdapter.CostConfiguration(cost.catalogId(),cost.catalogVersion(),cost.catalogDigest(),"CNY",cost.fields(),invalid));
        }
        for(Object dates:List.of(List.of(),List.of("2026-02-30"),List.of("20261001"),List.of("2026-10-01","2026-10-01"),List.of(1),List.of("0000-10-01"),"2026-10-01")){
            var invalid=new LinkedHashMap<>(cost.offPeakPricing());invalid.put("off_peak_dates",dates);
            assertThrows(EnterpriseException.class,()->new NativeModelApiAdapter.CostConfiguration(cost.catalogId(),cost.catalogVersion(),cost.catalogDigest(),"CNY",cost.fields(),invalid));
        }
        var noCalendar=new LinkedHashMap<>(cost.offPeakPricing());noCalendar.remove("weekday_timezone");
        assertFalse(new NativeModelApiAdapter.CostConfiguration(cost.catalogId(),cost.catalogVersion(),cost.catalogDigest(),"CNY",cost.fields(),noCalendar)
            .offPeakPricing().containsKey("weekday_timezone"));
        changed=new LinkedHashMap<>(cost.offPeakPricing());changed.put("off_peak_dates",List.of("2026-10-01"));
        assertNotEquals(cost.effectiveDigest(),new NativeModelApiAdapter.CostConfiguration(cost.catalogId(),cost.catalogVersion(),cost.catalogDigest(),"CNY",cost.fields(),changed).effectiveDigest());
        var historicalWithoutTimezone=new LinkedHashMap<>(changed);historicalWithoutTimezone.remove("weekday_timezone");
        assertThrows(EnterpriseException.class,()->new NativeModelApiAdapter.CostConfiguration(cost.catalogId(),cost.catalogVersion(),cost.catalogDigest(),"CNY",cost.fields(),historicalWithoutTimezone));
    }
    @Test void undeclaredOffPeakConfigurationCannotBeAcceptedAsTheOriginalMapping() throws Exception {
        var spec=specification();var row=row(spec);var params=new LinkedHashMap<>(spec.parameters());params.put("off_peak_pricing",Map.of("input_cost_per_token",BigDecimal.ZERO));row.put("litellm_params",params);
        start(exchange->reply(exchange,200,Map.of("data",List.of(row))));unknown(()->adapter.lookup(spec));
    }
    @Test void oldScalarCostSerializationAndDigestStayUnchanged(){
        var original=specification().cost();assertFalse(JSON.map(original).containsKey("offPeakPricing"));
        var text=new StringBuilder("LITELLM_NATIVE_COST_FIELDS_V1\nCNY\n");original.fields().forEach((k,v)->text.append(k).append('=').append(v.toPlainString()).append('\n'));
        try{assertEquals(HexFormat.of().formatHex(java.security.MessageDigest.getInstance("SHA-256").digest(text.toString().getBytes(StandardCharsets.UTF_8))),original.effectiveDigest());}
        catch(java.security.NoSuchAlgorithmException impossible){throw new AssertionError(impossible);}
        var offPeak=new LinkedHashMap<String,Object>();offPeak.putAll(original.fields());offPeak.put("windows",List.of(Map.of("hours_utc",List.of("00:00-06:00"),"weekdays",List.of(1))));
        for(Object invalid:List.of(List.of(),List.of(Map.of("hours_utc",List.of("25:00-06:00"),"weekdays",List.of(1))),List.of(Map.of("hours_utc",List.of("00:00-06:00"),"weekdays",List.of(0))),List.of(Map.of("hours_utc",List.of("00:00-06:00"),"weekdays",List.of(1,1))))){
            offPeak.put("windows",invalid);assertThrows(EnterpriseException.class,()->new NativeModelApiAdapter.CostConfiguration(original.catalogId(),original.catalogVersion(),original.catalogDigest(),"CNY",original.fields(),offPeak));
        }
    }
    @Test void originalAckCannotBeFabricatedFromSuccessFlagOrAnotherRevisionRow() throws Exception {
        var spec=specification();var response=new AtomicReference<Object>(Map.of("success",true));var writes=new AtomicInteger();
        start(exchange->{writes.incrementAndGet();body(exchange);reply(exchange,200,response.get());});
        unknown(()->adapter.create(spec));response.set(Map.of("model_id",uuid(),"model_name",spec.identity().route(),"model_info",JSON.write(spec.metadata())));
        unknown(()->adapter.create(spec));assertEquals(2,writes.get());
    }
    @Test void lookupVerifiesWholeOriginalAssociationAndReturnsOnlyProcessLocalMetadata() throws Exception {
        var spec=specification();var calls=new AtomicInteger();
        start(exchange->{calls.incrementAndGet();assertEquals("GET",exchange.getRequestMethod());assertEquals("/model/info?litellm_model_id="+spec.identity().deploymentId(),exchange.getRequestURI().toString());reply(exchange,200,visible(spec));});
        var observation=adapter.lookup(spec);assertEquals(spec.identity(),observation.identity());assertEquals(NOW,observation.observedAt());assertEquals("PROCESS_LOCAL",observation.scope());
        assertEquals(1,calls.get());assertFalse(observation.toString().contains(spec.apiBase()));assertFalse(observation.toString().contains(spec.credential().name()));
    }
    @Test void missingDuplicateWrongRouteOrChangedOriginNeverCountsAsOriginalResult() throws Exception {
        var spec=specification();var response=new AtomicReference<Object>();start(exchange->reply(exchange,200,response.get()));
        response.set(Map.of("data",List.of()));unknown(()->adapter.lookup(spec));
        var row=row(spec);response.set(Map.of("data",List.of(row,row)));unknown(()->adapter.lookup(spec));
        row.put("model_name","dw-model-43-r2-p8");response.set(Map.of("data",List.of(row)));unknown(()->adapter.lookup(spec));
        row=row(spec);var info=new LinkedHashMap<>(spec.metadata());info.put("dw_credential_operation_id",uuid());row.put("model_info",info);
        response.set(Map.of("data",List.of(row)));unknown(()->adapter.lookup(spec));
    }
    @Test void changedCostNamedCredentialEndpointAndCompetingPriceAreUnknown() throws Exception {
        var spec=specification();var response=new AtomicReference<Object>();start(exchange->reply(exchange,200,response.get()));
        for(var mutation:List.of(Map.entry("input_cost_per_token",(Object)new BigDecimal("0.000009")),Map.entry("litellm_credential_name",(Object)"dw-provider-42-c9"),
            Map.entry("api_base",(Object)"https://other.invalid/v1"),Map.entry("input_cost_per_second",(Object)BigDecimal.ONE))){
            var row=row(spec);var params=new LinkedHashMap<>(spec.parameters());params.put(mutation.getKey(),mutation.getValue());row.put("litellm_params",params);
            response.set(Map.of("data",List.of(row)));unknown(()->adapter.lookup(spec));
        }
    }
    @Test void lostCreateReplyAndRepeatedLocalMissingResultsNeverCauseTransportResend() throws Exception {
        var spec=specification();var writes=new AtomicInteger();var reads=new AtomicInteger();
        start(exchange->{if(exchange.getRequestMethod().equals("POST")){writes.incrementAndGet();body(exchange);exchange.close();}
            else{reads.incrementAndGet();reply(exchange,400,Map.of("error",Map.of("message","Model not found")));}});
        unknown(()->adapter.create(spec));unknown(()->adapter.lookup(spec));unknown(()->adapter.lookup(spec));assertEquals(1,writes.get());assertEquals(2,reads.get());
    }
    @Test void lostCreateReplyFollowedByMatchingReadbackRemainsOnlyAnObservation() throws Exception {
        var spec=specification();var writes=new AtomicInteger();
        start(exchange->{if(exchange.getRequestMethod().equals("POST")){writes.incrementAndGet();body(exchange);exchange.close();}else reply(exchange,200,visible(spec));});
        unknown(()->adapter.create(spec));assertEquals(spec.identity(),adapter.lookup(spec).identity());assertEquals(1,writes.get());
    }
    @Test void nonSuccessAndMalformedResponsesAreRedactedUnknownWithoutRetries() throws Exception {
        var spec=specification();var calls=new AtomicInteger();var status=new AtomicInteger(503);var value=new AtomicReference<Object>(Map.of("error","synthetic-sensitive-server-detail"));
        start(exchange->{calls.incrementAndGet();body(exchange);reply(exchange,status.get(),value.get());});
        assertFalse(unknown(()->adapter.create(spec)).getMessage().contains("sensitive"));
        status.set(200);value.set(Map.of("data",List.of(Map.of("model_info","synthetic-sensitive-server-detail"))));unknown(()->adapter.lookup(spec));assertEquals(2,calls.get());
    }
    @Test void deleteChecksOriginalMappingAndSendsOnlyExactDeploymentIdOnce() throws Exception {
        var spec=specification();var reads=new AtomicInteger();var writes=new AtomicInteger();
        start(exchange->{
            if(exchange.getRequestMethod().equals("GET")){reads.incrementAndGet();reply(exchange,200,visible(spec));}
            else{writes.incrementAndGet();assertEquals("POST",exchange.getRequestMethod());assertEquals("/model/delete",exchange.getRequestURI().toString());
                assertEquals(Map.of("id",spec.identity().deploymentId()),body(exchange));reply(exchange,200,deleted(spec));}
        });
        var ack=adapter.delete(spec);assertEquals(spec.identity(),ack.identity());assertEquals(spec.cost().effectiveDigest(),ack.effectiveCostDigest());assertEquals(NOW,ack.acknowledgedAt());
        assertEquals(1,reads.get());assertEquals(1,writes.get());assertFalse(ack.toString().contains(spec.apiBase()));assertFalse(ack.toString().contains(spec.credential().name()));
    }
    @Test void absentOrDriftedMappingNeverSendsDelete() throws Exception {
        var spec=specification();var writes=new AtomicInteger();var status=new AtomicInteger(400);var value=new AtomicReference<Object>(notVisible(spec));
        start(exchange->{if(!exchange.getRequestMethod().equals("GET"))writes.incrementAndGet();reply(exchange,status.get(),value.get());});
        unknown(()->adapter.delete(spec));status.set(200);
        var changed=row(spec);var info=new LinkedHashMap<>(spec.metadata());info.put("id",uuid());changed.put("model_info",info);value.set(Map.of("data",List.of(changed)));unknown(()->adapter.delete(spec));
        changed=row(spec);var params=new LinkedHashMap<>(spec.parameters());params.put("litellm_credential_name","dw-provider-42-c9");changed.put("litellm_params",params);value.set(Map.of("data",List.of(changed)));unknown(()->adapter.delete(spec));
        assertEquals(0,writes.get());
    }
    @Test void deleteRequiresOriginalIdInExactSuccessReceipt() throws Exception {
        var spec=specification();var writes=new AtomicInteger();var value=new AtomicReference<Object>();
        start(exchange->{if(exchange.getRequestMethod().equals("GET"))reply(exchange,200,visible(spec));else{writes.incrementAndGet();body(exchange);reply(exchange,200,value.get());}});
        for(Object invalid:List.of(Map.of("success",true),Map.of("message","Model: "+uuid()+" deleted successfully"),Map.of("message","synthetic-sensitive-server-detail"),Map.of("message",deleted(spec).get("message"),"id",uuid()))){
            value.set(invalid);assertFalse(unknown(()->adapter.delete(spec)).getMessage().contains("sensitive"));
        }
        assertEquals(4,writes.get());
    }
    @Test void lostDeleteReplyOnlyAllowsReadOnlyLocalObservationWithoutResend() throws Exception {
        var spec=specification();var writes=new AtomicInteger();var reads=new AtomicInteger();var deleted=new AtomicBoolean();
        start(exchange->{if(exchange.getRequestMethod().equals("POST")){writes.incrementAndGet();body(exchange);deleted.set(true);exchange.close();}
            else{reads.incrementAndGet();reply(exchange,deleted.get()?400:200,deleted.get()?notVisible(spec):visible(spec));}});
        unknown(()->adapter.delete(spec));
        for(int i=0;i<2;i++){var observation=adapter.observeDeletion(spec);assertEquals(spec.identity(),observation.identity());assertEquals("NOT_VISIBLE",observation.visibility());assertEquals("PROCESS_LOCAL",observation.scope());assertEquals(NOW,observation.observedAt());}
        // An explicit second write attempt is rejected by its missing preflight; recovery itself never resends.
        unknown(()->adapter.delete(spec));assertEquals(1,writes.get());assertEquals(4,reads.get());
    }
    @Test void deleteAcknowledgementAndLaterVisibilityAreIndependentEvidence() throws Exception {
        var spec=specification();var writes=new AtomicInteger();var status=new AtomicInteger(200);var value=new AtomicReference<Object>(visible(spec));
        start(exchange->{if(exchange.getRequestMethod().equals("POST")){writes.incrementAndGet();body(exchange);reply(exchange,200,deleted(spec));}else reply(exchange,status.get(),value.get());});
        assertEquals(spec.identity(),adapter.delete(spec).identity());assertEquals("PRESENT",adapter.observeDeletion(spec).visibility());
        status.set(400);value.set(notVisible(spec));assertEquals("NOT_VISIBLE",adapter.observeDeletion(spec).visibility());assertEquals(1,writes.get());
    }
    @Test void arbitraryMissingErrorsAuthenticationFailuresAndDriftDoNotProveLocalInvisibility() throws Exception {
        var spec=specification();var status=new AtomicInteger();var value=new AtomicReference<Object>();var writes=new AtomicInteger();
        start(exchange->{if(!exchange.getRequestMethod().equals("GET"))writes.incrementAndGet();reply(exchange,status.get(),value.get());});
        for(int code:List.of(200,401,403,404,500)){status.set(code);value.set(notVisible(spec));unknown(()->adapter.observeDeletion(spec));}
        status.set(400);
        for(Object invalid:List.of(Map.of("error","Model not found"),Map.of("detail",Map.of("error","Model id = "+uuid()+" not found on litellm proxy")),Map.of("detail",Map.of("error","synthetic-sensitive-server-detail")))){
            value.set(invalid);assertFalse(unknown(()->adapter.observeDeletion(spec)).getMessage().contains("sensitive"));
        }
        status.set(200);value.set(Map.of("data",List.of()));unknown(()->adapter.observeDeletion(spec));
        var changed=row(spec);changed.put("model_name","dw-model-43-r2-p8");value.set(Map.of("data",List.of(changed)));unknown(()->adapter.observeDeletion(spec));
        assertEquals(0,writes.get());
    }
    @Test void unsuccessfulDeleteResponseNeverGrantsAnAcknowledgementOrRetries() throws Exception {
        var spec=specification();var writes=new AtomicInteger();
        start(exchange->{if(exchange.getRequestMethod().equals("GET"))reply(exchange,200,visible(spec));else{writes.incrementAndGet();body(exchange);reply(exchange,503,Map.of("error","synthetic-sensitive-server-detail"));}});
        assertFalse(unknown(()->adapter.delete(spec)).getMessage().contains("sensitive"));assertEquals(1,writes.get());
    }
    @Test void transactionAndEgressPolicyRejectBeforeAnyHttpRequest() throws Exception {
        var spec=specification();var calls=new AtomicInteger();start(exchange->{calls.incrementAndGet();reply(exchange,200,Map.of());});
        var other=new NativeModelApiAdapter.Specification(spec.identity(),3,AiCatalogPolicy.PROTOCOL,"https://other.invalid/v1",spec.upstreamModel(),spec.credential(),spec.cost());
        assertEquals("ENDPOINT_NOT_ALLOWED",assertThrows(EnterpriseException.class,()->adapter.create(other)).code());
        TransactionSynchronizationManager.setActualTransactionActive(true);
        try{assertThrows(IllegalStateException.class,()->adapter.create(spec));assertThrows(IllegalStateException.class,()->adapter.lookup(spec));assertThrows(IllegalStateException.class,()->adapter.delete(spec));assertThrows(IllegalStateException.class,()->adapter.observeDeletion(spec));}
        finally{TransactionSynchronizationManager.setActualTransactionActive(false);}assertEquals(0,calls.get());
    }
    @Test void unsupportedCurrencyFieldsLossyNumbersAndCredentialBearingEndpointsReject() {
        var fields=specification().cost().fields();
        assertThrows(EnterpriseException.class,()->new NativeModelApiAdapter.CostConfiguration("fixture","1","c".repeat(64),"USD",fields));
        var unsupported=new LinkedHashMap<>(fields);unsupported.put("output_cost_per_image",BigDecimal.ONE);
        assertEquals("REQUIREMENT_GAP",assertThrows(EnterpriseException.class,()->cost(unsupported)).code());
        for(var invalid:List.of(new BigDecimal("-1"),new BigDecimal("0.123456789012345678"),new BigDecimal("1e-400"))){
            var changed=new LinkedHashMap<>(fields);changed.put("input_cost_per_token",invalid);assertThrows(EnterpriseException.class,()->cost(changed));
        }
        var spec=specification();for(String endpoint:List.of("http://offline-contract.invalid/v1","https://user:password@offline-contract.invalid/v1","https://offline-contract.invalid/v1?api_key=secret"))
            assertThrows(EnterpriseException.class,()->new NativeModelApiAdapter.Specification(spec.identity(),3,AiCatalogPolicy.PROTOCOL,endpoint,spec.upstreamModel(),spec.credential(),spec.cost()));
    }
    @Test void frozenCostMapHasStableVersionedDigestAndCannotBeMutated() {
        var fields=new LinkedHashMap<>(specification().cost().fields());var original=cost(fields);var reordered=new LinkedHashMap<String,BigDecimal>();
        var keys=new ArrayList<>(fields.keySet());Collections.reverse(keys);keys.forEach(key->reordered.put(key,fields.get(key).setScale(12)));
        assertEquals(original.effectiveDigest(),cost(reordered).effectiveDigest());fields.put("input_cost_per_token",BigDecimal.ONE);
        assertNotEquals(cost(fields).effectiveDigest(),original.effectiveDigest());assertThrows(UnsupportedOperationException.class,()->original.fields().clear());
    }
    private static EnterpriseException unknown(Runnable action){var error=assertThrows(EnterpriseException.class,action::run);assertEquals("NATIVE_MODEL_RESULT_UNKNOWN",error.code());return error;}
    private static Map<String,Object> deleted(NativeModelApiAdapter.Specification spec){return Map.of("message","Model: "+spec.identity().deploymentId()+" deleted successfully");}
    private static Map<String,Object> notVisible(NativeModelApiAdapter.Specification spec){return Map.of("detail",Map.of("error","Model id = "+spec.identity().deploymentId()+" not found on litellm proxy"));}
    private static Map<String,Object> visible(NativeModelApiAdapter.Specification spec){return Map.of("data",List.of(row(spec)));}
    private static Map<String,Object> row(NativeModelApiAdapter.Specification spec){return new LinkedHashMap<>(Map.of("model_name",spec.identity().route(),"litellm_params",spec.parameters(),"model_info",spec.metadata()));}
    private void start(HttpHandler handler) throws Exception {
        KeyStore keys=KeyStore.getInstance("PKCS12");try(var input=Files.newInputStream(tls.server)){keys.load(input,tls.password.toCharArray());}
        var managers=KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm());managers.init(keys,tls.password.toCharArray());var ssl=SSLContext.getInstance("TLS");ssl.init(managers.getKeyManagers(),null,null);
        server=HttpsServer.create(new InetSocketAddress("localhost",0),0);server.setHttpsConfigurator(new HttpsConfigurator(ssl));server.createContext("/",handler);server.start();
        try(var input=Files.newInputStream(tls.root.resolve("server.crt"))){var cert=(java.security.cert.X509Certificate)java.security.cert.CertificateFactory.getInstance("X.509").generateCertificate(input);
            transport=new LiteLlmAdminAdapter(URI.create("https://localhost:"+server.getAddress().getPort()),tls.client(null).sslContext(),GatewayServiceIdentity.fingerprint(cert),("sk-"+"m".repeat(32)).toCharArray(),JSON);}
        adapter=new NativeModelApiAdapter(transport,JSON,new AiCatalogPolicy("offline-contract.invalid","CNY"),Clock.fixed(NOW,ZoneOffset.UTC));
    }
    private static NativeModelApiAdapter.ManagedSpecification managed(){
        var patch=NativeModelPricing.resolve(new NativeModelPricing.Edit("CNY",Map.of(
            "input_cost_per_token",new NativeModelPricing.Change(NativeModelPricing.Action.SET,NativeModelPricing.Unit.CNY_PER_MILLION_TOKENS,"2",null),
            "cache_creation_input_token_cost",new NativeModelPricing.Change(NativeModelPricing.Action.CLEAR,null,null,null))),Map.of());
        return new NativeModelApiAdapter.ManagedSpecification(new NativeModelApiAdapter.ManagedIdentity(43,uuid(),"dw-model-43"),2,uuid(),
            "https://offline-contract.invalid/v1","openai/offline-contract-fixture",NativeCredentialApiAdapter.ManagedReference.forProvider(42),patch);
    }
    @Test void currentPatchKeepsDeploymentAndPreservesExplicitNullOnTheWire() throws Exception {
        var spec=managed();var writes=new AtomicInteger();
        start(exchange->{writes.incrementAndGet();assertEquals("PATCH",exchange.getRequestMethod());assertEquals("/model/"+spec.identity().deploymentId()+"/update",exchange.getRequestURI().toString());
            var actual=body(exchange);var params=(Map<?,?>)actual.get("litellm_params");assertTrue(params.containsKey("cache_creation_input_token_cost"));assertNull(params.get("cache_creation_input_token_cost"));assertFalse(params.containsKey("api_key"));
            assertEquals(spec.credential().name(),params.get("litellm_credential_name"));assertEquals(spec.identity().route(),actual.get("model_name"));
            reply(exchange,200,Map.of("model_id",spec.identity().deploymentId(),"model_name",spec.identity().route(),"model_info",JSON.write(spec.metadata()),"litellm_params","encrypted-do-not-decode"));});
        var ack=adapter.updateManaged(spec);assertEquals(spec.identity(),ack.identity());assertEquals(spec.commandId(),ack.commandId());assertEquals(1,writes.get());
        assertFalse(ack.toString().contains("encrypted"));
    }
    @Test void currentDateWritesAreRejectedBeforeSending() throws Exception {
        var base=managed();var patch=NativeModelPricing.resolve(new NativeModelPricing.Edit("CNY",Map.of("off_peak_pricing",
            new NativeModelPricing.Change(NativeModelPricing.Action.SET,NativeModelPricing.Unit.NATIVE,null,
                Map.of("input_cost_per_token","0.000001","weekday_timezone","UTC","off_peak_dates",List.of("2026-10-31"))))),Map.of());
        var spec=new NativeModelApiAdapter.ManagedSpecification(base.identity(),base.mappingRevision(),base.commandId(),base.apiBase(),base.upstreamModel(),base.credential(),patch);
        var requests=new AtomicInteger();
        start(exchange->{requests.incrementAndGet();reply(exchange,500,Map.of());});
        assertEquals(false,adapter.pricingSchema().get("offPeakDatesSupported"));
        assertEquals("NOT_PRESENT",adapter.pricingSchema().get("offPeakDatesState"));
        assertEquals("NATIVE_PRICE_DATES_UNSUPPORTED",assertThrows(EnterpriseException.class,()->adapter.createManaged(spec)).code());
        assertEquals("NATIVE_PRICE_DATES_UNSUPPORTED",assertThrows(EnterpriseException.class,()->adapter.updateManaged(spec)).code());
        assertEquals(0,requests.get());
    }
    @Test void currentObservationReportsOnlyExplicitPricesAndNeverReconstructsAcknowledgement() throws Exception {
        var spec=managed();var calls=new AtomicInteger();
        start(exchange->{calls.incrementAndGet();assertEquals("GET",exchange.getRequestMethod());
            var params=new LinkedHashMap<>(spec.parameters());params.remove("cache_creation_input_token_cost");
            var info=new LinkedHashMap<>(spec.metadata());info.put("cache_creation_input_token_cost",new BigDecimal("0.999"));
            reply(exchange,200,Map.of("data",List.of(Map.of("model_name",spec.identity().route(),"litellm_params",params,"model_info",info))));});
        var observation=new NativeModelCostApiAdapter(transport,Clock.fixed(NOW,ZoneOffset.UTC)).observeManaged(spec);assertEquals("PROCESS_LOCAL",observation.scope());assertEquals(1,calls.get());
        assertEquals(new BigDecimal("0.000002"),observation.overrides().get("input_cost_per_token"));assertFalse(observation.overrides().containsKey("cache_creation_input_token_cost"));
    }
    @Test void currentChatProfileRequiresNativeResponsesBridgeOnWriteAndReadback() throws Exception {
        var spec=managed();var bridge=new AtomicReference<Object>(true);var writes=new AtomicInteger();
        start(exchange->{
            if(exchange.getRequestMethod().equals("POST")){
                var request=body(exchange);assertEquals(true,((Map<?,?>)request.get("litellm_params")).get("use_chat_completions_api"));writes.incrementAndGet();
                reply(exchange,200,Map.of("model_id",spec.identity().deploymentId(),"model_name",spec.identity().route(),"model_info",spec.metadata()));return;
            }
            var params=new LinkedHashMap<>(spec.parameters());
            if(bridge.get()==null)params.remove("use_chat_completions_api");else params.put("use_chat_completions_api",bridge.get());
            reply(exchange,200,Map.of("data",List.of(Map.of("model_name",spec.identity().route(),"litellm_params",params,"model_info",spec.metadata()))));
        });
        adapter.createManaged(spec);new NativeModelCostApiAdapter(transport,Clock.fixed(NOW,ZoneOffset.UTC)).observeManaged(spec);assertEquals(1,writes.get());
        bridge.set(false);assertThrows(EnterpriseException.class,()->new NativeModelCostApiAdapter(transport,Clock.fixed(NOW,ZoneOffset.UTC)).observeManaged(spec));
        bridge.set(null);assertThrows(EnterpriseException.class,()->new NativeModelCostApiAdapter(transport,Clock.fixed(NOW,ZoneOffset.UTC)).observeManaged(spec));assertEquals(1,writes.get());
    }
    @Test void currentNativeRejectionKeepsSafeClassificationAndNeverRetries() throws Exception {
        var spec=managed();var writes=new AtomicInteger();
        start(exchange->{writes.incrementAndGet();body(exchange);reply(exchange,422,Map.of("detail","sensitive native response must not be returned"));});
        var failure=assertThrows(EnterpriseException.class,()->adapter.updateManaged(spec));
        assertEquals("NATIVE_MODEL_REJECTED",failure.code());assertEquals(1,writes.get());
        assertFalse(failure.getMessage().contains("sensitive"));
    }
    @Test void currentNativeManagementAuthenticationRejectsBeforeConfigurationWrite() throws Exception {
        var spec=managed();var writes=new AtomicInteger();
        start(exchange->{
            body(exchange);int status=writes.getAndIncrement()==0?401:403;
            reply(exchange,status,Map.of("detail","sensitive native authentication response"));
        });
        for(int status:List.of(401,403)){
            var failure=assertThrows(EnterpriseException.class,()->adapter.createManaged(spec));
            assertEquals("NATIVE_MODEL_AUTH_REJECTED",failure.code());
            assertEquals(status,failure.details().get("nativeStatus"));
            assertFalse(failure.getMessage().contains("sensitive"));
        }
        assertEquals(2,writes.get());
    }
    @Test void currentUnknownWriteAndMissingObservationNeverRepeatPatchOrCreate() throws Exception {
        var spec=managed();var writes=new AtomicInteger();var reads=new AtomicInteger();
        start(exchange->{if("PATCH".equals(exchange.getRequestMethod())){writes.incrementAndGet();body(exchange);reply(exchange,503,Map.of("error","reply-lost"));}
            else{reads.incrementAndGet();assertEquals("GET",exchange.getRequestMethod());reply(exchange,400,Map.of("detail",Map.of("error","not visible")));}});
        assertEquals("NATIVE_MODEL_RESULT_UNKNOWN",assertThrows(EnterpriseException.class,()->adapter.updateManaged(spec)).code());
        assertThrows(EnterpriseException.class,()->new NativeModelCostApiAdapter(transport,Clock.fixed(NOW,ZoneOffset.UTC)).observeManaged(spec));assertEquals(1,writes.get());assertEquals(1,reads.get());
    }
    @Test void currentObservationRejectsWrongCommandAndCompetingCredentialSources() throws Exception {
        var spec=managed();var calls=new AtomicInteger();
        start(exchange->{var params=new LinkedHashMap<>(spec.parameters());params.remove("cache_creation_input_token_cost");var info=new LinkedHashMap<>(spec.metadata());
            if(calls.incrementAndGet()==1)info.put("dw_configuration_command_id",uuid());else params.put("api_key","must-never-project");
            reply(exchange,200,Map.of("data",List.of(Map.of("model_name",spec.identity().route(),"litellm_params",params,"model_info",info))));});
        assertThrows(EnterpriseException.class,()->new NativeModelCostApiAdapter(transport,Clock.fixed(NOW,ZoneOffset.UTC)).observeManaged(spec));assertThrows(EnterpriseException.class,()->new NativeModelCostApiAdapter(transport,Clock.fixed(NOW,ZoneOffset.UTC)).observeManaged(spec));
    }

    @Test void managedManualDeleteChecksOnlyOwnedIdentityAndNeverRequiresHealthPriceOrCredentialRead() throws Exception {
        var identity=new NativeModelApiAdapter.ManagedIdentity(43,uuid(),"dw-model-43");var deleted=new AtomicBoolean();var writes=new AtomicInteger();var reads=new AtomicInteger();
        start(exchange->{
            if("GET".equals(exchange.getRequestMethod())){reads.incrementAndGet();assertEquals("/model/info?litellm_model_id="+identity.deploymentId(),exchange.getRequestURI().toString());
                reply(exchange,deleted.get()?400:200,deleted.get()?Map.of("detail",Map.of("error","Model id = "+identity.deploymentId()+" not found on litellm proxy")):
                    Map.of("data",List.of(Map.of("model_name",identity.route(),"model_info",Map.of("id",identity.deploymentId(),"dw_contract","LITELLM_NATIVE_V1","dw_model_id","43")))));
            }else{writes.incrementAndGet();assertEquals("POST",exchange.getRequestMethod());assertEquals("/model/delete",exchange.getRequestURI().toString());assertEquals(Map.of("id",identity.deploymentId()),body(exchange));
                deleted.set(true);reply(exchange,200,Map.of("message","Model: "+identity.deploymentId()+" deleted successfully"));}
        });
        var ack=adapter.deleteManaged(identity);assertEquals(identity,ack.identity());assertEquals(NOW,ack.acknowledgedAt());
        var read=adapter.observeManagedDeletion(identity);assertEquals("NOT_VISIBLE",read.visibility());assertEquals("PROCESS_LOCAL",read.scope());
        assertEquals("NATIVE_MODEL_DELETE_NOT_SENT",assertThrows(EnterpriseException.class,()->adapter.deleteManaged(identity)).code());assertEquals(1,writes.get());assertEquals(3,reads.get());
    }
    @Test void managedDeletePreflightDriftAndMissingAreKnownUnsent() throws Exception {
        var identity=new NativeModelApiAdapter.ManagedIdentity(43,uuid(),"dw-model-43");var status=new AtomicInteger(200);var value=new AtomicReference<Object>();var writes=new AtomicInteger();
        start(exchange->{if(!"GET".equals(exchange.getRequestMethod()))writes.incrementAndGet();reply(exchange,status.get(),value.get());});
        for(var info:List.of(Map.of("id",uuid(),"dw_contract","LITELLM_NATIVE_V1","dw_model_id","43"),Map.of("id",identity.deploymentId(),"dw_contract","OTHER","dw_model_id","43"),Map.of("id",identity.deploymentId(),"dw_contract","LITELLM_NATIVE_V1","dw_model_id","44"))){
            value.set(Map.of("data",List.of(Map.of("model_name",identity.route(),"model_info",info))));
            assertEquals("NATIVE_MODEL_DELETE_NOT_SENT",assertThrows(EnterpriseException.class,()->adapter.deleteManaged(identity)).code());
        }
        status.set(404);value.set(Map.of("error","synthetic-sensitive-ingress-response"));
        var failure=assertThrows(EnterpriseException.class,()->adapter.deleteManaged(identity));assertEquals("NATIVE_MODEL_DELETE_NOT_SENT",failure.code());assertFalse(failure.getMessage().contains("sensitive"));
        assertThrows(EnterpriseException.class,()->adapter.observeManagedDeletion(identity));assertEquals(0,writes.get());
    }
    @Test void managedDeletePostFailureIncluding4xxNeverAuthorizesRetryOrConvertsObservationToAck() throws Exception {
        var identity=new NativeModelApiAdapter.ManagedIdentity(43,uuid(),"dw-model-43");var writes=new AtomicInteger();var deleted=new AtomicBoolean();
        start(exchange->{if("POST".equals(exchange.getRequestMethod())){writes.incrementAndGet();body(exchange);deleted.set(true);reply(exchange,400,Map.of("error","synthetic-sensitive-after-delete"));}
            else reply(exchange,deleted.get()?400:200,deleted.get()?Map.of("detail",Map.of("error","Model id = "+identity.deploymentId()+" not found on litellm proxy")):
                Map.of("data",List.of(Map.of("model_name",identity.route(),"model_info",Map.of("id",identity.deploymentId(),"dw_contract","LITELLM_NATIVE_V1","dw_model_id","43")))));});
        var failure=assertThrows(EnterpriseException.class,()->adapter.deleteManaged(identity));assertEquals("NATIVE_MODEL_RESULT_UNKNOWN",failure.code());assertFalse(failure.getMessage().contains("sensitive"));
        assertEquals("NOT_VISIBLE",adapter.observeManagedDeletion(identity).visibility());assertEquals("NOT_VISIBLE",adapter.observeManagedDeletion(identity).visibility());assertEquals(1,writes.get());
    }
    @SuppressWarnings("unchecked") private static Map<String,Object> body(HttpExchange exchange) throws java.io.IOException{return JSON.read(new String(exchange.getRequestBody().readAllBytes(),StandardCharsets.UTF_8),Map.class);}
    private static void reply(HttpExchange exchange,int status,Object value) throws java.io.IOException{byte[] bytes=JSON.write(value).getBytes(StandardCharsets.UTF_8);exchange.getResponseHeaders().set("Content-Type","application/json");exchange.sendResponseHeaders(status,bytes.length);exchange.getResponseBody().write(bytes);exchange.close();}
}
