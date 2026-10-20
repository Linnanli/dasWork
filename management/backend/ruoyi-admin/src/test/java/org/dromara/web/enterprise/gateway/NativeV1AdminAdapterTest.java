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

/** TLS/JSON boundary tests using explicit fixed-source response fixtures, not native enterprise acceptance. */
class NativeV1AdminAdapterTest {
    private static final AiJson JSON=new AiJson(JsonMapper.builder().enable(tools.jackson.databind.DeserializationFeature.USE_BIG_DECIMAL_FOR_FLOATS).build());
    private static final AiJson APPLICATION_JSON=new AiJson(JsonMapper.builder().addModule(new org.dromara.common.json.config.JacksonConfig().registerJavaTimeModule()).build());
    private static final Instant NOW=Instant.parse("2026-10-15T00:00:00Z"),RESET=nextReset(NOW);
    private static DeploymentTestTls tls;private HttpsServer server;private LiteLlmAdminAdapter transport;private NativeV1AdminAdapter adapter;
    private final AtomicInteger posts=new AtomicInteger();private final AtomicReference<Map<String,Object>> payload=new AtomicReference<>();
    private final AtomicReference<char[]> callback=new AtomicReference<>();
    @BeforeAll static void certificates(){tls=new DeploymentTestTls();}
    @AfterAll static void closeCertificates() throws Exception {tls.close();}
    @AfterEach void close(){if(transport!=null)transport.close();if(server!=null)server.stop(0);}
    @Test void keyCreateChecksNativePrincipalsAllTagsAndOnlyDeliversTemporaryMaterial() throws Exception {
        var spec=spec();String key="sk-"+"x".repeat(32);var row=keyRow(spec,key);
        start(exchange->{if(exchange.getRequestURI().getPath().equals("/key/generate")){posts.incrementAndGet();payload.set(body(exchange));reply(exchange,Map.of("key",key));}
            else reply(exchange,Map.of("keys",List.of(row),"total_count",1,"current_page",1));});
        adapter.generate(spec,(metadata,material)->{assertEquals(key,new String(material));callback.set(material);assertFalse(metadata.toString().contains(key));});
        assertEquals(1,posts.get());assertNotNull(callback.get());assertEquals("\0".repeat(key.length()),new String(callback.get()));
        assertEquals(spec.binding().ancestorTags(),payload.get().get("tags"));assertEquals(List.of(spec.route()),payload.get().get("models"));
        assertEquals(spec.binding().organizationId(),payload.get().get("organization_id"));
    }
    @Test void missingAncestorOrChangedPrincipalPreventsPlaintextDeliveryWithoutRetry() throws Exception {
        var spec=spec();String key="sk-"+"y".repeat(32);var row=keyRow(spec,key);
        var metadata=new LinkedHashMap<>(spec.metadata());metadata.put("tags",List.of("dw-parent","dw-leaf"));row.put("metadata",metadata);
        start(exchange->{if(exchange.getRequestURI().getPath().equals("/key/generate")){posts.incrementAndGet();body(exchange);reply(exchange,Map.of("key",key));}
            else reply(exchange,Map.of("keys",List.of(row),"total_count",1,"current_page",1));});
        assertThrows(EnterpriseException.class,()->adapter.generate(spec,(a,b)->fail("Incomplete ancestry must not be delivered")));assertEquals(1,posts.get());
        metadata.put("tags",spec.binding().ancestorTags());row.put("org_id","other-org");
        assertThrows(EnterpriseException.class,()->adapter.lookup(spec));assertEquals(1,posts.get());
    }
    @Test void tagReadDoesNotInventSpendFromItsBudgetAndRemovalSendsExplicitNullOnly() throws Exception {
        var limit=new AtomicReference<BigDecimal>(new BigDecimal("100"));
        start(exchange->{if(exchange.getRequestURI().getPath().equals("/tag/update")){posts.incrementAndGet();var value=body(exchange);payload.set(value);limit.set(null);reply(exchange,Map.of("message","updated"));}
            else {body(exchange);var budget=new LinkedHashMap<String,Object>();budget.put("budget_id","dw-budget");budget.put("max_budget",limit.get());budget.put("budget_duration","1mo");budget.put("budget_reset_at",RESET.toString());
                reply(exchange,Map.of("dw-tag",Map.of("name","dw-tag","litellm_budget_table",budget)));}});
        var before=adapter.observeBudget(Subject.DEPARTMENT,"dw-tag");assertNull(before.spend());assertEquals(Presence.SOURCE_UNAVAILABLE,before.spendPresence());
        var after=adapter.adjustBudget("dw-tag",new BudgetChange(Subject.DEPARTMENT,BudgetAction.REMOVE,null));assertNull(after.limit());assertEquals(RESET,after.resetAt());
        assertEquals(Set.of("name","max_budget"),payload.get().keySet());assertTrue(payload.get().containsKey("max_budget"));assertNull(payload.get().get("max_budget"));assertEquals(1,posts.get());
    }
    @Test void limitChangeRetainsSixtySpentAndRejectsReadbackThatClearsIt() throws Exception {
        var limit=new AtomicReference<BigDecimal>();var spend=new AtomicReference<BigDecimal>(new BigDecimal("60"));var corrupt=new AtomicBoolean();
        start(exchange->{if(exchange.getRequestURI().getPath().equals("/organization/update")){posts.incrementAndGet();assertEquals("PATCH",exchange.getRequestMethod());payload.set(body(exchange));limit.set(new BigDecimal("100"));if(corrupt.get())spend.set(BigDecimal.ZERO);reply(exchange,Map.of());}
            else {var budget=new LinkedHashMap<String,Object>();budget.put("budget_id","dw-budget");budget.put("max_budget",limit.get());budget.put("budget_duration","1mo");budget.put("budget_reset_at",RESET.toString());
                if(exchange.getRequestURI().getPath().equals("/budget/info")){body(exchange);reply(exchange,List.of(budget));}
                else {var filtered=new LinkedHashMap<>(budget);filtered.remove("budget_reset_at");reply(exchange,Map.of("organization_id","dw-org","budget_id","dw-budget","spend",spend.get(),"litellm_budget_table",filtered));}}});
        var after=adapter.adjustBudget("dw-org",new BudgetChange(Subject.ORGANIZATION,BudgetAction.LIMIT,new BigDecimal("100")));
        assertEquals(0,new BigDecimal("60").compareTo(after.spend()));assertEquals(Set.of("organization_id","max_budget"),payload.get().keySet());
        corrupt.set(true);assertEquals("NATIVE_RESULT_UNKNOWN",assertThrows(EnterpriseException.class,()->adapter.adjustBudget("dw-org",new BudgetChange(Subject.ORGANIZATION,BudgetAction.LIMIT,new BigDecimal("100")))).code());
        assertEquals(2,posts.get());
    }
    @Test void claimedAdjustmentSendsOnlyOneEntityMutationWithoutHiddenReads() throws Exception {
        start(exchange->{assertEquals("/user/update",exchange.getRequestURI().getPath());assertEquals("POST",exchange.getRequestMethod());
            posts.incrementAndGet();payload.set(body(exchange));reply(exchange,Map.of("user_id","dw-user"));});
        adapter.sendBudgetAdjustment("dw-user",new BudgetChange(Subject.USER,BudgetAction.LIMIT,new BigDecimal("100.123456789123456789")),RESET);
        assertEquals(1,posts.get());assertEquals(Set.of("user_id","max_budget"),payload.get().keySet());
        assertEquals(0,new BigDecimal("100.123456789123456789").compareTo(new BigDecimal(payload.get().get("max_budget").toString())));
    }
    @Test void claimedAdjustmentDoesNotSendAcrossAnExpiredCycle() throws Exception {
        start(exchange->{posts.incrementAndGet();reply(exchange,Map.of());});
        assertThrows(EnterpriseException.class,()->adapter.sendBudgetAdjustment("dw-user",new BudgetChange(Subject.USER,BudgetAction.REMOVE,null),NOW));assertEquals(0,posts.get());
    }
    @Test void acceptedWriteWithLostResponseRemainsUnknownAndIsSentOnce() throws Exception {
        start(exchange->{posts.incrementAndGet();payload.set(body(exchange));exchange.close();});
        assertEquals("NATIVE_RESULT_UNKNOWN",assertThrows(EnterpriseException.class,()->adapter.createBudget("dw-budget",new BigDecimal("100"),Subject.ORGANIZATION)).code());
        assertEquals(1,posts.get());assertEquals("1mo",payload.get().get("budget_duration"));assertEquals(RESET.toString(),payload.get().get("budget_reset_at"));
    }
    @Test void nativeCallsCannotRunInsideAnOwnerTransaction() throws Exception {
        start(exchange->{posts.incrementAndGet();reply(exchange,Map.of());});TransactionSynchronizationManager.setActualTransactionActive(true);
        try{assertThrows(IllegalStateException.class,()->adapter.observeBudget(Subject.DEPARTMENT,"dw-tag"));assertEquals(0,posts.get());}
        finally{TransactionSynchronizationManager.setActualTransactionActive(false);}
    }
    @Test void userInitializationCannotCreateAnImplicitKey() throws Exception {
        start(exchange->{if(exchange.getRequestURI().getPath().equals("/user/new")){posts.incrementAndGet();payload.set(body(exchange));reply(exchange,Map.of("user_id","dw-user"));}
            else {var user=new LinkedHashMap<String,Object>();user.put("user_id","dw-user");user.put("max_budget",null);user.put("budget_duration","1mo");user.put("budget_reset_at",RESET.toString());user.put("spend",60);reply(exchange,Map.of("user_info",user));}});
        adapter.createUser("dw-user");assertEquals(false,payload.get().get("auto_create_key"));assertEquals(false,payload.get().get("send_invite_email"));
        assertTrue(payload.get().containsKey("max_budget"));assertNull(payload.get().get("max_budget"));assertEquals(1,posts.get());
    }
    @Test void diagnosticUserReadbackRequiresDedicatedOrganizationTeamAndNoUserWideBudget() throws Exception {
        var user=new LinkedHashMap<String,Object>();user.put("user_id","dw-diagnostic-user-fixed");
        user.put("organization_id","dw-org");user.put("team_id","dw-diagnostic-team-fixed");
        user.put("teams",List.of("dw-diagnostic-team-fixed"));user.put("user_role","internal_user");
        user.put("max_budget",null);
        start(exchange->{assertEquals("GET",exchange.getRequestMethod());assertEquals("/user/info",exchange.getRequestURI().getPath());
            reply(exchange,Map.of("user_info",user));});
        adapter.verifyDiagnosticUser("dw-diagnostic-user-fixed","dw-org","dw-diagnostic-team-fixed");
        user.put("organization_id","other-org");
        assertEquals("NATIVE_RESULT_UNKNOWN",assertThrows(EnterpriseException.class,
            ()->adapter.verifyDiagnosticUser("dw-diagnostic-user-fixed","dw-org","dw-diagnostic-team-fixed")).code());
        user.put("organization_id","dw-org");user.put("max_budget",new BigDecimal("10"));
        assertThrows(EnterpriseException.class,
            ()->adapter.verifyDiagnosticUser("dw-diagnostic-user-fixed","dw-org","dw-diagnostic-team-fixed"));
        user.put("max_budget",null);user.put("team_id","other-team");
        assertThrows(EnterpriseException.class,
            ()->adapter.verifyDiagnosticUser("dw-diagnostic-user-fixed","dw-org","dw-diagnostic-team-fixed"));
    }
    @Test void budgetInitializationRetainsNumericProtocolWithRealPublicPresentationModule() throws Exception {
        var limit=new BigDecimal("0.123456789123456789");
        start(exchange->{
            if(exchange.getRequestURI().getPath().equals("/budget/new")){
                posts.incrementAndGet();payload.set(body(exchange));reply(exchange,Map.of());
            }else {body(exchange);reply(exchange,List.of(Map.of("budget_id","dw-budget","max_budget",limit,"budget_duration","1mo","budget_reset_at",RESET.toString())));}
        });
        adapter.createBudget("dw-budget",limit,Subject.ORGANIZATION);
        assertEquals(1,posts.get());assertInstanceOf(Number.class,payload.get().get("max_budget"));
        assertEquals(0,limit.compareTo(new BigDecimal(payload.get().get("max_budget").toString())));
        assertEquals("0.123456789123456789",APPLICATION_JSON.read(APPLICATION_JSON.write(Map.of("amount",limit)),Map.class).get("amount"));
    }
    @Test void largeBindingEpochsRemainNumericOnNativeKeyWire() throws Exception {
        long version=9_007_199_254_740_993L;
        var specification=new KeySpecification(UUID.randomUUID().toString(),UUID.randomUUID().toString(),"dw-model-42-r3-p2",LiteLlmAdminAdapter.Protocol.RESPONSES,
            new KeyBinding("dw-org","dw-user","dw-team",List.of("dw-root","dw-parent","dw-leaf"),version,version+1));
        String key="sk-"+"n".repeat(32);var row=keyRow(specification,key);
        start(exchange->{if(exchange.getRequestURI().getPath().equals("/key/generate")){posts.incrementAndGet();payload.set(body(exchange));reply(exchange,Map.of("key",key));}
            else reply(exchange,Map.of("keys",List.of(row),"total_count",1,"current_page",1));});
        adapter.generate(specification,(metadata,material)->assertEquals(key,new String(material)));
        var metadata=(Map<?,?>)payload.get().get("metadata");
        assertEquals(version,((Number)metadata.get("dw_organization_version")).longValue());
        assertEquals(version+1,((Number)metadata.get("dw_policy_epoch")).longValue());
        assertEquals(1,posts.get());
    }
    @Test void malformedAcceptedKeyReplyRemainsUnknownAndNeverDeliversMaterial() throws Exception {
        var replies=List.of("{\"key\":\"a\",\"key\":\"b\"}".getBytes(StandardCharsets.UTF_8),
            "{} {}".getBytes(StandardCharsets.UTF_8),new byte[]{'"',(byte)0xc3,(byte)0x28,'"'});
        start(exchange->{int index=posts.getAndIncrement();body(exchange);byte[] bytes=replies.get(index);
            exchange.sendResponseHeaders(200,bytes.length);exchange.getResponseBody().write(bytes);exchange.close();});
        for(int i=0;i<replies.size();i++)assertEquals("NATIVE_RESULT_UNKNOWN",assertThrows(EnterpriseException.class,
            ()->adapter.generate(spec(),(metadata,material)->fail("Malformed native replies must not deliver a Key"))).code());
        assertEquals(replies.size(),posts.get());
    }
    @Test void numericStringsFromNativeBudgetAreRejected() throws Exception {
        start(exchange->{body(exchange);reply(exchange,List.of(Map.of("budget_id","dw-budget","max_budget","100","budget_duration","1mo","budget_reset_at",RESET.toString())));});
        assertEquals("NATIVE_RESULT_UNKNOWN",assertThrows(EnterpriseException.class,()->adapter.verifyBudget("dw-budget",new BigDecimal("100"),RESET)).code());
        assertEquals(0,posts.get());
    }
    @Test void diagnosticKeyUsesIndependentAliasNativeCapAndFixedSubject() throws Exception {
        var spec=diagnostic();String key="sk-"+"d".repeat(32);var row=diagnosticRow(spec,key);var material=new AtomicReference<char[]>();
        start(exchange->{if(exchange.getRequestURI().getPath().equals("/key/generate")){posts.incrementAndGet();payload.set(body(exchange));reply(exchange,Map.of("key",key));}
            else reply(exchange,Map.of("keys",List.of(row),"total_count",1,"current_page",1));});
        adapter.generateDiagnostic(spec,(observed,plaintext)->{assertEquals(spec.alias(),observed.alias());assertEquals(key,new String(plaintext));material.set(plaintext);});
        assertEquals(1,posts.get());assertEquals("\0".repeat(key.length()),new String(material.get()));
        assertEquals("dw-diagnostic-"+spec.checkId(),payload.get().get("key_alias"));assertEquals("109s",payload.get().get("duration"));
        assertEquals(List.of(spec.route()),payload.get().get("models"));assertEquals(spec.endpoints(),payload.get().get("allowed_routes"));
        assertEquals(spec.diagnosticSubject().organizationId(),payload.get().get("organization_id"));
        assertEquals(spec.diagnosticSubject().ancestorTags(),payload.get().get("tags"));
        assertEquals(0,spec.maxBudget().compareTo(new BigDecimal(payload.get().get("max_budget").toString())));
        assertFalse(payload.get().containsKey("budget_duration"));assertFalse(payload.get().containsKey("budget_id"));
        assertEquals(spec.maxBudget(),adapter.observeDiagnostic(spec).orElseThrow().maxBudget());
    }
    @Test void diagnosticReadbackRejectsBudgetPurposeAndPrincipalDriftWithoutDeliveringSecret() throws Exception {
        var spec=diagnostic();String key="sk-"+"e".repeat(32);var row=diagnosticRow(spec,key);
        row.put("max_budget",new BigDecimal("1.01"));
        start(exchange->{if(exchange.getRequestURI().getPath().equals("/key/generate")){posts.incrementAndGet();body(exchange);reply(exchange,Map.of("key",key));}
            else reply(exchange,Map.of("keys",List.of(row),"total_count",1,"current_page",1));});
        assertEquals("NATIVE_RESULT_UNKNOWN",assertThrows(EnterpriseException.class,()->adapter.generateDiagnostic(spec,(a,b)->fail())).code());
        row.put("max_budget",spec.maxBudget());var metadata=new LinkedHashMap<>(spec.metadata());metadata.put("dw_key_purpose","EXECUTION");row.put("metadata",metadata);
        assertThrows(EnterpriseException.class,()->adapter.observeDiagnostic(spec));
        row.put("metadata",spec.metadata());row.put("org_id","another-org");assertThrows(EnterpriseException.class,()->adapter.observeDiagnostic(spec));
        assertEquals(1,posts.get());
    }
    @Test void diagnosticExpiryAndLostResponseNeverRepeatIssuance() throws Exception {
        var expired=new NativeDiagnosticKeyContract.Specification(UUID.randomUUID().toString(),"dw-model-42-r3-p2",LiteLlmAdminAdapter.Protocol.RESPONSES,
            spec().binding(),"main-suite","1",3,NOW,new BigDecimal("1.00"));
        start(exchange->{posts.incrementAndGet();body(exchange);exchange.close();});
        assertThrows(EnterpriseException.class,()->adapter.generateDiagnostic(expired,(a,b)->fail()));assertEquals(0,posts.get());
        assertEquals("NATIVE_RESULT_UNKNOWN",assertThrows(EnterpriseException.class,()->adapter.generateDiagnostic(diagnostic(),(a,b)->fail())).code());
        assertEquals(1,posts.get());
    }
    @Test void historicalChatDiagnosticCannotIssueANewKeyThroughTheAdapter() throws Exception {
        var original=diagnostic();
        var historical=new NativeDiagnosticKeyContract.Specification(original.checkId(),original.route(),
            LiteLlmAdminAdapter.Protocol.CHAT,original.diagnosticSubject(),original.suiteId(),
            original.suiteVersion(),original.maxCalls(),original.expiresAt(),original.maxBudget());
        var requests=new AtomicInteger();
        start(exchange->{requests.incrementAndGet();reply(exchange,Map.of());});
        assertEquals("NATIVE_DIAGNOSTIC_PROTOCOL_UNSUPPORTED",assertThrows(EnterpriseException.class,
            ()->adapter.generateDiagnostic(historical,(key,material)->fail())).code());
        assertEquals(0,requests.get());
    }
    @Test void diagnosticDeleteUsesOnlyPreviouslyVerifiedFingerprint() throws Exception {
        var spec=diagnostic();String key="sk-"+"f".repeat(32);var row=diagnosticRow(spec,key);var present=new AtomicBoolean(true);
        start(exchange->{if(exchange.getRequestURI().getPath().equals("/key/delete")){posts.incrementAndGet();assertEquals(List.of(row.get("token")),body(exchange).get("keys"));present.set(false);reply(exchange,Map.of("deleted_keys",List.of(row.get("token"))));}
            else reply(exchange,Map.of("keys",present.get()?List.of(row):List.of(),"total_count",present.get()?1:0,"current_page",1));});
        assertThrows(EnterpriseException.class,()->adapter.deleteDiagnostic(spec,"a".repeat(64)));assertEquals(0,posts.get());
        assertTrue(adapter.deleteDiagnostic(spec,(String)row.get("token")));assertEquals(1,posts.get());
    }
    @Test void diagnosticSpendLogUsesExactNativeFiltersAndKeepsRawCurrencyUnverified() throws Exception {
        var spec=diagnostic();String fingerprint="a".repeat(64),deployment=UUID.randomUUID().toString();
        var row=spendRow(spec,fingerprint,deployment);var query=new AtomicReference<String>();
        start(exchange->{assertEquals("GET",exchange.getRequestMethod());assertEquals("/spend/logs/v2",exchange.getRequestURI().getPath());
            query.set(URLDecoder.decode(exchange.getRequestURI().getRawQuery(),StandardCharsets.UTF_8));
            reply(exchange,spendPage(List.of(row)));});
        var byRequest=adapter.observeDiagnosticSpendLog(spec,fingerprint,deployment,"request-1").orElseThrow();
        assertEquals("request-1",byRequest.requestId());assertEquals("call-1",byRequest.litellmCallId());
        assertEquals(0,new BigDecimal("0.0123456789").compareTo(byRequest.rawSpend()));
        assertEquals("UNVERIFIED",byRequest.currencyEvidence());
        assertEquals(fingerprint,byRequest.keyFingerprint());assertEquals(deployment,byRequest.deploymentId());
        assertEquals("success",byRequest.status());assertEquals(NOW,byRequest.observedAt());
        assertTrue(query.get().contains("api_key="+fingerprint));assertTrue(query.get().contains("request_id=request-1"));
        assertTrue(query.get().contains("model_id="+deployment));assertTrue(query.get().contains("model_group="+spec.route()));
        assertTrue(query.get().contains("start_date=2026-10-14 23:57:00"));
        assertTrue(query.get().contains("end_date=2026-10-15 00:02:01"));
        row.put("startTime","2026-10-15T00:00:00");row.put("endTime","2026-10-15T00:00:01");
        assertEquals("NATIVE_RESULT_UNKNOWN",assertThrows(EnterpriseException.class,
            ()->adapter.observeDiagnosticSpendLog(spec,fingerprint,deployment,"call-1")).code());
        assertTrue(query.get().contains("request_id=call-1"));assertEquals(0,posts.get());
    }
    @Test void policyOwnedCallIdFindsTheNativeRequestWithoutAcceptingAnotherClientCallId() throws Exception {
        var spec=diagnostic();String fingerprint="a".repeat(64),deployment=UUID.randomUUID().toString();
        String policyCallId=UUID.randomUUID().toString();
        var row=spendRow(spec,fingerprint,deployment);row.put("litellm_call_id",policyCallId);
        var query=new AtomicReference<String>();
        start(exchange->{query.set(URLDecoder.decode(exchange.getRequestURI().getRawQuery(),StandardCharsets.UTF_8));
            reply(exchange,spendPage(List.of(row)));});
        var observed=adapter.observeDiagnosticSpendByPolicyCallId(spec,fingerprint,deployment,policyCallId).orElseThrow();
        assertEquals("request-1",observed.requestId());assertEquals(policyCallId,observed.litellmCallId());
        assertEquals("UNVERIFIED",observed.currencyEvidence());
        assertTrue(query.get().contains("request_id="+policyCallId));
        row.put("request_id",policyCallId);row.put("litellm_call_id",UUID.randomUUID().toString());
        assertEquals("NATIVE_RESULT_UNKNOWN",assertThrows(EnterpriseException.class,
            ()->adapter.observeDiagnosticSpendByPolicyCallId(spec,fingerprint,deployment,policyCallId)).code());
        assertThrows(EnterpriseException.class,
            ()->adapter.observeDiagnosticSpendByPolicyCallId(spec,fingerprint,deployment,"caller-controlled"));
        assertEquals(0,posts.get());
    }
    @Test void diagnosticSpendLogRejectsAmbiguousOrDriftedRowsAndDoesNotInterpretAbsenceAsSpend() throws Exception {
        var spec=diagnostic();String fingerprint="b".repeat(64),deployment=UUID.randomUUID().toString();
        var row=spendRow(spec,fingerprint,deployment);var page=new AtomicReference<Map<String,Object>>(spendPage(List.of()));
        var reads=new AtomicInteger();start(exchange->{reads.incrementAndGet();reply(exchange,page.get());});
        assertTrue(adapter.observeDiagnosticSpendLog(spec,fingerprint,deployment,"request-1").isEmpty());
        page.set(spendPage(List.of(row,row)));
        assertEquals("NATIVE_RESULT_UNKNOWN",assertThrows(EnterpriseException.class,
            ()->adapter.observeDiagnosticSpendLog(spec,fingerprint,deployment,"request-1")).code());
        page.set(spendPage(List.of(row)));row.put("api_key","c".repeat(64));
        assertThrows(EnterpriseException.class,()->adapter.observeDiagnosticSpendLog(spec,fingerprint,deployment,"request-1"));
        row.put("api_key",fingerprint);row.put("model_id",UUID.randomUUID().toString());
        assertThrows(EnterpriseException.class,()->adapter.observeDiagnosticSpendLog(spec,fingerprint,deployment,"request-1"));
        row.put("model_id",deployment);row.put("model_group","other-route");
        assertThrows(EnterpriseException.class,()->adapter.observeDiagnosticSpendLog(spec,fingerprint,deployment,"request-1"));
        row.put("model_group",spec.route());row.put("spend","0.01");
        assertThrows(EnterpriseException.class,()->adapter.observeDiagnosticSpendLog(spec,fingerprint,deployment,"request-1"));
        row.put("spend",new BigDecimal("0.01"));row.put("request_id","unrelated");row.put("litellm_call_id","request-1");
        assertThrows(EnterpriseException.class,()->adapter.observeDiagnosticSpendLog(spec,fingerprint,deployment,"request-1"));
        row.put("litellm_call_id","unrelated-call");
        assertThrows(EnterpriseException.class,()->adapter.observeDiagnosticSpendLog(spec,fingerprint,deployment,"request-1"));
        assertEquals(8,reads.get());assertEquals(0,posts.get());
    }
    private static Map<String,Object> spendPage(List<?> rows){return Map.of("data",rows,"total",rows.size(),
        "page",1,"page_size",2,"total_pages",rows.isEmpty()?0:1,"total_is_capped",false);}
    private static Map<String,Object> spendRow(NativeDiagnosticKeyContract.Specification spec,String fingerprint,String deployment){
        var row=new LinkedHashMap<String,Object>();row.put("request_id","request-1");row.put("litellm_call_id","call-1");
        row.put("api_key",fingerprint);row.put("model_id",deployment);row.put("model_group",spec.route());
        row.put("user",spec.diagnosticSubject().userId());row.put("team_id",spec.diagnosticSubject().teamId());
        row.put("organization_id",spec.diagnosticSubject().organizationId());row.put("spend",new BigDecimal("0.0123456789"));
        row.put("startTime",NOW.toString());row.put("endTime",NOW.plusSeconds(1).toString());row.put("status","success");return row;
    }
    private static NativeDiagnosticKeyContract.Specification diagnostic(){return new NativeDiagnosticKeyContract.Specification(
        UUID.randomUUID().toString(),"dw-model-42-r3-p2",LiteLlmAdminAdapter.Protocol.RESPONSES,
        new KeyBinding("dw-org","dw-diagnostic-user","dw-diagnostic-team",List.of("dw-root","dw-parent","dw-leaf"),7,8),
        "main-suite","1",3,NOW.plusSeconds(120),new BigDecimal("1.00"));}
    private static Map<String,Object> diagnosticRow(NativeDiagnosticKeyContract.Specification spec,String key){
        var row=new LinkedHashMap<String,Object>();row.put("token",org.dromara.web.enterprise.integration.AiContentHash.sha256(key.getBytes(StandardCharsets.UTF_8)));
        row.put("key_alias",spec.alias());row.put("models",List.of(spec.route()));row.put("allowed_routes",spec.endpoints());
        row.put("metadata",spec.metadata());row.put("org_id",spec.diagnosticSubject().organizationId());
        row.put("user_id",spec.diagnosticSubject().userId());row.put("team_id",spec.diagnosticSubject().teamId());
        row.put("max_budget",spec.maxBudget());row.put("spend",BigDecimal.ZERO);row.put("expires",spec.expiresAt().toString());return row;
    }
    private static KeySpecification spec(){return new KeySpecification(UUID.randomUUID().toString(),UUID.randomUUID().toString(),"dw-model-42-r3-p2",LiteLlmAdminAdapter.Protocol.RESPONSES,
        new KeyBinding("dw-org","dw-user","dw-team",List.of("dw-root","dw-parent","dw-leaf"),7,8));}
    private static Map<String,Object> keyRow(KeySpecification spec,String key){var row=new LinkedHashMap<String,Object>();row.put("token",org.dromara.web.enterprise.integration.AiContentHash.sha256(key.getBytes(StandardCharsets.UTF_8)));
        row.put("key_alias",spec.alias());row.put("models",List.of(spec.route()));row.put("allowed_routes",spec.endpoints());row.put("metadata",spec.metadata());row.put("org_id",spec.binding().organizationId());
        row.put("user_id",spec.binding().userId());row.put("team_id",spec.binding().teamId());row.put("expires",NOW.plusSeconds(300).toString());return row;}
    @Test void tagManagementPreflightRequiresRouterInfoAndPerformsNoWrites() throws Exception {
        var malformed=new AtomicBoolean();var calls=new AtomicInteger();
        start(exchange->{calls.incrementAndGet();assertEquals("GET",exchange.getRequestMethod());assertEquals("/model/info",exchange.getRequestURI().getPath());
            reply(exchange,Map.of("data",malformed.get()?"invalid":List.of()));});
        adapter.requireDepartmentManagementReady();malformed.set(true);
        assertEquals("NATIVE_MANAGEMENT_NOT_READY",assertThrows(EnterpriseException.class,adapter::requireDepartmentManagementReady).code());assertEquals(2,calls.get());
    }
    @Test void wrongCertificatePinRejectsBeforeAnyNativeCreate() throws Exception {
        start(exchange->{posts.incrementAndGet();reply(exchange,Map.of());});
        try(var wrong=new LiteLlmAdminAdapter(URI.create("https://localhost:"+server.getAddress().getPort()),tls.client(null).sslContext(),"0".repeat(64),("sk-"+"m".repeat(32)).toCharArray(),APPLICATION_JSON)){
            var api=new NativeV1AdminAdapter(wrong,APPLICATION_JSON,Clock.fixed(NOW,ZoneOffset.UTC));
            assertThrows(EnterpriseException.class,()->api.generate(spec(),(a,b)->fail()));assertEquals(0,posts.get());
        }
    }
    @Test void nativeCreateRedirectAndLostResponseNeverRepeatPost() throws Exception {
        var redirect=new AtomicBoolean(true);
        start(exchange->{posts.incrementAndGet();body(exchange);
            if(redirect.get()){exchange.getResponseHeaders().set("Location","https://localhost:"+server.getAddress().getPort()+"/key/generate");exchange.sendResponseHeaders(307,-1);}
            exchange.close();});
        assertThrows(EnterpriseException.class,()->adapter.generate(spec(),(a,b)->fail()));assertEquals(1,posts.get());
        redirect.set(false);assertThrows(EnterpriseException.class,()->adapter.generate(spec(),(a,b)->fail()));assertEquals(2,posts.get());
    }
    @Test void slowNativeCreateCannotExtendAbsoluteDeadlineOrRetry() throws Exception {
        var firstByte=new java.util.concurrent.CountDownLatch(1);
        start(exchange->{posts.incrementAndGet();body(exchange);exchange.getResponseHeaders().set("Content-Type","application/json");exchange.sendResponseHeaders(200,20);
            try{for(int i=0;i<8;i++){exchange.getResponseBody().write(' ');exchange.getResponseBody().flush();firstByte.countDown();Thread.sleep(2500);}}
            catch(InterruptedException interrupted){Thread.currentThread().interrupt();}catch(java.io.IOException closed){/* Client enforces its absolute deadline. */}
            finally{exchange.close();}});
        long before=System.nanoTime();assertThrows(EnterpriseException.class,()->adapter.generate(spec(),(a,b)->fail()));
        double elapsed=(System.nanoTime()-before)/1_000_000_000.0;assertEquals(0,firstByte.getCount());assertTrue(elapsed>=8&&elapsed<15,"Absolute deadline: "+elapsed);assertEquals(1,posts.get());
    }
    private void start(HttpHandler handler) throws Exception {
        KeyStore keys=KeyStore.getInstance("PKCS12");try(var input=Files.newInputStream(tls.server)){keys.load(input,tls.password.toCharArray());}
        var managers=KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm());managers.init(keys,tls.password.toCharArray());var ssl=SSLContext.getInstance("TLS");ssl.init(managers.getKeyManagers(),null,null);
        server=HttpsServer.create(new InetSocketAddress("localhost",0),0);server.setHttpsConfigurator(new HttpsConfigurator(ssl));server.createContext("/",handler);server.start();
        try(var input=Files.newInputStream(tls.root.resolve("server.crt"))){var cert=(java.security.cert.X509Certificate)java.security.cert.CertificateFactory.getInstance("X.509").generateCertificate(input);
            transport=new LiteLlmAdminAdapter(URI.create("https://localhost:"+server.getAddress().getPort()),tls.client(null).sslContext(),GatewayServiceIdentity.fingerprint(cert),("sk-"+"m".repeat(32)).toCharArray(),APPLICATION_JSON);}
        adapter=new NativeV1AdminAdapter(transport,APPLICATION_JSON,Clock.fixed(NOW,ZoneOffset.UTC));
    }
    @SuppressWarnings("unchecked") private static Map<String,Object> body(HttpExchange exchange) throws java.io.IOException{return JSON.read(new String(exchange.getRequestBody().readAllBytes(),StandardCharsets.UTF_8),Map.class);}
    private static void reply(HttpExchange exchange,Object value) throws java.io.IOException{byte[] bytes=JSON.write(value).getBytes(StandardCharsets.UTF_8);exchange.getResponseHeaders().set("Content-Type","application/json");exchange.sendResponseHeaders(200,bytes.length);exchange.getResponseBody().write(bytes);exchange.close();}
}
