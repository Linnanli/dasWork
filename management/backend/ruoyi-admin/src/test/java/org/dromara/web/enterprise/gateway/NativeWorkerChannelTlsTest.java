package org.dromara.web.enterprise.gateway;

import com.sun.net.httpserver.*;
import org.dromara.web.enterprise.deployment.DeploymentTestTls;
import org.dromara.web.enterprise.integration.AiJson;
import org.dromara.web.enterprise.EnterpriseException;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;
import javax.net.ssl.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.security.KeyStore;
import java.security.cert.*;
import java.time.Instant;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.atomic.AtomicInteger;
import static org.junit.jupiter.api.Assertions.*;

/** Two real pinned HTTPS channels, with explicit synthetic process responses and no LiteLLM inference. */
class NativeWorkerChannelTlsTest {
    private static final AiJson JSON=new AiJson(JsonMapper.builder().build());
    private static final String HOST="81b71770-ea55-448f-a0ce-b1d19763f7e9",MANIFEST="1".repeat(64);
    private static final String A="a".repeat(64),B="b".repeat(64);
    private static final String FIRST="8c1dd236-3d3e-4305-927f-5efdbb644989";
    private static final String SECOND="0aa682ab-82b2-45c7-a794-425fa6960362";

    @Test void distinctPinnedEndpointsChallengeAndCorrelateEveryDeclaredContainer() throws Exception {
        try(var tls=new DeploymentTestTls()) {
            var serverTls=serverTls(tls);var callsA=new AtomicInteger();var callsB=new AtomicInteger();
            var serverA=serve(serverTls,FIRST,4026534049L,100L,callsA);
            var serverB=serve(serverTls,SECOND,4026534050L,200L,callsB);
            try {
                String pin=pin(tls);
                var a=channel(tls,pin,serverA,A);
                var b=channel(tls,pin,serverB,B);
                var document=new NativeWorkerChannelService.Document(1,NativeWorkerChannelService.KIND,MANIFEST,
                    List.of(a.specification(),b.specification()));
                try(var service=new NativeWorkerChannelService(NativeWorkerChannelTlsTest::maps,document,List.of(a,b))){
                    var observed=service.observeDeclared();
                    assertEquals(List.of(A,B),observed.workers().stream().map(NativeWorkerIdentityService.Match::containerId).toList());
                    assertNotEquals(observed.workers().getFirst().channelDigest(),observed.workers().getLast().channelDigest());
                    assertEquals("UNVERIFIED",observed.retirementConclusion());
                }
                assertEquals(2,callsA.get());assertEquals(2,callsB.get());
            }finally{serverA.stop(0);serverB.stop(0);}
        }
    }

    @Test void stalledPinnedChannelUsesTheRemainingObservationBudget() throws Exception {
        try(var tls=new DeploymentTestTls()) {
            var server=serve(serverTls(tls),FIRST,4026534049L,100L,new AtomicInteger(),2500);
            try {
                var channel=channel(tls,pin(tls),server,A);
                var document=new NativeWorkerChannelService.Document(1,NativeWorkerChannelService.KIND,MANIFEST,
                    List.of(channel.specification()));
                try(var service=new NativeWorkerChannelService(NativeWorkerChannelTlsTest::oneMap,document,List.of(channel))) {
                    long start=System.nanoTime();
                    var failure=assertThrows(EnterpriseException.class,
                        ()->service.observeDeclaredWithin(Duration.ofMillis(400)));
                    assertEquals("NATIVE_WORKER_CHANNELS_UNAVAILABLE",failure.code());
                    assertTrue(Duration.ofNanos(System.nanoTime()-start).compareTo(Duration.ofSeconds(2))<0,
                        "A single HTTPS probe must not consume its old 10 second timeout");
                }
            }finally{server.stop(0);}
        }
    }

