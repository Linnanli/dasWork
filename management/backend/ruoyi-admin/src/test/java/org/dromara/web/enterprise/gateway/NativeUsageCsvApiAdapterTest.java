package org.dromara.web.enterprise.gateway;

import com.sun.net.httpserver.*;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.deployment.DeploymentTestTls;
import org.dromara.web.enterprise.integration.AiJson;
import org.junit.jupiter.api.*;
import tools.jackson.databind.json.JsonMapper;
import javax.net.ssl.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.security.KeyStore;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;

/** Explicit CSV fixtures over actual pinned TLS, including the native one-record-per-chunk stream shape. */
class NativeUsageCsvApiAdapterTest {
    private static final AiJson JSON=new AiJson(JsonMapper.builder().build());
    private static final String HEADER=String.join(",",NativeUsageCsvApiAdapter.COLUMNS)+"\r\n";
    private static final NativeUsageCsvApiAdapter.Request REQUEST=new NativeUsageCsvApiAdapter.Request(NativeUsageCsvApiAdapter.VERSION,"2026-10-01","2026-10-22","daily_with_models");
    private static DeploymentTestTls tls;
    private HttpsServer server;private LiteLlmAdminAdapter transport;
    private byte[] reply;private String type="text/csv; charset=utf-8",query;private int status=200;private boolean chunks;
    @BeforeAll static void certificates(){tls=new DeploymentTestTls();}
    @AfterAll static void certificatesClose() throws Exception {tls.close();}
    @BeforeEach void start() throws Exception {
        reply=csv(row());
        var keys=KeyStore.getInstance("PKCS12");try(var in=Files.newInputStream(tls.server)){keys.load(in,tls.password.toCharArray());}
        var managers=KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm());managers.init(keys,tls.password.toCharArray());
        var ssl=SSLContext.getInstance("TLS");ssl.init(managers.getKeyManagers(),null,null);
        server=HttpsServer.create(new InetSocketAddress("localhost",0),0);server.setHttpsConfigurator(new HttpsConfigurator(ssl));
        server.createContext("/",ex->{query=ex.getRequestURI().getRawQuery();ex.getResponseHeaders().set("Content-Type",type);ex.sendResponseHeaders(status,chunks?0:reply.length);
            try(var out=ex.getResponseBody()){if(chunks){for(var line:new String(reply,StandardCharsets.UTF_8).split("(?<=\r\n)")){out.write(line.getBytes(StandardCharsets.UTF_8));out.flush();}}else out.write(reply);}ex.close();});server.start();
        try(var in=Files.newInputStream(tls.root.resolve("server.crt"))){var cert=(java.security.cert.X509Certificate)java.security.cert.CertificateFactory.getInstance("X.509").generateCertificate(in);
            transport=new LiteLlmAdminAdapter(URI.create("https://localhost:"+server.getAddress().getPort()),tls.client(null).sslContext(),GatewayServiceIdentity.fingerprint(cert),("sk-"+"m".repeat(32)).toCharArray(),JSON);}
    }
    @AfterEach void close(){transport.close();server.stop(0);}
    @Test void originalUtf8QuotesFloatsAndLargeTokensRemainByteIdentical(){
        var file=new NativeUsageCsvApiAdapter(transport).read("org",REQUEST);assertArrayEquals(reply,file.bytes());assertEquals(1,file.rows());
        assertEquals("organization_ids=org&start_date=2026-10-01&end_date=2026-10-22&export_type=daily_with_models&format=csv",query);
        assertEquals("organization-usage-2026-10-01-2026-10-22-daily_with_models.csv",file.filename());
    }
    @Test void headerOnlyIsNativeEmptyFileAndNoTotalsOrUnknownRowsAreAdded(){
        byte[] empty=HEADER.getBytes(StandardCharsets.UTF_8);var file=NativeUsageCsvApiAdapter.validate(empty,"org",REQUEST);
        assertSame(empty,file.bytes());assertEquals(0,file.rows());
    }
    @Test void acceptsTenThousandActualChunksAboveJsonBudgetButJsonStillKeepsItsLimit(){
        chunks=true;reply=(HEADER+row().repeat(10000)).getBytes(StandardCharsets.UTF_8);assertTrue(reply.length>262144);
        assertEquals(10000,new NativeUsageCsvApiAdapter(transport).read("org",REQUEST).rows());
        type="application/json";assertThrows(EnterpriseException.class,()->transport.exchange("GET","/organization/info",null));
    }
    @Test void rowAndByteCapsRejectWholeFile(){
        assertEquals(413,assertThrows(EnterpriseException.class,()->NativeUsageCsvApiAdapter.validate(csv(row().repeat(10001)),"org",REQUEST)).status());
        reply=new byte[4*1024*1024+1];assertEquals("NATIVE_USAGE_EXPORT_LIMIT",assertThrows(EnterpriseException.class,()->new NativeUsageCsvApiAdapter(transport).read("org",REQUEST)).code());
    }
    @Test void extraColumnsKeysUsersWrongEntityDateAndMalformedRecordsAreRejected(){
        for(String value:List.of(HEADER.replace("model,","extra,model,")+row(),HEADER+row().replace("org,","foreign,"),HEADER+row().replace("2026-10-22","2026-09-30"),
            HEADER+row().replace(",,,,,",",sk-test-secret,,,,"),HEADER+row().replace(",,,,,",",,,employee,,"),HEADER+row().replace("12.500","NaN"),
            HEADER+row().replace("\r\n","\n"),HEADER+row()+"truncated",HEADER+row().replace("12.500","12.500\"")))
            assertEquals("NATIVE_USAGE_EXPORT_UNSAFE",assertThrows(EnterpriseException.class,()->NativeUsageCsvApiAdapter.validate(value.getBytes(StandardCharsets.UTF_8),"org",REQUEST)).code());
        assertThrows(EnterpriseException.class,()->NativeUsageCsvApiAdapter.validate(new byte[]{(byte)0xc3,0x28},"org",REQUEST));
    }
    @Test void nativeEscapedFormulaIsPreservedButUnsafeFormulaControlAndSecretTextAreRejected(){
        for(String alias:List.of("=SUM(1)"," +SUM(1)","\tname","sk-private-secret-value","a".repeat(64)))
            assertThrows(EnterpriseException.class,()->NativeUsageCsvApiAdapter.validate(csv(row().replace("企业",alias)),"org",REQUEST));
        var nativeEscaped=csv(row().replace("企业","'=SUM(1)"));assertSame(nativeEscaped,NativeUsageCsvApiAdapter.validate(nativeEscaped,"org",REQUEST).bytes());
    }
    @Test void jsonErrorsWrongMimeAndClosedGroupingNeverBecomeCsv(){
        status=403;type="application/json";reply="{\"error\":\"synthetic-private\"}".getBytes(StandardCharsets.UTF_8);
        var failure=assertThrows(EnterpriseException.class,()->new NativeUsageCsvApiAdapter(transport).read("org",REQUEST));assertFalse(failure.getMessage().contains("synthetic-private"));
        reply=new byte[262145];assertEquals("NATIVE_USAGE_EXPORT_UNAVAILABLE",assertThrows(EnterpriseException.class,()->new NativeUsageCsvApiAdapter(transport).read("org",REQUEST)).code());
        status=200;assertThrows(EnterpriseException.class,()->new NativeUsageCsvApiAdapter(transport).read("org",REQUEST));
        for(String group:List.of("daily_with_keys","daily_with_users","daily&organization_ids=foreign"))
            assertThrows(EnterpriseException.class,()->new NativeUsageCsvApiAdapter.Request(NativeUsageCsvApiAdapter.VERSION,"2026-10-01","2026-10-22",group));
    }
    private static byte[] csv(String rows){return (HEADER+rows).getBytes(StandardCharsets.UTF_8);}
    private static String row(){return "2026-10-22,org,\"企业,\"\"别名\"\"\",,,,,model-a,12.500,1e-09,9007199254740993,2,3,2,1,7,2\r\n";}
}
