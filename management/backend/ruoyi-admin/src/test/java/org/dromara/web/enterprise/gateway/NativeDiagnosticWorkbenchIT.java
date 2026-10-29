package org.dromara.web.enterprise.gateway;

import cn.hutool.extra.spring.SpringUtil;
import com.sun.net.httpserver.HttpsConfigurator;
import com.sun.net.httpserver.HttpsServer;
import com.sun.net.httpserver.HttpServer;
import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.command.CommandDigest;
import org.dromara.web.enterprise.deployment.DeploymentTestTls;
import org.dromara.web.enterprise.execution.*;
import org.dromara.web.enterprise.integration.AiJson;
import org.dromara.web.enterprise.integration.AiContracts;
import org.dromara.web.enterprise.integration.AiOperationHandler;
import org.dromara.web.enterprise.integration.AiOperationService;
import org.dromara.web.enterprise.integration.AiOperationWorker;
import org.dromara.web.enterprise.model.*;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.condition.EnabledIfSystemProperty;
import org.redisson.Redisson;
import org.redisson.client.codec.StringCodec;
import org.redisson.config.Config;
import org.springframework.beans.factory.support.DefaultListableBeanFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.utility.MountableFile;
import tools.jackson.databind.json.JsonMapper;

import javax.net.ssl.KeyManagerFactory;
import javax.net.ssl.SSLContext;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.nio.file.attribute.PosixFilePermissions;
import java.security.KeyStore;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;
import java.util.regex.Pattern;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

/** Complete production Electron diagnostic to Java HTTP/PG/Redis; optional real native Key/policy, local Provider fixture. */
@Tag("integration")
@EnabledIfSystemProperty(named="daswork.native.desktop-diagnostic",matches="true")
class NativeDiagnosticWorkbenchIT {
    private static final String DB="diagnostic_workbench", PASSWORD=UUID.randomUUID().toString();
    private static final AiJson JSON=new AiJson(JsonMapper.builder().build());
    static final GenericContainer<?> postgres=new GenericContainer<>("postgres:17-alpine")
        .withEnv("POSTGRES_DB",DB).withEnv("POSTGRES_USER",DB).withEnv("POSTGRES_PASSWORD",PASSWORD)
        .withExposedPorts(5432)
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise").toAbsolutePath().normalize()),"/opt/enterprise-database")
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise/bootstrap.sh").toAbsolutePath().normalize()),"/docker-entrypoint-initdb.d/001-bootstrap.sh")
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n",2));
    static final GenericContainer<?> redis=new GenericContainer<>("redis:7.4-alpine").withExposedPorts(6379);
    private static NativeDiagnosticComposeEnvironment compose;
    private com.zaxxer.hikari.HikariDataSource pooledData;
    @AfterEach void closePooledData(){if(pooledData!=null)pooledData.close();}

    @BeforeAll static void startDataServices() throws Exception {
        if(Boolean.getBoolean("daswork.native.desktop-diagnostic-compose"))compose=new NativeDiagnosticComposeEnvironment(JSON);
        else try{postgres.start();redis.start();}catch(RuntimeException failure){redis.close();postgres.close();throw failure;}
    }
    @AfterAll static void closeDataServices() throws Exception {
        if(compose!=null)compose.close();else{redis.close();postgres.close();}
    }

