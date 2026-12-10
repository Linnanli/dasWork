package org.dromara.web.enterprise.gateway;

import com.sun.net.httpserver.*;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.deployment.DeploymentTestTls;
import org.dromara.web.enterprise.integration.AiJson;
import org.junit.jupiter.api.*;
import tools.jackson.databind.json.JsonMapper;
import javax.net.ssl.*;
import java.math.BigInteger;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.security.KeyStore;
import java.time.*;
import java.util.*;
import java.util.concurrent.atomic.AtomicReference;
import static org.junit.jupiter.api.Assertions.*;

/** Actual pinned TLS transport, explicit native response fixtures; no enterprise/supplier acceptance claim. */
class NativeUsageApiAdapterTest {
    private static final AiJson JSON=new AiJson(JsonMapper.builder().build());
    private static DeploymentTestTls tls;private HttpsServer server;private LiteLlmAdminAdapter transport;
    private NativeUsageApiAdapter adapter;
    private final AtomicReference<Map<String,Object>> reply=new AtomicReference<>();
    private final AtomicReference<String> query=new AtomicReference<>();
    @BeforeAll static void certificates(){tls=new DeploymentTestTls();}
    @AfterAll static void certificatesClose() throws Exception {tls.close();}
    @BeforeEach void start() throws Exception {
        reply.set(response());KeyStore keys=KeyStore.getInstance("PKCS12");try(var in=Files.newInputStream(tls.server)){keys.load(in,tls.password.toCharArray());}
        var managers=KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm());managers.init(keys,tls.password.toCharArray());
        var ssl=SSLContext.getInstance("TLS");ssl.init(managers.getKeyManagers(),null,null);
        server=HttpsServer.create(new InetSocketAddress("localhost",0),0);server.setHttpsConfigurator(new HttpsConfigurator(ssl));
        server.createContext("/",ex->{assertEquals("GET",ex.getRequestMethod());assertEquals("/organization/daily/activity/aggregated",ex.getRequestURI().getPath());
            query.set(URLDecoder.decode(ex.getRequestURI().getRawQuery(),StandardCharsets.UTF_8));
            byte[] data=JSON.write(reply.get()).getBytes(StandardCharsets.UTF_8);ex.getResponseHeaders().set("Content-Type","application/json");
            ex.sendResponseHeaders(200,data.length);ex.getResponseBody().write(data);ex.close();});server.start();
        try(var in=Files.newInputStream(tls.root.resolve("server.crt"))){var cert=(java.security.cert.X509Certificate)java.security.cert.CertificateFactory.getInstance("X.509").generateCertificate(in);
            transport=new LiteLlmAdminAdapter(URI.create("https://localhost:"+server.getAddress().getPort()),tls.client(null).sslContext(),GatewayServiceIdentity.fingerprint(cert),("sk-"+"m".repeat(32)).toCharArray(),JSON);}
        adapter=new NativeUsageApiAdapter(transport,Clock.fixed(Instant.parse("2026-10-22T00:00:00Z"),ZoneOffset.UTC));
    }
    @AfterEach void close(){if(transport!=null)transport.close();if(server!=null)server.stop(0);}
    @Test void nativeTotalsNotTopKeysAndLargeCountersStayStringsWithoutCurrencyOrDayQualification(){
        var v=read();assertEquals("9007199254740993",v.totals().totalTokens());assertEquals("3",v.totals().nativeCalls());
        assertEquals("UNVERIFIED",v.dayBoundary());assertEquals("UNVERIFIED",v.usagePresence());assertEquals("UNVERIFIED",v.currencyEvidence());
        assertEquals("617.5",v.timing().meanResponseTimeMs());assertEquals("2",v.timing().timedRequests());
        assertEquals("organization_ids=dw-business&exclude_organization_ids=dw-diagnostic&start_date=2026-10-01&end_date=2026-10-22&api_key_limit=1",query.get());
        assertFalse(JSON.write(v).contains("synthetic-key-hash"));
    }
    @Test void foreignEntityDuplicateDateMissingCounterOrTruncatedResponseIsRejected(){
        var wrong=response();day(wrong).put("breakdown",Map.of("entities",Map.of("foreign",Map.of())));reject(wrong);
        var duplicate=response();duplicate.put("results",List.of(day(duplicate),day(duplicate)));reject(duplicate);
        var missing=response();metrics(missing).remove("prompt_tokens");reject(missing);
        var truncated=response();metadata(truncated).put("has_more",true);reject(truncated);
        var wrongCount=response();metadata(wrongCount).put("total_api_requests",4);reject(wrongCount);
    }
    @Test void exactOrganizationIsRequiredEvenWithoutDiagnosticConfiguration(){
        var v=adapter.observe("dw-business",null,range());
        assertEquals("3",v.totals().nativeCalls());
        assertEquals("organization_ids=dw-business&start_date=2026-10-01&end_date=2026-10-22&api_key_limit=1",query.get());
        var mixed=response();
        day(mixed).put("breakdown",Map.of("entities",Map.of("dw-business",Map.of(),"foreign",Map.of())));
        reply.set(mixed);
        assertThrows(EnterpriseException.class,()->adapter.observe("dw-business",null,range()));
    }
    @Test void emptyNativeRecordsAreAnObservationNotQualifiedZeroOrSyntheticDays(){
        var empty=response();empty.put("results",List.of());metadata(empty).replaceAll((k,v)->k.startsWith("total_") && !k.equals("total_pages")?0:v);
        reply.set(empty);var v=read();assertTrue(v.days().isEmpty());assertEquals("0",v.totals().rawSpend());assertEquals("UNVERIFIED",v.usagePresence());
    }
    @Test void diagnosticOrganizationCannotBeQueriedAsBusiness(){
        assertThrows(EnterpriseException.class,()->adapter.observe("dw-business","dw-business",range()));assertNull(query.get());
    }
    @Test void noSamplesIsUnknownMeanWhileRealZeroMillisIsAnObservedSample(){
        var zero=response();metrics(zero).put("total_response_time_ms",0);metadata(zero).put("total_response_time_ms",0);
        reply.set(zero);assertEquals("0",read().timing().meanResponseTimeMs());assertEquals("OBSERVED",read().timing().state());
        metrics(zero).put("timed_requests",0);metadata(zero).put("total_timed_requests",0);
        var timing=read().timing();assertEquals("NO_SAMPLES",timing.state());assertNull(timing.meanResponseTimeMs());assertEquals("0",timing.timedRequests());
    }
    @Test void malformedOrInconsistentTimingClearsOnlyTimingAndRetainsScopedCounters(){
        for(Object value:List.of(-1,1.5,"1235")){
            var bad=response();metrics(bad).put("total_response_time_ms",value);reply.set(bad);unknownTimingButCountersRemain();
        }
        var missing=response();metadata(missing).remove("total_timed_requests");reply.set(missing);unknownTimingButCountersRemain();
        var inconsistent=response();metadata(inconsistent).put("total_response_time_ms",1236);reply.set(inconsistent);unknownTimingButCountersRemain();
        var excessive=response();metadata(excessive).put("total_timed_requests",3);reply.set(excessive);unknownTimingButCountersRemain();
        var noSamples=response();metrics(noSamples).put("timed_requests",0);reply.set(noSamples);unknownTimingButCountersRemain();
    }
    @Test void timingUsesWeightedSamplesAndDecimalStringsBeyondJavascriptSafeInteger(){
        var huge=response();metrics(huge).put("total_response_time_ms",new BigInteger("9007199254740993"));metadata(huge).put("total_response_time_ms",new BigInteger("9007199254740993"));
        reply.set(huge);assertEquals("4503599627370496.5",read().timing().meanResponseTimeMs());
        var weighted=response();var first=day(weighted);var a=metrics(weighted);a.putAll(Map.of("api_requests",4,"successful_requests",3,"failed_requests",1,"timed_requests",1,"total_response_time_ms",1000));
        var b=new LinkedHashMap<>(a);b.put("timed_requests",3);b.put("total_response_time_ms",9000);
        var second=new LinkedHashMap<>(first);second.put("date","2026-10-21");second.put("metrics",b);weighted.put("results",List.of(first,second));
        a.forEach((key,value)->metadata(weighted).put(key.equals("total_tokens") || key.equals("total_response_time_ms")?key:"total_"+key,new java.math.BigDecimal(value.toString()).multiply(new java.math.BigDecimal("2"))));
        metadata(weighted).put("total_timed_requests",4);metadata(weighted).put("total_response_time_ms",10000);
        reply.set(weighted);assertEquals("2500",read().timing().meanResponseTimeMs());assertEquals("4",read().timing().timedRequests());
        a.put("total_response_time_ms",1);a.put("timed_requests",3);b.put("total_response_time_ms",0);b.put("timed_requests",0);
        metadata(weighted).put("total_response_time_ms",1);metadata(weighted).put("total_timed_requests",3);
        assertEquals("0.333",read().timing().meanResponseTimeMs());
    }
    @Test void scientificNativeSpendRetainsTwentyOneFractionalPlacesWithoutRepricing(){
        var value=response();var amount=new java.math.BigDecimal("6.0599999999999996e-05");
        metadata(value).put("total_spend",amount);metrics(value).put("spend",new java.math.BigDecimal("6.06e-05"));reply.set(value);
        var result=read();assertEquals("0.000060599999999999996",result.totals().rawSpend());
        assertEquals("0.0000606",result.days().getFirst().counters().rawSpend());
        assertEquals("OBSERVED",result.state());assertEquals("UNVERIFIED",result.currencyEvidence());
    }
    @Test void boundedScientificExtremesAreExpandedButInvalidMonetaryInputsAreRejected(){
        for(String raw:List.of("5e-324","1.7976931348623157e308")){
            var value=response();metadata(value).put("total_spend",new java.math.BigDecimal(raw));reply.set(value);
            assertEquals(0,new java.math.BigDecimal(raw).compareTo(new java.math.BigDecimal(read().totals().rawSpend())));
        }
        for(Object raw:List.of(new java.math.BigDecimal("-1"),new java.math.BigDecimal("1e-325"),new java.math.BigDecimal("1e309"),"0.125")){
            var value=response();metadata(value).put("total_spend",raw);reject(value);
        }
    }
    private void unknownTimingButCountersRemain(){
        var v=read();assertEquals("OBSERVED",v.state());assertEquals("3",v.totals().nativeCalls());
        assertEquals("UNKNOWN",v.timing().state());assertNull(v.timing().meanResponseTimeMs());assertNull(v.timing().totalResponseTimeMs());
        assertTrue(v.days().stream().allMatch(day->"UNKNOWN".equals(day.timing().state()) && day.timing().timedRequests()==null));
    }
    @Test void cacheAndAllKeyRollupsAreWhitelistedWithoutMetadataOrKeyLists(){
        reply.set(groupedResponse());var value=read();
        assertEquals("7",value.cacheTokens().readInputTokens());assertEquals("2",value.cacheTokens().creationInputTokens());
        assertEquals("120",value.totals().totalTokens());
        assertEquals(List.of("MODEL","MODEL_GROUP","PROVIDER"),value.groupings().stream().map(NativeUsageContracts.Grouping::dimension).toList());
        assertTrue(value.groupings().stream().allMatch(group->"OBSERVED".equals(group.state()) && group.groups().size()==1));
        assertEquals(value.totals(),value.groupings().getFirst().groups().getFirst().totals());
        assertFalse(JSON.write(value).contains("synthetic-private"));assertFalse(JSON.write(value).contains("api_key_breakdown"));
    }
    @Test void sameGroupAcrossDatesUsesExactSumsAndPreservesDailyDetails(){
        var data=groupedResponse();var first=day(data);var second=new LinkedHashMap<>(first);second.put("date","2026-10-21");
        data.put("results",List.of(first,second));
        metrics(data).forEach((key,value)->metadata(data).put(key.equals("total_tokens") || key.equals("total_response_time_ms")?key:"total_"+key,
            new java.math.BigDecimal(value.toString()).multiply(new java.math.BigDecimal("2"))));
        reply.set(data);var group=read().groupings().getFirst().groups().getFirst();
        assertEquals("6",group.totals().nativeCalls());assertEquals("0.250",group.totals().rawSpend());assertEquals("14",group.cacheTokens().readInputTokens());
        assertEquals(List.of("2026-10-21","2026-10-22"),group.days().stream().map(NativeUsageContracts.Day::nativeDate).toList());
    }
    @Test void missingNegativeOrConflictingCacheOnlyClearsCacheNotCounters(){
        for(String field:List.of("cache_read_input_tokens","cache_creation_input_tokens")){
            var missing=groupedResponse();metrics(missing).remove(field);reply.set(missing);assertEquals("UNKNOWN",read().cacheTokens().state());assertEquals("3",read().totals().nativeCalls());
            var negative=groupedResponse();metrics(negative).put(field,-1);reply.set(negative);assertNull(read().cacheTokens().readInputTokens());
            var conflict=groupedResponse();metadata(conflict).put("total_"+field,9);reply.set(conflict);assertTrue(read().days().stream().allMatch(d->d.cacheTokens().readInputTokens()==null));
        }
    }
    @Test void malformedMissingOvercountedOrUnsafeGroupingDoesNotHideOtherDimensions(){
        for(Object value:List.of(Map.of("model-a",Map.of("metrics",Map.of())),Map.of("sk-sensitive",Map.of("metrics",Map.of())),
            Map.of("a".repeat(64),Map.of("metrics",Map.of())),"malformed")){
            var data=groupedResponse();breakdown(data).put("models",value);reply.set(data);
            var result=read();assertEquals("UNKNOWN",result.groupings().getFirst().state());assertTrue(result.groupings().getFirst().groups().isEmpty());
            assertEquals("OBSERVED",result.groupings().get(1).state());assertEquals("3",result.totals().nativeCalls());
        }
        var excessive=groupedResponse();var m=new LinkedHashMap<>(metrics(excessive));m.put("api_requests",4);
        breakdown(excessive).put("models",Map.of("model-a",Map.of("metrics",m)));reply.set(excessive);assertEquals("UNKNOWN",read().groupings().getFirst().state());
        var absent=groupedResponse();breakdown(absent).remove("models");reply.set(absent);assertEquals("UNKNOWN",read().groupings().getFirst().state());
        var wrongCache=groupedResponse();var cacheMetrics=new LinkedHashMap<>(metrics(wrongCache));cacheMetrics.put("cache_read_input_tokens",8);
        breakdown(wrongCache).put("models",Map.of("model-a",Map.of("metrics",cacheMetrics)));reply.set(wrongCache);assertEquals("UNKNOWN",read().groupings().getFirst().state());
        var empty=groupedResponse();breakdown(empty).put("models",Map.of());reply.set(empty);assertEquals("OBSERVED",read().groupings().getFirst().state());assertTrue(read().groupings().getFirst().groups().isEmpty());
    }
    private static Map<String,Object> groupedResponse(){
        var data=response();var metrics=metrics(data);metrics.putAll(Map.of("prompt_tokens",100,"completion_tokens",20,"total_tokens",120,"cache_read_input_tokens",7,"cache_creation_input_tokens",2));
        metrics.forEach((k,v)->metadata(data).put(k.equals("total_tokens") || k.equals("total_response_time_ms")?k:"total_"+k,v));
        var breakdown=new LinkedHashMap<>(breakdown(data));
        for(String field:List.of("models","model_groups","providers"))breakdown.put(field,Map.of(field+"-a",Map.of("metrics",new LinkedHashMap<>(metrics),
            "metadata",Map.of("secret","synthetic-private-metadata"),"api_key_breakdown",Map.of("synthetic-private-key",Map.of()))));
        day(data).put("breakdown",breakdown);return data;
    }
    @SuppressWarnings("unchecked") private static Map<String,Object> breakdown(Map<String,Object> data){return (Map<String,Object>)day(data).get("breakdown");}
    private void reject(Map<String,Object> value){reply.set(value);assertThrows(EnterpriseException.class,this::read);}
    private NativeUsageContracts.Reference read(){return adapter.observe("dw-business","dw-diagnostic",range());}
    private static NativeUsageContracts.Range range(){return new NativeUsageContracts.Range("2026-10-01","2026-10-22");}
    private static Map<String,Object> response(){
        var metrics=new LinkedHashMap<String,Object>(Map.of("api_requests",3,"successful_requests",2,"failed_requests",1,
            "prompt_tokens",new BigInteger("9007199254740992"),"completion_tokens",1,"total_tokens",new BigInteger("9007199254740993"),"spend",0.125));
        metrics.put("total_response_time_ms",1235);metrics.put("timed_requests",2);
        var meta=new LinkedHashMap<String,Object>();metrics.forEach((k,v)->meta.put(k.equals("total_tokens")?k:"total_"+k,v));
        meta.remove("total_total_response_time_ms");meta.put("total_response_time_ms",1235);
        meta.putAll(Map.of("page",1,"total_pages",1,"has_more",false,"api_key_limit",1));
        var row=new LinkedHashMap<String,Object>(Map.of("date","2026-10-22","metrics",metrics,"breakdown",Map.of("entities",Map.of("dw-business",Map.of()),"api_keys",Map.of("synthetic-key-hash",Map.of()))));
        return new LinkedHashMap<>(Map.of("metadata",meta,"results",List.of(row)));
    }
    @SuppressWarnings("unchecked") private static Map<String,Object> day(Map<String,Object> r){return (Map<String,Object>)((List<?>)r.get("results")).getFirst();}
    @SuppressWarnings("unchecked") private static Map<String,Object> metrics(Map<String,Object> r){return (Map<String,Object>)day(r).get("metrics");}
    @SuppressWarnings("unchecked") private static Map<String,Object> metadata(Map<String,Object> r){return (Map<String,Object>)r.get("metadata");}
}
