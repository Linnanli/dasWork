package org.dromara.web.enterprise.gateway;

import com.sun.net.httpserver.*;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.credential.NativeSecretContentHmac;
import org.dromara.web.enterprise.deployment.DeploymentTestTls;
import org.dromara.web.enterprise.integration.AiJson;
import org.junit.jupiter.api.*;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import tools.jackson.databind.json.JsonMapper;
import javax.net.ssl.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.security.KeyStore;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.atomic.*;
import static org.junit.jupiter.api.Assertions.*;

/** Real pinned TLS transport; process response values below are explicit HTTP fixtures. */
class NativeProcessApiAdapterTest {
    private static final AiJson JSON=new AiJson(JsonMapper.builder().build());
    private static DeploymentTestTls tls;private HttpsServer server;private LiteLlmAdminAdapter transport;private NativeProcessApiAdapter adapter;
    @BeforeAll static void certificates(){tls=new DeploymentTestTls();}
    @AfterAll static void closeCertificates() throws Exception {tls.close();}
    @AfterEach void close(){if(transport!=null)transport.close();if(server!=null)server.stop(0);}

    @Test void channelDigestNormalizesAuthorityAndExcludesMasterMaterial() throws Exception {
        var tlsContext=tls.client(null).sslContext();String pin="a".repeat(64);
        try(var first=new LiteLlmAdminAdapter(URI.create("https://LOCALHOST/"),tlsContext,pin,("sk-"+"m".repeat(32)).toCharArray(),JSON);
            var second=new LiteLlmAdminAdapter(URI.create("https://localhost:443"),tlsContext,pin,("sk-"+"n".repeat(32)).toCharArray(),JSON)){
            String digest=new NativeProcessApiAdapter(first).channelDigest();assertTrue(digest.matches("[0-9a-f]{64}"));
            assertEquals(digest,new NativeProcessApiAdapter(second).channelDigest());
        }
    }
    @Test void channelDigestChangesWithEndpointPortHostOrCertificatePin() throws Exception {
        var tlsContext=tls.client(null).sslContext();var values=new HashSet<String>();
        for(var value:List.of(List.of("https://localhost:443","a".repeat(64)),List.of("https://localhost:444","a".repeat(64)),
            List.of("https://enterprise.admin:443","a".repeat(64)),List.of("https://localhost:443","b".repeat(64))))
            try(var transport=new LiteLlmAdminAdapter(URI.create(value.getFirst()),tlsContext,value.getLast(),("sk-"+"m".repeat(32)).toCharArray(),JSON)){
                assertTrue(values.add(new NativeProcessApiAdapter(transport).channelDigest()));
            }
    }

