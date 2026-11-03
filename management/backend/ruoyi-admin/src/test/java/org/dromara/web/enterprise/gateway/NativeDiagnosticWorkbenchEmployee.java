package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.command.CommandDigest;
import org.dromara.web.enterprise.deployment.DeploymentTestTls;
import org.dromara.web.enterprise.execution.*;
import org.dromara.web.enterprise.integration.*;
import org.dromara.web.enterprise.model.*;
import org.redisson.api.RedissonClient;
import org.springframework.beans.factory.support.DefaultListableBeanFactory;
import tools.jackson.databind.json.JsonMapper;

import java.net.InetAddress;
import java.nio.file.*;
import java.nio.file.attribute.PosixFilePermissions;
import java.util.*;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.Executors;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.atomic.AtomicReference;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

/** Ordinary employee, actual business services and native Key; authentication and supplier/CNY inputs remain local fixtures. */
final class NativeDiagnosticWorkbenchEmployee {
    /** Only explicit executor shutdown interruptions are cleanup, never an operational refresh failure. */
    static boolean shutdownInterruption(boolean stopping,Throwable failure){
        if(!stopping)return false;
        var seen=java.util.Collections.newSetFromMap(new java.util.IdentityHashMap<Throwable,Boolean>());
        for(Throwable cause=failure;cause!=null&&seen.add(cause);cause=cause.getCause())
            if(cause instanceof InterruptedException||cause instanceof java.nio.channels.ClosedByInterruptException)return true;
        return false;
    }
    private final EnterpriseStore store;
    private final AiJson json;
    private final HistoricalGatewayRequestHoldFixture holds;
    private HistoricalNativeRequestRegistrationFixture registrations;
    private HistoricalNativeRequestAdmissionFixture admissions;
    private final AtomicReference<GatewayRequestHoldStore.Authority> authority=new AtomicReference<>();
    private final Map<String,Object> evidence=new LinkedHashMap<>();
    private final List<Map<String,Object>> authorityFailures=new CopyOnWriteArrayList<>();
    private final List<Map<String,Object>> qualificationDenials=new CopyOnWriteArrayList<>();
    private volatile boolean running;
    private final boolean rotation=Boolean.getBoolean("daswork.native.desktop-diagnostic-rotation");
    private final boolean successorChain=Boolean.getBoolean("daswork.native.desktop-diagnostic-rotation-chain");
    private final boolean atomicAdmission=Boolean.getBoolean("daswork.native.desktop-diagnostic-atomic-admission");
    private final NativeWorkbenchEntryProvider entries;

    NativeDiagnosticWorkbenchEmployee(EnterpriseStore store,AiJson json,GatewayServiceIdentity identities) {
        this.store=store;this.json=json;entries=new NativeWorkbenchEntryProvider(json);
        assertFalse(entries.enabled()&&(rotation||Boolean.getBoolean("daswork.native.desktop-diagnostic-git-commit")),"Entry probes are separate from rotation and Git probes");
        assertFalse(entries.enabled()&&!atomicAdmission,"Managed entry probes require V2 atomic admission");
        holds=new HistoricalGatewayRequestHoldFixture(store,json,identities,new GatewayRequestHoldStore.Authority(){
            private GatewayRequestHoldStore.Authority current(){return Objects.requireNonNull(authority.get(),"Employee services not initialized");}
            public GatewayRequestHoldStore.Owner currentCommit(String credential,String logical,GatewayRequestHoldStore.Phase phase){return current().currentCommit(credential,logical,phase);}
            public GatewayRequestHoldStore.Owner authenticatedObserveCommit(String credential,String logical){return current().authenticatedObserveCommit(credential,logical);}
            public void confirmTurnCommit(GatewayRequestHoldStore.Hold hold){current().confirmTurnCommit(hold);}
            public void requireDispatchCommit(GatewayRequestHoldStore.Hold hold){current().requireDispatchCommit(hold);}
            public GatewayRequestHoldStore.ExecutionDeadline executionDeadlineCommit(GatewayRequestHoldStore.Hold hold){
                try{return current().executionDeadlineCommit(hold);}
                catch(RuntimeException failure){
                    if(authorityFailures.size()<64)authorityFailures.add(Map.of("observedAt",java.time.Instant.now().toString(),
                        "phase","EXECUTION_DEADLINE","causes",NativeDiagnosticWorkbenchAdmission.failureMetadata(failure)));
                    throw failure;
                }
            }
        });
        evidence.put("qualificationAuthorityMocked",false);evidence.put("authenticationFixture",true);
        evidence.put("authorityFailures",authorityFailures);evidence.put("qualificationDenials",qualificationDenials);
    }
    HistoricalGatewayRequestHoldFixture holds(){return holds;}
    HistoricalNativeRequestRegistrationFixture registrations(){return Objects.requireNonNull(registrations,"Employee registration services not initialized");}
    HistoricalNativeRequestAdmissionFixture admissions(){return Objects.requireNonNull(admissions,"Employee admission services not initialized");}
    boolean atomicAdmission(){return atomicAdmission;}
    boolean running(){return running;}
    Map<String,Object> evidence(){return evidence;}
    boolean entriesEnabled(){return entries.enabled();}
    boolean authenticationFailure(){return entries.authenticationFailure();}
    int expectedRequests(){return entries.enabled()?entries.expectedRequests():successorChain?3:rotation?2:1;}
    String entryResponse(Map<?,?> body) throws Exception {return entries.response(body,store.jdbc().queryForObject("select max(generation) from enterprise_ai_generation",Long.class));}

