package org.dromara.web.enterprise.gateway;

import com.sun.net.httpserver.*;
import org.dromara.web.enterprise.deployment.DeploymentTestTls;
import org.dromara.web.enterprise.execution.ExecutionProof;
import org.dromara.web.enterprise.integration.AiJson;
import org.junit.jupiter.api.*;
import tools.jackson.databind.json.JsonMapper;

import javax.net.ssl.*;
import java.io.*;
import java.net.*;
import java.net.http.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.security.*;
import java.time.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;

import static org.junit.jupiter.api.Assertions.*;

/** Real native TLS/auth/budget/Responses transport. Business confirmation is an explicit isolated fixture, not Desktop evidence. */
@Tag("integration")
@org.junit.jupiter.api.condition.EnabledIfSystemProperty(named="daswork.native.gateway-transport",matches="true")
class NativeGatewayTransportIT {
    private static final AiJson JSON=new AiJson(JsonMapper.builder().build());
    private static final String BASE="/enterprise/internal/ai/native-request-holds";
    private static final String IMAGE="daswork/litellm-native-policy:246c0e12-renewed-execution-v1";
    private static final String IMAGE_ID="sha256:779b307fd8395c0603358670d7187bb258bc48a0875efe2cae3f2b2713d4d92b";
    private final Map<String,Scenario> byFingerprint=new ConcurrentHashMap<>(),byName=new ConcurrentHashMap<>();
    private final Map<String,Map<String,Object>> holds=new ConcurrentHashMap<>();
    private final Map<String,Scenario> holdOwners=new ConcurrentHashMap<>();
    private final List<Map<String,Object>> results=new ArrayList<>();
    private final List<String> fixtureFailures=new CopyOnWriteArrayList<>();
    private final ExecutorService network=Executors.newCachedThreadPool();
    private final ScheduledExecutorService deadlines=Executors.newSingleThreadScheduledExecutor();
    private DeploymentTestTls tls;private NativeDiagnosticComposeEnvironment compose;
    private NativeV1AdminAdapter admin;private HttpClient client;private String origin,workerPin,publicKey;
    private String organization,user,team;private List<String> tags;private int providerPort;

