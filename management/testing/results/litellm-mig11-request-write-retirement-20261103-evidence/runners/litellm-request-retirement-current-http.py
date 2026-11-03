from pathlib import Path
import json,hashlib,shutil
root=Path('/Users/nallylin/Documents/code/dasCowork');out=root/'management/testing/results/litellm-mig11-request-write-retirement-20261103-evidence';test='management/backend/ruoyi-admin/src/test/java/org/dromara/web/enterprise/gateway/'
meta=json.loads((out/'backend-round2-meta.json').read_text());assert meta['state']=='FINISHED' and meta['exitCode']==0,meta
for name,typ in [('HistoricalNativeRequestRegistrationFixture','NativeRequestRegistrationStore'),('HistoricalNativeRequestAdmissionFixture','NativeRequestAdmissionStore')]:
 p=root/test/(name+'.java');s=p.read_text();assert 'currentStore()' not in s;anchor='    public '+('Registration get' if 'Registration' in name else 'Result get');pos=s.index(anchor);s=s[:pos]+f'    {typ} currentStore()'+'{return current;}\n'+s[pos:];p.write_text(s)
p=root/test/'NativeTurnActivationIT.java';s=p.read_text();anchor='    private record AtomicAdmissionFixture(';assert s.count(anchor)==1
extra='''    @Test void businessCurrentV2RetirementKeepsOriginalRecoveryAndCleanupOnActualMtls() throws Exception {
        var registrations=registrationStore();var fixture=atomicAdmission();
        var original=provedRegistration(prepared.credential(),"current-retired-v2-turn");
        assertTrue(fixture.store().admit(principal,original.id()).maySend(),"Only the explicit historical fixture seeds a sent request");
        var priorRegistrations=all("enterprise_ai_native_request_registration");var priorAdmissions=all("enterprise_ai_native_request_admission");var priorHolds=all("enterprise_ai_native_request_hold");
        var transport=new GatewayTlsTransport("127.0.0.1",0,tls.server.toString(),tls.password,tls.trust.toString(),tls.password);
        var application=new org.springframework.web.context.support.AnnotationConfigWebApplicationContext();
        application.getEnvironment().getPropertySources().addFirst(new org.springframework.core.env.MapPropertySource("current-v2-retirement",Map.of("enterprise.enabled","true","enterprise.ai.gateway.enabled","true")));
        application.addBeanFactoryPostProcessor(beans->{beans.registerSingleton("currentRegistrations",registrations.currentStore());beans.registerSingleton("currentAdmissions",fixture.store().currentStore());beans.registerSingleton("currentJson",JSON);});
        application.register(CurrentRetiredRequestHttpConfiguration.class);
        var factory=new org.springframework.boot.jetty.servlet.JettyServletWebServerFactory();factory.setAddress(java.net.InetAddress.getLoopbackAddress());factory.setPort(0);factory.addServerCustomizers(transport::install);
        var server=factory.getWebServer(context->{
            application.setServletContext(context);var servlet=context.addServlet("current-v2",new org.springframework.web.servlet.DispatcherServlet(application));servlet.setLoadOnStartup(1);servlet.addMapping("/");
            var physical=context.addFilter("current-mtls",new GatewayServiceFilter(transport,identities));physical.addMappingForUrlPatterns(EnumSet.of(jakarta.servlet.DispatcherType.REQUEST),false,"/*");
            var gate=context.addFilter("current-gate",new EnterpriseGateFilter(mock(EnterpriseAuthService.class),mock(EnterpriseSessions.class)));gate.addMappingForUrlPatterns(EnumSet.of(jakarta.servlet.DispatcherType.REQUEST),true,"/*");
        });
        try{
            server.start();var client=tls.client("worker");String base="https://localhost:"+transport.localPort()+"/enterprise/internal/ai/native-request-registrations";
            for(String path:List.of(base,base+"/"+original.id()+":admit")){
                var request=java.net.http.HttpRequest.newBuilder(java.net.URI.create(path)).timeout(Duration.ofSeconds(10)).header("Content-Type","application/json").POST(java.net.http.HttpRequest.BodyPublishers.ofString("not-json")).build();
                var response=client.send(request,java.net.http.HttpResponse.BodyHandlers.ofString());assertEquals(410,response.statusCode(),response.body());assertEquals("LEGACY_EXECUTION_WRITE_RETIRED",JSON.read(response.body(),Map.class).get("errorCode"));assertEquals("no-store",response.headers().firstValue("cache-control").orElseThrow());
            }
            assertEquals(priorRegistrations,all("enterprise_ai_native_request_registration"));assertEquals(priorAdmissions,all("enterprise_ai_native_request_admission"));assertEquals(priorHolds,all("enterprise_ai_native_request_hold"));
            var snapshot=holdHttp(client,base+"/"+original.id(),"GET",null);assertEquals("NATIVE_REQUEST_SNAPSHOT_V2",snapshot.get("profile"));assertFalse(snapshot.containsKey("maySend"));assertEquals("SEND_CLAIMED",JSON.map(snapshot.get("execution")).get("state"));
            String control=JSON.write(new GatewayRequestRegistrationController.Control(2,NativeRequestAdmissionStore.PROFILE));
            var cancelled=holdHttp(client,base+"/"+original.id()+":cancel","POST",control);assertEquals(false,cancelled.get("maySend"));assertEquals("UNKNOWN",JSON.map(cancelled.get("execution")).get("state"));
            for(boolean finished:new boolean[]{false,true}){
                String completion=JSON.write(new GatewayRequestRegistrationController.Completion(2,NativeRequestAdmissionStore.PROFILE,finished));
                var result=holdHttp(client,base+"/"+original.id()+":finish","POST",completion);assertEquals(false,result.get("maySend"));assertEquals(finished?"UPSTREAM_FINISHED":"UNKNOWN",JSON.map(result.get("execution")).get("state"));
            }
            assertEquals("UPSTREAM_FINISHED",JSON.map(holdHttp(client,base+"/"+original.id(),"GET",null).get("execution")).get("state"));
            assertFalse(fixture.store().currentStore().get(principal,original.id()).maySend());assertEquals(1L,count("enterprise_ai_native_request_admission"));assertEquals(1,new TaskExecutionLimitService(store,"3","120","2").snapshot(prepared.task()).consumedCalls());
        }finally{server.stop();application.close();}
    }
    @org.springframework.boot.test.context.TestConfiguration(proxyBeanMethods=false)
    @org.springframework.web.servlet.config.annotation.EnableWebMvc
    @org.springframework.context.annotation.Import({GatewayRequestRegistrationController.class,EnterpriseGateConfig.Errors.class})
    static class CurrentRetiredRequestHttpConfiguration { }
'''
s=s.replace(anchor,extra+anchor);p.write_text(s)
frozen=json.loads((out/'source-at-backend-round2.json').read_text());updated={n:hashlib.sha256((root/n).read_bytes()).hexdigest() for n in frozen};changed=[n for n in frozen if frozen[n]!=updated[n]];assert len(changed)==3 and not any('/src/main/' in n for n in changed),changed
(out/'source-at-backend-round3.json').write_text(json.dumps(updated,indent=2)+'\n')
for n in changed:
 dest=out/'backend-round3-sources'/n;dest.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(root/n,dest)
(out/'round3-scope.json').write_text(json.dumps({'reason':'Independently validate actual production Controller, mTLS filter and enterprise gate for retired writes and original read/cancel/finish without another send','changedPaths':changed,'productionCodeChanged':False,'existingAssertionsChanged':False,'selectedCase':'NativeTurnActivationIT#businessCurrentV2RetirementKeepsOriginalRecoveryAndCleanupOnActualMtls','inferenceCalls':0},indent=2)+'\n');shutil.copy2(__file__,out/'runners'/Path(__file__).name);print(json.dumps({'addedCurrentMtlsCase':True,'changedOnlyTestPaths':changed}))
