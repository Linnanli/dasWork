package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseGateConfig;
import org.dromara.web.enterprise.EnterpriseStore;
import org.dromara.web.enterprise.deployment.DeploymentTestTls;
import org.dromara.web.enterprise.integration.AiJson;
import org.dromara.web.enterprise.model.NativeModelCheckGatewayClaimService;
import org.dromara.web.enterprise.model.NativeModelCheckRequestHoldController;
import org.dromara.web.enterprise.model.NativeModelCheckRequestHoldStore;
import org.springframework.boot.jetty.servlet.JettyServletWebServerFactory;
import org.springframework.web.context.support.AnnotationConfigWebApplicationContext;
import org.testcontainers.Testcontainers;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.Network;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.utility.MountableFile;

import java.net.InetAddress;
import java.net.URI;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.*;

import static org.junit.jupiter.api.Assertions.*;

/** Owned native process and physical mTLS control connector; no supplier credentials or production license. */
final class NativeDiagnosticWorkbenchRuntime implements AutoCloseable {
    static final String IMAGE="daswork/litellm-native-policy:246c0e12-atomic-admission-r1-20261026";
    static final String IMAGE_ID="sha256:582b432ef8efe12537e037d051817ecf0db359c641d9456557cdeba541133026";
    private final DeploymentTestTls tls;
    private final AiJson json;
    private final String master;
    private final NativeDiagnosticComposeEnvironment compose;
    private final EnterpriseStore store;
    private final org.dromara.web.enterprise.EnterpriseActor sourceActor;
    private Network network;
    private final AnnotationConfigWebApplicationContext application=new AnnotationConfigWebApplicationContext();
    private org.springframework.boot.web.server.WebServer control;
    private GenericContainer<?> postgres,process;
    private LiteLlmAdminAdapter transport;
    private NativeV1AdminAdapter admin;
    private NativeDiagnosticWorkbenchConfiguration configuration;
    private final NativeDiagnosticHttpObservation controlObservation;
    private final GatewayServiceIdentity identities;

