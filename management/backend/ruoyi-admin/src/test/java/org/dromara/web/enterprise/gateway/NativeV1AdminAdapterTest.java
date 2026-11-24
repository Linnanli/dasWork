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
import java.util.concurrent.ConcurrentLinkedQueue;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.*;
import static org.dromara.web.enterprise.gateway.NativeV1Contracts.*;
import static org.junit.jupiter.api.Assertions.*;

/** TLS/JSON boundary tests using explicit fixed-source response fixtures, not native enterprise acceptance. */
class NativeV1AdminAdapterTest {
    private static final AiJson JSON=new AiJson(JsonMapper.builder().enable(tools.jackson.databind.DeserializationFeature.USE_BIG_DECIMAL_FOR_FLOATS).build());
    private static final AiJson APPLICATION_JSON=new AiJson(JsonMapper.builder().addModule(new org.dromara.common.json.config.JacksonConfig().registerJavaTimeModule()).build());
    private static final Instant NOW=Instant.parse("2026-10-15T00:00:00Z"),RESET=nextReset(NOW);
    private static DeploymentTestTls tls;private HttpsServer server;private LiteLlmAdminAdapter transport;private NativeV1AdminAdapter adapter;
    private HistoricalNativeTeamPermissionAdapter historicalTeams;
    private final AtomicInteger posts=new AtomicInteger();private final AtomicReference<Map<String,Object>> payload=new AtomicReference<>();
    private final AtomicReference<char[]> callback=new AtomicReference<>();
    @BeforeAll static void certificates(){tls=new DeploymentTestTls();}
    @AfterAll static void closeCertificates() throws Exception {tls.close();}
    @AfterEach void close(){if(transport!=null)transport.close();if(server!=null)server.stop(0);}
    @Test void departmentTagsMustAllExistAndBelongToTheKeyOrganization() throws Exception {
        var names = new ConcurrentLinkedQueue<String>();
        var leafState = new AtomicReference<>("dw-org");
        start(exchange -> {
            assertEquals("GET",exchange.getRequestMethod());
            assertEquals("/internal/daswork/department-tag",exchange.getRequestURI().getPath());
            String name = exchange.getRequestURI().getQuery().substring("name=".length());
            names.add(name);
            String owner = name.equals("dw-root") ? "dw-org" : leafState.get();
            if (owner.equals("missing")) {
                exchange.getResponseHeaders().set("Content-Type","application/json");
                exchange.sendResponseHeaders(404,-1);
                exchange.close();
                return;
            }
            var tag = new LinkedHashMap<String,Object>();
            tag.put("name",name);
            tag.put("organization_id",owner.equals("unbound") ? null : owner);
            reply(exchange,tag);
        });
        var binding = new KeyBinding("dw-org","dw-user","dw-team",List.of("dw-root","dw-leaf"),1,1);

        adapter.requireSessionDepartmentTags(binding);
        assertEquals(binding.ancestorTags(),List.copyOf(names));
        for (String state : List.of("missing","unbound","dw-other-org")) {
            leafState.set(state);
            var rejected = assertThrows(EnterpriseException.class,() -> adapter.requireSessionDepartmentTags(binding));
            assertEquals("NATIVE_DEPARTMENT_TAG_BINDING_INVALID",rejected.code(),state);
        }
    }