    @Test void observeUsesFreshChallengesAndDoesNotAuthorizeOrStopServing() throws Exception {
        String process=uuid();var challenges=new HashSet<String>();var calls=new AtomicInteger();
        start(exchange->{assertEquals("POST",exchange.getRequestMethod());assertEquals("/daswork/native-process:observe",exchange.getRequestURI().toString());
            assertEquals("Bearer sk-"+"m".repeat(32),exchange.getRequestHeaders().getFirst("Authorization"));
            var body=body(exchange);assertEquals(Set.of("schemaVersion","requestId"),body.keySet());assertTrue(challenges.add(body.get("requestId").toString()));calls.incrementAndGet();
            reply(exchange,200,snapshot(body,process,null,0,0));});
        for(int i=0;i<2;i++){var identity=adapter.inspect(process);var observed=identity.observation();assertEquals(17,identity.namespacePid());assertEquals(4026534049L,identity.pidNamespaceInode());assertEquals(26158961L,identity.hostStartTicks());assertEquals(process,observed.processId());assertEquals("ACCEPTING",observed.state());assertFalse(observed.handlerDrained());assertNull(observed.quiesceId());}
        assertEquals(2,calls.get());
    }
    @Test void pricingCapabilityRequiresExactProofFreshChallengeAndAcceptingProcess() throws Exception {
        String process=uuid();var proof=new AtomicReference<Object>(Map.of());var mode=new AtomicReference<>("valid");var challenges=new HashSet<String>();
        start(exchange->{
            assertEquals("/daswork/native-process:observe",exchange.getRequestURI().toString());var request=body(exchange);
            assertEquals(Set.of("schemaVersion","requestId","includePricingExtensions"),request.keySet());assertEquals(true,request.get("includePricingExtensions"));assertTrue(challenges.add(request.get("requestId").toString()));
            var row=snapshot(request,process,null,0,0);row.put("pricingExtensions",proof.get());
            if(mode.get().equals("stale"))row.put("requestId",uuid());if(mode.get().equals("stopped"))row.put("state","STOPPED");
            reply(exchange,200,row);
        });
        assertFalse(adapter.inspectPricingExtensions().offPeakDatesSupported());proof.set(Map.of("offPeakDatesV1",NativeCostSchema.OFF_PEAK_DATES_SOURCE_SHA256));
        assertTrue(adapter.inspectPricingExtensions().offPeakDatesSupported());
        for(Object invalid:List.of(Map.of("offPeakDatesV1","0".repeat(64)),Map.of("offPeakDatesV1",NativeCostSchema.OFF_PEAK_DATES_SOURCE_SHA256,"extra",true),"secret-response")){
            proof.set(invalid);assertFalse(unknown(adapter::inspectPricingExtensions).getMessage().contains("secret-response"));
        }
        proof.set(Map.of());for(String invalid:List.of("stale","stopped")){mode.set(invalid);unknown(adapter::inspectPricingExtensions);}
    }
    @Test void modelInspectionBindsDeploymentAndRouterIdentityToTheChallengedProcess() throws Exception {
        String process=uuid(),deployment=uuid(),route="dw-model-902-r1-p2";
        var mode=new AtomicReference<String>("adopted");
        start(exchange->{
            assertEquals("/daswork/native-process:model-adoption",exchange.getRequestURI().toString());
            var request=body(exchange);
            assertEquals(Set.of("schemaVersion","requestId","expectedProcessId","deploymentId"),request.keySet());
            assertEquals(process,request.get("expectedProcessId"));assertEquals(deployment,request.get("deploymentId"));
            var row=snapshot(request,process,null,0,0);
            var adoption=new LinkedHashMap<String,Object>();adoption.put("deploymentId",deployment);
            adoption.put("route",route);adoption.put("contractVersion","LITELLM_NATIVE_V1");
            adoption.put("modelId","902");adoption.put("modelRevision","1");adoption.put("priceRevision","2");
            adoption.put("effectiveCostDigest","a".repeat(64));
            switch(mode.get()) {
                case "absent" -> row.put("adoption",null);
                case "wrong-cost" -> {adoption.put("effectiveCostDigest","b".repeat(64));row.put("adoption",adoption);}
                case "wrong-route" -> {adoption.put("route","other");row.put("adoption",adoption);}
                case "secret" -> {adoption.put("litellm_params","private");row.put("adoption",adoption);}
                case "wrong-process" -> {row.put("processId",uuid());row.put("adoption",adoption);}
                default -> row.put("adoption",adoption);
            }
            reply(exchange,200,row);
        });
        var result=adapter.inspectModelWithin(process,deployment,Duration.ofSeconds(3));
        assertEquals(process,result.process().observation().processId());
        assertEquals(route,result.adoption().route());
        mode.set("absent");assertNull(adapter.inspectModelWithin(process,deployment,Duration.ofSeconds(3)).adoption());
        mode.set("wrong-cost");assertEquals("b".repeat(64),
            adapter.inspectModelWithin(process,deployment,Duration.ofSeconds(3)).adoption().effectiveCostDigest());
        for(String invalid:List.of("wrong-route","secret","wrong-process")) {
            mode.set(invalid);unknown(()->adapter.inspectModelWithin(process,deployment,Duration.ofSeconds(3)));
        }
    }
    @Test void processCostReadPreservesDecimalPrecisionAndRejectsUnsupportedOrUnboundSources() throws Exception {
        String process=uuid(),deployment=uuid();var mode=new AtomicReference<String>("loaded");
        var rate=new java.math.BigDecimal("0.000000123456789123456789");
        start(exchange->{
            assertEquals("/daswork/native-process:cost-adoption",exchange.getRequestURI().toString());
            var request=body(exchange);assertEquals(Set.of("schemaVersion","requestId","expectedProcessId","deploymentId"),request.keySet());
            assertEquals(process,request.get("expectedProcessId"));assertEquals(deployment,request.get("deploymentId"));
            var row=snapshot(request,process,null,0,0);
            var source=new LinkedHashMap<String,Object>();
            source.put("source","local");source.put("url",null);source.put("is_env_forced",true);source.put("fallback_reason",null);
            source.put("loaded_at","2026-10-22T00:00:00Z");source.put("source_revision",NativeCostSchema.CATALOG_VERSION);source.put("etag",null);
            var pricing=new LinkedHashMap<String,Object>(Map.of("input_cost_per_token",rate));
            var cost=new LinkedHashMap<String,Object>(Map.of("catalog",source,"pricing",pricing,"declaredCurrency","CNY"));
            if(mode.get().contains("retention"))cost.put("priceRetention",JSON.map(NativeProcessApiAdapter.PriceRetention.expected()));
            if(mode.get().startsWith("date-")){
                pricing.put("off_peak_pricing",Map.of("off_peak_dates",List.of("2026-10-01"),"weekday_timezone","Asia/Shanghai"));
                if(!"date-missing-proof".equals(mode.get()))cost.put("pricingExtensions",Map.of("offPeakDatesV1",NativeCostSchema.OFF_PEAK_DATES_SOURCE_SHA256));
            }
            var adoption=new LinkedHashMap<String,Object>(Map.of("deploymentId",deployment,"route","dw-model-902-r1-p2",
                "contractVersion",NativeV1Contracts.VERSION,"modelId","902","modelRevision","1","priceRevision","2",
                "effectiveCostDigest","a".repeat(64),"costObservation",cost));
            switch(mode.get()) {
                case "unknown-fee" -> pricing.put("unrecognized_request_fee",1);
                case "invalid-value" -> pricing.put("input_cost_per_token","0.1");
                case "remote" -> source.put("source","remote");
                case "not-forced" -> source.put("is_env_forced",false);
                case "wrong-catalog" -> source.put("source_revision","changed");
                case "wrong-currency" -> cost.put("declaredCurrency","USD");
                case "wrong-process" -> row.put("processId",uuid());
                case "stale" -> row.put("requestId",uuid());
                case "extra" -> cost.put("secret","fixture");
                case "date-wrong-proof" -> cost.put("pricingExtensions",Map.of("offPeakDatesV1","0".repeat(64)));
                case "date-extra-proof" -> cost.put("pricingExtensions",Map.of("offPeakDatesV1",NativeCostSchema.OFF_PEAK_DATES_SOURCE_SHA256,"extra",true));
                case "unexpected-extension" -> cost.put("pricingExtensions",Map.of("offPeakDatesV1",NativeCostSchema.OFF_PEAK_DATES_SOURCE_SHA256));
                case "retention-null" -> cost.put("priceRetention",null);
                case "retention-wrong" -> {var proof=JSON.map(NativeProcessApiAdapter.PriceRetention.expected());proof.put("routerSha256","0".repeat(64));cost.put("priceRetention",proof);}
                case "retention-extra" -> {var proof=JSON.map(NativeProcessApiAdapter.PriceRetention.expected());proof.put("extra",true);cost.put("priceRetention",proof);}
                default -> { }
            }
            row.put("adoption",mode.get().equals("absent")?null:adoption);reply(exchange,200,row);
        });
        var result=adapter.inspectCostWithin(process,deployment,Duration.ofSeconds(3));
        assertEquals(rate,result.pricing().get("input_cost_per_token"));assertEquals("CNY",result.declaredCurrency());
        assertNull(result.priceRetention());
        assertEquals(NativeCostSchema.CATALOG_VERSION,result.catalog().revision());assertEquals(process,result.model().process().observation().processId());
        for(String invalid:List.of("unknown-fee","invalid-value","remote","not-forced","wrong-catalog","wrong-currency","wrong-process","stale","extra",
            "date-missing-proof","date-wrong-proof","date-extra-proof","unexpected-extension","retention-null","retention-wrong","retention-extra")) {
            mode.set(invalid);unknown(()->adapter.inspectCostWithin(process,deployment,Duration.ofSeconds(3)));
        }
        mode.set("date-verified");var dated=adapter.inspectCostWithin(process,deployment,Duration.ofSeconds(3));
        assertEquals(List.of("2026-10-01"),((Map<?,?>)dated.pricing().get("off_peak_pricing")).get("off_peak_dates"));
        for(String valid:List.of("retention-verified","date-retention-verified")) {
            mode.set(valid);assertEquals(NativeProcessApiAdapter.PriceRetention.expected(),
                adapter.inspectCostWithin(process,deployment,Duration.ofSeconds(3)).priceRetention());
        }
        mode.set("absent");var absent=adapter.inspectCostWithin(process,deployment,Duration.ofSeconds(3));
        assertNull(absent.model().adoption());assertNull(absent.pricing());assertNull(absent.catalog());
    }
    @Test void quiesceBindsOnlyOriginalProcessAndIntentWithoutModelOrBusinessPermissionInjection() throws Exception {
        String process=uuid(),intent=uuid();var calls=new AtomicInteger();
        start(exchange->{calls.incrementAndGet();assertEquals("/daswork/native-process:quiesce",exchange.getRequestURI().toString());var body=body(exchange);
            assertEquals(Set.of("schemaVersion","requestId","expectedProcessId","quiesceId"),body.keySet());assertEquals(process,body.get("expectedProcessId"));assertEquals(intent,body.get("quiesceId"));
            reply(exchange,200,snapshot(body,process,intent,0,0));});
        var result=adapter.quiesce(process,intent);assertEquals("QUIESCING",result.state());assertTrue(result.handlerDrained());assertEquals(intent,result.quiesceId());assertEquals(1,calls.get());
    }
    @Test void credentialChallengeSendsOnlyOriginalIdentityAndStrictlyReadsThePrivateProof() throws Exception {
        String process=uuid(),deployment=uuid(),golden="199a5efb062ea405d9c5e4291e7e2513b57e27955aba61d35cc9f14b05d1f701";
        var intent=new NativeSecretContentHmac.Intent(1,101,"11111111-1111-4111-8111-111111111111",
            "22222222-2222-4222-8222-222222222222",42,7,6L,"9","33333333-3333-4333-8333-333333333333",
            List.of(new NativeSecretContentHmac.FieldPlan("apiKey",NativeSecretContentHmac.Action.REPLACE)));
        var mode=new AtomicReference<String>("adopted");
        start(exchange->{
            assertEquals("/daswork/native-process:credential-adoption",exchange.getRequestURI().toString());
            var request=body(exchange);assertEquals(Set.of("schemaVersion","requestId","expectedProcessId","deploymentId","contentProof"),request.keySet());
            assertEquals(process,request.get("expectedProcessId"));assertEquals(deployment,request.get("deploymentId"));
            var challenge=(Map<?,?>)request.get("contentProof");assertEquals(Set.of("intent","keyId"),challenge.keySet());
            assertEquals("v1",challenge.get("keyId"));var original=(Map<?,?>)challenge.get("intent");
            assertEquals(101,((Number)original.get("actorId")).intValue());assertEquals("9",original.get("expectedVersion"));
            assertEquals(JSON.read(NativeProtocolJson.write(intent),Map.class),original);assertFalse(JSON.write(request).contains(golden));
            assertFalse(JSON.write(request).contains("密钥"));assertTrue(NativeProtocolJson.write(request).getBytes(StandardCharsets.UTF_8).length<=1024);
            var row=snapshot(request,process,null,0,0);
            var proof=new LinkedHashMap<String,Object>(Map.of("keyId","v1","algorithm",NativeSecretContentHmac.ALGORITHM,
                "canonicalVersion",NativeSecretContentHmac.CANONICAL,"hash",golden));
            var adoption=new LinkedHashMap<String,Object>(Map.of("deploymentId",deployment,"route","dw-model-902-r1-p2",
                "contractVersion",NativeV1Contracts.VERSION,"modelId","902","modelRevision","1","priceRevision","2",
                "effectiveCostDigest","a".repeat(64),"credentialProof",proof));
            switch(mode.get()) {
                case "wrong-key" -> proof.put("keyId","v2");
                case "extra-secret" -> adoption.put("api_key","private-fixture");
                case "extra-proof" -> proof.put("api_key","private-fixture");
                case "wrong-process" -> row.put("processId",uuid());
                case "wrong-challenge" -> row.put("requestId",uuid());
                case "bad-hash" -> proof.put("hash","invalid");
                default -> { }
            }
            row.put("adoption",mode.get().equals("absent")?null:adoption);reply(exchange,200,row);
        });
        var actual=adapter.inspectCredentialWithin(process,deployment,intent,"v1",Duration.ofSeconds(3));
        assertEquals(golden,actual.proof().hash());assertEquals(process,actual.model().process().observation().processId());
        assertFalse(actual.toString().contains(golden));
        for(String invalid:List.of("wrong-key","extra-secret","extra-proof","wrong-process","wrong-challenge","bad-hash")) {
            mode.set(invalid);unknown(()->adapter.inspectCredentialWithin(process,deployment,intent,"v1",Duration.ofSeconds(3)));
        }
        mode.set("absent");var absent=adapter.inspectCredentialWithin(process,deployment,intent,"v1",Duration.ofSeconds(3));
        assertNull(absent.proof());assertNull(absent.model().adoption());
    }
    @Test void activeOrUncertainHandlersCannotBeReportedAsDrained() throws Exception {
        String process=uuid(),intent=uuid();var active=new AtomicInteger(2);var uncertain=new AtomicInteger();
        start(exchange->reply(exchange,200,snapshot(body(exchange),process,intent,active.get(),uncertain.get())));
        assertFalse(adapter.observe(process).handlerDrained());active.set(0);uncertain.set(1);assertFalse(adapter.observe(process).handlerDrained());
        uncertain.set(0);assertTrue(adapter.observe(process).handlerDrained());
    }
    @Test void differentWorkerOrRestartCannotSatisfyOriginalProcess() throws Exception {
        String process=uuid();start(exchange->reply(exchange,200,snapshot(body(exchange),process,null,0,0)));
        unknown(()->adapter.observe(uuid()));unknown(()->adapter.quiesce(uuid(),uuid()));
    }
    @Test void wrongChallengeScopeProfileSchemaAndUnknownFieldsAreRejected() throws Exception {
        String process=uuid();var mutation=new AtomicReference<Map.Entry<String,Object>>(Map.entry("requestId",uuid()));
        start(exchange->{var row=snapshot(body(exchange),process,null,0,0);row.put(mutation.get().getKey(),mutation.get().getValue());reply(exchange,200,row);});
        for(var change:List.of(Map.entry("requestId",(Object)uuid()),Map.entry("scope",(Object)"GLOBAL"),Map.entry("profile",(Object)"UNVERIFIED"),
            Map.entry("schemaVersion",(Object)true),Map.entry("modelDeleted",(Object)true),Map.entry("namespacePid",(Object)0),
            Map.entry("namespacePid",(Object)"17"),Map.entry("pidNamespaceInode",(Object)0),
            Map.entry("pidNamespaceInode",(Object)"4026534049"),Map.entry("hostStartTicks",(Object)0),
            Map.entry("hostStartTicks",(Object)"26158961"))){mutation.set(change);unknown(()->adapter.inspect(process));}
    }
    @Test void forgedDrainedInvalidCountsAndMalformedIdentityAreRejected() throws Exception {
        String process=uuid(),intent=uuid();var mutation=new AtomicReference<Map.Entry<String,Object>>(Map.entry("handlerDrained",false));
        start(exchange->{var row=snapshot(body(exchange),process,intent,0,0);row.put(mutation.get().getKey(),mutation.get().getValue());reply(exchange,200,row);});
        for(var change:List.of(Map.entry("handlerDrained",(Object)false),Map.entry("activeNativeHandlers",(Object)(-1)),Map.entry("uncertainNativeHandlers",(Object)0.5),
            Map.entry("processId",(Object)"invalid"),Map.entry("observedAt",(Object)"yesterday"),Map.entry("state",(Object)"ACCEPTING"))){mutation.set(change);unknown(()->adapter.observe(process));}
    }
    @Test void differentQuiesceAndImpossibleStateAreUnknown() throws Exception {
        String process=uuid(),intent=uuid();var state=new AtomicReference<String>("QUIESCING");
        start(exchange->{var row=snapshot(body(exchange),process,intent,0,0);row.put("state",state.get());reply(exchange,200,row);});
        unknown(()->adapter.quiesce(process,uuid()));state.set("STOPPED");unknown(()->adapter.observe(process));
    }
    @Test void lostQuiesceReplyIsNeverRepostedAndReadbackRemainsSeparate() throws Exception {
        String process=uuid(),intent=uuid();var writes=new AtomicInteger();var reads=new AtomicInteger();
        start(exchange->{var body=body(exchange);if(exchange.getRequestURI().toString().endsWith(":quiesce")){writes.incrementAndGet();exchange.close();}
            else{reads.incrementAndGet();reply(exchange,200,snapshot(body,process,intent,0,0));}});
        unknown(()->adapter.quiesce(process,intent));assertEquals(intent,adapter.observe(process).quiesceId());assertEquals(intent,adapter.observe(process).quiesceId());
        assertEquals(1,writes.get());assertEquals(2,reads.get());
    }
    @Test void nonSuccessAndMalformedResponsesStayRedactedUnknown() throws Exception {
        var code=new AtomicInteger(409);var value=new AtomicReference<Object>(Map.of("secret","sensitive-fixture-detail"));var calls=new AtomicInteger();
        start(exchange->{calls.incrementAndGet();body(exchange);reply(exchange,code.get(),value.get());});
        assertFalse(unknown(adapter::observe).getMessage().contains("sensitive"));code.set(200);unknown(adapter::observe);value.set(List.of());unknown(adapter::observe);assertEquals(3,calls.get());
    }
    @Test void invalidCallerIdsAndEnclosingTransactionCannotSend() throws Exception {
        var calls=new AtomicInteger();start(exchange->{calls.incrementAndGet();reply(exchange,200,Map.of());});
        assertThrows(EnterpriseException.class,()->adapter.quiesce("../model/new",uuid()));
        TransactionSynchronizationManager.setActualTransactionActive(true);
        try{assertThrows(IllegalStateException.class,adapter::observe);assertThrows(IllegalStateException.class,()->adapter.quiesce(uuid(),uuid()));}
        finally{TransactionSynchronizationManager.setActualTransactionActive(false);}
        assertEquals(0,calls.get());
    }
    private static Map<String,Object> snapshot(Map<String,Object> request,String process,String intent,long active,long uncertain){
        var row=new LinkedHashMap<String,Object>();row.put("schemaVersion",1);row.put("profile",NativeProcessApiAdapter.PROFILE);row.put("scope",NativeProcessApiAdapter.SCOPE);
        row.put("requestId",request.get("requestId"));row.put("processId",process);row.put("namespacePid",17);row.put("pidNamespaceInode",4026534049L);row.put("hostStartTicks",26158961L);row.put("state",intent==null?"ACCEPTING":"QUIESCING");row.put("quiesceId",intent);
        row.put("activeNativeHandlers",active);row.put("uncertainNativeHandlers",uncertain);row.put("handlerDrained",intent!=null && active==0 && uncertain==0);row.put("observedAt","2026-10-17T00:00:00Z");return row;
    }
    private void start(HttpHandler handler) throws Exception {
        KeyStore keys=KeyStore.getInstance("PKCS12");try(var input=Files.newInputStream(tls.server)){keys.load(input,tls.password.toCharArray());}
        var managers=KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm());managers.init(keys,tls.password.toCharArray());var ssl=SSLContext.getInstance("TLS");ssl.init(managers.getKeyManagers(),null,null);
        server=HttpsServer.create(new InetSocketAddress("localhost",0),0);server.setHttpsConfigurator(new HttpsConfigurator(ssl));server.createContext("/",handler);server.start();
        try(var input=Files.newInputStream(tls.root.resolve("server.crt"))){var cert=(java.security.cert.X509Certificate)java.security.cert.CertificateFactory.getInstance("X.509").generateCertificate(input);
            transport=new LiteLlmAdminAdapter(URI.create("https://localhost:"+server.getAddress().getPort()),tls.client(null).sslContext(),GatewayServiceIdentity.fingerprint(cert),("sk-"+"m".repeat(32)).toCharArray(),JSON);}
        adapter=new NativeProcessApiAdapter(transport);
    }
    private static String uuid(){return UUID.randomUUID().toString();}
    private static EnterpriseException unknown(Runnable action){var error=assertThrows(EnterpriseException.class,action::run);assertEquals("NATIVE_PROCESS_RESULT_UNKNOWN",error.code());return error;}
    @SuppressWarnings("unchecked") private static Map<String,Object> body(HttpExchange exchange) throws java.io.IOException{return JSON.read(new String(exchange.getRequestBody().readAllBytes(),StandardCharsets.UTF_8),Map.class);}
    private static void reply(HttpExchange exchange,int status,Object value) throws java.io.IOException{byte[] bytes=JSON.write(value).getBytes(StandardCharsets.UTF_8);exchange.getResponseHeaders().set("Content-Type","application/json");exchange.sendResponseHeaders(status,bytes.length);exchange.getResponseBody().write(bytes);exchange.close();}
}