    void run(EnterpriseActor administrator,NativeDiagnosticWorkbenchActivation activation,NativeDiagnosticWorkbenchRuntime runtime,
        DeploymentTestTls tls,RedissonClient redis,Path root) throws Exception {
        var jdbc=store.jdbc();String session=UUID.randomUUID().toString(),token="fixture-employee-"+UUID.randomUUID();
        jdbc.update("insert into sys_user(user_id,dept_id,user_name,nick_name,account_status,status,del_flag) values(42,102,'compose.employee','Compose employee','ACTIVE','0','0')");
        jdbc.update("insert into sys_user_role(user_id,role_id) select 42,role_id from sys_role where role_key='EMPLOYEE'");
        jdbc.update("insert into enterprise_ai_desktop_session(ref,instance_id,token_fingerprint,actor_id,auth_version,credential_generation,purpose,issued_at,expires_at) values(?::uuid,1,?,42,1,0,'NORMAL',now(),now()+(? * interval '1 minute'))",session,ExecutionProof.hash(token.getBytes(java.nio.charset.StandardCharsets.UTF_8)),rotation||entries.longTool()?15:5);
        var subjects=new NativeSubjectService(store,json,runtime.admin());
        var planned=subjects.plan(administrator,UUID.randomUUID().toString(),NativeV1Contracts.Subject.USER,42,null,"Local Compose employee subject");
        evidence.put("nativeEmployeeSubject",subjects.provision(administrator,planned.id()));
        assertEquals("VERIFIED",subjects.read(administrator,planned.id()).state());
        var effectiveness=new NativeModelPermissionEffectivenessService(store,json,runtime.admin());
        var resolver=new NativeKeyBindingResolver(store,subjects,effectiveness);
        assertEquals(3,resolver.resolve(42).ancestorTags().size());
        evidence.put("permissionEffectivenessAuthorityMocked",false);
        var qualification=new AiModelQualification(){
            public List<String> blockedReasons(Binding binding){return observe(activation.qualification().blockedReasons(binding));}
            public List<String> observeBlockedReasons(Binding binding){return observe(activation.qualification().observeBlockedReasons(binding));}
            public List<String> blockedReasons(Binding binding,String check){return observe(activation.qualification().blockedReasons(binding,check));}
            private List<String> observe(List<String> reasons){
                if(!reasons.isEmpty()&&qualificationDenials.size()<64)qualificationDenials.add(Map.of(
                    "observedAt",java.time.Instant.now().toString(),"blockedReasons",reasons));
                return reasons;
            }
        };
        var policy=new ModelGrantPolicy(store,json,List.of(qualification));
        var control=new AiControlService(jdbc);var dependencies=new ModelControlImpactSource(store,json,policy);
        var digest=new CommandDigest(JsonMapper.builder().build(),"workbench-employee","workbench-employee:"+Base64.getEncoder().encodeToString(new byte[32]));
        var impacts=new AiImpactService(store,json,digest,List.of(dependencies));
        var grants=new ModelGrantService(store,json,policy,impacts,control,dependencies);
        var before=grants.get(administrator,"ENTERPRISE","1");
        var preview=grants.preview(administrator,new AiGrantContracts.GrantPreviewRequest(AiGrantContracts.SubjectType.ENTERPRISE,"1",before.version(),AiGrantContracts.AllowMode.EXPLICIT,List.of("100"),List.of()));
        evidence.put("enterpriseGrant",grants.save(administrator,"ENTERPRISE","1",new AiGrantContracts.SaveGrant(UUID.randomUUID().toString(),"Local Compose employee model grant",before.version(),preview.previewId(),AiGrantContracts.AllowMode.EXPLICIT,List.of("100"),List.of())));
        var binding=resolver.resolve(42);evidence.put("nativeBinding",binding);
        var permissions=new NativeModelPermissionService(store,policy,new NativeModelPermissionRepository(store,json));
        evidence.put("permissionProjection",permissions.calculatePending().orElseThrow());
        var missing=assertThrows(EnterpriseException.class,()->store.tx(()->{
            effectiveness.requireCurrentCommit(42,"dw-model-100-r1-p1",binding);return null;
        }));
        assertEquals("NATIVE_PERMISSION_NOT_EFFECTIVE",missing.code());
        evidence.put("permissionBeforeSynchronization",missing.code());
        var permissionSync=new NativeModelPermissionSyncService(new NativeModelPermissionSyncRepository(store,json),runtime.admin());
        var sessions=spy(new EnterpriseSessions(store));
        var actor=new EnterpriseActor(42,"compose.employee",EnterpriseActor.EMPLOYEE,EnterpriseActor.NORMAL,1,EnterpriseActor.DESKTOP);
        doReturn(actor).when(sessions).requireDesktop();doReturn(session).when(sessions).desktopOriginReference();
        doAnswer(call->store.tx(()->sessions.requireDesktopOriginCommit(42,1,session))).when(sessions).requireDesktopOrigin(42,1,session);
        doAnswer(call->store.tx(()->sessions.readDesktopOriginCommit(42,1,session))).when(sessions).readDesktopOrigin(42,1,session);
        var instances=new ExecutionInstanceService(store,sessions);var admission=new ExecutionAdmissionPolicy("TRUSTED_MAIN_V1");
        // Every native send retains an unresolved slot even after transport completion.
        // Entry probes freeze enough test-policy room for their declared request count; no counter is cleared.
        var models=new DesktopModelCatalogService(store,sessions,policy,json);var limits=new HistoricalTaskExecutionLimitFixture(store,entries.enabled()?Integer.toString(expectedRequests()):"3",successorChain?"840":rotation||entries.longTool()?"600":"120",entries.enabled()?Integer.toString(expectedRequests()):successorChain?"3":"2");
        // This opt-in harness exercises original V1 execution maintenance, not the current session catalog.
        var originalCatalog=store.tx(()->models.currentProjectionCommit(sessions.requireDesktopOriginCommit(42,1,session)));
        evidence.put("catalog",originalCatalog);assertEquals(List.of("100"),originalCatalog.models().stream().map(DesktopModelCatalogService.Model::id).toList());
        var turn=new HistoricalNativeTurnActivationFixture(store,sessions,instances,admission,models,limits.currentService(),json);
        authority.set(new HistoricalNativeBusinessRequestAuthorityFixture(store,sessions,instances,admission,models,limits.currentService(),turn,json,effectiveness));
        registrations=new HistoricalNativeRequestRegistrationFixture(store,json,runtime.identities(),sessions,instances);
        admissions=new HistoricalNativeRequestAdmissionFixture(store,json,runtime.identities(),limits,(HistoricalNativeBusinessRequestAuthorityFixture)authority.get());
        var ownership=new GatewayCredentialOwnership(store,"diagnostic-fixture",runtime.origin(),NativeDiagnosticWorkbenchRuntime.serverPin(tls));
        byte[] encryption=new byte[32];new java.security.SecureRandom().nextBytes(encryption);
        var credentialAuthorityFailures=new CopyOnWriteArrayList<Map<String,Object>>();evidence.put("credentialAuthorityFailures",credentialAuthorityFailures);
        var deliveryObservations=new CopyOnWriteArrayList<Map<String,Object>>();evidence.put("credentialDeliveryObservations",deliveryObservations);
        var deliveries=spy(new GatewayCredentialDeliveryStore(redis,encryption));Arrays.fill(encryption,(byte)0);
        doAnswer(call->{
            GatewayCredentialDeliveryStore.Context context=call.getArgument(0);
            var observation=new LinkedHashMap<String,Object>();observation.put("deliveryId",context.deliveryId());
            observation.put("expiresAt",context.expiresAt().toString());observation.put("startedAt",java.time.Instant.now().toString());
            try{var material=call.callRealMethod();observation.put("state","TAKEN");return material;}
            catch(RuntimeException failure){observation.put("state","FAILED");observation.put("causes",NativeDiagnosticWorkbenchAdmission.failureMetadata(failure));throw failure;}
            finally{observation.put("finishedAt",java.time.Instant.now().toString());deliveryObservations.add(observation);}
        }).when(deliveries).take(any(GatewayCredentialDeliveryStore.Context.class),anyString());
        var originalCoordinator=new HistoricalGatewayCredentialFixture(store,new HistoricalGatewayBindingLeaseFixture(store),runtime.admin(),deliveries,resolver,ownership);
        var coordinator=spy(originalCoordinator);
        // Observe the real owner's failure before the coordinator replaces it with the public delivery error.
        doAnswer(call->{
            Runnable check=call.getArgument(0);
            return originalCoordinator.withCurrentAuthority(()->{
                try{check.run();}
                catch(RuntimeException failure){credentialAuthorityFailures.add(Map.of("observedAt",java.time.Instant.now().toString(),
                    "causes",NativeDiagnosticWorkbenchAdmission.failureMetadata(failure)));throw failure;}
            });
        }).when(coordinator).withCurrentAuthority(any(Runnable.class));
        var providers=new DefaultListableBeanFactory();providers.registerSingleton("bindings",resolver);providers.registerSingleton("ownership",ownership);
        providers.registerSingleton("runtime",(HistoricalNativeCredentialRuntimeFixture)()->coordinator);
        providers.registerSingleton("authority",((HistoricalNativeBusinessRequestAuthorityFixture)authority.get()).historicalScope());
        providers.registerSingleton("replacementIntents",new HistoricalNativeCredentialReplacementIntentFixture(store,((HistoricalNativeBusinessRequestAuthorityFixture)authority.get()).historicalScope(),new HistoricalGatewayBindingLeaseFixture(store),resolver,ownership));
        var preparation=new HistoricalDesktopGenerationPreparationFixture(store,limits,json,providers.getBeanProvider(NativeKeyBindingResolver.class),providers.getBeanProvider(GatewayCredentialOwnership.class));
        var beans=new LinkedHashMap<String,Object>();beans.put("json",json);beans.put("instances",instances);beans.put("models",models);beans.put("redisson",redis);
        var httpFailures=new CopyOnWriteArrayList<Map<String,Object>>();evidence.put("httpFailures",httpFailures);
        beans.put("failureObservation",new org.springframework.web.servlet.config.annotation.WebMvcConfigurer(){
            @Override public void extendHandlerExceptionResolvers(List<org.springframework.web.servlet.HandlerExceptionResolver> resolvers){
                resolvers.addFirst((request,response,handler,failure)->{
                    httpFailures.add(Map.of("method",request.getMethod(),"path",request.getServletPath(),"causes",NativeDiagnosticWorkbenchAdmission.failureMetadata(failure)));
                    return null;
                });
            }
        });
        beans.put("tasks",new HistoricalDesktopTaskServiceFixture(store,sessions,instances,limits));
        beans.put("generations",new HistoricalDesktopGenerationServiceFixture(store,sessions,instances,new HistoricalExecutionAdmissionPolicyFixture("TRUSTED_MAIN_V1"),models,json,limits,preparation));
        beans.put("credentials",new HistoricalDesktopCredentialServiceFixture(store,sessions,instances,admission,models,providers.getBeanProvider(NativeCredentialRuntime.class)));
        beans.put("bootstrap",new NativeThreadBootstrapService(store,sessions,instances,ownership,runtime.origin()+"/v1",
            atomicAdmission?NativeRequestAdmissionStore.PROFILE:"NATIVE_REQUEST_HOLD_STORE_V1"));
        beans.put("requestHolds",new HistoricalDesktopRequestHoldServiceFixture(store,sessions,instances,holds));
        beans.put("requestRegistrations",registrations);
        beans.put("lifecycle",new DesktopGenerationLifecycleService(store,sessions,instances));
        beans.put("closure",new DesktopGenerationClosureService(store,sessions,instances));
        beans.put("cleanup",new DesktopCredentialCleanupService(store,sessions,instances,providers.getBeanProvider(NativeCredentialRuntime.class)));
        beans.put("replacement",new HistoricalDesktopCredentialReplacementServiceFixture(store,sessions,instances,providers.getBeanProvider(HistoricalNativeBusinessRequestScopeFixture.class),providers.getBeanProvider(HistoricalNativeCredentialReplacementIntentFixture.class)));
        beans.put("replacementKeys",new HistoricalDesktopReplacementKeyServiceFixture(store,sessions,instances,providers.getBeanProvider(HistoricalNativeBusinessRequestScopeFixture.class),providers.getBeanProvider(NativeCredentialRuntime.class)));
        beans.put("credentialCleanupStore",new NativeCredentialCleanupStore(store));
        beans.put("nativeCredentialRuntime",(HistoricalNativeCredentialRuntimeFixture)()->coordinator);
        beans.put("permissionCalculation",permissions);beans.put("permissionSync",permissionSync);beans.put("permissionEffectiveness",effectiveness);
        var application=new org.springframework.web.context.support.AnnotationConfigWebApplicationContext();
        application.getEnvironment().getPropertySources().addFirst(new org.springframework.core.env.MapPropertySource("employee-workbench",Map.of("enterprise.enabled","true","enterprise.ai.gateway.enabled","true","enterprise.ai.native-credential.enabled","true","enterprise.ai.native-management.enabled","true")));
        application.addBeanFactoryPostProcessor(factory->beans.forEach(factory::registerSingleton));application.register(HttpConfiguration.class);
        var factory=new org.springframework.boot.jetty.servlet.JettyServletWebServerFactory();factory.setAddress(InetAddress.getLoopbackAddress());factory.setPort(0);
        var calls=new java.util.concurrent.ConcurrentHashMap<String,java.util.concurrent.atomic.AtomicInteger>();evidence.put("javaHttpCalls",calls);
        var server=factory.getWebServer(context->{
            application.setServletContext(context);var servlet=context.addServlet("employee-java",new org.springframework.web.servlet.DispatcherServlet(application));servlet.setLoadOnStartup(1);servlet.addMapping("/");
            var filter=context.addFilter("explicit-employee-session",new org.springframework.web.filter.OncePerRequestFilter(){
                protected void doFilterInternal(jakarta.servlet.http.HttpServletRequest request,jakarta.servlet.http.HttpServletResponse response,jakarta.servlet.FilterChain chain) throws jakarta.servlet.ServletException,java.io.IOException {
                    if(!("Bearer "+token).equals(request.getHeader("Authorization"))){response.setStatus(401);return;}
                    if(entries.serverLogout()&&request.getServletPath().equals("/fixture/session-state")){
                        try{store.tx(()->sessions.readDesktopOriginCommit(42,1,session));response.setStatus(204);}
                        catch(EnterpriseException revoked){response.setStatus(401);response.setContentType("application/json");response.getWriter().write("{\"errorCode\":\"AUTH_REVOKED\"}");}
                        return;
                    }
                    if(entries.serverLogout()&&request.getMethod().equals("POST")&&request.getServletPath().equals("/fixture/server-logout")){
                        // Login/token issuance is the explicit fixture boundary. PG revocation and Redis tombstone use production logout.
                        new org.dromara.common.core.utils.SpringUtils().postProcessBeanFactory(application.getBeanFactory());
                        try(var framework=mockStatic(cn.dev33.satoken.stp.StpUtil.class)){
                            framework.when(cn.dev33.satoken.stp.StpUtil::getTokenValue).thenReturn(token);
                            framework.when(cn.dev33.satoken.stp.StpUtil::getTokenTimeout).thenReturn(300L);
                            sessions.logout();framework.verify(cn.dev33.satoken.stp.StpUtil::logout);
                        }
                        assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_ai_desktop_session where ref=?::uuid and revoked_at is not null",Integer.class,session));
                        assertTrue(redis.getBucket("enterprise:logout:"+ExecutionProof.hash(token.getBytes(java.nio.charset.StandardCharsets.UTF_8))).isExists());
                        evidence.put("serverLogout",Map.of("productionPgAndRedisRevocation",true,"frameworkTokenContextFixture",true));
                        response.setStatus(204);return;
                    }
                    if(!request.getServletPath().startsWith("/desktop/ai/")){response.setStatus(401);return;}
                    calls.computeIfAbsent(request.getMethod()+" "+request.getServletPath(),ignored->new java.util.concurrent.atomic.AtomicInteger()).incrementAndGet();chain.doFilter(request,response);
                }});filter.addMappingForUrlPatterns(EnumSet.of(jakarta.servlet.DispatcherType.REQUEST),false,"/*");
        });
        var lockSamples=new CopyOnWriteArrayList<Map<String,Object>>();evidence.put("lockWaitSamples",lockSamples);
        var lockPolls=new java.util.concurrent.atomic.AtomicInteger();var lockErrors=new java.util.concurrent.atomic.AtomicInteger();
        var lockSampler=Executors.newSingleThreadScheduledExecutor();
        if(Boolean.getBoolean("daswork.native.lock-profile"))lockSampler.scheduleWithFixedDelay(()->{
            lockPolls.incrementAndGet();
            try{
                for(var row:store.jdbc().queryForList("select pid,wait_event,array_to_json(pg_blocking_pids(pid))::text blockers from pg_stat_activity where datname=current_database() and wait_event_type='Lock'")){
                    if(lockSamples.size()<512)lockSamples.add(Map.of("observedAt",java.time.Instant.now().toString(),"postgresBackendPid",row.get("pid"),"waitEvent",row.get("wait_event"),"blockers",row.get("blockers")));
                }
            }catch(RuntimeException unavailable){lockErrors.incrementAndGet();}
        },0,100,TimeUnit.MILLISECONDS);
        evidence.put("continuousCollectorRequired",false);
        try {
            server.start();
            assertEquals(1,application.getBeansOfType(NativeModelPermissionWorker.class).size());
            assertEquals(1,application.getBeansOfType(NativeModelPermissionSyncWorker.class).size());
            evidence.put("permissionWorkers",List.of(NativeModelPermissionWorker.class.getName(),NativeModelPermissionSyncWorker.class.getName()));
            long permissionUntil=System.nanoTime()+TimeUnit.SECONDS.toNanos(30);
            while(!jdbc.queryForObject("""
                select exists(select 1 from enterprise_ai_native_permission_team_write w
                    cross join lateral(select a.* from enterprise_ai_native_permission_authentication a
                        where a.team_write_id=w.id order by a.sequence desc limit 1) a
                    where w.subject_id=102 and enterprise_ai_native_permission_batch_current(w.batch_id)
                        and a.state='MATCHED' and a.contract_version='NATIVE_PERMISSION_CHANGE_V2')
                """,Boolean.class)&&System.nanoTime()<permissionUntil)Thread.sleep(100);
            store.tx(()->{effectiveness.requireCurrentCommit(42,"dw-model-100-r1-p1",binding);return null;});
            if(Boolean.getBoolean("daswork.native.single-worker-boundary")) {
                var boundary=new LinkedHashMap<String,Object>();evidence.put("singleWorkerBoundary",boundary);
                runtime.verifyUnexpectedWorkerFailsClosed(effectiveness,binding,boundary);
            }
            evidence.put("permissionBeforeDesktop",permissionEvidence());
            var origin=store.tx(()->sessions.requireDesktopOriginCommit(42,1,session));
            Path input=root.resolve("employee-desktop.json"),report=Path.of("target/native-diagnostic-workbench-employee-chat-node.json").toAbsolutePath();
            Path release=root.resolve("entry-response-release"),providerObservationFile=root.resolve("entry-provider-observation.json");
            entries.configure(release,providerObservationFile);
            Files.writeString(input,json.write(Map.of("positive",true,"requestAdmissionProfile",atomicAdmission?NativeRequestAdmissionStore.PROFILE:"NATIVE_REQUEST_HOLD_STORE_V1",
                "entry",entries.entry(),"releaseFile",release.toString(),"providerObservationFile",providerObservationFile.toString(),
                "caFile",tls.root.resolve("ca.crt").toString(),"session",Map.of("baseUrl","http://127.0.0.1:"+server.getPort(),"token",token,"sessionRef",session,"enterpriseId",origin.enterpriseId(),"expiresAt",origin.expiresAt().toString(),"user",Map.of("id","42","login","compose.employee","name","Compose employee","role","EMPLOYEE","state","ACTIVE","version",1)))));
            Files.setPosixFilePermissions(input,PosixFilePermissions.fromString("rw-------"));
            var arguments=new ArrayList<>(List.of(System.getProperty("daswork.native.desktop-java.node","node"),"scripts/verify-workbench-native-chat.mjs","--java-positive"));
            if(Boolean.getBoolean("daswork.native.desktop-diagnostic-git-commit"))arguments.add("--git-commit");
            if(rotation)arguments.add("--java-rotation");
            if(successorChain)arguments.add("--java-rotation-chain");
            if(Boolean.getBoolean("daswork.native.desktop-diagnostic-cold-restart"))arguments.add("--cold-restart");
            if(entries.enabled()){arguments.add("--java-entries");if(!"chat".equals(entries.entry()))arguments.add("--"+entries.entry());}
            var builder=new ProcessBuilder(arguments)
                .directory(Path.of("../../../desktop-app").toAbsolutePath().normalize().toFile()).redirectErrorStream(true).redirectOutput(Path.of("target/native-diagnostic-workbench-employee-chat-node.log").toFile());
            builder.environment().put("DASWORK_NATIVE_JAVA_CONFIG",input.toString());builder.environment().put("DASWORK_NATIVE_CHAT_REPORT",report.toString());
            builder.environment().put("DASWORK_NATIVE_CHAT_FAILURE_SCREENSHOT",Path.of("target/native-diagnostic-workbench-employee-chat-failure.png").toAbsolutePath().toString());
            if(Boolean.getBoolean("daswork.native.postgres-planning-profile"))
                evidence.put("postgresPlanningBeforeMain",NativeDiagnosticJdbcObservation.planningSnapshot(jdbc));
            running=true;var child=builder.start();
            try{assertTrue(child.waitFor(successorChain?820:entries.longTool()?540:rotation?460:140,TimeUnit.SECONDS),"Employee Electron verifier timed out");}
            finally{if(child.isAlive()){child.destroy();if(!child.waitFor(5,TimeUnit.SECONDS))child.destroyForcibly();}}
            var node=json.read(Files.readString(report),Map.class);evidence.put("node",node);assertEquals(0,child.exitValue(),"Read employee-chat-node log/report");
            assertEquals(true,node.get("resourcesClosed"));assertEquals(entries.recovery()||entries.terminalFailure()?0:entries.enabled()?entries.expectedGenerations():1,((Number)node.get("completedTurns")).intValue());
            var credentials=jdbc.queryForList("select id::text,state,cleanup_state,native_fingerprint from enterprise_ai_native_credential");evidence.put("credentialsBeforeCleanup",credentials);
            assertEquals(entries.enabled()?entries.expectedGenerations()+(entries.longTool()?1:0):successorChain?3:rotation?2:1,credentials.size());assertNotNull(credentials.getFirst().get("native_fingerprint"));
            assertEquals(expectedRequests(),jdbc.queryForObject("select count(*) from enterprise_ai_native_request_hold where send_claimed_at is not null",Integer.class));
            if(atomicAdmission){
                int expected=expectedRequests();
                long finishUntil=System.nanoTime()+TimeUnit.SECONDS.toNanos(10);
                while(!entries.recovery()&&!entries.terminalFailure()&&jdbc.queryForObject("select count(*) from enterprise_ai_native_request_hold where state<>'UPSTREAM_FINISHED'",Integer.class)>0&&System.nanoTime()<finishUntil)Thread.sleep(50);
                assertEquals(expected,jdbc.queryForObject("select count(*) from enterprise_ai_native_request_registration where state='PROVED' and confirmation_hash is not null",Integer.class));
                assertEquals(expected,jdbc.queryForObject("select count(*) from enterprise_ai_native_request_admission a join enterprise_ai_native_request_registration r on r.id=a.registration_id join enterprise_ai_native_request_hold h on h.id=a.hold_id where a.hold_id=r.id and a.confirmation_hash=r.confirmation_hash and h.confirmation_hash=r.confirmation_hash and "+(entries.recovery()||entries.terminalFailure()?"h.state in ('UPSTREAM_FINISHED','UNKNOWN')":"h.state='UPSTREAM_FINISHED'"),Integer.class));
                assertFalse(calls.keySet().stream().anyMatch(path->path.contains("/native-request-holds")),"V2 Main must not use V1 hold discovery/confirmation");
                assertEquals(expected,calls.entrySet().stream().filter(entry->entry.getKey().startsWith("POST /desktop/ai/native-request-registrations/")&&entry.getKey().endsWith(":prove")).mapToInt(entry->entry.getValue().get()).sum());
                evidence.put("requestAdmissionProfile",NativeRequestAdmissionStore.PROFILE);
                var counters=jdbc.queryForList("select distinct task_id::text from enterprise_ai_generation",String.class).stream().map(limits::snapshot).toList();
                evidence.put("consumedCalls",counters.stream().mapToLong(TaskExecutionLimitService.Snapshot::consumedCalls).sum());
                assertEquals(expected,((Number)evidence.get("consumedCalls")).intValue());
                if(entries.enabled()){
                    evidence.put("taskCounters",entries.concurrent()?counters:counters.getFirst());
                    assertEquals(expected,counters.stream().mapToLong(TaskExecutionLimitService.Snapshot::unresolvedConsumedCalls).sum(),"Transport completion must not release unresolved task capacity");
                    for(var counter:counters)assertEquals(expected,counter.limits().maxConsecutiveFailures());
                }
                evidence.put("gatewayAdmissionCalls",runtime.verifyAtomicAdmissionCalls(expected));
            }
            assertEquals(entries.enabled()?entries.expectedGenerations():1,jdbc.queryForObject("select count(*) from enterprise_ai_native_turn_activation",Integer.class));
            if(entries.enabled()){
                evidence.put("managedEntry",entries.entry());
                assertEquals(entries.recovery()||entries.terminalFailure()?0:entries.expectedGenerations(),jdbc.queryForObject("select count(*) from enterprise_ai_generation where state='CLOSED'",Integer.class));
                assertEquals(entries.concurrent()?2:1,jdbc.queryForObject("select count(distinct task_id) from enterprise_ai_generation",Integer.class));
                assertEquals(entries.concurrent()?2:1,jdbc.queryForObject("select count(distinct thread_id) from enterprise_ai_generation",Integer.class));
            }
            if(Boolean.getBoolean("daswork.native.desktop-diagnostic-cold-restart")){
                assertEquals(entries.enabled()?3:1,jdbc.queryForObject("select count(*) from enterprise_ai_generation where state='CLOSED'",Integer.class));
                assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_native_request_hold where state<>'UPSTREAM_FINISHED'",Integer.class));
            }
            evidence.put("turnActivation",jdbc.queryForList("select task_id::text,generation,native_thread_id,native_turn_id from enterprise_ai_native_turn_activation order by generation"));
            evidence.put("requestHolds",jdbc.queryForList("select id::text,state,send_claimed_at::text,owner::text from enterprise_ai_native_request_hold"));
            evidence.put("requestRegistrations",jdbc.queryForList("select id::text,state,route,confirmation_hash,version,native_thread_id,native_turn_id,owner::text,owner_hash,issued_at::text,expires_at::text from enterprise_ai_native_request_registration"));
            evidence.put("requestAdmissions",jdbc.queryForList("select registration_id::text,hold_id::text,confirmation_hash from enterprise_ai_native_request_admission"));
            if(entries.authenticationFailure()){
                assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_ai_native_credential_authentication_failure",Integer.class));
                long cleanupUntil=System.nanoTime()+TimeUnit.SECONDS.toNanos(30);
                while(jdbc.queryForObject("select count(*) from enterprise_ai_native_credential where state not in ('REVOKED','EXPIRED') or cleanup_state<>'CONFIRMED'",Integer.class)>0&&System.nanoTime()<cleanupUntil)Thread.sleep(100);
                assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_native_credential where state not in ('REVOKED','EXPIRED') or cleanup_state<>'CONFIRMED'",Integer.class));
                evidence.put("authenticationFailureTerminatedAndCleanedBeforeManualFallback",true);
            }
            if(rotation||entries.longTool()) {
                evidence.put("rotation",true);
                var adopted=jdbc.queryForList("select * from enterprise_ai_native_credential_adoption");evidence.put("candidateAdoptions",adopted);assertEquals(successorChain?2:1,adopted.size());
                evidence.put("replacementReceipts",jdbc.queryForList("select state,error_code,lease_sequence_before,lease_sequence_after from enterprise_ai_credential_replacement_receipt"));
                evidence.put("replacementKeyReceipts",jdbc.queryForList("select action,state,error_code from enterprise_ai_replacement_key_receipt order by created_at"));
                assertEquals(entries.longTool()?3:1,jdbc.queryForObject("select count(*) from enterprise_ai_generation",Integer.class));
                assertEquals(successorChain?2:1,jdbc.queryForObject("select count(*) from enterprise_ai_credential_replacement_receipt where state='ACCEPTED'",Integer.class));
                assertEquals(successorChain?4:2,jdbc.queryForObject("select count(*) from enterprise_ai_replacement_key_receipt where state='ACCEPTED'",Integer.class));
                if(entries.longTool()){
                    var observation=json.map(node.get("longToolObservation"));
                    var firstExpiry=EnterpriseStore.instant(jdbc.queryForObject("select min(native_expires_at) from enterprise_ai_native_credential",java.sql.Timestamp.class));
                    assertTrue(java.time.Instant.parse(observation.get("startedAt").toString()).isBefore(firstExpiry));
                    assertTrue(java.time.Instant.parse(observation.get("finishedAt").toString()).isAfter(firstExpiry));
                    assertTrue(((Number)observation.get("durationMillis")).longValue()>=301000);
                    evidence.put("longToolCrossedOriginalNativeExpiry",true);
                    assertEquals(1,((Number)adopted.getFirst().get("generation")).intValue());
                }
                if(successorChain){
                    evidence.put("successorChain",true);
                    String taskId=jdbc.queryForObject("select task_id::text from enterprise_ai_generation",String.class);
                    assertEquals(3,new HistoricalTaskExecutionLimitFixture(store,"3","840","3").snapshot(taskId).consumedCalls());
                    assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_ai_generation where state='CLOSED'",Integer.class));
                    assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_native_request_hold where state<>'UPSTREAM_FINISHED'",Integer.class));
                }
                long cleanupDeadline=System.nanoTime()+TimeUnit.SECONDS.toNanos(45);
                // Only generation 1 underwent rotation. Later ordinary generations retain their existing cleanup lifecycle.
                String pendingRotationCleanup="select count(*) from enterprise_ai_native_credential where generation=1 and (state not in ('REVOKED','EXPIRED') or cleanup_state<>'CONFIRMED')";
                while(jdbc.queryForObject(pendingRotationCleanup,Integer.class)>0
                    && System.nanoTime()<cleanupDeadline)Thread.sleep(100);
                evidence.put("automaticCredentialCleanup",Map.of("source","PRODUCTION_SPRING_WORKER","beforeManualFallback",true,
                    "requiredGeneration",1,"credentials",jdbc.queryForList("select id::text,generation,state,cleanup_state from enterprise_ai_native_credential"),
                    "retryAttempts",jdbc.queryForList("select credential_id::text,attempt_count,retry_at::text,claim_expires_at::text from enterprise_ai_native_credential_cleanup_retry")));
                assertEquals(0,jdbc.queryForObject(pendingRotationCleanup,Integer.class),"Automatic rotation generation cleanup must finish before the test's manual fallback");
            } else if(!entries.enabled())readOriginalSpend(runtime.admin());
        }finally {
            lockSampler.shutdown();assertTrue(lockSampler.awaitTermination(30,TimeUnit.SECONDS));
            evidence.put("lockWaitSampling",Map.of("enabled",Boolean.getBoolean("daswork.native.lock-profile"),"intervalMillis",100,"polls",lockPolls.get(),"errors",lockErrors.get(),"samples",lockSamples.size(),"limit",512,"subIntervalWaitsMayBeMissed",true));
            if(Boolean.getBoolean("daswork.native.postgres-planning-profile"))
                evidence.put("postgresPlanningAfterMain",NativeDiagnosticJdbcObservation.planningSnapshot(jdbc));
            running=false;
            evidence.put("replacementReceipts",jdbc.queryForList("select state,error_code,lease_sequence_before,lease_sequence_after from enterprise_ai_credential_replacement_receipt"));
            evidence.put("replacementKeyReceipts",jdbc.queryForList("select action,state,error_code from enterprise_ai_replacement_key_receipt order by created_at"));
            evidence.put("candidateAdoptions",jdbc.queryForList("select * from enterprise_ai_native_credential_adoption"));
            evidence.put("credentialReceipts",jdbc.queryForList("select action,state,error_code,http_status from enterprise_ai_credential_control_receipt order by created_at"));
            evidence.put("credentialDeliveryStates",jdbc.queryForList("select id::text,state,version,expires_at::text,claim_started_at::text,claimed_at::text from enterprise_ai_native_delivery"));
            evidence.put("credentialDeliveryEvents",jdbc.queryForList("select delivery_id::text,version,state from enterprise_ai_native_delivery_event order by delivery_id,version"));
            evidence.put("generationStates",jdbc.queryForList("select task_id::text,generation,state,native_turn_id from enterprise_ai_generation"));
            evidence.put("requestHolds",jdbc.queryForList("select id::text,state,send_claimed_at::text,owner::text from enterprise_ai_native_request_hold"));
            evidence.put("cleanupRetryAttempts",jdbc.queryForList("select credential_id::text,attempt_count,retry_at::text,claim_expires_at::text from enterprise_ai_native_credential_cleanup_retry"));
            evidence.put("requestRegistrations",jdbc.queryForList("select id::text,state,route,confirmation_hash,version,native_thread_id,native_turn_id,owner::text,owner_hash,issued_at::text,expires_at::text from enterprise_ai_native_request_registration"));
            evidence.put("requestAdmissions",jdbc.queryForList("select registration_id::text,hold_id::text,confirmation_hash from enterprise_ai_native_request_admission"));
            evidence.put("credentialAuthenticationFailures",jdbc.queryForList("select task_id::text,generation,credential_id::text,service_id,gateway_id,detected_at::text from enterprise_ai_native_credential_authentication_failure"));
            evidence.put("permissionAfterDesktop",permissionEvidence());
            var cleanups=new LinkedHashMap<String,Object>();evidence.put("keyCleanups",cleanups);
            for(String id:jdbc.queryForList("select id::text from enterprise_ai_native_credential",String.class)){
                coordinator.revoke(id);var cleanup=coordinator.reconcile(id);cleanups.put(id,cleanup);evidence.put("keyCleanup",cleanup);
            }
            server.stop();application.close();
        }
    }

