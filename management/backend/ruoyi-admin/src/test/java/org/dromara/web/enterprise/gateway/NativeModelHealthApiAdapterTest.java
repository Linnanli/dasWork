package org.dromara.web.enterprise.gateway;

import com.sun.net.httpserver.*;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.deployment.DeploymentTestTls;
import org.dromara.web.enterprise.integration.AiJson;
import org.dromara.web.enterprise.model.AiCatalogPolicy;
import org.junit.jupiter.api.*;
import tools.jackson.databind.json.JsonMapper;
import javax.net.ssl.KeyManagerFactory;
import javax.net.ssl.SSLContext;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.security.KeyStore;
import java.security.cert.*;
import java.time.*;
import java.util.*;
import java.util.concurrent.atomic.*;
import static org.junit.jupiter.api.Assertions.*;

/** Real TLS transport and targeted native-response fixtures; actual native health is checked separately. */
class NativeModelHealthApiAdapterTest {
    private static final AiJson JSON=new AiJson(JsonMapper.builder().build());
    private static final Instant NOW=Instant.parse("2026-10-31T00:00:00Z");
    private static DeploymentTestTls tls;
    private HttpsServer server;private LiteLlmAdminAdapter transport;private NativeModelHealthApiAdapter health;
    private final NativeModelApiAdapter.ManagedSpecification spec=new NativeModelApiAdapter.ManagedSpecification(
        new NativeModelApiAdapter.ManagedIdentity(90,uuid(),"dw-model-90"),1,uuid(),"https://offline.invalid/v1","openai/fixture",
        NativeCredentialApiAdapter.ManagedReference.forProvider(42),NativeModelPricing.resolve(new NativeModelPricing.Edit("CNY",Map.of()),Map.of()));
    private final AtomicInteger modelReads=new AtomicInteger(),healthCalls=new AtomicInteger();
    private final AtomicReference<String> command=new AtomicReference<>(spec.commandId());
    private final AtomicReference<Object> result=new AtomicReference<>(body(true,spec.identity().deploymentId()));
    private final AtomicInteger status=new AtomicInteger(200);
    private String mode=NativeModelHealthApiAdapter.MODE;private boolean driftAfterHealth,lostHealth;
    @BeforeAll static void certificates(){tls=new DeploymentTestTls();}
    @AfterAll static void closeCertificates() throws Exception {tls.close();}
    @AfterEach void close(){if(transport!=null)transport.close();if(server!=null)server.stop(0);}
    @Test void exactTargetAndLiveMarkerPassWithMatchingConfigurationBeforeAndAfter() throws Exception {
        start();var value=health.check(spec);assertEquals("PASSED",value.state());assertNull(value.errorCode());assertEquals(NOW,value.observedAt());
        assertEquals(spec.identity(),value.identity());assertEquals(spec.commandId(),value.commandId());assertEquals(1,healthCalls.get());assertEquals(2,modelReads.get());
        assertEquals("MANAGEMENT_CHANNEL_ENDPOINT_CHECK",value.scope());assertFalse(value.toString().contains("offline.invalid"));
    }
    @Test void nativeUnhealthyIsFailedWithoutForwardingProviderErrorOrSecrets() throws Exception {
        status.set(503);result.set(body(false,spec.identity().deploymentId()));start();var value=health.check(spec);
        assertEquals("FAILED",value.state());assertEquals("NATIVE_MODEL_ENDPOINT_UNHEALTHY",value.errorCode());
        assertFalse(value.toString().contains("sensitive"));assertEquals(1,healthCalls.get());assertEquals(2,modelReads.get());
    }
    @Test void httpSuccessAloneWrongIdentityEmptyMixedAndInconsistentCountsNeverPass() throws Exception {
        start();var endpoint=Map.of("model_id",spec.identity().deploymentId());
        for(Object invalid:List.of(Map.of("healthy",true),body(true,uuid()),Map.of("healthy_endpoints",List.of(),"unhealthy_endpoints",List.of(),"healthy_count",0,"unhealthy_count",0),
            Map.of("healthy_endpoints",List.of(endpoint,endpoint),"unhealthy_endpoints",List.of(),"healthy_count",2,"unhealthy_count",0),
            Map.of("healthy_endpoints",List.of(endpoint),"unhealthy_endpoints",List.of(endpoint),"healthy_count",1,"unhealthy_count",1),
            Map.of("healthy_endpoints",List.of(endpoint),"unhealthy_endpoints",List.of(),"healthy_count",2,"unhealthy_count",0),
            Map.of("healthy_endpoints",List.of(Map.of("model_id",spec.identity().deploymentId(),"error","sensitive")),"unhealthy_endpoints",List.of(),"healthy_count",1,"unhealthy_count",0))){
            result.set(invalid);unverified();
        }
        assertEquals(7,healthCalls.get());assertEquals(7,modelReads.get());
    }
    @Test void cacheOrUnverifiedRuntimeWithoutExactModeNeverPasses() throws Exception {
        start();for(String marker:new String[]{null,"CACHED","LIVE_TARGETED_V2"}){mode=marker;unverified();}
        assertEquals(3,healthCalls.get());assertEquals(3,modelReads.get());
    }
    @Test void wrongHttpStatusCannotPromoteHealthyOrUnhealthyBody() throws Exception {
        start();for(int code:List.of(401,403,404,409,500,503)){status.set(code);unverified();}
        assertEquals(6,healthCalls.get());
    }
    @Test void priorConfigurationDriftPreventsProbeAndLaterDriftDiscardsResult() throws Exception {
        start();command.set(uuid());assertThrows(EnterpriseException.class,()->health.check(spec));assertEquals(0,healthCalls.get());
        command.set(spec.commandId());driftAfterHealth=true;assertThrows(EnterpriseException.class,()->health.check(spec));
        assertEquals(1,healthCalls.get());assertEquals(3,modelReads.get());
    }
    @Test void lostHealthResponseNeverRetriesOrIssuesAnotherProbe() throws Exception {
        start();lostHealth=true;unverified();assertEquals(1,healthCalls.get());assertEquals(1,modelReads.get());
    }
    private void unverified(){assertEquals("NATIVE_MODEL_HEALTH_UNVERIFIED",assertThrows(EnterpriseException.class,()->health.check(spec)).code());}
    private void start() throws Exception {
        KeyStore keys=KeyStore.getInstance("PKCS12");try(var input=Files.newInputStream(tls.server)){keys.load(input,tls.password.toCharArray());}
        var managers=KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm());managers.init(keys,tls.password.toCharArray());
        var ssl=SSLContext.getInstance("TLS");ssl.init(managers.getKeyManagers(),null,null);
        server=HttpsServer.create(new InetSocketAddress("localhost",0),0);server.setHttpsConfigurator(new HttpsConfigurator(ssl));server.createContext("/",exchange->{
            assertEquals("GET",exchange.getRequestMethod());assertEquals("Bearer sk-explicit-health-test-master-0123456789",exchange.getRequestHeaders().getFirst("Authorization"));
            if(exchange.getRequestURI().getPath().equals("/model/info")){
                modelReads.incrementAndGet();var info=new LinkedHashMap<>(spec.metadata());info.put("dw_configuration_command_id",command.get());
                reply(exchange,200,Map.of("data",List.of(Map.of("model_name",spec.identity().route(),"model_info",info,"litellm_params",spec.parameters()))));
            }else{
                assertEquals("/health?model_id="+spec.identity().deploymentId(),exchange.getRequestURI().toString());healthCalls.incrementAndGet();
                if(lostHealth){exchange.close();return;}
                if(mode!=null)exchange.getResponseHeaders().set(NativeModelHealthApiAdapter.MODE_HEADER,mode);
                if(driftAfterHealth)command.set(uuid());reply(exchange,status.get(),result.get());
            }
        });server.start();
        String pin;try(var input=Files.newInputStream(tls.root.resolve("server.crt"))){pin=GatewayServiceIdentity.fingerprint((X509Certificate)CertificateFactory.getInstance("X.509").generateCertificate(input));}
        transport=new LiteLlmAdminAdapter(URI.create("https://localhost:"+server.getAddress().getPort()),tls.client(null).sslContext(),pin,"sk-explicit-health-test-master-0123456789".toCharArray(),JSON);
        var models=new NativeModelApiAdapter(transport,JSON,new AiCatalogPolicy("offline.invalid","CNY"),Clock.fixed(NOW,ZoneOffset.UTC));
        health=new NativeModelHealthApiAdapter(transport,models,Clock.fixed(NOW,ZoneOffset.UTC));
    }
    private static Object body(boolean healthy,String id){return Map.of("healthy_endpoints",healthy?List.of(Map.of("model_id",id)):List.of(),
        "unhealthy_endpoints",healthy?List.of():List.of(Map.of("model_id",id,"error","sensitive provider text and key must not escape")),"healthy_count",healthy?1:0,"unhealthy_count",healthy?0:1);}
    private static void reply(HttpExchange exchange,int status,Object value) throws java.io.IOException{byte[] bytes=JSON.write(value).getBytes(StandardCharsets.UTF_8);exchange.getResponseHeaders().set("Content-Type","application/json");exchange.sendResponseHeaders(status,bytes.length);exchange.getResponseBody().write(bytes);exchange.close();}
    private static String uuid(){return UUID.randomUUID().toString();}
}