    NativeDiagnosticWorkbenchRuntime(EnterpriseStore store,NativeModelCheckRequestHoldStore holds,
        NativeModelCheckGatewayClaimService claims,GatewayServiceIdentity identities,DeploymentTestTls tls,
        AiJson json,int providerPort,String deployment,NativeDiagnosticComposeEnvironment compose,
        org.dromara.web.enterprise.EnterpriseActor sourceActor,NativeDiagnosticWorkbenchEmployee employee) throws Exception {
        this.tls=tls;this.json=json;this.compose=compose;
        this.controlObservation=new NativeDiagnosticHttpObservation(json);
        this.store=store;this.sourceActor=sourceActor;
        this.identities=identities;
        this.master=compose==null?"sk-explicit-workbench-master-"+UUID.randomUUID():compose.master();
        try {
            var connector=new GatewayTlsTransport("127.0.0.1",0,tls.server.toString(),tls.password,tls.trust.toString(),tls.password);
            application.getEnvironment().getPropertySources().addFirst(new org.springframework.core.env.MapPropertySource("workbench-mtls",
                Map.of("enterprise.enabled","true","enterprise.ai.gateway.enabled","true")));
            application.addBeanFactoryPostProcessor(beans->{beans.registerSingleton("holds",holds);beans.registerSingleton("claims",claims);beans.registerSingleton("json",json);
                if(employee!=null)beans.registerSingleton("ordinaryHolds",employee.holds());});
            application.register(ControlConfiguration.class);
            if(employee!=null)application.register(EmployeeControlConfiguration.class);
            if(employee!=null&&employee.atomicAdmission())application.addBeanFactoryPostProcessor(beans->{
                // The gateway starts before employee services. Resolve the real stores on the first V2 request.
                var definition=new org.springframework.beans.factory.support.RootBeanDefinition(HistoricalGatewayRequestRegistrationControllerFixture.class);
                definition.setInstanceSupplier(()->new HistoricalGatewayRequestRegistrationControllerFixture(employee.registrations(),employee.admissions(),json));
                definition.setLazyInit(true);
                ((org.springframework.beans.factory.support.BeanDefinitionRegistry)beans).registerBeanDefinition("ordinaryRegistrationController",definition);
            });
            var factory=new JettyServletWebServerFactory();factory.setAddress(InetAddress.getLoopbackAddress());factory.setPort(0);
            factory.addServerCustomizers(connector::install);
            control=factory.getWebServer(context->{
                application.setServletContext(context);
                var servlet=context.addServlet("workbench-mtls",new org.springframework.web.servlet.DispatcherServlet(application));
                servlet.setLoadOnStartup(1);servlet.addMapping("/");
                context.addFilter("safe-control-observation",controlObservation).addMappingForUrlPatterns(EnumSet.of(jakarta.servlet.DispatcherType.REQUEST),false,"/*");
                var filter=context.addFilter("gateway-service",new GatewayServiceFilter(connector,identities));
                filter.setAsyncSupported(true);filter.addMappingForUrlPatterns(EnumSet.of(jakarta.servlet.DispatcherType.REQUEST),false,"/*");
            });
            control.start();
            if(compose==null)Testcontainers.exposeHostPorts(connector.localPort(),providerPort);
            String password=UUID.randomUUID().toString();
            if(compose==null) {
            network=Network.newNetwork();
            postgres=new GenericContainer<>("postgres:17-alpine").withNetwork(network).withNetworkAliases("key-postgres")
                .withEnv("POSTGRES_DB","native_keys").withEnv("POSTGRES_USER","native_keys").withEnv("POSTGRES_PASSWORD",password)
                .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n",2));
            postgres.start();
            }
            Path config=tls.root.resolve("workbench-native.yaml");
            Files.writeString(config,json.write(Map.of("model_list",List.of(),"general_settings",Map.of(
                "master_key","os.environ/LITELLM_MASTER_KEY","background_health_checks",false,"apply_user_budget_to_team_keys",true,
                "fail_closed_budget_enforcement",true,"disable_budget_reservation",false,"disable_reset_budget",false),
                "litellm_settings",Map.of("num_retries",0,"telemetry",false,"timezone","Asia/Shanghai","budget_reset_time","00:00"))));
            String pin=serverPin(tls);
            if(Boolean.getBoolean("daswork.native.desktop-diagnostic-configuration"))
                configuration=new NativeDiagnosticWorkbenchConfiguration(json,store,deployment,tls.root);
            if(compose!=null)compose.startNative(tls,config,connector.localPort(),pin,
                store.jdbc().queryForObject("select public_id::text from enterprise_ai_desktop_identity where instance_id=1",String.class));
            else {
            process=new GenericContainer<>(IMAGE).withImagePullPolicy(ignored->false).withNetwork(network).withAccessToHost(true).withExposedPorts(8443)
                .withEnv("DATABASE_URL","postgresql://native_keys:"+password+"@key-postgres:5432/native_keys")
                .withEnv("DASWORK_NATIVE_CONTRACT_TEST","1").withEnv("DASWORK_NATIVE_CONTRACT_MOCK_LICENSE","1")
                .withEnv("DASWORK_NATIVE_REQUEST_ADMISSION_PROFILE",employee!=null&&employee.atomicAdmission()?NativeRequestAdmissionStore.PROFILE:"NATIVE_REQUEST_HOLD_STORE_V1")
                .withEnv("STORE_MODEL_IN_DB","True").withEnv("CONFIG_FILE_PATH","/tests/config.yaml")
                .withEnv("LITELLM_MASTER_KEY",master).withEnv("LITELLM_SALT_KEY",UUID.randomUUID().toString())
                .withEnv("LITELLM_LOCAL_MODEL_COST_MAP","True").withEnv("LITELLM_TELEMETRY","False")
                .withEnv("CONTROL_HOST_PORT",String.valueOf(connector.localPort())).withEnv("PYTHONPATH","/tests:/opt/daswork-policy")
                .withEnv("DASWORK_NATIVE_CONTROL_CERTIFICATE_SHA256",pin).withEnv("DASWORK_NATIVE_CONTROL_CA_FILE","/tests/ca.crt")
                .withEnv("DASWORK_NATIVE_CONTROL_CLIENT_CERTIFICATE_FILE","/tests/worker.crt").withEnv("DASWORK_NATIVE_CONTROL_CLIENT_KEY_FILE","/tests/worker.key")
                .withCopyToContainer(MountableFile.forHostPath(config),"/tests/config.yaml")
                .withCopyToContainer(MountableFile.forClasspathResource("enterprise/litellm-native-java-server.py"),"/tests/native_java_server.py")
                .withCopyToContainer(MountableFile.forClasspathResource("enterprise/litellm-native-workbench-server.py"),"/tests/workbench.py")
                .withCreateContainerCmdModifier(command->command.withEntrypoint("/app/.venv/bin/python")).withCommand("/tests/workbench.py")
                .waitingFor(Wait.forLogMessage(".*Application startup complete.*\\n",1).withStartupTimeout(Duration.ofMinutes(3)));
            for(String name:List.of("server.key","server.crt","ca.crt","worker.crt","worker.key"))
                process.withCopyToContainer(MountableFile.forHostPath(tls.root.resolve(name)),"/tests/"+name);
            process.start();assertEquals(IMAGE_ID,process.getContainerInfo().getImageId());
            }
            if(compose!=null)awaitNativeHttps();
            verifyRuntime();
            transport=new LiteLlmAdminAdapter(URI.create(origin()),tls.client(null).sslContext(),pin,master.toCharArray(),json);
            admin=new NativeV1AdminAdapter(transport,json,Clock.systemUTC());
            if(compose!=null&&Boolean.getBoolean("daswork.native.desktop-diagnostic-ingress")) {
                compose.observeDirectIngress();
                assertEquals(1,new NativeProcessApiAdapter(transport).inspect().namespacePid(),
                    "The native endpoint must be the exact uvicorn entry process");
            }
            Map<String,Object> initialCapture=null;
            if(compose!=null&&Boolean.getBoolean("daswork.native.desktop-diagnostic-pid")) {
                var captured=compose.observeEnginePid();verifyEnginePid(captured);compose.ingestEnginePid(store,sourceActor,captured);
                initialCapture=captured;
                if(Boolean.getBoolean("daswork.native.desktop-diagnostic-process-profile"))compose.observeWorkers(store,captured,
                    NativeWorkerChannelService.probe(new NativeProcessApiAdapter(transport),transport,admin));
            }
            // Native organization/tag management requires an initialized Router, even for an empty model allowlist.
            if(configuration!=null) {
                call("POST","/model/new",configuration.create(transport,"http://host.docker.internal:"+providerPort+"/v1"));
                if(Boolean.getBoolean("daswork.native.desktop-diagnostic-process-profile"))
                    compose.observeWorkers(store,initialCapture,NativeWorkerChannelService.probe(new NativeProcessApiAdapter(transport),transport,admin),configuration);
            }else call("POST","/model/new",Map.of("model_name","dw-model-100-r1-p1","litellm_params",Map.of(
                "model","openai/explicit-workbench-fixture","api_key","explicit-local-provider-fixture",
                "api_base","http://"+(compose==null?"host.testcontainers.internal":"host.docker.internal")+":"+providerPort+"/v1","input_cost_per_token",0.000001,"output_cost_per_token",0.000002),
                "model_info",Map.of("id",deployment,"dw_currency","CNY","dw_contract",NativeV1Contracts.VERSION)));
            if(!Boolean.getBoolean("daswork.native.desktop-diagnostic-subjects")) {
            // Legacy modes retain explicit business subject fixtures; subject mode provisions the actual business mappings.
            String budget="dw-workbench-org-budget";Instant now=Instant.now();
            admin.createBudget(budget,new java.math.BigDecimal("100.00"),NativeV1Contracts.Subject.ORGANIZATION,now);
            admin.createOrganization("dw-org",budget);
            try{admin.createUser("dw-diagnostic-user");}
            catch(org.dromara.web.enterprise.EnterpriseException mismatch){
                var actual=admin.observeBudget(NativeV1Contracts.Subject.USER,"dw-diagnostic-user");
                throw new AssertionError("Native user initialization readback: "+actual+"; expected reset="+NativeV1Contracts.nextReset(Instant.now()),mismatch);
            }
            admin.createTeam("dw-diagnostic-team","dw-org");
            admin.requireDepartmentManagementReady();
            admin.createBudget("dw-workbench-dept-budget",new java.math.BigDecimal("100.00"),NativeV1Contracts.Subject.DEPARTMENT,now);
            admin.createDepartment("dw-root","dw-workbench-dept-budget");
            }
        }catch(Exception|AssertionError failure){
            var diagnostic=new LinkedHashMap<String,Object>();
            diagnostic.put("originalFailure",NativeDiagnosticWorkbenchAdmission.failureMetadata(failure));
            if(compose!=null||process!=null&&process.isRunning())try{diagnostic.put("runtime",evidence());}
                catch(Exception|AssertionError secondary){
                    failure.addSuppressed(secondary);
                    diagnostic.put("evidenceFailure",NativeDiagnosticWorkbenchAdmission.failureMetadata(secondary));
                }
            try{Files.writeString(Path.of("target/native-diagnostic-workbench-litellm-setup-failure.json"),json.write(diagnostic));}
            catch(Exception secondary){failure.addSuppressed(secondary);}
            try{close();}catch(Exception|AssertionError secondary){failure.addSuppressed(secondary);}
            throw failure;
        }
    }