    private static NativeWorkerChannelService.Channel channel(DeploymentTestTls tls,String pin,HttpsServer server,String container) throws Exception {
        String origin="https://localhost:"+server.getAddress().getPort();
        var specification=new NativeWorkerChannelService.ChannelSpec(HOST,container,origin,pin);
        var transport=new LiteLlmAdminAdapter(URI.create(origin),tls.client(null).sslContext(),pin,
            ("sk-"+"m".repeat(32)).toCharArray(),JSON);
        return new NativeWorkerChannelService.Channel(specification,
            NativeWorkerChannelService.probe(new NativeProcessApiAdapter(transport),transport));
    }
    private static HttpsServer serve(SSLContext tls,String process,long inode,long ticks,AtomicInteger calls) throws Exception {
        return serve(tls,process,inode,ticks,calls,0);
    }
    private static HttpsServer serve(SSLContext tls,String process,long inode,long ticks,AtomicInteger calls,long delayMillis) throws Exception {
        var server=HttpsServer.create(new InetSocketAddress("localhost",0),0);
        server.setHttpsConfigurator(new HttpsConfigurator(tls));
        server.createContext("/daswork/native-process:observe",exchange->{
            try {
                assertEquals("POST",exchange.getRequestMethod());
                assertEquals("Bearer sk-"+"m".repeat(32),exchange.getRequestHeaders().getFirst("Authorization"));
                var request=JSON.read(new String(exchange.getRequestBody().readAllBytes(),StandardCharsets.UTF_8),Map.class);
                assertEquals(1,request.get("schemaVersion"));
                if(request.containsKey("expectedProcessId"))assertEquals(process,request.get("expectedProcessId"));
                calls.incrementAndGet();
                if(delayMillis>0)Thread.sleep(delayMillis);
                var response=new LinkedHashMap<String,Object>();
                response.put("schemaVersion",1);response.put("profile",NativeProcessApiAdapter.PROFILE);
                response.put("scope",NativeProcessApiAdapter.SCOPE);response.put("requestId",request.get("requestId"));
                response.put("processId",process);response.put("namespacePid",1);response.put("pidNamespaceInode",inode);
                response.put("hostStartTicks",ticks);response.put("state","ACCEPTING");response.put("quiesceId",null);
                response.put("activeNativeHandlers",0);response.put("uncertainNativeHandlers",0);
                response.put("handlerDrained",false);response.put("observedAt","2026-10-18T00:00:00Z");
                byte[] body=JSON.write(response).getBytes(StandardCharsets.UTF_8);
                exchange.getResponseHeaders().set("Content-Type","application/json");
                exchange.sendResponseHeaders(200,body.length);exchange.getResponseBody().write(body);
            }catch(Throwable failure){exchange.sendResponseHeaders(500,-1);}
            finally{exchange.close();}
        });
        server.start();return server;
    }
    private static SSLContext serverTls(DeploymentTestTls tls) throws Exception {
        var keys=KeyStore.getInstance("PKCS12");
        try(var input=Files.newInputStream(tls.server)){keys.load(input,tls.password.toCharArray());}
        var managers=KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm());
        managers.init(keys,tls.password.toCharArray());
        var ssl=SSLContext.getInstance("TLS");ssl.init(managers.getKeyManagers(),null,null);return ssl;
    }
    private static String pin(DeploymentTestTls tls) throws Exception {
        try(var input=Files.newInputStream(tls.root.resolve("server.crt"))){
            return GatewayServiceIdentity.fingerprint((X509Certificate)CertificateFactory.getInstance("X.509").generateCertificate(input));
        }
    }
    private static NativeHostPidMapService.CurrentMaps maps() {
        var first=new NativeHostPidMap.Process(101L,0L,4026534049L,1L,100L);
        var second=new NativeHostPidMap.Process(202L,0L,4026534050L,1L,200L);
        var host=new NativeHostPidMapService.HostMap(HOST,"collector","map","census",List.of(
            new NativeHostPidMap.Container(A,101L,List.of(first)),
            new NativeHostPidMap.Container(B,202L,List.of(second))));
        return new NativeHostPidMapService.CurrentMaps(MANIFEST,"trust",Instant.parse("2026-10-18T00:00:00Z"),
            List.of(host),"UNVERIFIED");
    }
    private static NativeHostPidMapService.CurrentMaps oneMap() {
        var first=new NativeHostPidMap.Process(101L,0L,4026534049L,1L,100L);
        var host=new NativeHostPidMapService.HostMap(HOST,"collector","map","census",List.of(
            new NativeHostPidMap.Container(A,101L,List.of(first))));
        return new NativeHostPidMapService.CurrentMaps(MANIFEST,"trust",Instant.parse("2026-10-18T00:00:00Z"),
            List.of(host),"UNVERIFIED");
    }
}
