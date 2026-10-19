package org.dromara.web.enterprise.gateway;

import com.sun.net.httpserver.*;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.deployment.DeploymentTestTls;
import org.dromara.web.enterprise.integration.AiJson;
import org.junit.jupiter.api.*;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import tools.jackson.databind.json.JsonMapper;
import javax.net.ssl.*;
import java.math.BigDecimal;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.security.KeyStore;
import java.time.*;
import java.util.*;
import java.util.concurrent.atomic.*;
import static org.dromara.web.enterprise.gateway.NativeV1Contracts.*;
import static org.junit.jupiter.api.Assertions.*;

/** Synthetic TLS fault boundaries supplement the actual fixed-source HTTP/PG tests. */
class NativeCredentialApiAdapterTest {
    private static final AiJson JSON=new AiJson(JsonMapper.builder().build());private static final Instant NOW=Instant.parse("2026-10-15T00:00:00Z");
    private static DeploymentTestTls tls;private HttpsServer server;private LiteLlmAdminAdapter transport;private NativeCredentialApiAdapter adapter;
    private static NativeCredentialApiAdapter.Reference reference(){return new NativeCredentialApiAdapter.Reference(42,7,UUID.randomUUID().toString(),UUID.randomUUID().toString());}
    @BeforeAll static void certificates(){tls=new DeploymentTestTls();}
    @AfterAll static void closeCertificates() throws Exception {tls.close();}
    @AfterEach void close(){if(transport!=null)transport.close();if(server!=null)server.stop(0);}
    @Test void metadataLookupCannotBecomeAnOriginalWriteAcknowledgementOrExposeMaskedValues() throws Exception {
        var ref=reference();start(exchange->reply(exchange,Map.of("credential_name",ref.name(),"source","db","credential_info",ref.metadata(),"credential_values",Map.of("api_key","****TAIL"))));
        var observed=adapter.lookup(ref).orElseThrow();assertEquals(List.of("api_key"),observed.nativeFieldNames());assertFalse(observed.toString().contains("TAIL"));
    }
    @Test void differentOriginalAssociationOrUnexpectedFieldRejectsReadback() throws Exception {
        var ref=reference();var metadata=new LinkedHashMap<>(ref.metadata());metadata.put("dw_operation_id",UUID.randomUUID().toString());
        start(exchange->reply(exchange,Map.of("credential_name",ref.name(),"source","db","credential_info",metadata,"credential_values",Map.of("api_key","****"))));
        assertEquals("NATIVE_RESULT_UNKNOWN",assertThrows(EnterpriseException.class,()->adapter.lookup(ref)).code());
    }
    @Test void acceptedCreateWithLostReplyAndSubsequent404NeverResends() throws Exception {
        var writes=new AtomicInteger();var absent=new AtomicInteger();var ref=reference();
        start(exchange->{if(exchange.getRequestMethod().equals("POST")){writes.incrementAndGet();body(exchange);exchange.close();}
            else{absent.incrementAndGet();exchange.getResponseHeaders().set("Content-Type","application/json");exchange.sendResponseHeaders(404,-1);exchange.close();}});
        assertEquals("NATIVE_RESULT_UNKNOWN",assertThrows(EnterpriseException.class,()->adapter.createApiKey(ref,"secret".toCharArray())).code());
        assertTrue(adapter.lookup(ref).isEmpty());assertTrue(adapter.lookup(ref).isEmpty());assertEquals(1,writes.get());assertEquals(2,absent.get());
        assertThrows(EnterpriseException.class,()->adapter.delete(ref));assertEquals(1,writes.get());
    }
    @Test void malformedAcknowledgementIsUnknownAndNeverRetried() throws Exception {
        var calls=new AtomicInteger();start(exchange->{calls.incrementAndGet();body(exchange);reply(exchange,Map.of("success","true"));});
        assertThrows(EnterpriseException.class,()->adapter.createApiKey(reference(),"secret".toCharArray()));assertEquals(1,calls.get());
    }
    @Test void ownTransactionAndMalformedSecretRejectBeforeAnyNetworkRequest() throws Exception {
        var calls=new AtomicInteger();start(exchange->{calls.incrementAndGet();reply(exchange,Map.of("success",true));});
        assertThrows(EnterpriseException.class,()->adapter.createApiKey(reference(),new char[]{'\uD800'}));
        TransactionSynchronizationManager.setActualTransactionActive(true);
        try{assertThrows(IllegalStateException.class,()->adapter.createApiKey(reference(),"secret".toCharArray()));}
        finally{TransactionSynchronizationManager.setActualTransactionActive(false);}assertEquals(0,calls.get());
    }
    private void start(HttpHandler handler) throws Exception {
        KeyStore keys=KeyStore.getInstance("PKCS12");try(var input=Files.newInputStream(tls.server)){keys.load(input,tls.password.toCharArray());}
        var managers=KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm());managers.init(keys,tls.password.toCharArray());var ssl=SSLContext.getInstance("TLS");ssl.init(managers.getKeyManagers(),null,null);
        server=HttpsServer.create(new InetSocketAddress("localhost",0),0);server.setHttpsConfigurator(new HttpsConfigurator(ssl));server.createContext("/",handler);server.start();
        try(var input=Files.newInputStream(tls.root.resolve("server.crt"))){var cert=(java.security.cert.X509Certificate)java.security.cert.CertificateFactory.getInstance("X.509").generateCertificate(input);
            transport=new LiteLlmAdminAdapter(URI.create("https://localhost:"+server.getAddress().getPort()),tls.client(null).sslContext(),GatewayServiceIdentity.fingerprint(cert),("sk-"+"m".repeat(32)).toCharArray(),JSON);}
        adapter=new NativeCredentialApiAdapter(transport,JSON,Clock.fixed(NOW,ZoneOffset.UTC));
    }
    @SuppressWarnings("unchecked") private static Map<String,Object> body(HttpExchange exchange) throws java.io.IOException{return JSON.read(new String(exchange.getRequestBody().readAllBytes(),StandardCharsets.UTF_8),Map.class);}
    private static void reply(HttpExchange exchange,Object value) throws java.io.IOException{byte[] bytes=JSON.write(value).getBytes(StandardCharsets.UTF_8);exchange.getResponseHeaders().set("Content-Type","application/json");exchange.sendResponseHeaders(200,bytes.length);exchange.getResponseBody().write(bytes);exchange.close();}
}