    @Test void actualWorkbenchClaimsOneKeyConfirmsSevenNativeCallsAndStoresOriginalSignedReport() throws Exception {
        // Reuse PG backends as production does; per-read cold connections discard native function plans.
        var data=new com.zaxxer.hikari.HikariDataSource();pooledData=data;
        data.setJdbcUrl("jdbc:postgresql://"+(compose==null?postgres.getHost():"127.0.0.1")+":"+
            (compose==null?postgres.getMappedPort(5432):compose.port("postgres",5432))+"/"+DB);
        data.setUsername(DB);data.setPassword(compose==null?PASSWORD:compose.password());
        data.setMinimumIdle(1);data.setMaximumPoolSize(4);data.setConnectionTimeout(5000);
        var jdbcObservation=new NativeDiagnosticJdbcObservation(data,Boolean.getBoolean("daswork.native.desktop-diagnostic-atomic-admission"));
        var jdbc=new JdbcTemplate(jdbcObservation);
        if(Boolean.getBoolean("daswork.native.postgres-planning-profile"))jdbc.execute("create extension pg_stat_statements");
        var transactionFailures=new CopyOnWriteArrayList<Map<String,Object>>();
        var store=new EnterpriseStore(jdbc,new DataSourceTransactionManager(jdbcObservation),new CommandDigest(JsonMapper.builder().build(),
            "diagnostic-workbench","diagnostic-workbench:"+Base64.getEncoder().encodeToString(new byte[32]))){
            @Override public <T> T tx(java.util.function.Supplier<T> work){
                try{return super.tx(work);}
                catch(RuntimeException failure){
                    // Preserve commit-time causes before public one-use delivery errors replace them.
                    if(transactionFailures.size()<64)transactionFailures.add(Map.of("observedAt",Instant.now().toString(),
                        "thread",Thread.currentThread().getName(),"causes",NativeDiagnosticWorkbenchAdmission.failureMetadata(failure)));
                    throw failure;
                }
            }
        };
        var operation=new AtomicReference<>(uuid());var check=new AtomicReference<>(uuid());
        String session=uuid(),command=uuid(),deployment=uuid();
        String material="sk-explicit-diagnostic-workbench-"+uuid(),fingerprint=ExecutionProof.hash(material.getBytes(StandardCharsets.US_ASCII));
        boolean nativeMode=Boolean.getBoolean("daswork.native.desktop-diagnostic-litellm");
        boolean workerMode=Boolean.getBoolean("daswork.native.desktop-diagnostic-worker");
        boolean subjectMode=Boolean.getBoolean("daswork.native.desktop-diagnostic-subjects");
        boolean ingressMode=Boolean.getBoolean("daswork.native.desktop-diagnostic-ingress");
        boolean pidMode=Boolean.getBoolean("daswork.native.desktop-diagnostic-pid");
        boolean profileMode=Boolean.getBoolean("daswork.native.desktop-diagnostic-process-profile");
        boolean configurationMode=Boolean.getBoolean("daswork.native.desktop-diagnostic-configuration");
        boolean admissionMode=Boolean.getBoolean("daswork.native.desktop-diagnostic-admission");
        boolean activationMode=Boolean.getBoolean("daswork.native.desktop-diagnostic-activation");
        boolean employeeMode=Boolean.getBoolean("daswork.native.desktop-diagnostic-employee");
        boolean rotationMode=Boolean.getBoolean("daswork.native.desktop-diagnostic-rotation");
        boolean successorChain=Boolean.getBoolean("daswork.native.desktop-diagnostic-rotation-chain");
        assertFalse(successorChain&&!rotationMode,"Successor chain requires the ordinary automatic rotation fixture");
        assertFalse(rotationMode&&!employeeMode,"Automatic rotation requires the ordinary employee chain");
        assertFalse(workerMode&&!nativeMode,"Production worker mode requires the real native runtime");
        assertFalse(subjectMode&&(compose==null||!workerMode),"Real subject mode requires the local Compose production-worker chain");
        assertFalse(ingressMode&&!subjectMode,"Ingress chain mode requires the real subjects and Compose environment");
        assertFalse(pidMode&&!ingressMode,"Real Engine PID mode requires the ingress chain");
        assertFalse(profileMode&&!pidMode,"Signed executable profile mode requires the real Engine PID chain");
        assertFalse(configurationMode&&!subjectMode,"Configuration adoption requires the controlled native management channel and subjects");
        assertFalse(admissionMode&&!configurationMode,"Original admission requires the complete actual configuration chain");
        assertFalse(activationMode&&!admissionMode,"Activation requires the actual original check and sources");
        assertFalse(employeeMode&&!activationMode,"Ordinary employee execution requires the actual activation");
        assertFalse(Boolean.getBoolean("daswork.native.desktop-diagnostic-atomic-admission")&&(!employeeMode||compose==null),"Atomic admission requires the actual employee Compose chain");
        String reportName=employeeMode?"native-diagnostic-workbench-employee":activationMode?"native-diagnostic-workbench-activation":admissionMode?"native-diagnostic-workbench-admission":configurationMode?"native-diagnostic-workbench-configuration":profileMode?"native-diagnostic-workbench-profile":pidMode?"native-diagnostic-workbench-pid":ingressMode?"native-diagnostic-workbench-ingress":subjectMode?"native-diagnostic-workbench-subjects":compose!=null?"native-diagnostic-workbench-compose":workerMode?"native-diagnostic-workbench-worker":nativeMode?"native-diagnostic-workbench-litellm":"native-diagnostic-workbench";
        seedBaseline(store,session,deployment,nativeMode);
        var sessions=spy(new EnterpriseSessions(store));
        var actor=new EnterpriseActor(1,"diagnostic.workbench",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.DESKTOP);
        var webActor=new EnterpriseActor(1,"diagnostic.workbench",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.WEB);
        doReturn(actor).when(sessions).requireDesktop();doReturn(session).when(sessions).desktopOriginReference();
        doReturn(webActor).when(sessions).requireAiAdmin();doReturn(session).when(sessions).aiOriginReference();
        doAnswer(call->store.tx(()->sessions.requireDesktopOriginCommit(1,1,session)))
            .when(sessions).requireDesktopOrigin(1,1,session);
        doAnswer(call->{store.tx(()->{sessions.requireAiOriginCommit(1,1,session);return null;});return webActor;})
            .when(sessions).requireAiOrigin(1,1,session);
        var context=new DefaultListableBeanFactory();context.registerSingleton("jsonMapper",JsonMapper.builder().build());
        new SpringUtil().postProcessBeanFactory(context);
        var redisConfig=new Config();redisConfig.setCodec(StringCodec.INSTANCE);
        redisConfig.useSingleServer().setAddress("redis://"+(compose==null?redis.getHost():"127.0.0.1")+":"+
            (compose==null?redis.getMappedPort(6379):compose.port("redis",6379)))
            .setConnectionMinimumIdleSize(1).setConnectionPoolSize(2).setRetryAttempts(0);
        var client=Redisson.create(redisConfig);
        var delivery=new NativeDiagnosticKeyDeliveryService(store,sessions,new NativeDiagnosticKeyDeliveryStore(client,new byte[32]));
        var instances=new ExecutionInstanceService(store,sessions);
        var identities=new GatewayServiceIdentity(store);
        var employee=employeeMode?new NativeDiagnosticWorkbenchEmployee(store,JSON,identities):null;
        var calls=new ConcurrentHashMap<String,AtomicInteger>();
        var gatewayCalls=new CopyOnWriteArrayList<Map<String,Object>>();
        var employeeCalls=new AtomicInteger();
        var failures=new CopyOnWriteArrayList<String>();
        var scheduler=Executors.newSingleThreadScheduledExecutor();
        var network=Executors.newCachedThreadPool();
        var ownedGateway=new AtomicReference<HttpServer>();
        var nativeRuntime=new AtomicReference<NativeDiagnosticWorkbenchRuntime>();
        var root=Files.createTempDirectory(Path.of("target").toAbsolutePath(),"diagnostic-workbench-");
        Files.setPosixFilePermissions(root,PosixFilePermissions.fromString("rwx------"));
        try(var tls=new DeploymentTestTls()) {
            var workerCertificate=tls.certificate("worker");
            store.tx(()->{identities.register(new GatewayServiceIdentity.Registration("diagnostic-fixture","diagnostic-fixture-gateway",
                GatewayServiceIdentity.fingerprint(workerCertificate)));return null;});
            var principal=identities.authenticate(workerCertificate);
            var holds=new NativeModelCheckRequestHoldStore(store,identities);
            var claims=new NativeModelCheckGatewayClaimService(store,identities);
            HttpServer gateway=nativeMode?HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(),0),0)
                :HttpsServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(),0),0);
            ownedGateway.set(gateway);
            if(gateway instanceof HttpsServer https)https.setHttpsConfigurator(new HttpsConfigurator(serverTls(tls)));gateway.setExecutor(network);
            var memory=new AtomicReference<String>();
            gateway.createContext("/",exchange->{
                try {
                    if("GET".equals(exchange.getRequestMethod())&&"/v1/models".equals(exchange.getRequestURI().getPath())) {
                        if(!("Bearer "+material).equals(exchange.getRequestHeaders().getFirst("Authorization"))) {
                            respond(exchange,401,"{\"error\":{\"message\":\"Authentication required\"}}");return;
                        }
                        respond(exchange,200,JSON.write(Map.of("object","list","data",List.of())));return;
                    }
                    assertEquals("Bearer "+(nativeMode?"explicit-local-provider-fixture":material),exchange.getRequestHeaders().getFirst("Authorization"));
                    assertEquals("POST",exchange.getRequestMethod());assertEquals("/v1/responses",exchange.getRequestURI().getPath());
                    byte[] bytes=exchange.getRequestBody().readNBytes(4*1024*1024+1);assertTrue(bytes.length<=4*1024*1024);
                    var body=JSON.read(new String(bytes,StandardCharsets.UTF_8),Map.class);
                    String caseId;
                    if(nativeMode) {
                        assertEquals("explicit-workbench-fixture",body.get("model"));
                        caseId=employeeMode&&employee.running()?"employee":jdbc.queryForObject("select case_id from enterprise_ai_native_model_check_call_claim order by ordinal desc limit 1",String.class);
                        if(rotationMode&&"employee".equals(caseId)) {
                            int ordinal=employeeCalls.incrementAndGet();assertTrue(ordinal<=(successorChain?3:2),"UNEXPECTED_EMPLOYEE_ROTATION_RETRY");
                            caseId=ordinal==1?"employee_rotation_first":successorChain&&ordinal==2?"employee_rotation_middle":"employee_rotation_final";
                            System.out.println("NATIVE_ROTATION_PROVIDER_STARTED ordinal="+ordinal);
                        }
                        gatewayCalls.add(Map.of("caseId",caseId,"provider","EXPLICIT_LOCAL_FIXTURE"));
                    }else {
                        assertEquals("dw-model-100-r1-p1",body.get("model"));
                        var metadata=JSON.read(JSON.map(body.get("client_metadata")).get("x-codex-turn-metadata").toString(),Map.class);
                        var hold=holds.observe(principal,fingerprint,uuid(),metadata.get("thread_id").toString(),
                            metadata.get("turn_id").toString(),ExecutionProof.hash(bytes));
                        long until=System.nanoTime()+TimeUnit.SECONDS.toNanos(8);
                        while(claims.discover(principal,hold.id()).confirmation()==null&&System.nanoTime()<until)Thread.sleep(10);
                        var claim=claims.claim(principal,hold.id());caseId=claim.original().confirmation().caseId();
                        gatewayCalls.add(Map.of("caseId",caseId,"logicalRequestId",hold.logicalRequestId(),
                            "nativeThreadId",hold.nativeThreadId(),"nativeTurnId",hold.nativeTurnId(),"ordinal",claim.call().ordinal()));
                    }
                    assertTrue(gatewayCalls.size()<=7+(employeeMode?employee.expectedRequests():0),"UNEXPECTED_NATIVE_RETRY");
                    String response="employee".equals(caseId)&&employee.entriesEnabled()?employee.entryResponse(body):response(body,caseId,memory);
                    if("employee".equals(caseId)&&employee.authenticationFailure()){
                        respond(exchange,401,"{\"error\":{\"message\":\"Explicit local supplier authentication failure\",\"type\":\"invalid_request_error\",\"code\":\"invalid_api_key\"}}");return;
                    }
                    exchange.getResponseHeaders().set("Content-Type","text/event-stream");
                    exchange.getResponseHeaders().set("Cache-Control","no-store");
                    exchange.sendResponseHeaders(200,0);
                    if(List.of("employee_rotation_first","employee_rotation_middle").contains(caseId))streamLongResponse(exchange,response);
                    else exchange.getResponseBody().write(response.getBytes(StandardCharsets.UTF_8));
                }catch(Throwable failure){
                    failures.add(failure instanceof EnterpriseException known?known.code():failure.getClass().getSimpleName());
                    try{respond(exchange,500,"{\"error\":{\"message\":\"Isolated diagnostic fixture failed\"}}");}catch(Exception ignored){ }
                }finally{exchange.close();}
            });
            gateway.start();
            if(nativeMode)nativeRuntime.set(new NativeDiagnosticWorkbenchRuntime(store,holds,claims,identities,tls,JSON,gateway.getAddress().getPort(),deployment,compose,webActor,employee));
            NativeDiagnosticSubjectResolver resolver;
            if(subjectMode)resolver=provisionSubjects(store,webActor,nativeRuntime.get(),root);
            else {
                resolver=mock(NativeDiagnosticSubjectResolver.class);when(resolver.configured()).thenReturn(true);
                when(resolver.resolve()).thenReturn(new NativeDiagnosticSubjectResolver.Resolution(new NativeV1Contracts.KeyBinding(
                    "dw-org","dw-diagnostic-user","dw-diagnostic-team",List.of("dw-root"),1,1),new java.math.BigDecimal("0.10"),"a".repeat(64),List.of()));
            }
            var resolved=resolver.resolve();
            if(subjectMode){assertTrue(resolved.budgetPathVerified());assertEquals(3,resolved.binding().ancestorTags().size());}
            var keys=new NativeModelCheckKeyJournal(store,sessions,new NativeModelCheckIntentRepository(store,sessions,JSON),nativeMode?List.of(resolver):List.of());
            var result=new DesktopNativeDiagnosticResultService(store,sessions,keys,JSON);
            // Accept the fixture check only after infrastructure is ready; startup must not consume its real short lease.
            Instant nativeExpiry=Instant.now().plusSeconds(240);
            if(admissionMode)seedAuthenticationSessions(store,session);
            else seedAcceptedCheck(store,operation.get(),check.get(),session,command,deployment,fingerprint,nativeExpiry,nativeMode,resolved);
            var admission=admissionMode?new NativeDiagnosticWorkbenchAdmission(store,sessions,JSON,nativeRuntime.get(),session,root):null;
            String gatewayOrigin=nativeMode?nativeRuntime.get().origin():"https://localhost:"+gateway.getAddress().getPort();
            var ownership=new GatewayCredentialOwnership(store,"diagnostic-fixture",gatewayOrigin,
                "a".repeat(64));
            var bootstrap=new DesktopNativeDiagnosticBootstrapService(store,sessions,instances,ownership,keys,
                gatewayOrigin+"/v1");
            var ready=new NativeDiagnosticReadinessService(store,sessions,JSON);
            var dependencies=new DefaultListableBeanFactory();dependencies.registerSingleton("delivery",delivery);
            if(nativeMode)dependencies.registerSingleton("admin",nativeRuntime.get().admin());
            var issuance=new NativeModelCheckKeyIssuanceService(keys,dependencies.getBeanProvider(NativeV1AdminAdapter.class),
                dependencies.getBeanProvider(NativeDiagnosticKeyDeliveryService.class));
            AiOperationHandler handler;
            if(workerMode)handler=new NativeModelCheckHandler(sessions,keys,issuance,new NativeModelCheckLifecycle(store),
                new NativeModelCheckKeyCleanupWorker(keys,new NativeModelCheckKeyCleanupJournal(store,sessions),
                    dependencies.getBeanProvider(NativeV1AdminAdapter.class)),result);
            else {
                handler=mock(AiOperationHandler.class);when(handler.executionBackend()).thenReturn(NativeV1Contracts.ExecutionBackend.LITELLM_DB_API);
                when(handler.kinds()).thenReturn(Set.of(AiContracts.Kind.MODEL_CHECK));
            }
            var activation=activationMode?admission.activation(new NativeModelQualificationFeeSource(store,JSON,
                dependencies.getBeanProvider(NativeV1AdminAdapter.class))):null;
            var handlers=new ArrayList<>(List.of(handler));if(activationMode)handlers.add(activation.handler());
            var operations=new AiOperationService(store,sessions,JSON,handlers);
            // Legacy fixture modes refresh observations externally; production worker mode owns its native reads.
            Runnable observe=()->{
                try{if(nativeMode) {
                    if(keys.get(operation.get()).acknowledgement()!=null)keys.observe(operation.get(),nativeRuntime.get().admin().observeDiagnostic(keys.get(operation.get()).original().diagnosticKey()));
                }else keys.observe(operation.get(),Optional.of(new NativeV1AdminAdapter.DiagnosticKeyObservation(
                    new LiteLlmAdminAdapter.NativeKey(fingerprint,"dw-diagnostic-"+check.get(),nativeExpiry),
                    new java.math.BigDecimal("0.10"),java.math.BigDecimal.ZERO)));}
                catch(RuntimeException error){failures.add(error instanceof EnterpriseException known?
                    "FIXTURE_KEY_OBSERVATION_"+known.code():"FIXTURE_KEY_OBSERVATION_"+error.getClass().getSimpleName());}
            };
            if(!admissionMode)observe.run();assertEquals(List.of(),failures,"Native Key prerequisite fixture must be readable before Electron launch");
            if(!workerMode)scheduler.scheduleAtFixedRate(observe,2,2,TimeUnit.SECONDS);
            var beans=new LinkedHashMap<String,Object>();
            beans.put("json",JSON);beans.put("instances",instances);beans.put("bootstrap",bootstrap);beans.put("delivery",delivery);
            beans.put("readiness",ready);beans.put("results",result);
            if(workerMode)beans.put("operations",operations);
            beans.put("holds",new DesktopNativeModelCheckHoldService(store,sessions));
            beans.put("confirmations",new DesktopNativeDiagnosticCaseConfirmationService(store,sessions));
            var application=new org.springframework.web.context.support.AnnotationConfigWebApplicationContext();
            application.getEnvironment().getPropertySources().addFirst(new org.springframework.core.env.MapPropertySource("diagnostic-workbench",Map.of(
                "enterprise.enabled","true","enterprise.ai.gateway.enabled","true","enterprise.ai.native-credential.enabled","true")));
            application.addBeanFactoryPostProcessor(factory->beans.forEach(factory::registerSingleton));application.register(HttpConfiguration.class);
            if(workerMode)application.register(NativeWorkerConfiguration.class);
            var factory=new org.springframework.boot.jetty.servlet.JettyServletWebServerFactory();factory.setAddress(InetAddress.getLoopbackAddress());factory.setPort(0);
            String token="fixture-session-"+uuid(),readyPath="/explicit-workbench-worker-ready/"+uuid();var published=new AtomicBoolean();
            var workerReadiness=new AtomicReference<Map<String,Object>>();
            var desktopObservation=new NativeDiagnosticHttpObservation(JSON);
            var server=factory.getWebServer(servletContext->{
                application.setServletContext(servletContext);
                var servlet=servletContext.addServlet("diagnostic-java",new org.springframework.web.servlet.DispatcherServlet(application));
                servlet.setLoadOnStartup(1);servlet.addMapping("/");
                servletContext.addFilter("safe-desktop-observation",desktopObservation).addMappingForUrlPatterns(EnumSet.of(jakarta.servlet.DispatcherType.REQUEST),false,"/*");
                var filter=servletContext.addFilter("explicit-login-fixture",new org.springframework.web.filter.OncePerRequestFilter(){
                    @Override protected void doFilterInternal(jakarta.servlet.http.HttpServletRequest request,jakarta.servlet.http.HttpServletResponse response,
                        jakarta.servlet.FilterChain chain) throws jakarta.servlet.ServletException,java.io.IOException {
                        String path=request.getServletPath();calls.computeIfAbsent(request.getMethod()+" "+path,ignored->new AtomicInteger()).incrementAndGet();
                        response.setHeader("Cache-Control","no-store");
                        if(workerMode&&path.equals(readyPath)&&"GET".equals(request.getMethod())) {
                            // Wait outside Main's bounded bootstrap request, like an admin waiting for CHECKING.
                            long started=System.nanoTime();
                            workerReadiness.set(Map.of("stage","ORIGINAL_ADMISSION","startedAt",Instant.now().toString()));
                            var currentWorker=application.getBean(AiOperationWorker.class);
                            if(admissionMode)try {
                                var accepted=admission.start(webActor,session,command,resolver,operations,currentWorker,ready);
                                operation.set(accepted.operationId());check.set(keys.get(operation.get()).original().diagnosticKey().checkId());
                            }catch(Exception error){
                                admission.recordFailure(error);
                                Files.writeString(Path.of("target/"+reportName+"-admission-failure.json"),JSON.write(admission.evidence()));
                                throw new java.io.IOException("Original admission failed",error);
                            }
                            long until=System.nanoTime()+TimeUnit.SECONDS.toNanos(40);
                            while(!"CHECKING".equals(jdbc.queryForObject("select phase from enterprise_ai_operation where id=?::uuid",String.class,operation.get()))
                                &&System.nanoTime()<until)try{Thread.sleep(25);}catch(InterruptedException interrupted){Thread.currentThread().interrupt();throw new java.io.IOException(interrupted);}
                            var state=jdbc.queryForMap("select state,phase,cleanup_state,error_code from enterprise_ai_operation where id=?::uuid",operation.get());
                            var observation=new LinkedHashMap<String,Object>(state);observation.put("elapsedMillis",TimeUnit.NANOSECONDS.toMillis(System.nanoTime()-started));
                            workerReadiness.set(observation);response.setStatus("CHECKING".equals(state.get("phase"))?200:503);
                            envelope(response,Map.of("ready","CHECKING".equals(state.get("phase")),"operationId",operation.get()));return;
                        }
                        if(path.equals("/desktop/auth/login")) {
                            var login=JSON.read(request.getReader().lines().collect(java.util.stream.Collectors.joining("\n")),Map.class);
                            if(!"diagnostic.workbench".equals(login.get("login"))||!"fixture-login-only".equals(login.get("password"))){response.setStatus(401);return;}
                            var value=new LinkedHashMap<String,Object>(auth(jdbc,session));value.put("token",token);value.put("user",user());
                            envelope(response,value);return;
                        }
                        if(!("Bearer "+token).equals(request.getHeader("Authorization"))){response.setStatus(401);return;}
                        if(path.equals("/desktop/auth/me")){var value=new LinkedHashMap<String,Object>(user());value.putAll(auth(jdbc,session));envelope(response,value);return;}
                        if(path.equals("/desktop/auth/logout")){envelope(response,Map.of());return;}
                        if(path.equals("/desktop/ai/models")){
                            var catalog=new LinkedHashMap<String,Object>(Map.of("schemaVersion",1,"enterpriseId",auth(jdbc,session).get("enterpriseId"),
                                "policyEpoch","1","catalogVersion","1","organizationVersion","1","models",List.of(),"reasonCodes",List.of(),
                                "observedAt",Instant.now().toString(),"runtimeQualified",false));
                            catalog.put("defaultModelId",null);envelope(response,catalog);return;
                        }
                        if(!workerMode&&path.equals("/desktop/ai/native-diagnostic-bootstrap")&&published.compareAndSet(false,true)) {
                            if(nativeMode) {
                                var work=operations.claim(UUID.randomUUID()).orElseThrow();
                                var lease=new AiOperationHandler.LeaseControl(){public void requireCurrent(){operations.requireLease(work);}public boolean renew(){return operations.renew(work);}};
                                assertNotNull(issuance.issue(work,lease).acknowledgement(),"Actual native diagnostic Key issuance must be acknowledged");
                                operations.finish(work,new AiOperationHandler.Transition(AiContracts.State.RUNNING,AiContracts.Phase.CHECK_READY,AiContracts.CleanupState.NOT_REQUIRED,null,null,false),()->{});
                                var next=operations.claim(UUID.randomUUID()).orElseThrow();
                                operations.finish(next,new AiOperationHandler.Transition(AiContracts.State.RUNNING,AiContracts.Phase.CHECKING,AiContracts.CleanupState.NOT_REQUIRED,null,null,false),()->{});
                            }else {
                                char[] copy=material.toCharArray();try{delivery.publish(operation.get(),copy);}finally{Arrays.fill(copy,'\0');}
                            }
                        }
                        chain.doFilter(request,response);
                    }});
                filter.addMappingForUrlPatterns(EnumSet.of(jakarta.servlet.DispatcherType.REQUEST),false,"/*");
            });
            try {
                server.start();
                Path input=root.resolve("desktop.json"),nodeReport=Path.of("target/"+reportName+"-node.json").toAbsolutePath();
                Files.writeString(input,JSON.write(Map.of("baseUrl","http://127.0.0.1:"+server.getPort(),"operationId",operation.get(),
                    "login","diagnostic.workbench","caPath",tls.root.resolve("ca.crt").toString(),"realNativeMode",nativeMode,"originalAdmissionMode",admissionMode,
                    "workerReadyUrl",workerMode?"http://127.0.0.1:"+server.getPort()+readyPath:"")),StandardCharsets.UTF_8,
                    StandardOpenOption.CREATE_NEW);
                Files.setPosixFilePermissions(input,PosixFilePermissions.fromString("rw-------"));
                var builder=new ProcessBuilder(System.getProperty("daswork.native.desktop-java.node","node"),"scripts/verify-workbench-native-diagnostic.mjs")
                    .directory(Path.of("../../../desktop-app").toAbsolutePath().normalize().toFile()).redirectErrorStream(true)
                    .redirectOutput(Path.of("target/"+reportName+"-node.log").toFile());
                builder.environment().put("DASWORK_NATIVE_DIAGNOSTIC_JAVA_CONFIG",input.toString());
                builder.environment().put("DASWORK_NATIVE_DIAGNOSTIC_REPORT",nodeReport.toString());
                builder.environment().put("DASWORK_NATIVE_DIAGNOSTIC_SCREENSHOT",Path.of("target/"+reportName+"-failure.png").toAbsolutePath().toString());
                var child=builder.start();
                try{assertTrue(child.waitFor(180,TimeUnit.SECONDS),"Owned Electron diagnostic verifier did not finish");}
                finally{if(child.isAlive()){child.destroy();if(!child.waitFor(5,TimeUnit.SECONDS))child.destroyForcibly();}}
                var node=JSON.read(Files.readString(nodeReport),Map.class);
                if(workerMode&&child.exitValue()!=0&&jdbc.queryForObject("select count(*) from enterprise_ai_operation where id=?::uuid",Integer.class,operation.get())==1) {
                    long until=System.nanoTime()+TimeUnit.SECONDS.toNanos(25);
                    while(!"CONFIRMED".equals(jdbc.queryForObject("select cleanup_state from enterprise_ai_operation where id=?::uuid",String.class,operation.get()))
                        &&System.nanoTime()<until)Thread.sleep(50);
                }
                var evidence=new LinkedHashMap<String,Object>();evidence.put("node",node);evidence.put("javaHttpCalls",calls);
                evidence.put("desktopHoldHttpCalls",desktopObservation.records());
                evidence.put("transactionFailures",transactionFailures);
                evidence.put("gatewayCalls",gatewayCalls);evidence.put("fixtureFailures",failures);evidence.put("pgContainerId",compose==null?postgres.getContainerId():compose.container("postgres"));
                evidence.put("redisContainerId",compose==null?redis.getContainerId():compose.container("redis"));evidence.put("schemaHistoryCount",jdbc.queryForObject("select count(*) from enterprise_schema_history",Integer.class));
                evidence.put("realNativeMode",nativeMode);
                evidence.put("productionWorkerMode",workerMode);
                evidence.put("productionSubjectResolverMode",subjectMode);
                evidence.put("actualDockerDirectIngressMode",ingressMode);
                evidence.put("actualLinuxEnginePidMode",pidMode);
                evidence.put("actualNativeConfigurationObservationMode",configurationMode);
                evidence.put("originalAdmissionMode",admissionMode);
                if(admissionMode)evidence.put("originalAdmission",admission.evidence());
                if(activationMode)evidence.put("actualActivation",activation.evidence());
                if(employeeMode)evidence.put("actualEmployee",employee.evidence());
                if(subjectMode)evidence.put("diagnosticSubjectResolution",resolved);
                evidence.put("nativeRequestHolds",jdbc.queryForList("select id::text,observed_at::text,expires_at::text from enterprise_ai_native_model_check_request_hold where operation_id=?::uuid order by observed_at",operation.get()));
                evidence.put("nativeCallClaims",jdbc.queryForList("select case_id,ordinal from enterprise_ai_native_model_check_call_claim where operation_id=?::uuid order by ordinal",operation.get()));
                if(workerMode) {
                    evidence.put("workerReadiness",workerReadiness.get());
                    evidence.put("observedOperations",jdbc.queryForList("select id::text,state,phase,cleanup_state,error_code from enterprise_ai_operation order by created_at"));
                    if(jdbc.queryForObject("select count(*) from enterprise_ai_operation where id=?::uuid",Integer.class,operation.get())==1)
                        evidence.put("operationLifecycle",jdbc.queryForMap("select state,phase,cleanup_state,error_code from enterprise_ai_operation where id=?::uuid",operation.get()));
                }
                if(nativeMode)evidence.put("nativeRuntime",nativeRuntime.get().evidence());
                Files.writeString(Path.of("target/"+reportName+".json"),JSON.write(evidence));
                assertEquals(0,child.exitValue(),"Read target/"+reportName+"-node.log and report");
                assertEquals(List.of(),failures);assertEquals("PASSED",node.get("status"));assertEquals(true,node.get("resourcesClosed"));
                assertEquals(7,gatewayCalls.size());
                assertEquals("CLAIMED",jdbc.queryForObject("select state from enterprise_ai_native_model_check_key_delivery",String.class));
                assertEquals(7,jdbc.queryForObject("select count(*) from enterprise_ai_native_model_check_case_confirmation",Integer.class));
                assertEquals(7,jdbc.queryForObject("select count(*) from enterprise_ai_native_model_check_call_claim",Integer.class));
                assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_ai_native_model_check_result",Integer.class));
                assertEquals("PASSED",result.view(operation.get()).state());assertFalse(result.view(operation.get()).productionQualified());
                assertEquals(1,calls.get("POST /desktop/ai/native-diagnostic-keys/"+operation.get()+":claim").get());
                assertEquals(1,calls.get("POST /desktop/ai/native-diagnostic-results/"+operation.get()).get());
                assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_ai_execution_instance",Integer.class));
                assertTrue(jdbc.queryForObject("select count(*) from enterprise_ai_native_diagnostic_readiness where state='READY'",Integer.class)>0);
                assertFalse(client.getBucket("enterprise:ai-native-diagnostic-delivery:"+operation.get()).isExists());
                if(workerMode) {
                    try {
                        long until=System.nanoTime()+TimeUnit.SECONDS.toNanos(25);
                        while("RUNNING".equals(jdbc.queryForObject("select state from enterprise_ai_operation where id=?::uuid",String.class,operation.get()))
                            &&System.nanoTime()<until)Thread.sleep(50);
                        var lifecycle=jdbc.queryForMap("select state,phase,cleanup_state,error_code from enterprise_ai_operation where id=?::uuid",operation.get());
                        evidence.put("operationLifecycle",lifecycle);
                        assertEquals("SUCCEEDED",lifecycle.get("state"));assertEquals("CLEANUP",lifecycle.get("phase"));
                        assertEquals("CONFIRMED",lifecycle.get("cleanup_state"));assertNull(lifecycle.get("error_code"));
                        assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_ai_native_model_check_key_cleanup_claim where operation_id=?::uuid and sender_event_id is not null and sender_worker_id is not null",Integer.class,operation.get()));
                        assertEquals("MISSING",keys.get(operation.get()).observations().getLast().visibility());
                        assertTrue(nativeRuntime.get().admin().observeDiagnostic(keys.get(operation.get()).original().diagnosticKey()).isEmpty());
                        var checks=new NativeModelCheckReadService(store,operations,keys,result);
                        var feeReads=new NativeModelCheckSpendLogReadService(store,sessions,checks,keys,
                            dependencies.getBeanProvider(NativeV1AdminAdapter.class),new NativeModelCheckFeeJournal(store,sessions));
                        var feeSource=new NativeModelQualificationFeeSource(store,JSON,dependencies.getBeanProvider(NativeV1AdminAdapter.class));
                        var binding=JSON.read(jdbc.queryForObject("select qualification_binding::text from enterprise_ai_native_model_check_intent where operation_id=?::uuid",String.class,operation.get()),AiModelQualification.Binding.class);
                        var original=result.original(operation.get());
                        var checkSource=new NativeModelQualificationEvidence.Check(binding,check.get(),operation.get(),
                            keys.get(operation.get()).original().effectiveCostDigest(),original.receipt().payloadSha256());
                        assertFalse(feeSource.evaluate(checkSource).verified(),"No fee source may pass before native readback");
                        var readings=new ArrayList<NativeModelCheckSpendLogReadService.Observation>();
                        evidence.put("feeReadings",readings);
                        long feeUntil=System.nanoTime()+TimeUnit.SECONDS.toNanos(75);
                        for(var call:checks.read(webActor,operation.get()).callClaims()) {
                            NativeModelCheckSpendLogReadService.Observation reading;
                            do {
                                reading=feeReads.refresh(webActor,operation.get(),call.caseId());readings.add(reading);
                                if(!"PRESENT".equals(reading.state()))Thread.sleep(1000);
                            }while(!"PRESENT".equals(reading.state())&&System.nanoTime()<feeUntil);
                            assertEquals("PRESENT",reading.state(),"Native fee missing for original case "+call.caseId());
                            assertEquals("success",reading.nativeStatus());assertEquals("UNVERIFIED",reading.currencyEvidence());
                        }
                        var verified=feeSource.evaluate(checkSource);evidence.put("feeSource",verified);
                        assertTrue(verified.verified(),"All seven original fees must pass the production FEES authority");
                        if(admissionMode)admission.evaluate(checkSource);
                        if(activationMode)activation.run(webActor,session,operations,checkSource);
                        if(employeeMode){
                            employee.run(webActor,activation,nativeRuntime.get(),tls,client,root);
                            assertEquals(7+employee.expectedRequests(),gatewayCalls.size(),"Employee recovery or rotation must not create extra supplier calls");
                        }
                        assertFalse(result.view(operation.get()).productionQualified(),"Local synthetic fees never grant full business qualification");
                    }finally {
                        // Persist already collected facts before optional external recollection can fail or stall.
                        if(employeeMode)evidence.put("actualEmployee",employee.evidence());
                        evidence.put("jdbcObservation",jdbcObservation.snapshot());
                        Files.writeString(Path.of("target/"+reportName+".json"),JSON.write(evidence));
                        try {evidence.put("nativeRuntime",nativeRuntime.get().evidence());}
                        catch(Exception|AssertionError failure){
                            evidence.put("finalRuntimeObservationFailure",NativeDiagnosticWorkbenchAdmission.failureMetadata(failure));
                            throw failure;
                        }finally{
                            evidence.put("jdbcObservation",jdbcObservation.snapshot());
                            Files.writeString(Path.of("target/"+reportName+".json"),JSON.write(evidence));
                        }
                    }
                }else if(nativeMode) {
                    var original=keys.get(operation.get());
                    assertTrue(nativeRuntime.get().admin().deleteDiagnostic(original.original().diagnosticKey(),original.acknowledgement().fingerprint()));
                    assertTrue(nativeRuntime.get().admin().observeDiagnostic(original.original().diagnosticKey()).isEmpty());
                }
            }finally{server.stop();application.close();}
        }finally {
            if(nativeRuntime.get()!=null)nativeRuntime.get().close();
            if(ownedGateway.get()!=null)ownedGateway.get().stop(0);
            scheduler.shutdownNow();network.shutdownNow();client.shutdown(0,2,TimeUnit.SECONDS);
            try(var files=Files.walk(root)){for(var file:files.sorted(Comparator.reverseOrder()).toList())Files.deleteIfExists(file);}
        }
    }

    private static Map<String,Object> user(){return Map.of("id","1","login","diagnostic.workbench","name","隔离诊断管理员",
        "role","ENTERPRISE_ADMIN","state","ACTIVE","version",1);}
    private static Map<String,Object> auth(JdbcTemplate jdbc,String session){
        var row=jdbc.queryForMap("select ref,instance_id,expires_at from enterprise_ai_desktop_session where ref=?::uuid",session);
        String enterprise=jdbc.queryForObject("select public_id::text from enterprise_ai_desktop_identity where instance_id=1",String.class);
        return Map.of("sessionRef",session,"enterpriseId",enterprise,"purpose","NORMAL","expiresAt",EnterpriseStore.instant(row.get("expires_at")).toString());
    }
    private static void envelope(jakarta.servlet.http.HttpServletResponse response,Object value) throws java.io.IOException {
        response.setContentType("application/json");response.getWriter().write(JSON.write(Map.of("code",200,"msg","操作成功","data",value)));
    }
    private static SSLContext serverTls(DeploymentTestTls tls) throws Exception {
        var keys=KeyStore.getInstance("PKCS12");try(var stream=Files.newInputStream(tls.server)){keys.load(stream,tls.password.toCharArray());}
        var managers=KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm());managers.init(keys,tls.password.toCharArray());
        var context=SSLContext.getInstance("TLS");context.init(managers.getKeyManagers(),null,new java.security.SecureRandom());return context;
    }
    private static void respond(com.sun.net.httpserver.HttpExchange exchange,int status,String value) throws java.io.IOException {
        byte[] bytes=value.getBytes(StandardCharsets.UTF_8);exchange.getResponseHeaders().set("Content-Type","application/json");
        exchange.sendResponseHeaders(status,bytes.length);exchange.getResponseBody().write(bytes);exchange.close();
    }
    private static String response(Map<?,?> body,String caseId,AtomicReference<String> memory) {
        var input=(List<?>)body.get("input");String text=input.stream().map(JSON::map).filter(item->"user".equals(item.get("role")))
            .flatMap(item->((List<?>)item.get("content")).stream()).map(JSON::map).map(item->Objects.toString(item.get("text"),"")).collect(java.util.stream.Collectors.joining("\n"));
        Map<String,Object> item;
        if(List.of("employee_rotation_first","employee_rotation_middle").contains(caseId)) {
            if("employee_rotation_middle".equals(caseId)){
                var outputs=input.stream().map(JSON::map).filter(value->"function_call_output".equals(value.get("type"))).toList();
                assertEquals(1,outputs.size());assertTrue(JSON.write(outputs.getFirst().get("output")).contains("NATIVE_ROTATION_TOOL_OK"));
            }
            var tool=((List<?>)body.get("tools")).stream().map(JSON::map).filter(value->List.of("shell_command","shell","exec_command").contains(value.get("name"))).findFirst().orElseThrow();
            String command="printf 'NATIVE_ROTATION_TOOL_OK\\n'";
            var arguments=new LinkedHashMap<String,Object>();
            if("exec_command".equals(tool.get("name"))){arguments.put("cmd",command);arguments.put("login",false);arguments.put("max_output_tokens",1000);}
            else {
                var properties=JSON.map(JSON.map(tool.get("parameters")).get("properties"));
                arguments.put("command","array".equals(JSON.map(properties.get("command")).get("type"))?List.of("/bin/sh","-c",command):command);
            }
            arguments.put("sandbox_permissions","require_escalated");arguments.put("justification","Verify the disposable local rotation fixture command once.");
            item=Map.of("type","function_call","id","fc-"+uuid(),"status","completed","call_id","call-"+uuid(),"name",tool.get("name"),"arguments",JSON.write(arguments));
        }else if("tools_request".equals(caseId)) {
            assertTrue(JSON.write(body.get("tools")).contains("native_diagnostic_echo"));
            item=Map.of("type","function_call","id","fc-"+uuid(),"status","completed","call_id","call-"+uuid(),"namespace","daswork_app","name","native_diagnostic_echo",
                "arguments",JSON.write(Map.of("challenge",extract(text,"challenge ([a-f0-9-]{36})"))));
        }else {
            String output=switch(caseId){
                case "connection" -> extract(text,"(DASWORK_CONNECTION_[a-f0-9-]{36})");
                case "chinese" -> extract(text,"(中文诊断通过_[a-f0-9-]{36})");
                case "tools_result" -> {
                    var outputs=input.stream().map(JSON::map).filter(value->"function_call_output".equals(value.get("type"))).toList();
                    assertEquals(1,outputs.size());yield extract(JSON.write(outputs.getFirst().get("output")),"([a-f0-9-]{36})");
                }
                case "multi_turn_first" -> {memory.set(extract(text,"Remember the diagnostic secret ([a-f0-9-]{36})"));yield "MEMORY_SAVED";}
                case "multi_turn_second" -> {assertNotNull(memory.get());assertTrue(text.contains(memory.get()));yield memory.get();}
                case "streaming" -> extract(text,"(DASWORK_STREAM_[a-f0-9-]{36})");
                case "employee" -> {
                    if(Boolean.getBoolean("daswork.native.desktop-diagnostic-git-commit")) {
                        assertTrue(text.contains("Generate one concise Git commit subject"));
                        yield "Update notes";
                    }
                    yield "真实员工联调回复";
                }
                case "employee_rotation_final" -> {
                    var outputs=input.stream().map(JSON::map).filter(value->"function_call_output".equals(value.get("type"))).toList();
                    assertEquals(Boolean.getBoolean("daswork.native.desktop-diagnostic-rotation-chain")?2:1,outputs.size());
                    assertTrue(outputs.stream().allMatch(value->JSON.write(value.get("output")).contains("NATIVE_ROTATION_TOOL_OK")));
                    yield "真实员工联调回复";
                }
                default -> throw new IllegalStateException("Unexpected diagnostic case");
            };
            item=Map.of("type","message","id","message-"+uuid(),"status","completed","role","assistant","content",List.of(Map.of("type","output_text","text",output,"annotations",List.of())));
        }
        return responseEvents(body,item,20,"streaming".equals(caseId));
    }
    static String responseEvents(Map<?,?> body,Map<String,Object> item,int inputTokens){return responseEvents(body,item,inputTokens,false);}
    private static String responseEvents(Map<?,?> body,Map<String,Object> item,int inputTokens,boolean streaming) {
        String id="response-"+uuid();var events=new StringBuilder();int sequence=0;
        var response=new LinkedHashMap<String,Object>();response.put("id",id);response.put("object","response");
        response.put("created_at",Instant.now().getEpochSecond());response.put("model",body.get("model"));
        response.put("status","in_progress");response.put("output",List.of());response.put("parallel_tool_calls",true);
        response.put("tool_choice","auto");response.put("tools",List.of());
        events.append(event("response.created",Map.of("response",new LinkedHashMap<>(response)),sequence++));
        var added=new LinkedHashMap<String,Object>(item);
        if(streaming)added.put("content",List.of());
        events.append(event("response.output_item.added",Map.of("output_index",0,"item",added),sequence++));
        if(streaming) {
            String value=JSON.map(((List<?>)item.get("content")).getFirst()).get("text").toString();
            for(String delta:List.of(value.substring(0,10),value.substring(10)))events.append(event("response.output_text.delta",
                Map.of("item_id",item.get("id"),"output_index",0,"content_index",0,"delta",delta),sequence++));
        }
        events.append(event("response.output_item.done",Map.of("output_index",0,"item",item),sequence++));
        response.put("status","completed");response.put("output",List.of(item));
        response.put("usage",Map.of("input_tokens",inputTokens,"output_tokens",5,"total_tokens",inputTokens+5,
            "input_tokens_details",Map.of("cached_tokens",0),"output_tokens_details",Map.of("reasoning_tokens",0)));
        events.append(event("response.completed",Map.of("response",response),sequence));
        return events.toString();
    }
    private static void streamLongResponse(com.sun.net.httpserver.HttpExchange exchange,String response) throws Exception {
        var original=Arrays.stream(response.split("\n\n")).filter(value->!value.isBlank())
            .map(value->JSON.read(value.substring(value.indexOf("data: ")+6),Map.class)).toList();
        var created=JSON.map(original.getFirst().get("response"));var completed=new LinkedHashMap<>(JSON.map(original.getLast().get("response")));
        var tool=JSON.map(original.get(1).get("item"));String messageId="message-"+uuid();int sequence=0;
        var message=new LinkedHashMap<String,Object>();message.put("type","message");message.put("id",messageId);
        message.put("status","in_progress");message.put("role","assistant");message.put("content",List.of());
        var output=exchange.getResponseBody();
        output.write(event("response.created",Map.of("response",created),sequence++).getBytes(StandardCharsets.UTF_8));
        output.write(event("response.output_item.added",Map.of("output_index",0,"item",new LinkedHashMap<>(message)),sequence++).getBytes(StandardCharsets.UTF_8));
        output.write(event("response.content_part.added",Map.of("item_id",messageId,"output_index",0,"content_index",0,
            "part",Map.of("type","output_text","text","","annotations",List.of())),sequence++).getBytes(StandardCharsets.UTF_8));
        // Real text deltas keep the existing inactivity watchdog active during the actual 310-second request.
        long until=System.nanoTime()+TimeUnit.SECONDS.toNanos(310);var text=new StringBuilder();
        while(System.nanoTime()<until) {
            String delta="处理中。";text.append(delta);
            output.write(event("response.output_text.delta",Map.of("item_id",messageId,"output_index",0,"content_index",0,"delta",delta),sequence++).getBytes(StandardCharsets.UTF_8));
            output.flush();Thread.sleep(5000);
        }
        var part=Map.of("type","output_text","text",text.toString(),"annotations",List.of());
        output.write(event("response.output_text.done",Map.of("item_id",messageId,"output_index",0,"content_index",0,"text",text.toString()),sequence++).getBytes(StandardCharsets.UTF_8));
        output.write(event("response.content_part.done",Map.of("item_id",messageId,"output_index",0,"content_index",0,"part",part),sequence++).getBytes(StandardCharsets.UTF_8));
        message.put("content",List.of(part));message.put("status","completed");
        output.write(event("response.output_item.done",Map.of("output_index",0,"item",message),sequence++).getBytes(StandardCharsets.UTF_8));
        output.write(event("response.output_item.added",Map.of("output_index",1,"item",tool),sequence++).getBytes(StandardCharsets.UTF_8));
        output.write(event("response.output_item.done",Map.of("output_index",1,"item",tool),sequence++).getBytes(StandardCharsets.UTF_8));
        completed.put("output",List.of(message,tool));
        output.write(event("response.completed",Map.of("response",completed),sequence).getBytes(StandardCharsets.UTF_8));output.flush();
    }
    private static String extract(String text,String pattern){var match=Pattern.compile(pattern).matcher(text);assertTrue(match.find(),"Original diagnostic prompt/output unavailable");return match.group(1);}
    private static String event(String type,Map<String,Object> data,int sequence){var value=new LinkedHashMap<String,Object>(data);value.put("type",type);value.put("sequence_number",sequence);return "event: "+type+"\ndata: "+JSON.write(value)+"\n\n";}
    private static String uuid(){return UUID.randomUUID().toString();}

    /** Only accepted check/native source prerequisites are synthetic. All execution writes retain the production guards. */
    private static NativeDiagnosticSubjectResolver provisionSubjects(EnterpriseStore store,EnterpriseActor actor,
        NativeDiagnosticWorkbenchRuntime runtime,Path root) throws Exception {
        var jdbc=store.jdbc();
        jdbc.update("insert into sys_dept(dept_id,parent_id,ancestors,dept_name,dept_code) values(101,100,'0,100','parent','PARENT'),(102,101,'0,100,101','leaf','LEAF')");
        var subjects=new NativeSubjectService(store,JSON,runtime.admin());
        var planned=subjects.plan(actor,uuid(),NativeV1Contracts.Subject.ORGANIZATION,1,new java.math.BigDecimal("100.00"),"本机 Compose 企业预算联验");
        var organization=subjects.provision(actor,planned.id());assertEquals("VERIFIED",organization.state());
        for(long department:List.of(100L,101L,102L)) {
            var mapping=subjects.plan(actor,uuid(),NativeV1Contracts.Subject.DEPARTMENT,department,
                new java.math.BigDecimal("100.00"),"本机 Compose 完整部门预算路径联验");
            assertEquals("VERIFIED",subjects.provision(actor,mapping.id()).state());
        }
        assertEquals(4,jdbc.queryForObject("select count(*) from enterprise_ai_native_subject where state='VERIFIED'",Integer.class));
        assertEquals(11,jdbc.queryForObject("select count(*) from enterprise_ai_native_write where state='OBSERVED'",Integer.class));
        String user="dw-diagnostic-user-workbench",team="dw-diagnostic-team-workbench";
        runtime.provisionDiagnosticPrincipal(organization.nativeId(),user,team);
        Path file=root.resolve("diagnostic-subject.json");
        Files.writeString(file,JSON.write(new NativeDiagnosticSubjectPin.Document(1,"DASWORK_LITELLM_DIAGNOSTIC_SUBJECT_V1",
            102,organization.nativeId(),user,team,new java.math.BigDecimal("0.10"))));
        Files.setPosixFilePermissions(file,PosixFilePermissions.fromString("rw-------"));
        var pin=NativeDiagnosticSubjectPin.load(file.toString(),ExecutionProof.hash(Files.readAllBytes(file)),JSON);
        return new NativeDiagnosticSubjectResolver(store,subjects,runtime.admin(),pin);
    }

    private static void seedBaseline(EnterpriseStore store,String session,String deployment,boolean nativeMode) {
        var jdbc=store.jdbc();
        jdbc.update("insert into sys_dept(dept_id,parent_id,ancestors,dept_name,dept_code) values(100,0,'0','root','ROOT') on conflict do nothing");
        jdbc.update("update enterprise_instance set state='READY',root_dept_id=100 where id=1");
        jdbc.update("insert into sys_user(user_id,user_name,nick_name,account_status,status,del_flag) values(1,'diagnostic.workbench','Admin','ACTIVE','0','0') on conflict(user_id) do update set user_name='diagnostic.workbench',account_status='ACTIVE',auth_version=1,status='0',del_flag='0',credential_kind=null");
        jdbc.update("insert into sys_user_role(user_id,role_id) select 1,role_id from sys_role where role_key='ENTERPRISE_ADMIN' on conflict do nothing");
        store.tx(()->{
            jdbc.execute("set local session_replication_role=replica");
            jdbc.update("insert into enterprise_ai_provider(id,name,current_config_version,current_credential_version,state) values(20,'diagnostic fixture',1,1,'ENABLED')");
            jdbc.update("insert into enterprise_ai_provider_config_revision(provider_id,revision,protocol_profile_id,endpoint) values(20,1,'OPENAI_CHAT_COMPLETIONS_V1','https://provider.invalid/v1')");
            jdbc.update("insert into enterprise_ai_model(id,alias,display_name) values(100,'diagnostic-fixture','Diagnostic fixture')");
            jdbc.update("insert into enterprise_ai_model_revision(model_id,revision,provider_id,provider_config_version,config_digest,snapshot) values(100,1,20,1,repeat('c',64),'{}')");
            jdbc.update("insert into enterprise_ai_price_revision(id,model_id,revision,model_revision,currency,effective_at,snapshot,cost_source) values(1001,100,1,1,'CNY',now(),'{}','LITELLM_NATIVE')");
            jdbc.update("""
                insert into enterprise_ai_native_model_revision(model_id,model_revision,price_revision,deployment_id,route,
                    cost_catalog_id,cost_catalog_version,cost_catalog_digest,effective_cost_digest,effective_cost_snapshot,currency)
                values(100,1,1,?::uuid,'dw-model-100-r1-p1',?,?,?,?,?::jsonb,'CNY')
                """,deployment,Boolean.getBoolean("daswork.native.desktop-diagnostic-configuration")?NativeCostSchema.CATALOG_ID:"fixture",
                Boolean.getBoolean("daswork.native.desktop-diagnostic-configuration")?NativeCostSchema.CATALOG_VERSION:"1",
                Boolean.getBoolean("daswork.native.desktop-diagnostic-configuration")?NativeCostSchema.CATALOG_SHA256:"d".repeat(64),
                diagnosticCostDigest(),Boolean.getBoolean("daswork.native.desktop-diagnostic-configuration")?
                    NativeCostSchema.writeValues(NativeDiagnosticWorkbenchConfiguration.cost().pricing()):"{\"input_cost_per_token\":0.000001}");
            jdbc.update("insert into enterprise_ai_native_model_credential(model_id,model_revision,price_revision,provider_id,credential_version,credential_operation_id) values(100,1,1,20,1,?::uuid)",uuid());
            if(nativeMode) {
                String creatorCommand=uuid();
                jdbc.update("""
                    insert into enterprise_ai_native_model_intent(operation_id,origin_command_id,actor_id,model_id,model_revision,
                        price_revision,expected_model_version,specification_version,specification_digest,send_state,send_claim,
                        sender_event_id,sender_worker_id,sender_fence,sender_operation_version,sender_command_id,sender_actor_id,
                        sender_auth_version,sender_session_ref,claimed_at,write_ack_at)
                    values(?::uuid,?,1,100,1,1,1,'NATIVE_MODEL_SPEC_V1',repeat('f',64),'SEND_CLAIMED',?::uuid,
                        ?::uuid,?::uuid,1,1,?,1,1,?::uuid,now(),now())
                    """,uuid(),creatorCommand,uuid(),uuid(),uuid(),creatorCommand,session);
            }
            return null;
        });
    }
    private static void seedAcceptedCheck(EnterpriseStore store,String operation,String check,String session,String command,String deployment,
        String fingerprint,Instant expiry,boolean nativeMode,NativeDiagnosticSubjectResolver.Resolution resolved) {
        var jdbc=store.jdbc();
        store.tx(()->{
            jdbc.execute("set local session_replication_role=replica");
            jdbc.update("insert into enterprise_ai_origin_session(ref,token_fingerprint,actor_id,auth_version,expires_at,last_activity) values(?::uuid,repeat('b',64),1,1,now()+interval '5 minutes',now())",session);
            jdbc.update("insert into enterprise_command(command_id,actor_id,command_type,target,request_hash,result) values(?,1,'AI_NATIVE_MODEL_CHECK','100',repeat('a',64),jsonb_build_object('operationId',?::text))",command,operation);
            jdbc.update("""
                insert into enterprise_ai_operation(id,origin_command_id,actor_id,actor_login,actor_auth_version,origin_session_ref,
                    kind,target_type,target_id,desired_revision,state,phase,intent,execution_backend)
                values(?::uuid,?,1,'diagnostic.workbench',1,?::uuid,'MODEL_CHECK','MODEL',100,1,'RUNNING',?,
                    jsonb_build_object('modelId','100','modelRevision','1','priceRevision','1','checkId',?::text,'baseVersion','1'),'LITELLM_DB_API')
                """,operation,command,session,nativeMode?"CHECK_DEPLOYING":"CHECKING",check);
            jdbc.update("""
                insert into enterprise_ai_native_model_check_intent(operation_id,check_id,origin_command_id,actor_id,model_id,
                    model_revision,price_revision,expected_model_version,deployment_id,config_digest,effective_cost_digest,
                    suite_id,suite_version,diagnostic_organization_id,diagnostic_user_id,diagnostic_team_id,ancestry_tags,
                    organization_version,policy_epoch,max_calls,max_budget,expires_at,diagnostic_protocol,diagnostic_source_sha256,
                    diagnostic_budget_path_sha256,qualification_binding)
                values(?::uuid,?::uuid,?,1,100,1,1,1,?::uuid,repeat('c',64),?,'main-client-appserver','1',
                    ?,?,?,?::jsonb,?,?,7,0.10,?::timestamptz,'RESPONSES',
                    ?,?,enterprise_ai_native_model_business_binding(100,1,1))
                """,operation,check,command,deployment,diagnosticCostDigest(),resolved.binding().organizationId(),resolved.binding().userId(),resolved.binding().teamId(),
                    JSON.write(resolved.binding().ancestorTags()),resolved.binding().organizationVersion(),resolved.binding().policyEpoch(),
                    expiry.plusSeconds(5).toString(),resolved.sourceSha256(),nativeMode?resolved.budgetPathSha256():"b".repeat(64));
            if(nativeMode) {
                jdbc.update("insert into enterprise_ai_integration_outbox(id,operation_id,aggregate_version,event_type) values(?::uuid,?::uuid,1,'EXECUTE')",uuid(),operation);
            }else {
            String send=uuid();
            jdbc.update("""
                insert into enterprise_ai_native_model_check_key_claim(operation_id,send_claim,sender_event_id,sender_worker_id,
                    sender_fence,sender_operation_version,sender_command_id,sender_actor_id,sender_auth_version,sender_session_ref)
                values(?::uuid,?::uuid,?::uuid,?::uuid,1,1,?,1,1,?::uuid)
                """,operation,send,uuid(),uuid(),command,session);
            jdbc.update("insert into enterprise_ai_native_model_check_key_ack(operation_id,send_claim,fingerprint,native_expires_at) values(?::uuid,?::uuid,?,?::timestamptz)",operation,send,fingerprint,expiry.toString());
            }
            jdbc.update("""
                insert into enterprise_ai_desktop_session(ref,instance_id,token_fingerprint,actor_id,auth_version,
                    credential_generation,purpose,issued_at,expires_at)
                values(?::uuid,1,repeat('8',64),1,1,0,'NORMAL',now(),now()+interval '5 minutes')
                """,session);
            return null;
        });
    }

    private static void seedAuthenticationSessions(EnterpriseStore store,String session) {
        store.tx(()->{
            store.jdbc().update("insert into enterprise_ai_origin_session(ref,token_fingerprint,actor_id,auth_version,expires_at,last_activity) values(?::uuid,repeat('b',64),1,1,now()+interval '5 minutes',now())",session);
            store.jdbc().update("""
                insert into enterprise_ai_desktop_session(ref,instance_id,token_fingerprint,actor_id,auth_version,
                    credential_generation,purpose,issued_at,expires_at)
                values(?::uuid,1,repeat('8',64),1,1,0,'NORMAL',now(),now()+interval '5 minutes')
                """,session);return null;
        });
    }

    private static String diagnosticCostDigest(){return Boolean.getBoolean("daswork.native.desktop-diagnostic-configuration")?
        NativeDiagnosticWorkbenchConfiguration.cost().effectiveDigest():"e".repeat(64);}

    @org.springframework.boot.test.context.TestConfiguration(proxyBeanMethods=false)
    @org.springframework.web.servlet.config.annotation.EnableWebMvc
    @org.springframework.context.annotation.Import({ExecutionInstanceController.class,DesktopNativeDiagnosticBootstrapController.class,
        DesktopNativeDiagnosticKeyController.class,DesktopNativeModelCheckHoldController.class,DesktopNativeDiagnosticCaseConfirmationController.class,
        DesktopNativeDiagnosticResultController.class,DesktopNativeDiagnosticReadinessController.class,EnterpriseGateConfig.Errors.class})
    static class HttpConfiguration { }

    @org.springframework.boot.test.context.TestConfiguration(proxyBeanMethods=false)
    static class NativeWorkerConfiguration {
        @org.springframework.context.annotation.Bean
        @org.springframework.context.annotation.Lazy
        AiOperationWorker nativeDiagnosticWorker(AiOperationService operations){return new AiOperationWorker(operations);}
    }
}