    @Test @Timeout(240) void actualGatewaySupportsBothTransportsAndFencesFailuresWithoutASecondSend() throws Exception {
        var evidence=new LinkedHashMap<String,Object>();
        evidence.put("businessConfirmationFixture",true);evidence.put("desktopEvidence",false);evidence.put("mockLicense",true);
        evidence.put("supplierCalls",0);evidence.put("cases",results);evidence.put("fixtureFailures",fixtureFailures);evidence.put("status","FAIL");
        try(var certificates=new DeploymentTestTls();var environment=new NativeDiagnosticComposeEnvironment(JSON,true,IMAGE,IMAGE_ID)) {
            tls=certificates;compose=environment;client=tls.client(null);
            publicKey=Base64.getEncoder().encodeToString(KeyPairGenerator.getInstance("Ed25519").generateKeyPair().getPublic().getEncoded());
            workerPin=GatewayServiceIdentity.fingerprint(tls.certificate("worker"));
            var control=HttpsServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(),0),0);
            control.setHttpsConfigurator(new HttpsConfigurator(controlTls()){
                @Override public void configure(HttpsParameters parameters){var ssl=getSSLContext().getDefaultSSLParameters();ssl.setNeedClientAuth(true);parameters.setSSLParameters(ssl);}
            });
            control.setExecutor(network);control.createContext("/",this::control);
            var provider=HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(),0),0);
            provider.setExecutor(network);provider.createContext("/",this::provider);
            control.start();provider.start();providerPort=provider.getAddress().getPort();
            try {
                Path config=tls.root.resolve("gateway-transport.yaml");
                Files.writeString(config,JSON.write(Map.of("model_list",List.of(),"general_settings",Map.of(
                    "master_key","os.environ/LITELLM_MASTER_KEY","background_health_checks",false,"apply_user_budget_to_team_keys",true,
                    "fail_closed_budget_enforcement",true,"disable_budget_reservation",false,"disable_reset_budget",false),
                    "litellm_settings",Map.of("num_retries",0,"telemetry",false,"timezone","Asia/Shanghai","budget_reset_time","00:00"))));
                compose.startNative(tls,config,control.getAddress().getPort(),NativeDiagnosticWorkbenchRuntime.serverPin(tls),uuid());
                origin="https://127.0.0.1:"+compose.port("native",4000);awaitNative();
                evidence.put("compose",compose.evidence());evidence.put("nativeImage",IMAGE);evidence.put("nativeImageId",IMAGE_ID);
                verifyRuntime(evidence);
                try(var transport=new LiteLlmAdminAdapter(URI.create(origin),client.sslContext(),NativeDiagnosticWorkbenchRuntime.serverPin(tls),compose.master().toCharArray(),JSON)) {
                    admin=new NativeV1AdminAdapter(transport,JSON,Clock.systemUTC());
                    provisionSubjects();
                    run("json_success",false,"success");
                    run("sse_success",true,"success");
                    for(boolean stream:List.of(false,true)) {
                        run("authority_denied_"+stream,stream,"authority-denied");
                        run("provider_401_"+stream,stream,"provider-401");
                    }
                    run("sse_failed_event",true,"failed-event");
                    run("sse_truncated",true,"truncated");
                    run("sse_deadline",true,"deadline");
                    var budget=awaitNativeSpend();var reducedLimit=new java.math.BigDecimal("0.000001");
                    assertTrue(budget.spend().compareTo(reducedLimit)>0);
                    var adjusted=admin.adjustBudget(organization,new NativeV1Contracts.BudgetChange(NativeV1Contracts.Subject.ORGANIZATION,NativeV1Contracts.BudgetAction.LIMIT,reducedLimit));
                    evidence.put("budgetDenialSetup",Map.of("nativeOrganization",organization,"rawSpendBefore",budget.spend().toPlainString(),"positiveLimit",adjusted.limit().toPlainString(),"currencyEvidence","UNVERIFIED"));
                    for(boolean stream:List.of(false,true))run("budget_denied_"+stream,stream,"budget-denied");
                    assertEquals(List.of(),fixtureFailures);assertEquals(11,results.size());
                    evidence.put("status","PASS");
                }
            }finally {
                try{evidence.put("nativeHttpObservations",JSON.read(compose.nativeExec("cat","/tmp/native-java-observations.json"),List.class));}
                catch(Exception|AssertionError unavailable){evidence.put("nativeHttpObservationsUnavailable",unavailable.getClass().getSimpleName());}
                for(var scenario:byName.values())scenario.release.countDown();
                control.stop(0);provider.stop(0);
            }
        }catch(Exception|AssertionError failure){
            evidence.put("failure",NativeDiagnosticWorkbenchAdmission.failureMetadata(failure));throw failure;
        }finally {
            deadlines.shutdownNow();
            network.shutdownNow();network.awaitTermination(10,TimeUnit.SECONDS);
            Files.writeString(Path.of("target/native-gateway-transport.json"),JSON.write(evidence));
        }
    }

    private void run(String name,boolean stream,String mode) throws Exception {
        var scenario=new Scenario(name,stream,mode);byName.put(name,scenario);
        var binding=new NativeV1Contracts.KeyBinding(organization,user,team,tags,1,1);
        // Each case owns a deployment so a deliberate provider failure cannot cool down the next case.
        String route="dw-model-100-r1-p"+(results.size()+1);
        scenario.spec=new NativeV1Contracts.KeySpecification(uuid(),uuid(),route,LiteLlmAdminAdapter.Protocol.RESPONSES,binding);
        var result=new LinkedHashMap<String,Object>();result.put("case",name);result.put("stream",stream);result.put("mode",mode);result.put("status","FAIL");results.add(result);
        try {
            assertEquals(200,management("POST","/model/new",Map.of("model_name",route,"litellm_params",Map.of(
                "model","openai/explicit-gateway-transport-fixture","api_key","explicit-local-provider-fixture",
                "api_base","http://host.docker.internal:"+providerPort+"/v1",
                "input_cost_per_token",0.000001,"output_cost_per_token",0.000002),"model_info",Map.of("id",uuid(),"dw_currency","CNY","dw_contract",NativeV1Contracts.VERSION))).statusCode());
            admin.generate(scenario.spec,(key,material)->{scenario.key=key;scenario.material=material.clone();});
            assertEquals(scenario.key,admin.lookup(scenario.spec).orElseThrow());byFingerprint.put(scenario.key.fingerprint(),scenario);
            String body=JSON.write(Map.of("model",route,"input","explicit fixture "+name,"stream",stream,"max_output_tokens",20));
            var request=HttpRequest.newBuilder(URI.create(origin+"/v1/responses")).timeout(Duration.ofSeconds(25))
                .header("Authorization","Bearer "+new String(scenario.material)).header("Content-Type","application/json")
                .header("x-codex-turn-metadata",JSON.write(Map.of("thread_id","thread-"+name,"turn_id","turn-"+name)))
                .POST(HttpRequest.BodyPublishers.ofString(body)).build();
            var response=client.send(request,HttpResponse.BodyHandlers.ofInputStream());
            var readDeadline=deadlines.schedule(()->{try{response.body().close();}catch(IOException ignored){}},25,TimeUnit.SECONDS);
            result.put("httpStatus",response.statusCode());result.put("contentType",response.headers().firstValue("content-type").orElse(""));
            var received=new StringBuilder();boolean delta=false;String readFailure=null;
            try(var lines=new BufferedReader(new InputStreamReader(response.body(),StandardCharsets.UTF_8))) {
                for(String line;(line=lines.readLine())!=null;){
                    assertTrue(received.length()<262144,"Fixture response exceeded its bound");received.append(line).append('\n');
                    if(line.startsWith("data:")&&line.contains("response.output_text.delta")) {
                        if(!delta&&"success".equals(mode)){assertEquals(1L,scenario.release.getCount(),"Provider completed before client received the delta");scenario.release.countDown();}
                        delta=true;
                    }
                }
            }catch(IOException failure){readFailure=failure.getClass().getSimpleName();}
            finally{readDeadline.cancel(false);scenario.release.countDown();}
            String text=received.toString();result.put("deltaObserved",delta);result.put("readFailure",Objects.toString(readFailure,"NONE"));
            result.put("completionObserved",stream?text.contains("response.completed"):response.statusCode()==200&&"completed".equals(JSON.read(text,Map.class).get("status")));
            result.put("errorCategories",List.of("NATIVE_AUTHENTICATION_TERMINATED","NATIVE_EXECUTION_DEADLINE_EXCEEDED","NATIVE_REQUEST_HOLD_AUTHORITY_UNAVAILABLE","budget","cooldown","rate_limit","response.failed").stream().filter(value->text.toLowerCase(Locale.ROOT).contains(value.toLowerCase(Locale.ROOT))).toList());
            if("success".equals(mode)) {
                assertEquals(200,response.statusCode());assertNull(readFailure);
                if(stream){assertTrue(response.headers().firstValue("content-type").orElse("").startsWith("text/event-stream"));assertTrue(delta);assertTrue(text.contains("response.completed"));}
                else{assertTrue(response.headers().firstValue("content-type").orElse("").startsWith("application/json"));assertEquals("completed",JSON.read(text,Map.class).get("status"));assertTrue(text.contains("网关独立验证"));}
            }else if(Set.of("authority-denied","budget-denied").contains(mode)) {
                assertTrue(response.statusCode()>=400);assertEquals(0,scenario.providerCalls.get());
                if("budget-denied".equals(mode))assertTrue(text.toLowerCase(Locale.ROOT).contains("budget"));
            }else {
                assertFalse(text.contains("response.completed"),"Failed stream must not claim completion");assertEquals(1,scenario.providerCalls.get());
                if("provider-401".equals(mode)){assertTrue(text.contains("NATIVE_AUTHENTICATION_TERMINATED"));await(()->scenario.denials.get()==1);}
                if("failed-event".equals(mode))assertTrue(text.contains("response.failed")||text.contains("error"));
                if("truncated".equals(mode))assertTrue(readFailure!=null||text.contains("error"));
                if("deadline".equals(mode))assertTrue(text.contains("NATIVE_EXECUTION_DEADLINE_EXCEEDED"));
            }
            if(scenario.claims.get()>0)await(()->scenario.finishes.get()>0);
            assertTrue(scenario.providerCalls.get()<=1);assertTrue(scenario.claims.get()<=1);
            if("success".equals(mode)){assertEquals(1,scenario.claims.get());assertEquals(Boolean.TRUE,scenario.transportFinished);}
            if(Set.of("provider-401","deadline").contains(mode))assertEquals(Boolean.FALSE,scenario.transportFinished);
            result.put("providerCalls",scenario.providerCalls.get());result.put("claims",scenario.claims.get());result.put("finishes",scenario.finishes.get());
            result.put("denials",scenario.denials.get());result.put("transportFinished",Objects.toString(scenario.transportFinished,"UNAVAILABLE"));
            result.put("nativeKeyFingerprint",scenario.key.fingerprint());result.put("status","PASS");
        }finally {
            result.put("providerCalls",scenario.providerCalls.get());result.put("claims",scenario.claims.get());result.put("finishes",scenario.finishes.get());
            result.put("denials",scenario.denials.get());result.put("transportFinished",Objects.toString(scenario.transportFinished,"UNAVAILABLE"));
            scenario.release.countDown();
            if(scenario.material!=null)Arrays.fill(scenario.material,'\0');
            if(scenario.key!=null){assertTrue(admin.delete(scenario.spec,scenario.key.fingerprint()));assertTrue(admin.lookup(scenario.spec).isEmpty());result.put("keyCleanup","CONFIRMED");byFingerprint.remove(scenario.key.fingerprint());}
        }
    }

    private void provisionSubjects(){
        organization="dw-transport-org-"+uuid();user="dw-transport-user-"+uuid();team="dw-transport-team-"+uuid();
        String budget="dw-budget-"+uuid();admin.createBudget(budget,new java.math.BigDecimal("100"),NativeV1Contracts.Subject.ORGANIZATION,Instant.now());
        admin.createOrganization(organization,budget);admin.createUser(user);admin.createTeam(team,organization);admin.requireDepartmentManagementReady();
        tags=List.of("dw-root-"+uuid(),"dw-parent-"+uuid(),"dw-leaf-"+uuid());
        for(String tag:tags){String id="dw-budget-"+uuid();admin.createBudget(id,new java.math.BigDecimal("100"),NativeV1Contracts.Subject.DEPARTMENT,Instant.now());admin.createDepartment(tag,id);}
    }

    private NativeV1AdminAdapter.BudgetObservation awaitNativeSpend() throws InterruptedException {
        long until=System.nanoTime()+TimeUnit.SECONDS.toNanos(60);
        do{var observed=admin.observeBudget(NativeV1Contracts.Subject.ORGANIZATION,organization);
            if(observed.spend()!=null&&observed.spend().compareTo(new java.math.BigDecimal("0.000001"))>0)return observed;
            Thread.sleep(250);
        }while(System.nanoTime()<until);
        throw new AssertionError("Original fixture consumption was not observed through the native budget API");
    }

    private void verifyRuntime(Map<String,Object> evidence) throws Exception {
        assertTrue(compose.nativeExec("python","/app/daswork/verify-runtime.py","--expect","/app/daswork/build-manifest.json").contains("\"status\": \"PASS\""));
        var actual=JSON.read(compose.nativeExec("python","-c","import hashlib,json,pathlib;print(json.dumps({p.name:hashlib.sha256(p.read_bytes()).hexdigest() for p in pathlib.Path('/opt/daswork-policy/daswork_native_policy').glob('*.py')}))"),Map.class);
        var expected=new TreeMap<String,String>();
        try(var files=Files.list(Path.of("../../litellm-runtime/native-policy-v1/daswork_native_policy"))){
            for(var path:files.filter(value->value.toString().endsWith(".py")).toList())
                expected.put(path.getFileName().toString(),HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(Files.readAllBytes(path))));
        }
        assertEquals(expected,actual);evidence.put("policyModules",actual);evidence.put("runtimeManifest","PASS");
    }

    private void control(HttpExchange raw) throws IOException {
        try {
            var exchange=(HttpsExchange)raw;
            assertEquals(workerPin,GatewayServiceIdentity.fingerprint((java.security.cert.X509Certificate)exchange.getSSLSession().getPeerCertificates()[0]));
            String path=exchange.getRequestURI().getPath();Map<?,?> body="POST".equals(exchange.getRequestMethod())?JSON.read(new String(exchange.getRequestBody().readNBytes(4097),StandardCharsets.UTF_8),Map.class):Map.of();
            if(path.equals(BASE+"/credential-authentication-failed")) {
                var scenario=byFingerprint.get(body.get("presentedKeyFingerprint"));assertNotNull(scenario);scenario.denials.incrementAndGet();
                envelope(exchange,Map.of("taskId",scenario.task,"generation","1","detectedAt",Instant.now().toString(),"errorCode","NATIVE_AUTHENTICATION_TERMINATED"));return;
            }
            if(path.equals(BASE)) {
                var scenario=byFingerprint.get(body.get("authenticatedKeyFingerprint"));assertNotNull(scenario);
                if("authority-denied".equals(scenario.mode)){respond(exchange,503,"application/json","{\"errorCode\":\"FIXTURE_AUTHORITY_DENIED\"}");return;}
                Instant now=Instant.now(),deadline=now.plusSeconds("deadline".equals(scenario.mode)?4:30);
                var owner=new GatewayRequestHoldStore.Owner(uuid(),scenario.spec.credentialId(),body.get("logicalRequestId").toString(),scenario.task,"1","1","1","1",scenario.spec.bindingId(),uuid(),"1",uuid(),uuid(),"1",body.get("nativeThreadId").toString(),scenario.key.fingerprint(),ExecutionProof.fingerprint(publicKey),publicKey,deadline.toString());
                String id=uuid();var hold=DesktopRequestHoldService.view(new GatewayRequestHoldStore.Hold(id,"fixture-service","fixture-gateway",owner,body.get("nativeTurnId").toString(),body.get("requestDigest").toString(),ExecutionProof.hash(JSON.write(owner).getBytes(StandardCharsets.UTF_8)),"a".repeat(64),now,now.plusSeconds("deadline".equals(scenario.mode)?4:8),"HELD",1,null,null));
                holds.put(id,new LinkedHashMap<>(hold));holdOwners.put(id,scenario);envelope(exchange,hold);return;
            }
            String id=path.substring(BASE.length()+1).split("[/:]")[0];var hold=Objects.requireNonNull(holds.get(id));var scenario=Objects.requireNonNull(holdOwners.get(id));
            synchronized(hold) {
                if("GET".equals(exchange.getRequestMethod())&&path.endsWith("/execution-deadline")) {
                    var owner=(GatewayRequestHoldStore.Owner)hold.get("owner");
                    envelope(exchange,Map.of("schemaVersion",1,"profile","NATIVE_SENT_REQUEST_EXECUTION_DEADLINE_V1",
                        "holdId",id,"ownerHash",hold.get("ownerHash"),"confirmationHash",hold.get("confirmationHash"),
                        "leaseSequence",owner.leaseSequence(),"observedAt",Instant.now().toString(),
                        "expiresAt",owner.expiresAt(),"authorityExpiresAt",owner.expiresAt(),"maySend",false));
                }
                else if("GET".equals(exchange.getRequestMethod())){hold.put("state","CONFIRMED");hold.put("version","2");hold.put("confirmationHash","b".repeat(64));envelope(exchange,hold);}
                else if(path.endsWith(":claim")){boolean first=scenario.claims.incrementAndGet()==1;hold.put("state","SEND_CLAIMED");hold.put("version","3");hold.put("sendClaimedAt",Instant.now().toString());envelope(exchange,Map.of("original",hold,"maySend",first));}
                else{if(path.endsWith(":finish")){scenario.transportFinished=(Boolean)body.get("transportFinished");scenario.finishes.incrementAndGet();}envelope(exchange,hold);}
            }
        }catch(Throwable failure){fixtureFailures.add("CONTROL_"+failure.getClass().getSimpleName());respond(raw,500,"application/json","{}");}
        finally{raw.close();}
    }

    private void provider(HttpExchange exchange) throws IOException {
        try {
            assertEquals("Bearer explicit-local-provider-fixture",exchange.getRequestHeaders().getFirst("Authorization"));assertEquals("/v1/responses",exchange.getRequestURI().getPath());
            var body=JSON.read(new String(exchange.getRequestBody().readNBytes(65537),StandardCharsets.UTF_8),Map.class);
            String input=JSON.write(body.get("input"));var matching=byName.values().stream().filter(value->input.contains(value.name)).toList();assertEquals(1,matching.size());var scenario=matching.getFirst();
            scenario.providerCalls.incrementAndGet();assertEquals(scenario.stream,body.get("stream"));
            if("provider-401".equals(scenario.mode)){respond(exchange,401,"application/json","{\"error\":{\"message\":\"Explicit local fixture\",\"type\":\"invalid_api_key\",\"code\":\"invalid_api_key\"}}");return;}
            var response=new LinkedHashMap<String,Object>();response.put("id","resp_"+uuid());response.put("object","response");response.put("created_at",Instant.now().getEpochSecond());response.put("model",body.get("model"));response.put("status","in_progress");response.put("output",List.of());response.put("parallel_tool_calls",true);response.put("tool_choice","auto");response.put("tools",List.of());
            var item=Map.of("type","message","id","msg_"+uuid(),"status","completed","role","assistant","content",List.of(Map.of("type","output_text","text","网关独立验证","annotations",List.of())));
            if(!scenario.stream){complete(response,item);respond(exchange,200,"application/json",JSON.write(response));return;}
            exchange.getResponseHeaders().set("Content-Type","text/event-stream");
            exchange.sendResponseHeaders(200,"truncated".equals(scenario.mode)?1_000_000:0);
            writeEvent(exchange,"response.created",Map.of("response",new LinkedHashMap<>(response)),0);
            writeEvent(exchange,"response.output_item.added",Map.of("output_index",0,"item",item),1);
            writeEvent(exchange,"response.output_text.delta",Map.of("item_id",item.get("id"),"output_index",0,"content_index",0,"delta","网关"),2);
            if("truncated".equals(scenario.mode))return;
            if("deadline".equals(scenario.mode)){scenario.release.await(8,TimeUnit.SECONDS);return;}
            if("failed-event".equals(scenario.mode)){response.put("status","failed");response.put("error",Map.of("code","server_error","message","Explicit local fixture"));writeEvent(exchange,"response.failed",Map.of("response",response),3);return;}
            assertTrue(scenario.release.await(10,TimeUnit.SECONDS),"Client did not receive the first delta while provider remained open");
            writeEvent(exchange,"response.output_text.delta",Map.of("item_id",item.get("id"),"output_index",0,"content_index",0,"delta","独立验证"),3);
            writeEvent(exchange,"response.output_item.done",Map.of("output_index",0,"item",item),4);complete(response,item);writeEvent(exchange,"response.completed",Map.of("response",response),5);
        }catch(IOException interrupted){/* An intentionally truncated/cancelled provider may fail its final write. */}
        catch(Throwable failure){fixtureFailures.add("PROVIDER_"+failure.getClass().getSimpleName());}
        finally{exchange.close();}
    }

    private static void complete(Map<String,Object> response,Map<String,?> item){response.put("status","completed");response.put("output",List.of(item));response.put("usage",Map.of("input_tokens",20,"output_tokens",5,"total_tokens",25,"input_tokens_details",Map.of("cached_tokens",0),"output_tokens_details",Map.of("reasoning_tokens",0)));}
    private static void writeEvent(HttpExchange exchange,String type,Map<String,?> fields,int sequence) throws IOException {var data=new LinkedHashMap<String,Object>(fields);data.put("type",type);data.put("sequence_number",sequence);exchange.getResponseBody().write(("event: "+type+"\ndata: "+JSON.write(data)+"\n\n").getBytes(StandardCharsets.UTF_8));exchange.getResponseBody().flush();}
    private static void envelope(HttpExchange exchange,Object data) throws IOException {respond(exchange,200,"application/json",JSON.write(Map.of("code",200,"msg","Explicit control fixture","data",data)));}
    private static void respond(HttpExchange exchange,int status,String type,String text) throws IOException {byte[] bytes=text.getBytes(StandardCharsets.UTF_8);exchange.getResponseHeaders().set("Content-Type",type);exchange.sendResponseHeaders(status,bytes.length);exchange.getResponseBody().write(bytes);}
    private HttpResponse<String> management(String method,String path,Object body) throws Exception {return client.send(HttpRequest.newBuilder(URI.create(origin+path)).timeout(Duration.ofSeconds(20)).header("Authorization","Bearer "+compose.master()).header("Content-Type","application/json").method(method,HttpRequest.BodyPublishers.ofString(JSON.write(body))).build(),HttpResponse.BodyHandlers.ofString());}
    private void awaitNative() throws Exception {long until=System.nanoTime()+TimeUnit.MINUTES.toNanos(3);while(System.nanoTime()<until){try{if(client.send(HttpRequest.newBuilder(URI.create(origin+"/health/liveliness")).timeout(Duration.ofSeconds(2)).GET().build(),HttpResponse.BodyHandlers.discarding()).statusCode()==200)return;}catch(IOException ignored){}Thread.sleep(200);}fail("Native HTTPS startup timed out");}
    private SSLContext controlTls() throws Exception {var keys=KeyStore.getInstance("PKCS12");try(var input=Files.newInputStream(tls.server)){keys.load(input,tls.password.toCharArray());}var km=KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm());km.init(keys,tls.password.toCharArray());var trust=KeyStore.getInstance("PKCS12");try(var input=Files.newInputStream(tls.trust)){trust.load(input,tls.password.toCharArray());}var tm=TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm());tm.init(trust);var context=SSLContext.getInstance("TLS");context.init(km.getKeyManagers(),tm.getTrustManagers(),new SecureRandom());return context;}
    private static void await(java.util.function.BooleanSupplier done) throws InterruptedException {long until=System.nanoTime()+TimeUnit.SECONDS.toNanos(5);while(!done.getAsBoolean()&&System.nanoTime()<until)Thread.sleep(20);assertTrue(done.getAsBoolean(),"Native control completion was not observed");}
    private static String uuid(){return UUID.randomUUID().toString();}
    private static final class Scenario {
        final String name,mode,task=uuid();final boolean stream;final CountDownLatch release=new CountDownLatch(1);
        final AtomicInteger providerCalls=new AtomicInteger(),claims=new AtomicInteger(),finishes=new AtomicInteger(),denials=new AtomicInteger();
        volatile Boolean transportFinished;NativeV1Contracts.KeySpecification spec;LiteLlmAdminAdapter.NativeKey key;char[] material;
        Scenario(String name,boolean stream,String mode){this.name=name;this.stream=stream;this.mode=mode;}
    }
}