    String origin(){
        try{return compose==null?"https://localhost:"+process.getMappedPort(8443):"https://127.0.0.1:"+compose.port("native",4000);}
        catch(Exception failure){throw new IllegalStateException("Cannot resolve owned Compose endpoint",failure);}
    }
    NativeV1AdminAdapter admin(){return admin;}
    NativeManagedConfigurationService managedConfiguration(){return new NativeManagedConfigurationService(store,admin,new NativeProcessApiAdapter(transport));}
    GatewayServiceIdentity identities(){return identities;}
    List<Map<String,Object>> verifyAtomicAdmissionCalls(int expected){
        var records=controlObservation.records().stream().filter(row->row.get("path").toString().startsWith("/enterprise/internal/ai/native-request-")).toList();
        assertFalse(records.stream().anyMatch(row->{
            String path=row.get("path").toString();
            // V2 reuses this credential-revocation hook; it neither claims nor sends a V1 request.
            return path.startsWith("/enterprise/internal/ai/native-request-holds")
                && !path.equals("/enterprise/internal/ai/native-request-holds/credential-authentication-failed");
        }),"V2 gateway must not use independent V1 send claims");
        for(String suffix:List.of(":admit",":finish")){
            var calls=records.stream().filter(row->row.get("method").equals("POST")&&row.get("path").toString().endsWith(suffix)).toList();
            assertEquals(expected,calls.size(),suffix);assertTrue(calls.stream().allMatch(row->row.get("status").equals(200)),suffix);
        }
        assertEquals(expected,records.stream().filter(row->row.get("method").equals("POST")&&row.get("path").equals("/enterprise/internal/ai/native-request-registrations")).count());
        return records;
    }
    NativeDiagnosticWorkbenchConfiguration configuration(){assertNotNull(configuration);return configuration;}
    NativeWorkerChannelService workerAuthority(){return compose.workerAuthority();}
    NativeDirectIngressService ingressAuthority(){return compose.ingressAuthority();}
    void provisionDiagnosticPrincipal(String organization,String user,String team) throws Exception {
        admin.createTeam(team,organization);
        var body=new LinkedHashMap<String,Object>();body.put("user_id",user);body.put("team_id",team);
        body.put("organizations",List.of(organization));body.put("max_budget",null);body.put("budget_duration","1mo");
        body.put("auto_create_key",false);body.put("send_invite_email",false);body.put("user_role","internal_user");
        call("POST","/user/new",body);
        admin.verifyDiagnosticUser(user,organization,team);admin.verifyTeam(team,organization);
    }
    Map<String,Object> evidence() throws Exception {
        var evidence=new LinkedHashMap<String,Object>();
        evidence.put("imageId",IMAGE_ID);evidence.put("nativeContainerId",compose==null?process.getContainerId():compose.container("native"));
        evidence.put("nativePostgresContainerId",compose==null?postgres.getContainerId():compose.container("native-postgres"));
        evidence.put("mockLicense",true);evidence.put("physicalMtls",true);
        if(compose!=null&&Boolean.getBoolean("daswork.native.desktop-diagnostic-ingress")) {
            var observed=compose.observeDirectIngress();
            var identity=new NativeProcessApiAdapter(transport).inspect();
            assertEquals(1,identity.namespacePid(),"The native endpoint must be the exact uvicorn entry process");
            evidence.put("directIngressObservation",observed);evidence.put("nativeProcessIdentity",identity);
            evidence.put("productionDirectIngressPidChainQualified",false);
        }
        evidence.putAll(refreshServingEvidence());
        evidence.put("nativeHttpCalls",json.read(execute("cat","/tmp/native-java-observations.json"),List.class));
        evidence.put("controlClientCalls",json.read(execute("cat","/tmp/native-control-client-observations.json"),List.class));
        evidence.put("controlHttpCalls",controlObservation.records());
        if(compose!=null)evidence.put("compose",compose.evidence());return evidence;
    }
    /** Refresh actual signed sources without serializing growing call logs or inventorying the entire Compose project. */
    Map<String,Object> refreshServingEvidence() throws Exception {
        var evidence=new LinkedHashMap<String,Object>();
        if(compose!=null&&Boolean.getBoolean("daswork.native.desktop-diagnostic-pid")) {
            var captured=compose.observeEnginePid();
            evidence.put("enginePidCapture",captured);evidence.put("enginePidNativeIdentity",verifyEnginePid(captured));
            evidence.put("enginePidJavaReceipts",compose.ingestEnginePid(store,sourceActor,captured));
            if(Boolean.getBoolean("daswork.native.desktop-diagnostic-process-profile"))evidence.put("workerTopology",
                compose.observeWorkers(store,captured,NativeWorkerChannelService.probe(new NativeProcessApiAdapter(transport),transport,admin),configuration));
            evidence.put("signedPidChainAcceptedByJavaServices",true);
            evidence.put("trustedPidSignatureChainUploaded",false);
        }
        return evidence;
    }
    /** Actual extra uvicorn process, complete signed Linux census, and the production Key publication gate. */
    Map<String,Object> verifyUnexpectedWorkerFailsClosed(
        org.dromara.web.enterprise.model.NativeModelPermissionEffectivenessService effectiveness,
        NativeV1Contracts.KeyBinding binding,Map<String,Object> evidence) throws Exception {
        assertNotNull(compose);
        String originalProcess=new NativeProcessApiAdapter(transport).inspect().observation().processId();
        String marker="/tmp/pf-extra-worker-"+UUID.randomUUID()+".json";
        evidence.put("originalProcessId",originalProcess);
        evidence.put("boundary","EXTRA_NATIVE_UVICORN_STARTING_WITHOUT_A_PUBLISHED_PORT_OR_MODEL_CALL");
        store.tx(()->{effectiveness.requireCurrentCommit(42,"dw-model-100-r1-p1",binding);return null;});
        String launch="import json,pathlib,subprocess; "+
            "p=subprocess.Popen(['/app/.venv/bin/python','-m','uvicorn','daswork_native_policy.app:create_app','--factory',"+
            "'--host','127.0.0.1','--port','4001','--lifespan','off'],stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,"+
            "stderr=subprocess.DEVNULL,start_new_session=True); "+
            "pathlib.Path('"+marker+"').write_text(json.dumps({'pid':p.pid,'startTicks':pathlib.Path('/proc/'+str(p.pid)+'/stat').read_text().rsplit(')',1)[1].split()[19]})); p.wait()";
        var supervisor=java.util.concurrent.Executors.newSingleThreadExecutor();
        var launched=supervisor.submit(()->execute("/app/.venv/bin/python","-c",launch));
        Throwable bodyFailure=null;
        try {
            long readyUntil=System.nanoTime()+Duration.ofSeconds(5).toNanos();
            while(!"True".equals(execute("/app/.venv/bin/python","-c","import pathlib; print(pathlib.Path('"+marker+"').is_file())").strip())) {
                if(launched.isDone())launched.get();
                assertTrue(System.nanoTime()<readyUntil,"Owned extra worker did not start within the fixture bound");
            }
            var owned=json.read(execute("cat",marker),Map.class);
            evidence.put("extraWorkerNamespacePid",owned.get("pid"));
            var capture=compose.observeEnginePid();
            evidence.put("extraProcessCapture",capture);
            var mapped=(Map<?,?>)capture.get("hostPidMap");
            var containers=(List<?>)mapped.get("containers");assertEquals(1,containers.size());
            var processes=(List<?>)((Map<?,?>)containers.getFirst()).get("processes");
            assertTrue(processes.size()>2,"Complete real census must retain the additional process");
            assertTrue(processes.stream().map(p->(Map<?,?>)p).anyMatch(p->
                ((Number)p.get("namespacePid")).longValue()==((Number)owned.get("pid")).longValue()));
            evidence.put("systemProcessCountWithExtraWorker",processes.size());
            evidence.put("publication",compose.ingestEnginePid(store,sourceActor,capture));
            var topology=assertThrows(org.dromara.web.enterprise.EnterpriseException.class,
                ()->workerAuthority().observeDeclared());
            evidence.put("topologyRejection",topology.code());
            var denied=assertThrows(org.dromara.web.enterprise.EnterpriseException.class,
                ()->store.tx(()->{effectiveness.requireCurrentCommit(42,"dw-model-100-r1-p1",binding);return null;}));
            assertEquals("NATIVE_DIRECT_INGRESS_UNAVAILABLE",denied.code());
            evidence.put("keyPublicationRejection",denied.code());
            assertEquals(0,store.jdbc().queryForObject("select count(*) from enterprise_ai_native_credential",Integer.class));
            assertEquals(0,store.jdbc().queryForObject("select count(*) from enterprise_ai_native_request_admission",Integer.class));
            evidence.put("businessCredentialsCreated",0);evidence.put("businessAdmissionsCreated",0);
        } catch(Exception|AssertionError failure) {
            bodyFailure=failure;throw failure;
        } finally {
            // Kill only this owned process group after checking its original /proc start identity.
            try {
                try {
                    execute("/app/.venv/bin/python","-c","""
                        import json,os,pathlib,signal,time
                        f=pathlib.Path('%s'); d=json.loads(f.read_text()); p=pathlib.Path('/proc/'+str(d['pid'])+'/stat')
                        assert p.exists() and p.read_text().rsplit(')',1)[1].split()[19]==d['startTicks']
                        def owned_alive():
                            try:
                                fields=p.read_text().rsplit(')',1)[1].split()
                                return fields[19]==d['startTicks'] and fields[0]!='Z'
                            except FileNotFoundError:
                                return False
                        os.killpg(d['pid'],signal.SIGTERM)
                        until=time.monotonic()+1
                        while owned_alive() and time.monotonic()<until: time.sleep(.05)
                        if owned_alive(): os.killpg(d['pid'],signal.SIGKILL)
                        f.unlink()
                        """.formatted(marker));
                    launched.get(10,java.util.concurrent.TimeUnit.SECONDS);
                } finally {
                    supervisor.shutdownNow();assertTrue(supervisor.awaitTermination(10,java.util.concurrent.TimeUnit.SECONDS));
                }
            } catch(Exception|AssertionError cleanupFailure) {
                if(bodyFailure!=null)bodyFailure.addSuppressed(cleanupFailure);else throw cleanupFailure;
            }
        }
        evidence.put("restoredServingEvidence",refreshServingEvidence());
        assertEquals(originalProcess,new NativeProcessApiAdapter(transport).inspect().observation().processId());
        // Existing scheduled permission work restores evidence under its original ten-second lifetime.
        long until=System.nanoTime()+Duration.ofSeconds(30).toNanos();
        while(true) {
            try {store.tx(()->{effectiveness.requireCurrentCommit(42,"dw-model-100-r1-p1",binding);return null;});break;}
            catch(org.dromara.web.enterprise.EnterpriseException notReady) {
                if(System.nanoTime()>=until)throw notReady;
                Thread.sleep(100);
            }
        }
        evidence.put("originalProcessRestored",true);evidence.put("keyPublicationRestored",true);
        return evidence;
    }