    @Test void trackedTeamWriteRequiresReviewedReadyProcessAndBindsOriginalReceipt() throws Exception {
        String process=UUID.randomUUID().toString(),intent=UUID.randomUUID().toString(),token=UUID.randomUUID().toString();
        start(exchange->{var request=body(exchange);payload.set(request);
            if(exchange.getRequestURI().getPath().endsWith(":ready"))reply(exchange,Map.of("schemaVersion",1,"profile","DASWORK_NATIVE_TEAM_WRITE_V1",
                "requestId",request.get("requestId"),"processId",process,"state","READY","observedAt",NOW.toString()));
            else{if(exchange.getRequestURI().getPath().endsWith(":write"))posts.incrementAndGet();reply(exchange,teamReceipt(request,"SUCCEEDED",200));}});
        assertEquals(process,historicalTeams.teamPermissionWriterProcess());
        var scope=new NativeModelAccessContract.TeamScope("dw-team","dw-org",List.of("dw-model-42-r3-p2"));
        historicalTeams.sendTrackedTeamModelAccess(process,intent,token,scope);assertEquals(1,posts.get());
        assertEquals(Map.of("teamId","dw-team","organizationId","dw-org","routes",scope.routes()),payload.get().get("scope"));
        assertTrue(historicalTeams.observeTrackedTeamModelAccess(process,intent,token,scope).succeeded());assertEquals(1,posts.get());
    }
    @Test void trackedTeamLostReplyOnlyQueriesOriginalAndDoesNotCallLegacyPost() throws Exception {
        String process=UUID.randomUUID().toString(),intent=UUID.randomUUID().toString(),token=UUID.randomUUID().toString();
        start(exchange->{var request=body(exchange);assertNotEquals("/team/update",exchange.getRequestURI().getPath());
            if(exchange.getRequestURI().getPath().endsWith(":write")){posts.incrementAndGet();exchange.close();}
            else reply(exchange,teamReceipt(request,"SUCCEEDED",200));});
        var scope=new NativeModelAccessContract.TeamScope("dw-team","dw-org",List.of("dw-model-42-r3-p2"));
        assertThrows(EnterpriseException.class,()->historicalTeams.sendTrackedTeamModelAccess(process,intent,token,scope));
        assertTrue(historicalTeams.observeTrackedTeamModelAccess(process,intent,token,scope).succeeded());assertEquals(1,posts.get());
    }
    @Test void trackedTeamUnknownAbsenceAndRunningAreNeverWriteAcknowledgements() throws Exception {
        var state=new AtomicReference<>("NOT_FOUND");
        start(exchange->reply(exchange,teamReceipt(body(exchange),state.get(),null)));
        var scope=new NativeModelAccessContract.TeamScope("dw-team","dw-org",List.of("dw-model-42-r3-p2"));
        for(String value:List.of("NOT_FOUND","RUNNING","UNKNOWN")){
            state.set(value);assertFalse(historicalTeams.observeTrackedTeamModelAccess(UUID.randomUUID().toString(),UUID.randomUUID().toString(),UUID.randomUUID().toString(),scope).succeeded());
            assertThrows(EnterpriseException.class,()->historicalTeams.sendTrackedTeamModelAccess(UUID.randomUUID().toString(),UUID.randomUUID().toString(),UUID.randomUUID().toString(),scope));
        }
    }
    @Test void trackedTeamReceiptRejectsDifferentProcessIntentTokenScopeAndStaleOrFalseSuccess() throws Exception {
        var mutation=new AtomicReference<Map<String,Object>>(Map.of());
        start(exchange->{var response=teamReceipt(body(exchange),"SUCCEEDED",200);response.putAll(mutation.get());reply(exchange,response);});
        var scope=new NativeModelAccessContract.TeamScope("dw-team","dw-org",List.of("dw-model-42-r3-p2"));
        for(var change:List.<Map<String,Object>>of(Map.of("processId",UUID.randomUUID().toString()),Map.of("intentId",UUID.randomUUID().toString()),
            Map.of("sendToken",UUID.randomUUID().toString()),Map.of("scopeDigest","0".repeat(64)),Map.of("nativeStatus",500),
            Map.of("schemaVersion",true),Map.of("extra",true),Map.of("observedAt",NOW.minusSeconds(31).toString()),Map.of("observedAt",NOW.plusSeconds(6).toString()))){
            mutation.set(change);assertThrows(EnterpriseException.class,()->historicalTeams.observeTrackedTeamModelAccess(UUID.randomUUID().toString(),UUID.randomUUID().toString(),UUID.randomUUID().toString(),scope));
        }
    }
    private static Map<String,Object> teamReceipt(Map<String,Object> request,String state,Integer status){
        var row=new LinkedHashMap<String,Object>();row.put("schemaVersion",1);row.put("profile","DASWORK_NATIVE_TEAM_WRITE_V1");
        row.put("requestId",request.get("requestId"));row.put("processId",request.get("expectedProcessId"));row.put("intentId",request.get("intentId"));
        row.put("sendToken",request.get("sendToken"));row.put("scopeDigest","8d1a6929bfa82632fddc2917d8b75e61f84deb332cb5a4af202488e553af64c0");
        row.put("state",state);row.put("nativeStatus",status);row.put("observedAt",NOW.toString());return row;
    }
    @Test void processTeamReadPinsChallengeOwnerAndActualReadTimeWithoutLegacyFallback() throws Exception {
        String process=UUID.randomUUID().toString();
        start(exchange->{assertEquals("/daswork/native-team-permission:read",exchange.getRequestURI().getPath());
            assertEquals("POST",exchange.getRequestMethod());var request=body(exchange);payload.set(request);
            var response=processTeamReceipt(request);response.put("observedAt",NOW.minusSeconds(2).toString());reply(exchange,response);});
        var result=historicalTeams.observeProcessTeamModelAccess(process,"dw-team","dw-org");
        assertEquals(process,result.processId());assertEquals(NOW.minusSeconds(2),result.observation().observedAt());
        assertEquals(List.of("dw-model-42-r3-p2"),result.observation().routes());
        assertEquals(process,payload.get().get("expectedProcessId"));assertFalse(payload.get().containsKey("sendToken"));
    }
    @Test void processTeamReadRejectsDifferentProcessChallengeOwnerExtrasAndStaleData() throws Exception {
        var mutation=new AtomicReference<Map<String,Object>>(Map.of());
        start(exchange->{var response=processTeamReceipt(body(exchange));response.putAll(mutation.get());reply(exchange,response);});
        for(var change:List.<Map<String,Object>>of(Map.of("processId",UUID.randomUUID().toString()),Map.of("requestId",UUID.randomUUID().toString()),
            Map.of("profile","DASWORK_NATIVE_TEAM_WRITE_V1"),Map.of("schemaVersion",true),Map.of("extra",true),
            Map.of("observedAt",NOW.minusSeconds(31).toString()),Map.of("observedAt",NOW.plusSeconds(6).toString()),
            Map.of("teamInfo",Map.of("team_id","foreign","organization_id","dw-org","models",List.of())),
            Map.of("teamModelAliases",Map.of("other","dw-model-42-r3-p2")))){
            mutation.set(change);assertThrows(EnterpriseException.class,()->historicalTeams.observeProcessTeamModelAccess(UUID.randomUUID().toString(),"dw-team","dw-org"));
        }
    }
    private static Map<String,Object> processTeamReceipt(Map<String,Object> request){
        var row=new LinkedHashMap<String,Object>();row.put("schemaVersion",1);row.put("profile","DASWORK_NATIVE_TEAM_READ_V1");
        row.put("requestId",request.get("requestId"));row.put("processId",request.get("expectedProcessId"));
        var team=teamAccessRow();team.put("models",List.of("dw-model-42-r3-p2"));row.put("teamInfo",team);
        row.put("teamModelAliases",Map.of());row.put("observedAt",NOW.toString());return row;
    }
    @Test void authenticationTeamSnapshotUsesSeparatePinnedContractAndNeverSendsExpectedRoutes() throws Exception {
        String process=UUID.randomUUID().toString();
        start(exchange->{assertEquals("/daswork/native-team-permission:auth-object",exchange.getRequestURI().getPath());
            var request=body(exchange);payload.set(request);reply(exchange,authenticationTeamReceipt(request));});
        var observed=historicalTeams.observeProcessTeamAuthentication(process,"dw-team","dw-org",Duration.ofSeconds(3));
        assertEquals(process,observed.processId());assertEquals(List.of("dw-model-42-r3-p2"),observed.observation().routes());
        assertEquals(Set.of("schemaVersion","requestId","expectedProcessId","teamId","organizationId"),payload.get().keySet());
        assertEquals(NOW,observed.observation().observedAt());
    }
    @Test void authenticationTeamRejectsUnreviewedSourcesWrongOwnerAndStaleOrManagementReceipts() throws Exception {
        var mutation=new AtomicReference<Map<String,Object>>(Map.of());
        start(exchange->{var response=authenticationTeamReceipt(body(exchange));response.putAll(mutation.get());reply(exchange,response);});
        for(var change:List.<Map<String,Object>>of(Map.of("nativeSources",Map.of()),Map.of("nativeSources",Map.of("litellm.proxy.auth.auth_checks","0".repeat(64))),
            Map.of("processId",UUID.randomUUID().toString()),Map.of("requestId",UUID.randomUUID().toString()),Map.of("extra",true),Map.of("schemaVersion",true),
            Map.of("profile","DASWORK_NATIVE_TEAM_READ_V1"),Map.of("observedAt",NOW.minusSeconds(31).toString()),Map.of("observedAt",NOW.plusSeconds(6).toString()),
            Map.of("teamInfo",Map.of("team_id","dw-team","organization_id","other","models",List.of())),
            Map.of("teamInfo",Map.of("team_id","dw-team","organization_id","dw-org","models",List.of("*"))),
            Map.of("teamInfo",Map.of("team_id","dw-team","organization_id","dw-org","models",List.of(),"access_group_ids",List.of("extra"))),
            Map.of("teamModelAliases",Map.of("other","dw-model-42-r3-p2")))){
            mutation.set(change);assertThrows(EnterpriseException.class,()->historicalTeams.observeProcessTeamAuthentication(UUID.randomUUID().toString(),"dw-team","dw-org",Duration.ofSeconds(3)));
        }
    }
    @Test void authenticationTeamDeadlineIsBoundedWithoutRetryOrReadFallback() throws Exception {
        var requests=new AtomicInteger();
        start(exchange->{requests.incrementAndGet();try{Thread.sleep(500);}catch(InterruptedException interrupted){Thread.currentThread().interrupt();}exchange.close();});
        long started=System.nanoTime();
        assertThrows(EnterpriseException.class,()->historicalTeams.observeProcessTeamAuthentication(UUID.randomUUID().toString(),"dw-team","dw-org",Duration.ofMillis(200)));
        assertTrue(Duration.ofNanos(System.nanoTime()-started).toMillis()<1500);
        assertTrue(requests.get()<=1);
        for(var timeout:List.of(Duration.ZERO,Duration.ofSeconds(-1),Duration.ofSeconds(11)))
            assertThrows(EnterpriseException.class,()->historicalTeams.observeProcessTeamAuthentication(UUID.randomUUID().toString(),"dw-team","dw-org",timeout));
    }
    private static Map<String,Object> authenticationTeamReceipt(Map<String,Object> request){
        var row=processTeamReceipt(request);row.put("profile","DASWORK_NATIVE_TEAM_AUTH_OBJECT_V1");row.put("nativeSources",Map.of(
            "litellm.proxy.auth.user_api_key_auth","8732740945bb66c5714a7e577f7d8f07a549045a2d45aeb2897bd44323763fd1",
            "litellm.proxy.auth.auth_checks","3f9642afda18c5f141a8c1fa2fdf87ccca34daaf4ffebaa7d209731a820ef2ff",
            "litellm.proxy.common_utils.user_api_key_cache","b40dc6b5fa8f4b9bf943f1d71e741ea39dd0746914ef84e6ace91ef24cc2e43b",
            "litellm.caching.dual_cache","e309b4ecb25eced502a205bbb8c499f2015a1e82191e115d7319bf2fdc990188"));return row;
    }
    @Test void teamProjectionUpdatesOnlyModelsAndBlockedAndEmptyProjectionOmitsModels() throws Exception {
        var row=teamAccessRow();
        start(exchange->{if(exchange.getRequestMethod().equals("POST")){posts.incrementAndGet();payload.set(body(exchange));row.putAll(payload.get());reply(exchange,Map.of());}
            else reply(exchange,Map.of("team_info",row,"team_model_aliases",Map.of()));});
        var scope=new NativeModelAccessContract.TeamScope("dw-team","dw-org",List.of("dw-model-42-r3-p2"));
        var allowed=historicalTeams.updateTeamModelAccess(scope);assertFalse(allowed.blocked());assertEquals(scope.routes(),allowed.routes());
        assertEquals(scope.updateBody(),payload.get());assertEquals(NOW,allowed.observedAt());
        var denied=new NativeModelAccessContract.TeamScope("dw-team","dw-org",List.of());
        assertTrue(historicalTeams.updateTeamModelAccess(denied).blocked());assertEquals(denied.updateBody(),payload.get());
        assertEquals(scope.routes(),row.get("models"));assertEquals(2,posts.get());
    }
    @Test void originalTeamPostAcknowledgementIsSeparateFromFailedReadback() throws Exception {
        AtomicInteger reads=new AtomicInteger();
        start(exchange->{if(exchange.getRequestMethod().equals("POST")){posts.incrementAndGet();payload.set(body(exchange));reply(exchange,Map.of());}
            else{reads.incrementAndGet();exchange.close();}});
        var scope=new NativeModelAccessContract.TeamScope("dw-team","dw-org",List.of("dw-model-42-r3-p2"));
        historicalTeams.sendTeamModelAccess(scope);assertEquals(1,posts.get());assertEquals(0,reads.get());assertEquals(scope.updateBody(),payload.get());
        assertThrows(EnterpriseException.class,()->historicalTeams.observeTeamModelAccess(scope.teamId(),scope.organizationId()));assertEquals(1,posts.get());assertEquals(1,reads.get());
    }
    @Test void departmentTeamPostLostResponseDoesNotRetryOrStartReadback() throws Exception {
        AtomicInteger reads=new AtomicInteger();
        start(exchange->{if(exchange.getRequestMethod().equals("POST")){posts.incrementAndGet();payload.set(body(exchange));exchange.close();}
            else{reads.incrementAndGet();reply(exchange,Map.of());}});
        assertEquals("NATIVE_RESULT_UNKNOWN",assertThrows(EnterpriseException.class,
            ()->adapter.synchronizeDepartmentTeam(new NativeModelAccessContract.TeamScope("dw-team","dw-org",List.of()))).code());
        assertEquals(Map.of("team_id","dw-team","blocked",true),payload.get());
        assertEquals(1,posts.get());assertEquals(0,reads.get());
    }
    @Test void departmentTeamPostTimesOutWithoutRetryOrReadback() throws Exception {
        var release=new CountDownLatch(1);
        var requests=new AtomicInteger();
        var requestPath=new AtomicReference<String>();
        start(exchange->{
            requests.incrementAndGet();
            requestPath.set(exchange.getRequestMethod()+" "+exchange.getRequestURI().getPath());
            body(exchange);
            try { release.await(20,TimeUnit.SECONDS); }
            catch(InterruptedException interrupted) { Thread.currentThread().interrupt(); }
            finally { exchange.close(); }
        });
        try {
            var scope=new NativeModelAccessContract.TeamScope("dw-team","dw-org",List.of("dw-model-42-r3-p2"));
            long started=System.nanoTime();
            assertEquals("NATIVE_RESULT_UNKNOWN",assertThrows(EnterpriseException.class,()->adapter.synchronizeDepartmentTeam(scope)).code());
            long elapsed=Duration.ofNanos(System.nanoTime()-started).toSeconds();
            assertTrue(elapsed>=8 && elapsed<16,"Native Team deadline: "+elapsed+" seconds");
            assertEquals("POST /team/update",requestPath.get());
            assertEquals(1,requests.get());
        } finally { release.countDown(); }
    }
    @Test void unexpectedNativeTeamScopePreventsAnyWrite() throws Exception {
        var source=new AtomicReference<Map<String,Object>>(teamAccessRow());
        start(exchange->{if(exchange.getRequestMethod().equals("POST")){posts.incrementAndGet();body(exchange);reply(exchange,Map.of());}
            else reply(exchange,Map.of("team_info",source.get()));});
        for(var change:List.<Map<String,Object>>of(Map.of("organization_id","dw-foreign"),Map.of("team_id","dw-foreign"),
            Map.of("models",List.of("*")),Map.of("models",List.of("dw-model-42-r3-p2","dw-model-42-r3-p2")),
            Map.of("access_group_ids",List.of("broader-group")),Map.of("access_group_ids",Map.of()),Map.of("model_id","aliases-row"),
            Map.of("model_aliases",Map.of("alias","dw-model-42-r3-p2")),Map.of("max_budget",1),Map.of("blocked","false"))){
            var row=teamAccessRow();row.putAll(change);source.set(row);
            assertEquals("NATIVE_RESULT_UNKNOWN",assertThrows(EnterpriseException.class,
                ()->historicalTeams.updateTeamModelAccess(new NativeModelAccessContract.TeamScope("dw-team","dw-org",List.of()))).code());
        }
        assertEquals(0,posts.get());
    }
    @Test void teamReadbackMismatchAndLostWriteReplyRemainUnknownWithoutRetry() throws Exception {
        var loseReply=new AtomicBoolean();
        start(exchange->{if(exchange.getRequestMethod().equals("POST")){posts.incrementAndGet();body(exchange);
                if(loseReply.get())exchange.close();else reply(exchange,Map.of());}
            else reply(exchange,Map.of("team_info",teamAccessRow()));});
        var scope=new NativeModelAccessContract.TeamScope("dw-team","dw-org",List.of("dw-model-42-r3-p2"));
        assertEquals("NATIVE_RESULT_UNKNOWN",assertThrows(EnterpriseException.class,()->historicalTeams.updateTeamModelAccess(scope)).code());
        assertEquals(1,posts.get());loseReply.set(true);
        assertEquals("NATIVE_RESULT_UNKNOWN",assertThrows(EnterpriseException.class,()->historicalTeams.updateTeamModelAccess(scope)).code());assertEquals(2,posts.get());
    }
    @Test void exactKeyCanBeBlockedObservedAndCleanedButNeverDeliveredAgain() throws Exception {
        var spec=spec();var row=keyRow(spec,"sk-"+"q".repeat(32));String fingerprint=row.get("token").toString();
        var deleted=new AtomicBoolean();
        start(exchange->{switch(exchange.getRequestURI().getPath()){
            case "/key/block"->{posts.incrementAndGet();payload.set(body(exchange));row.put("blocked",true);reply(exchange,row);}
            case "/key/delete"->{posts.incrementAndGet();body(exchange);deleted.set(true);reply(exchange,Map.of("deleted_keys",List.of(fingerprint)));}
            default->reply(exchange,Map.of("keys",deleted.get()?List.of():List.of(row),"total_count",deleted.get()?0:1,"current_page",1));
        }});
        var result=adapter.blockKeyModelAccess(spec,fingerprint);assertTrue(result.blocked());assertEquals(fingerprint,result.key().fingerprint());
        assertEquals(Map.of("key",fingerprint),payload.get());assertEquals(NOW.plusSeconds(300),result.key().expiresAt());
        assertTrue(adapter.observeKeyModelAccess(spec).orElseThrow().blocked());
        assertThrows(EnterpriseException.class,()->adapter.lookup(spec));
        assertTrue(adapter.blockKeyModelAccess(spec,fingerprint).blocked());assertEquals(1,posts.get());
        assertTrue(adapter.delete(spec,fingerprint));assertEquals(2,posts.get());assertTrue(adapter.observeKeyModelAccess(spec).isEmpty());
    }
    @Test void changedKeyIdentityCannotBeBlockedAndReadbackMustRetainOriginalBinding() throws Exception {
        var spec=spec();var row=keyRow(spec,"sk-"+"q".repeat(32));String fingerprint=row.get("token").toString();
        start(exchange->{if(exchange.getRequestMethod().equals("POST")){posts.incrementAndGet();body(exchange);row.put("blocked",true);row.put("expires",NOW.plusSeconds(299).toString());reply(exchange,Map.of());}
            else reply(exchange,Map.of("keys",List.of(row),"total_count",1,"current_page",1));});
        assertThrows(EnterpriseException.class,()->adapter.blockKeyModelAccess(spec,"0".repeat(64)));assertEquals(0,posts.get());
        assertEquals("NATIVE_RESULT_UNKNOWN",assertThrows(EnterpriseException.class,()->adapter.blockKeyModelAccess(spec,fingerprint)).code());assertEquals(1,posts.get());
        row.put("models",List.of("*"));assertThrows(EnterpriseException.class,()->adapter.blockKeyModelAccess(spec,fingerprint));assertEquals(1,posts.get());
    }
    @Test void lostKeyBlockReplyIsNotRetriedEvenWhenWriteWasApplied() throws Exception {
        var spec=spec();var row=keyRow(spec,"sk-"+"q".repeat(32));String fingerprint=row.get("token").toString();
        start(exchange->{if(exchange.getRequestMethod().equals("POST")){posts.incrementAndGet();body(exchange);row.put("blocked",true);exchange.close();}
            else reply(exchange,Map.of("keys",List.of(row),"total_count",1,"current_page",1));});
        assertEquals("NATIVE_RESULT_UNKNOWN",assertThrows(EnterpriseException.class,()->adapter.blockKeyModelAccess(spec,fingerprint)).code());assertEquals(1,posts.get());
        assertTrue(adapter.observeKeyModelAccess(spec).orElseThrow().blocked());assertEquals(1,posts.get());
    }
    @Test void unexpectedKeyAccessGroupsOrAliasesCannotOverrideManagedModelScope() throws Exception {
        var spec=spec();var source=new AtomicReference<Map<String,Object>>(keyRow(spec,"sk-"+"q".repeat(32)));
        start(exchange->reply(exchange,Map.of("keys",List.of(source.get()),"total_count",1,"current_page",1)));
        source.get().put("access_group_ids",List.of());assertTrue(adapter.observeKeyModelAccess(spec).isPresent());
        for(var change:List.<Map<String,Object>>of(Map.of("access_group_ids",List.of("broader-group")),Map.of("access_group_ids",Map.of()),
            Map.of("aliases",Map.of("alias","other-model")),Map.of("blocked","false"))){
            var row=keyRow(spec,"sk-"+"q".repeat(32));row.putAll(change);source.set(row);
            assertEquals("NATIVE_RESULT_UNKNOWN",assertThrows(EnterpriseException.class,()->adapter.observeKeyModelAccess(spec)).code());
        }
    }
    private static Map<String,Object> teamAccessRow(){
        var row=new LinkedHashMap<String,Object>();row.put("team_id","dw-team");row.put("organization_id","dw-org");
        row.put("models",List.of());row.put("blocked",false);row.put("access_group_ids",List.of());return row;
    }
    @Test void sessionCreateUsesFrozenDurationAndReturnsActualNativeExpiryWithoutTaskKeyClamp() throws Exception {
        var spec=sessionSpec(List.of("dw-model-42-r3-p2","dw-model-1-r2-p1"));
        String key="sk-"+"s".repeat(32);var expiry=NOW.plusSeconds(86405);var row=sessionRow(spec,key,expiry);
        row.put("allowed_routes",List.of("/v1/responses","/responses"));
        start(exchange->{if(exchange.getRequestURI().getPath().equals("/key/generate")){posts.incrementAndGet();payload.set(body(exchange));reply(exchange,Map.of("key",key));}
            else reply(exchange,Map.of("keys",List.of(row),"total_count",1,"current_page",1));});
        adapter.generateSession(spec,(metadata,material)->{assertEquals(key,new String(material));assertEquals(expiry,metadata.expiresAt());callback.set(material);});
        assertEquals(1,posts.get());assertEquals("86400s",payload.get().get("duration"));
        assertEquals(List.of("/responses","/v1/responses"),payload.get().get("allowed_routes"));
        assertEquals(List.of("all-team-models"),payload.get().get("models"));assertEquals("\0".repeat(key.length()),new String(callback.get()));
        assertEquals(expiry,adapter.lookupSession(spec).orElseThrow().expiresAt());assertEquals(1,posts.get());
    }
    @Test void lostSessionCreateReplyIsNeverRetriedByTransportAndCanOnlyBeQueried() throws Exception {
        var spec=sessionSpec(List.of("dw-model-42-r3-p2"));String key="sk-"+"t".repeat(32);
        start(exchange->{if(exchange.getRequestURI().getPath().equals("/key/generate")){posts.incrementAndGet();body(exchange);exchange.close();}
            else reply(exchange,Map.of("keys",List.of(sessionRow(spec,key,NOW.plusSeconds(86400))),"total_count",1,"current_page",1));});
        assertEquals("NATIVE_RESULT_UNKNOWN",assertThrows(EnterpriseException.class,()->adapter.generateSession(spec,(a,b)->fail())).code());
        assertTrue(adapter.lookupSession(spec).isPresent());assertEquals(1,posts.get());
    }
    @Test void sessionReadbackRejectsWrongOwnerScopeAndImplicitTaskBudgetBeforeDelivery() throws Exception {
        var spec=sessionSpec(List.of("dw-model-42-r3-p2"));String key="sk-"+"u".repeat(32);
        var source=new AtomicReference<Map<String,Object>>(sessionRow(spec,key,NOW.plusSeconds(86400)));
        start(exchange->{if(exchange.getRequestURI().getPath().equals("/key/generate")){posts.incrementAndGet();body(exchange);reply(exchange,Map.of("key",key));}
            else reply(exchange,Map.of("keys",List.of(source.get()),"total_count",1,"current_page",1));});
        for(var change:List.<Map<String,Object>>of(Map.of("models",List.of()),Map.of("user_id","another-user"),
            Map.of("team_id","another-team"),Map.of("org_id","another-org"),Map.of("allowed_routes",List.of("/key/generate")),
            Map.of("allowed_routes",List.of("/responses","/v1/responses","/v1/chat/completions")),
            Map.of("allowed_routes",List.of("/responses","/responses")),
            Map.of("blocked",true),Map.of("auto_rotate",true),Map.of("max_budget",0),Map.of("budget_duration","1mo"),
            Map.of("expires",NOW.toString()),Map.of("metadata",Map.of()),Map.of("access_group_ids",List.of("unmanaged")))){
            var row=sessionRow(spec,key,NOW.plusSeconds(86400));row.putAll(change);source.set(row);
            assertThrows(EnterpriseException.class,()->adapter.generateSession(spec,(a,b)->fail("Unverified key must not be delivered")));
        }
        assertEquals(14,posts.get());
    }
    @Test void blockedZeroAuthorizationKeyIsReadableButUnblockedKeyIsRejected() throws Exception {
        var spec=sessionSpec(List.of());var row=sessionRow(spec,"sk-"+"v".repeat(32),NOW.minusSeconds(1));
        start(exchange->reply(exchange,Map.of("keys",List.of(row),"total_count",1,"current_page",1)));
        assertEquals(NOW.minusSeconds(1),adapter.lookupSession(spec).orElseThrow().expiresAt());
        row.put("blocked",false);assertThrows(EnterpriseException.class,()->adapter.lookupSession(spec));assertEquals(0,posts.get());
    }
    private static NativeSessionKeyContract.Specification sessionSpec(List<String> routes){
        return new NativeSessionKeyContract.Specification(UUID.randomUUID().toString(),86400,spec().binding(),routes);
    }
    @Test void sessionAccessUpdateUsesOriginalKeyAndReadbackRetainsExpiryAfterDepartmentAndModelChange() throws Exception {
        var original=sessionSpec(List.of("dw-model-42-r3-p2","dw-model-1-r2-p1"));String secret="sk-"+"w".repeat(32);
        var metadata=new LiteLlmAdminAdapter.NativeKey(org.dromara.web.enterprise.integration.AiContentHash.sha256(secret.getBytes(StandardCharsets.UTF_8)),original.alias(),NOW.plusSeconds(86405));
        var previous=original.binding();var binding=new KeyBinding(previous.organizationId(),previous.userId(),"dw-team-new",List.of("dw-root","dw-new"),previous.organizationVersion()+1,previous.policyEpoch()+1);
        var update=new NativeSessionKeyContract.AccessUpdate(original,metadata,binding,List.of("dw-model-1-r2-p1"));
        var source=new AtomicReference<>(sessionRow(original,secret,metadata.expiresAt()));
        start(exchange->{if(exchange.getRequestURI().getPath().equals("/key/update")){
            posts.incrementAndGet();payload.set(body(exchange));source.set(sessionRow(update.target(),secret,metadata.expiresAt()));reply(exchange,Map.of("key",metadata.fingerprint()));
        }else{assertEquals("GET",exchange.getRequestMethod());reply(exchange,Map.of("keys",List.of(source.get()),"total_count",1,"current_page",1));}});
        adapter.sendSessionAccessUpdate(update);
        assertEquals(metadata.fingerprint(),payload.get().get("key"));
        assertEquals(List.of("/responses","/v1/responses"),payload.get().get("allowed_routes"));
        assertTrue(Collections.disjoint(payload.get().keySet(),Set.of("duration","expires","new_key","key_alias","max_budget","spend")));
        assertEquals(metadata,adapter.lookupSession(update.target()).orElseThrow());assertEquals(1,posts.get());
    }
    @Test void sessionDeletionUsesOriginalIdentityAfterInPlaceAuthorizationChanges() throws Exception {
        var original=sessionSpec(List.of("dw-model-42-r3-p2"));String secret="sk-"+"d".repeat(32);var expiry=NOW.plusSeconds(86400);
        var changed=new NativeSessionKeyContract.Specification(original.sessionRef(),original.durationSeconds(),original.binding(),List.of());
        var row=sessionRow(changed,secret,expiry);var key=new LiteLlmAdminAdapter.NativeKey(row.get("token").toString(),original.alias(),expiry);
        var present=new AtomicBoolean(true);
        start(exchange->{if(exchange.getRequestURI().getPath().equals("/key/delete")){
            posts.incrementAndGet();payload.set(body(exchange));present.set(false);reply(exchange,Map.of("deleted_keys",List.of(key.fingerprint())));
        }else reply(exchange,Map.of("keys",present.get()?List.of(row):List.of(),"total_count",present.get()?1:0,"current_page",1));});
        assertTrue(adapter.deleteSession(original,key));assertEquals(Map.of("keys",List.of(key.fingerprint())),payload.get());
        assertTrue(adapter.deleteSession(original,key));assertEquals(1,posts.get());
    }
    @Test void lostSessionDeletionReplyIsRecoveredByOriginalAbsenceWithoutAnotherPost() throws Exception {
        var spec=sessionSpec(List.of("dw-model-42-r3-p2"));String secret="sk-"+"e".repeat(32);var expiry=NOW.plusSeconds(86400);
        var row=sessionRow(spec,secret,expiry);var key=new LiteLlmAdminAdapter.NativeKey(row.get("token").toString(),spec.alias(),expiry);
        var present=new AtomicBoolean(true);
        start(exchange->{if(exchange.getRequestURI().getPath().equals("/key/delete")){posts.incrementAndGet();body(exchange);present.set(false);exchange.close();}
            else reply(exchange,Map.of("keys",present.get()?List.of(row):List.of(),"total_count",present.get()?1:0,"current_page",1));});
        assertEquals("NATIVE_RESULT_UNKNOWN",assertThrows(EnterpriseException.class,()->adapter.deleteSession(spec,key)).code());
        assertTrue(adapter.deleteSession(spec,key));assertEquals(1,posts.get());
    }
    @Test void sessionDeletionRejectsChangedIdentityAndExpiryBeforeWriting() throws Exception {
        var spec=sessionSpec(List.of("dw-model-42-r3-p2"));String secret="sk-"+"f".repeat(32);var expiry=NOW.plusSeconds(86400);
        var row=sessionRow(spec,secret,expiry);start(exchange->reply(exchange,Map.of("keys",List.of(row),"total_count",1,"current_page",1)));
        for(var key:List.of(new LiteLlmAdminAdapter.NativeKey("0".repeat(64),spec.alias(),expiry),
            new LiteLlmAdminAdapter.NativeKey(row.get("token").toString(),spec.alias(),expiry.plusSeconds(1))))
            assertThrows(EnterpriseException.class,()->adapter.deleteSession(spec,key));
        assertEquals(0,posts.get());
    }
    @Test void sessionAccessLostReplyCanBeObservedWithoutResendingOrReplacingTheKey() throws Exception {
        var original=sessionSpec(List.of("dw-model-42-r3-p2"));String secret="sk-"+"z".repeat(32);
        var row=sessionRow(original,secret,NOW.plusSeconds(86400));
        var metadata=new LiteLlmAdminAdapter.NativeKey(row.get("token").toString(),original.alias(),NOW.plusSeconds(86400));
        var update=new NativeSessionKeyContract.AccessUpdate(original,metadata,original.binding(),List.of());
        start(exchange->{if(exchange.getRequestURI().getPath().equals("/key/update")){posts.incrementAndGet();body(exchange);exchange.close();}
            else reply(exchange,Map.of("keys",List.of(sessionRow(update.target(),secret,metadata.expiresAt())),"total_count",1,"current_page",1));});
        assertEquals("NATIVE_RESULT_UNKNOWN",assertThrows(EnterpriseException.class,()->adapter.sendSessionAccessUpdate(update)).code());
        assertEquals(metadata,adapter.lookupSession(update.target()).orElseThrow());assertEquals(1,posts.get());
    }
    @Test void sessionAccessReadbackRejectsIncompleteAuthorizationWithoutWriting() throws Exception {
        var original=sessionSpec(List.of("dw-model-42-r3-p2"));String secret="sk-"+"q".repeat(32);
        var row=sessionRow(original,secret,NOW.plusSeconds(86400));
        var metadata=new LiteLlmAdminAdapter.NativeKey(row.get("token").toString(),original.alias(),NOW.plusSeconds(86400));
        var update=new NativeSessionKeyContract.AccessUpdate(original,metadata,original.binding(),List.of());
        var source=new AtomicReference<Map<String,Object>>(row);
        start(exchange->{assertEquals("GET",exchange.getRequestMethod());reply(exchange,Map.of("keys",List.of(source.get()),"total_count",1,"current_page",1));});
        for(var change:List.<Map<String,Object>>of(Map.of("blocked",false),Map.of("models",original.routes()),
            Map.of("team_id","dw-other"),Map.of("metadata",Map.of()))){
            var changed=sessionRow(update.target(),secret,metadata.expiresAt());changed.putAll(change);source.set(changed);
            assertThrows(EnterpriseException.class,()->adapter.lookupSession(update.target()));
        }
        assertEquals(0,posts.get());
    }
    @Test void sessionAccessReadbackOfMissingKeyDoesNotIssueAReplacement() throws Exception {
        var original=sessionSpec(List.of("dw-model-42-r3-p2"));
        var metadata=new LiteLlmAdminAdapter.NativeKey("d".repeat(64),original.alias(),NOW.plusSeconds(86400));
        var update=new NativeSessionKeyContract.AccessUpdate(original,metadata,original.binding(),List.of());
        start(exchange->{assertEquals("GET",exchange.getRequestMethod());reply(exchange,Map.of("keys",List.of(),"total_count",0,"current_page",1));});
        assertTrue(adapter.lookupSession(update.target()).isEmpty());assertEquals(0,posts.get());
    }
    private static Map<String,Object> sessionRow(NativeSessionKeyContract.Specification spec,String key,Instant expiry){
        var row=new LinkedHashMap<String,Object>();row.put("token",org.dromara.web.enterprise.integration.AiContentHash.sha256(key.getBytes(StandardCharsets.UTF_8)));
        row.put("key_alias",spec.alias());row.put("models",List.of("all-team-models"));row.put("allowed_routes",spec.endpoints());
        row.put("metadata",spec.metadata());row.put("org_id",spec.binding().organizationId());row.put("user_id",spec.binding().userId());
        row.put("team_id",spec.binding().teamId());row.put("blocked",spec.blocked());row.put("expires",expiry.toString());return row;
    }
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
        user.put("teams",List.of("dw-diagnostic-team-fixed"));user.put("user_role","internal_user");
        user.put("max_budget",null);
        var member=new LinkedHashMap<String,Object>(Map.of("user_id","dw-diagnostic-user-fixed","organization_id","dw-org","user_role","internal_user"));
        var organization=new LinkedHashMap<String,Object>(Map.of("organization_id","dw-org","members",List.of(member)));
        start(exchange->{assertEquals("GET",exchange.getRequestMethod());
            switch(exchange.getRequestURI().getPath()) {
                case "/user/info"->reply(exchange,Map.of("user_info",user));
                case "/organization/info"->reply(exchange,organization);
                default->fail("Unexpected diagnostic identity endpoint");
            }});
        // Real /user/new may leave both deprecated single-identity fields null.
        adapter.verifyDiagnosticUser("dw-diagnostic-user-fixed","dw-org","dw-diagnostic-team-fixed");
        user.put("organization_id","dw-org");user.put("team_id","dw-diagnostic-team-fixed");
        adapter.verifyDiagnosticUser("dw-diagnostic-user-fixed","dw-org","dw-diagnostic-team-fixed");
        user.put("organization_id","other-org");
        assertEquals("NATIVE_RESULT_UNKNOWN",assertThrows(EnterpriseException.class,
            ()->adapter.verifyDiagnosticUser("dw-diagnostic-user-fixed","dw-org","dw-diagnostic-team-fixed")).code());
        user.put("organization_id","dw-org");user.put("max_budget",new BigDecimal("10"));
        assertThrows(EnterpriseException.class,
            ()->adapter.verifyDiagnosticUser("dw-diagnostic-user-fixed","dw-org","dw-diagnostic-team-fixed"));
        user.put("max_budget",null);user.put("teams",List.of("dw-diagnostic-team-fixed","other-team"));
        assertThrows(EnterpriseException.class,()->adapter.verifyDiagnosticUser("dw-diagnostic-user-fixed","dw-org","dw-diagnostic-team-fixed"));
        user.put("teams",List.of("dw-diagnostic-team-fixed"));
        for(String field:List.of("organization_id","user_role","user_id")) {
            Object original=member.put(field,"other");
            assertThrows(EnterpriseException.class,()->adapter.verifyDiagnosticUser("dw-diagnostic-user-fixed","dw-org","dw-diagnostic-team-fixed"));
            member.put(field,original);
        }
        organization.put("members",List.of());
        assertThrows(EnterpriseException.class,()->adapter.verifyDiagnosticUser("dw-diagnostic-user-fixed","dw-org","dw-diagnostic-team-fixed"));
        organization.put("members",List.of(member,member));
        assertThrows(EnterpriseException.class,()->adapter.verifyDiagnosticUser("dw-diagnostic-user-fixed","dw-org","dw-diagnostic-team-fixed"));
        organization.put("members",List.of(member));user.put("team_id","other-team");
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
        assertEquals(transport.channelDigest(),adapter.channelDigest());assertTrue(adapter.channelDigest().matches("[0-9a-f]{64}"));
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
    @Test void spendTimingKeepsNativeIntegerZeroAndFallbackWithoutDerivingTtftOrErasingTheLog() throws Exception {
        var spec=diagnostic();String fingerprint="a".repeat(64),deployment=UUID.randomUUID().toString();
        var row=spendRow(spec,fingerprint,deployment);
        row.put("completionStartTime","2026-10-15T00:00:00.123");row.put("stream",true);
        start(exchange->reply(exchange,spendPage(List.of(row))));
        for(long value:List.of(0L,1234L,2147483647L)){
            row.put("request_duration_ms",value);
            var log=adapter.observeDiagnosticSpendLog(spec,fingerprint,deployment,"request-1").orElseThrow();
            assertEquals(value,log.requestDurationMs());assertEquals("0.0123456789",log.rawSpend().toPlainString());
        }
        for(Object value:List.of(-1,2147483648L,"1234",new BigDecimal("1.5"),true,Map.of("duration",1))){
            row.put("request_duration_ms",value);
            var log=adapter.observeDiagnosticSpendLog(spec,fingerprint,deployment,"request-1").orElseThrow();
            assertNull(log.requestDurationMs());assertEquals("request-1",log.requestId());assertEquals("success",log.status());
            assertEquals("0.0123456789",log.rawSpend().toPlainString());
        }
        row.put("request_duration_ms",null);
        assertNull(adapter.observeDiagnosticSpendLog(spec,fingerprint,deployment,"request-1").orElseThrow().requestDurationMs());
        row.remove("request_duration_ms");
        assertNull(adapter.observeDiagnosticSpendLog(spec,fingerprint,deployment,"request-1").orElseThrow().requestDurationMs());
        // The API may supply its own timestamp fallback; the adapter must retain that value rather than recomputing it.
        row.put("request_duration_ms",2001);
        assertEquals(2001L,adapter.observeDiagnosticSpendLog(spec,fingerprint,deployment,"request-1").orElseThrow().requestDurationMs());
        assertEquals(0,posts.get());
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
        String encodedId="resp_v2:gcm:"+"Ab+/".repeat(88)+"AA==";
        row.put("request_id",encodedId);
        assertEquals(encodedId,adapter.observeDiagnosticSpendByPolicyCallId(spec,fingerprint,deployment,policyCallId).orElseThrow().requestId());
        assertEquals(encodedId,adapter.observeDiagnosticSpendLog(spec,fingerprint,deployment,encodedId).orElseThrow().requestId());
        assertTrue(query.get().contains("request_id="+encodedId+"&"));
        row.put("request_id",encodedId+"=");
        assertEquals("NATIVE_RESULT_UNKNOWN",assertThrows(EnterpriseException.class,
            ()->adapter.observeDiagnosticSpendByPolicyCallId(spec,fingerprint,deployment,policyCallId)).code());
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
    @Test void executionSpendUsesOriginalEmployeeKeyAndNativeExpiryWithoutAWrite() throws Exception {
        var spec=spec();String fingerprint="d".repeat(64),deployment=UUID.randomUUID().toString(),callId=UUID.randomUUID().toString();
        var row=spendRow(diagnostic(),fingerprint,deployment);row.put("user",spec.binding().userId());
        row.put("team_id",spec.binding().teamId());row.put("organization_id",spec.binding().organizationId());
        row.put("litellm_call_id",callId);row.put("startTime","2026-10-15T00:00:00");row.put("endTime","2026-10-15T00:00:01");
        var query=new AtomicReference<String>();
        start(exchange->{assertEquals("GET",exchange.getRequestMethod());assertEquals("/spend/logs/v2",exchange.getRequestURI().getPath());
            query.set(URLDecoder.decode(exchange.getRequestURI().getRawQuery(),StandardCharsets.UTF_8));reply(exchange,spendPage(List.of(row)));});
        var observed=adapter.observeExecutionSpendByPolicyCallId(spec,NOW.plusSeconds(300),fingerprint,deployment,callId).orElseThrow();
        assertEquals(callId,observed.litellmCallId());assertEquals("request-1",observed.requestId());
        assertEquals("0.0123456789",observed.rawSpend().toPlainString());assertEquals("UNVERIFIED",observed.currencyEvidence());
        assertEquals(NOW,observed.startedAt());assertTrue(query.get().contains("start_date=2026-10-15 00:00:00"));
        assertTrue(query.get().contains("end_date=2026-10-15 00:05:01"));assertTrue(query.get().contains("request_id="+callId));
        assertTrue(query.get().contains("api_key="+fingerprint));assertTrue(query.get().contains("model_id="+deployment));
        assertTrue(query.get().contains("model_group="+spec.route()));assertEquals(0,posts.get());
    }
    @Test void executionSpendRejectsForeignSubjectsAndAbsentRowsStayAbsent() throws Exception {
        var spec=spec();String fingerprint="d".repeat(64),deployment=UUID.randomUUID().toString(),callId=UUID.randomUUID().toString();
        var row=spendRow(diagnostic(),fingerprint,deployment);row.put("litellm_call_id",callId);
        row.put("user",spec.binding().userId());row.put("team_id",spec.binding().teamId());row.put("organization_id",spec.binding().organizationId());
        var page=new AtomicReference<Map<String,Object>>(spendPage(List.of()));
        start(exchange->reply(exchange,page.get()));
        assertTrue(adapter.observeExecutionSpendByPolicyCallId(spec,NOW.plusSeconds(300),fingerprint,deployment,callId).isEmpty());
        page.set(spendPage(List.of(row)));
        for(var field:List.of("user","team_id","organization_id","api_key","model_id","model_group","litellm_call_id")){
            Object original=row.put(field,"foreign");
            assertEquals("NATIVE_RESULT_UNKNOWN",assertThrows(EnterpriseException.class,
                ()->adapter.observeExecutionSpendByPolicyCallId(spec,NOW.plusSeconds(300),fingerprint,deployment,callId)).code(),field);
            row.put(field,original);
        }
        row.put("startTime",NOW.minusSeconds(1).toString());
        assertThrows(EnterpriseException.class,()->adapter.observeExecutionSpendByPolicyCallId(spec,NOW.plusSeconds(300),fingerprint,deployment,callId));
        assertEquals(0,posts.get());
    }
    @Test void executionSpendRejectsUnboundLookupInputsBeforeNetworkAccess() throws Exception {
        var spec=spec();var reads=new AtomicInteger();start(exchange->{reads.incrementAndGet();reply(exchange,spendPage(List.of()));});
        String fingerprint="d".repeat(64),deployment=UUID.randomUUID().toString(),callId=UUID.randomUUID().toString();
        assertThrows(EnterpriseException.class,()->adapter.observeExecutionSpendByPolicyCallId(spec,null,fingerprint,deployment,callId));
        assertThrows(EnterpriseException.class,()->adapter.observeExecutionSpendByPolicyCallId(spec,NOW,fingerprint,deployment,"caller-controlled"));
        var chat=new KeySpecification(spec.credentialId(),spec.bindingId(),spec.route(),LiteLlmAdminAdapter.Protocol.CHAT,spec.binding());
        assertThrows(EnterpriseException.class,()->adapter.observeExecutionSpendByPolicyCallId(chat,NOW,fingerprint,deployment,callId));
        assertEquals(0,reads.get());assertEquals(0,posts.get());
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
        historicalTeams=new HistoricalNativeTeamPermissionAdapter(transport,Clock.fixed(NOW,ZoneOffset.UTC));
    }
    @SuppressWarnings("unchecked") private static Map<String,Object> body(HttpExchange exchange) throws java.io.IOException{return JSON.read(new String(exchange.getRequestBody().readAllBytes(),StandardCharsets.UTF_8),Map.class);}
    private static void reply(HttpExchange exchange,Object value) throws java.io.IOException{byte[] bytes=JSON.write(value).getBytes(StandardCharsets.UTF_8);exchange.getResponseHeaders().set("Content-Type","application/json");exchange.sendResponseHeaders(200,bytes.length);exchange.getResponseBody().write(bytes);exchange.close();}
}