    private Map<String,Object> permissionEvidence(){
        return Map.of("teamWrites",store.jdbc().queryForList("""
            select id::text,batch_id::text,subject_id,send_state,write_ack_at::text,read_state,
                sender_process_id::text,reader_process_id::text from enterprise_ai_native_permission_team_write order by subject_id
            """),"authenticationObservations",store.jdbc().queryForList("""
            select id::text,team_write_id::text,sequence,state,created_at::text,completed_at::text,usable_until::text,
                observation::text,source::text from enterprise_ai_native_permission_authentication order by sequence
            """),"authenticationFailures",store.jdbc().queryForList("""
            select f.attempt_id::text,a.team_write_id::text,a.sequence,f.phase,f.native_observed_at::text,f.recorded_at::text
                from enterprise_ai_native_permission_authentication_failure f
                join enterprise_ai_native_permission_authentication a on a.id=f.attempt_id order by a.sequence
            """));
    }

    private void readOriginalSpend(NativeV1AdminAdapter admin) throws InterruptedException {
        var credential=store.jdbc().queryForMap("select * from enterprise_ai_native_credential");
        var hold=store.jdbc().queryForMap("select owner::text,send_claimed_at from enterprise_ai_native_request_hold");
        assertNotNull(hold.get("send_claimed_at"));
        var owner=json.read(hold.get("owner").toString(),GatewayRequestHoldStore.Owner.class);
        var spec=NativeExecutionKeyContext.specification(credential);
        String fingerprint=credential.get("native_fingerprint").toString();
        assertEquals(spec.credentialId(),owner.credentialId());assertEquals(spec.bindingId(),owner.bindingId());
        assertEquals(fingerprint,owner.nativeKeyFingerprint());
        String deployment=store.jdbc().queryForObject("select deployment_id from enterprise_ai_native_model_revision where model_id=? and model_revision=? and price_revision=?",
            String.class,credential.get("native_model_id"),credential.get("native_model_revision"),credential.get("native_price_revision"));
        var readings=new ArrayList<Object>();evidence.put("spendLogObservations",readings);
        long until=System.nanoTime()+TimeUnit.SECONDS.toNanos(75);
        Optional<NativeV1AdminAdapter.SpendLog> observed;
        do {
            observed=admin.observeExecutionSpendByPolicyCallId(spec,EnterpriseStore.instant(credential.get("native_expires_at")),fingerprint,deployment,owner.logicalRequestId());
            readings.add(observed.<Object>map(value->Map.of("state","PRESENT","rawAmount",value.rawSpend().toPlainString(),"log",value))
                .orElseGet(()->Map.of("state","MISSING")));
            if(observed.isEmpty())Thread.sleep(1000);
        }while(observed.isEmpty()&&System.nanoTime()<until);
        var log=observed.orElseThrow(()->new AssertionError("Original employee native spend log missing"));
        assertEquals("success",log.status());assertEquals("UNVERIFIED",log.currencyEvidence());
        assertEquals(owner.logicalRequestId(),log.litellmCallId());assertEquals(fingerprint,log.keyFingerprint());
        evidence.put("originalSpendLog",Map.of("source","LITELLM_SPEND_LOGS_V2","rawAmount",log.rawSpend().toPlainString(),"log",log));
    }

    @org.springframework.boot.test.context.TestConfiguration(proxyBeanMethods=false)
    @org.springframework.web.servlet.config.annotation.EnableWebMvc
    @org.springframework.context.annotation.Import({ExecutionInstanceController.class,DesktopModelCatalogController.class,HistoricalDesktopTaskControllerFixture.class,HistoricalDesktopGenerationControllerFixture.class,HistoricalDesktopCredentialControllerFixture.class,NativeThreadBootstrapController.class,HistoricalDesktopRequestHoldControllerFixture.class,HistoricalDesktopRequestRegistrationControllerFixture.class,DesktopGenerationLifecycleController.class,DesktopGenerationClosureController.class,DesktopCredentialCleanupController.class,HistoricalDesktopCredentialReplacementControllerFixture.class,HistoricalDesktopReplacementKeyControllerFixture.class,NativeCredentialCleanupWorker.class,NativeModelPermissionWorker.class,NativeModelPermissionSyncWorker.class,EnterpriseGateConfig.Errors.class})
    static class HttpConfiguration { }
}