    @SuppressWarnings("unchecked") private NativeProcessApiAdapter.ProcessIdentity verifyEnginePid(Map<String,Object> capture) {
        var mapped=(Map<String,Object>)capture.get("hostPidMap");
        var rows=(List<Map<String,Object>>)mapped.get("containers");assertEquals(1,rows.size());
        var direct=(Map<String,Object>)capture.get("directIngress");
        var row=rows.getFirst();assertEquals(direct.get("containerId"),row.get("containerId"));
        assertEquals(((Number)direct.get("entryEngineHostPid")).longValue(),((Number)row.get("entryEngineHostPid")).longValue());
        var processes=(List<Map<String,Object>>)row.get("processes");
        var entries=processes.stream().filter(p->((Number)p.get("engineHostPid")).longValue()==
            ((Number)row.get("entryEngineHostPid")).longValue()).toList();
        assertEquals(1,entries.size(),"One exact entry process must exist in the complete unfiltered map");
        var process=entries.getFirst();
        assertEquals(((Number)row.get("entryEngineHostPid")).longValue(),((Number)process.get("engineHostPid")).longValue());
        var identity=new NativeProcessApiAdapter(transport).inspect();assertEquals(1,identity.namespacePid());
        assertEquals(identity.namespacePid(),((Number)process.get("namespacePid")).intValue());
        assertEquals(identity.pidNamespaceInode(),((Number)process.get("pidNamespaceInode")).longValue());
        assertEquals(identity.hostStartTicks(),((Number)process.get("hostStartTicks")).longValue());
        return identity;
    }
    private void call(String method,String path,Map<String,?> body) throws Exception {
        var response=tls.client(null).send(HttpRequest.newBuilder(URI.create(origin()+path)).timeout(Duration.ofSeconds(15))
            .header("Authorization","Bearer "+master).header("Content-Type","application/json")
            .method(method,HttpRequest.BodyPublishers.ofString(json.write(body))).build(),HttpResponse.BodyHandlers.ofString());
        assertEquals(200,response.statusCode(),"Native fixture setup refused: "+path);
    }
    private void awaitNativeHttps() throws Exception {
        var client=tls.client(null);long until=System.nanoTime()+Duration.ofMinutes(3).toNanos();
        while(System.nanoTime()<until) {
            try {
                var response=client.send(HttpRequest.newBuilder(URI.create(origin()+"/health/liveliness"))
                    .timeout(Duration.ofSeconds(2)).GET().build(),HttpResponse.BodyHandlers.discarding());
                if(response.statusCode()==200)return;
            }catch(java.io.IOException ignored) { }
            Thread.sleep(200);
        }
        fail("Owned Compose native HTTPS endpoint did not become ready");
    }
    private void verifyRuntime() throws Exception {
        var manifest=execute("python","/app/daswork/verify-runtime.py","--expect","/app/daswork/build-manifest.json");
        assertTrue(manifest.contains("\"status\": \"PASS\""));
        var modules=execute("python","-c","import hashlib,json,pathlib;print(json.dumps({p.name:hashlib.sha256(p.read_bytes()).hexdigest() for p in pathlib.Path('/opt/daswork-policy/daswork_native_policy').glob('*.py')}))");
        var expected=new TreeMap<String,String>();
        try(var files=Files.list(Path.of("../../litellm-runtime/native-policy-v1/daswork_native_policy"))){
            for(var path:files.filter(value->value.toString().endsWith(".py")).toList())
                expected.put(path.getFileName().toString(),HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(Files.readAllBytes(path))));
        }
        assertEquals(expected,json.read(modules.strip(),Map.class));
    }
    private String execute(String... command) throws Exception {
        if(compose!=null)return compose.nativeExec(command);
        var result=process.execInContainer(command);assertEquals(0,result.getExitCode());return result.getStdout();
    }
    static String serverPin(DeploymentTestTls tls) throws Exception {
        try(var input=Files.newInputStream(tls.root.resolve("server.crt"))){
            return GatewayServiceIdentity.fingerprint((java.security.cert.X509Certificate)java.security.cert.CertificateFactory.getInstance("X.509").generateCertificate(input));
        }
    }
    @Override public void close() {
        if(transport!=null)transport.close();if(process!=null)process.close();if(postgres!=null)postgres.close();
        try{if(compose!=null)compose.stopNative();}
        catch(Exception failure){throw new IllegalStateException("Cannot stop owned Compose native process",failure);}
        finally{if(control!=null)control.stop();application.close();if(network!=null)network.close();}
    }
    @org.springframework.boot.test.context.TestConfiguration(proxyBeanMethods=false)
    @org.springframework.web.servlet.config.annotation.EnableWebMvc
    @org.springframework.context.annotation.Import({NativeModelCheckRequestHoldController.class,EnterpriseGateConfig.Errors.class})
    static class ControlConfiguration { }
    @org.springframework.boot.test.context.TestConfiguration(proxyBeanMethods=false)
    @org.springframework.context.annotation.Import(HistoricalGatewayRequestHoldControllerFixture.class)
    static class EmployeeControlConfiguration { }
}
