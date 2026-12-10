package org.dromara.web.enterprise.gateway;

import com.sun.net.httpserver.*;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.deployment.DeploymentTestTls;
import org.dromara.web.enterprise.integration.AiJson;
import org.junit.jupiter.api.*;
import tools.jackson.databind.json.JsonMapper;
import javax.net.ssl.*;
import java.math.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.security.KeyStore;
import java.time.*;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;

/** Real pinned TLS transport with explicit native payloads; not an inference or licensing acceptance. */
class NativeDepartmentUsageApiAdapterTest {
    private static final AiJson JSON=new AiJson(JsonMapper.builder().build());
    private static DeploymentTestTls tls;
    private HttpsServer server;private LiteLlmAdminAdapter transport;private NativeDepartmentUsageApiAdapter adapter;
    private final List<Map<String,Object>> replies=new ArrayList<>();private final List<String> queries=new ArrayList<>();
    @BeforeAll static void certificates(){tls=new DeploymentTestTls();}
    @AfterAll static void certificatesClose() throws Exception {tls.close();}
    @BeforeEach void start() throws Exception {
        replies.add(response(1,1,"2026-10-22",3));
        KeyStore keys=KeyStore.getInstance("PKCS12");try(var in=Files.newInputStream(tls.server)){keys.load(in,tls.password.toCharArray());}
        var managers=KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm());managers.init(keys,tls.password.toCharArray());
        var ssl=SSLContext.getInstance("TLS");ssl.init(managers.getKeyManagers(),null,null);
        server=HttpsServer.create(new InetSocketAddress("localhost",0),0);server.setHttpsConfigurator(new HttpsConfigurator(ssl));
        server.createContext("/",ex->{
            assertEquals("GET",ex.getRequestMethod());assertEquals("/tag/daily/activity",ex.getRequestURI().getPath());
            queries.add(ex.getRequestURI().getRawQuery());byte[] data=JSON.write(replies.get(queries.size()-1)).getBytes(StandardCharsets.UTF_8);
            ex.getResponseHeaders().set("Content-Type","application/json");ex.sendResponseHeaders(200,data.length);ex.getResponseBody().write(data);ex.close();
        });server.start();
        try(var in=Files.newInputStream(tls.root.resolve("server.crt"))){var cert=(java.security.cert.X509Certificate)java.security.cert.CertificateFactory.getInstance("X.509").generateCertificate(in);
            transport=new LiteLlmAdminAdapter(URI.create("https://localhost:"+server.getAddress().getPort()),tls.client(null).sslContext(),GatewayServiceIdentity.fingerprint(cert),("sk-"+"m".repeat(32)).toCharArray(),JSON);}
        adapter=new NativeDepartmentUsageApiAdapter(transport,Clock.fixed(Instant.parse("2026-10-22T00:00:00Z"),ZoneOffset.UTC));
    }
    @AfterEach void close(){if(transport!=null)transport.close();if(server!=null)server.stop(0);}
    @Test void allPagesMergeSameDayFragmentsAndKeepExactCachesWithoutReturningBreakdowns(){
        replies.set(0,response(1,3,"2026-10-22",3));replies.add(response(2,3,"2026-10-22",4));replies.add(response(3,3,"2026-10-21",5));
        var value=read();assertEquals(3,value.pages());assertEquals("12",value.totals().nativeCalls());assertEquals(2,value.days().size());
        assertEquals("7",value.days().getLast().counters().nativeCalls());assertEquals("27021597764222979",value.totals().totalTokens());
        assertEquals("21",value.totals().cacheReadInputTokens());assertEquals("6",value.totals().cacheCreationInputTokens());
        assertEquals("0.375",value.totals().rawSpend());
        for(int i=0;i<3;i++)assertEquals("tags=dw-leaf&start_date=2026-10-01&end_date=2026-10-22&page="+(i+1)+"&page_size=50",queries.get(i));
        assertFalse(JSON.write(value).contains("synthetic-private"));assertFalse(JSON.write(value).contains("dw-leaf"));
    }
    @Test void emptyPageZeroIsAnUnqualifiedObservationNotInventedDailyZero(){
        var empty=response(1,0,"2026-10-22",0);empty.put("results",List.of());meta(empty).replaceAll((key,value)->key.startsWith("total_")?0:value);
        replies.set(0,empty);var value=read();assertEquals("0",value.totals().rawSpend());assertEquals("0",value.totals().cacheReadInputTokens());assertTrue(value.days().isEmpty());
    }
    @Test void changingPaginationOverCapacityAndUnexpectedHasMoreNeverReturnPartialResults(){
        replies.set(0,response(1,2,"2026-10-22",3));replies.add(response(2,3,"2026-10-21",4));
        assertEquals("NATIVE_USAGE_PAGINATION_CHANGED",assertThrows(EnterpriseException.class,this::read).code());
        queries.clear();replies.set(0,response(1,101,"2026-10-22",3));
        assertEquals("NATIVE_USAGE_PAGE_LIMIT",assertThrows(EnterpriseException.class,this::read).code());assertEquals(1,queries.size());
        queries.clear();replies.set(0,response(1,2,"2026-10-22",3));meta(replies.getFirst()).put("has_more",false);assertThrows(EnterpriseException.class,this::read);
    }
    @Test void foreignTagsBadDatesMissingOrNegativeCachesAndPageTotalConflictAreRejected(){
        var foreign=response(1,1,"2026-10-22",3);day(foreign).put("breakdown",Map.of("entities",Map.of("dw-other",Map.of())));reject(foreign);
        reject(response(1,1,"2026-09-30",3));reject(response(1,1,"2026-10-32",3));
        var missing=response(1,1,"2026-10-22",3);metrics(missing).remove("cache_read_input_tokens");reject(missing);
        var negative=response(1,1,"2026-10-22",3);metrics(negative).put("cache_creation_input_tokens",-1);reject(negative);
        var conflict=response(1,1,"2026-10-22",3);meta(conflict).put("total_api_requests",4);reject(conflict);
        var duplicate=response(1,1,"2026-10-22",3);duplicate.put("results",List.of(day(duplicate),day(duplicate)));reject(duplicate);
        var fractional=response(1,1,"2026-10-22",3);meta(fractional).put("total_pages",1.5);reject(fractional);
    }
    @Test void injectionCannotTurnOneTagIntoAncestorOrForeignTagSummation(){
        for(String tag:List.of("dw-leaf,dw-parent","dw-leaf&tags=foreign",""))assertThrows(EnterpriseException.class,()->adapter.observe(tag,range()));assertTrue(queries.isEmpty());
    }
    @Test void pageFragmentsKeepNativeDecimalTailAndExactSumsAcrossDifferentScales(){
        replies.set(0,response(1,2,"2026-10-22",3));replies.add(response(2,2,"2026-10-22",4));
        var a=new BigDecimal("6.0599999999999996e-05");var b=new BigDecimal("5e-324");
        meta(replies.get(0)).put("total_spend",a);metrics(replies.get(0)).put("spend",new BigDecimal("6.06e-05"));
        meta(replies.get(1)).put("total_spend",b);metrics(replies.get(1)).put("spend",b);
        var value=read();assertEquals(a.add(b).toPlainString(),value.totals().rawSpend());
        assertEquals(new BigDecimal("6.06e-05").add(b).toPlainString(),value.days().getFirst().counters().rawSpend());
        assertEquals("7",value.totals().nativeCalls());assertTrue(new BigDecimal(value.totals().rawSpend()).precision()>38);
    }
    private void reject(Map<String,Object> response){queries.clear();replies.set(0,response);assertThrows(EnterpriseException.class,this::read);}
    private NativeDepartmentUsageContracts.Observation read(){return adapter.observe("dw-leaf",range());}
    private static NativeUsageContracts.Range range(){return new NativeUsageContracts.Range("2026-10-01","2026-10-22");}
    private static Map<String,Object> response(int page,int pages,String date,int calls){
        var metrics=new LinkedHashMap<String,Object>(Map.of("api_requests",calls,"successful_requests",calls-1,"failed_requests",1,
            "prompt_tokens",new BigInteger("9007199254740992"),"completion_tokens",1,"total_tokens",new BigInteger("9007199254740993"),
            "spend",new BigDecimal("0.125"),"cache_read_input_tokens",7,"cache_creation_input_tokens",2));
        var meta=new LinkedHashMap<String,Object>();metrics.forEach((key,value)->meta.put(key.equals("total_tokens")?key:"total_"+key,value));
        meta.putAll(Map.of("page",page,"total_pages",pages,"has_more",page<pages));
        return new LinkedHashMap<>(Map.of("metadata",meta,"results",List.of(new LinkedHashMap<>(Map.of("date",date,"metrics",metrics,
            "breakdown",Map.of("entities",Map.of("dw-leaf",Map.of()),"api_keys",Map.of("synthetic-private-key",Map.of("user_id","synthetic-private-user"))))))));
    }
    @SuppressWarnings("unchecked") private static Map<String,Object> meta(Map<String,Object> value){return (Map<String,Object>)value.get("metadata");}
    @SuppressWarnings("unchecked") private static Map<String,Object> day(Map<String,Object> value){return (Map<String,Object>)((List<?>)value.get("results")).getFirst();}
    @SuppressWarnings("unchecked") private static Map<String,Object> metrics(Map<String,Object> value){return (Map<String,Object>)day(value).get("metrics");}
}
