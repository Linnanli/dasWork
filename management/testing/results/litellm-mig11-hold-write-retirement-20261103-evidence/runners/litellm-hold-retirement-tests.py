from pathlib import Path
import re,json,shutil,hashlib
root=Path('/Users/nallylin/Documents/code/dasCowork');base=root/'management/backend/ruoyi-admin/src/test/java/org/dromara/web/enterprise/gateway';out=root/'management/testing/results/litellm-mig11-hold-write-retirement-20261103-evidence'
def replace_test(s,name,nextname,body):
 a=s.index('    @Test void '+name);b=s.index('    @Test void '+nextname,a);return s[:a]+body+s[b:]
p=base/'GatewayRequestHoldControllerTest.java';s=p.read_text();s=s.replace('()->controller.claim(original.id(),r));}\n        var malformed','()->controller.cancel(original.id(),r));}\n        var malformed')
s=replace_test(s,'observationCannotAcceptCallerCredentialIdBodyOrGrantAndDelegatesOnlyAuthenticatedHash','onlyFreshClaimReplyContainsEphemeralPermissionAndGetCannotRecoverIt','''    @Test void retiredObservationNeverParsesOrWritesCallerSuppliedScope() throws Exception {
        for(String body:List.of("{\\"schemaVersion\\":1,\\"maySend\\":true}","not-json","x".repeat(2049))){
            var failure=assertThrows(EnterpriseException.class,()->controller.observe(request(body,true)));
            assertEquals("LEGACY_EXECUTION_WRITE_RETIRED",failure.code());
        }
        assertEquals("SERVICE_IDENTITY_UNTRUSTED",assertThrows(EnterpriseException.class,()->controller.observe(request("not-json",false))).code());verifyNoInteractions(holds);
    }
''')
s=replace_test(s,'onlyFreshClaimReplyContainsEphemeralPermissionAndGetCannotRecoverIt','completionRequiresExplicitTransportBooleanAndCancelDelegatesTheOriginalOnly','''    @Test void retiredClaimCannotGrantSendAndOriginalGetRemainsReadOnly() throws Exception {
        for(String body:List.of("{\\"schemaVersion\\":1}","not-json","x".repeat(2049)))
            assertEquals("LEGACY_EXECUTION_WRITE_RETIRED",assertThrows(EnterpriseException.class,()->controller.claim(original.id(),request(body,true))).code());
        verifyNoInteractions(holds);when(holds.get(principal,original.id())).thenReturn(original);
        var result=controller.get(original.id(),request("",true)).getData();assertEquals(original.id(),result.get("id"));assertEquals("SEND_CLAIMED",result.get("state"));assertFalse(result.containsKey("maySend"));verify(holds).get(principal,original.id());verifyNoMoreInteractions(holds);
    }
''');p.write_text(s)
p=base/'DesktopRequestHoldControllerTest.java';s=p.read_text();s=replace_test(s,'strictSignatureEnvelopeRejectsExtraDuplicateWrongTypesOversizeAndMalformedUtf8','exactRouteDelegatesOnlyFixedIdAndSignatureAndRejectsQueryExpansion','''    @Test void retiredConfirmationNeverParsesOrWritesCallerSignature() throws Exception {
        var service=mock(DesktopRequestHoldService.class);var sessions=mock(EnterpriseSessions.class);var controller=new DesktopRequestHoldController(service,sessions);
        for(String body:List.of("{\\"schemaVersion\\":1,\\"signature\\":\\"forged\\"}","not-json","x".repeat(1025))){
            var r=request("POST","/");r.setContent(body.getBytes(StandardCharsets.UTF_8));
            assertEquals("LEGACY_EXECUTION_WRITE_RETIRED",assertThrows(EnterpriseException.class,()->controller.confirm(UUID.randomUUID().toString(),r)).code());
        }
        verify(sessions,times(3)).requireDesktop();verifyNoInteractions(service);
    }
''')
s=replace_test(s,'exactRouteDelegatesOnlyFixedIdAndSignatureAndRejectsQueryExpansion','desktopGateRetainsNormalDesktopReadsAndRetiresConfirmationWrites','''    @Test void retiredConfirmationStillRequiresDesktopAndReadQueryCannotExpandScope() throws Exception {
        var service=mock(DesktopRequestHoldService.class);var sessions=mock(EnterpriseSessions.class);var controller=new DesktopRequestHoldController(service,sessions);String id=UUID.randomUUID().toString();
        when(sessions.requireDesktop()).thenThrow(new EnterpriseException("AUTH_REQUIRED",401,"请登录"));var r=request("POST","/");r.setContent("not-json".getBytes(StandardCharsets.UTF_8));
        assertEquals("AUTH_REQUIRED",assertThrows(EnterpriseException.class,()->controller.confirm(id,r)).code());verify(sessions).requireDesktop();
        var query=request("GET","/");query.addParameter("claim","true");assertThrows(EnterpriseException.class,()->controller.get(id));verifyNoInteractions(service);
    }
''');p.write_text(s)
# Copy the existing real TLS/current-filter harness; only seed through the explicit historical fixture.
p=base/'NativeTurnActivationIT.java';s=p.read_text();a=s.index('    @Test void businessCurrentV2Retirement');b=s.index('    private record AtomicAdmissionFixture',a);template=s[a:b];setup=template[template.index('        var transport='):template.index('        try{')];setup=setup.replace('CurrentRetiredRequestHttpConfiguration','CurrentRetiredHoldHttpConfiguration').replace('registrations.currentStore()','holds.currentStore()').replace('actualRegistrations','actualHolds').replace('actualAdmissions','unusedAdmissions')
# Registration harness has an admission singleton too; V1 needs only the real hold store.
setup='\n'.join(line for line in setup.split('\n') if 'registerSingleton("admissions"' not in line)
setup=setup.replace('registerSingleton("registrations",registrations.currentStore())','registerSingleton("holds",holds.currentStore())')
case='''    @Test void businessCurrentV1RetirementKeepsOriginalRecoveryAndSecurityCleanupOnActualMtls() throws Exception {
        businessAuthority();var original=businessObserve(uuid());confirm(original);assertTrue(holds.claim(principal,original.id()).maySend(),"Historical fixture seeds the original sent request only");
        var beforeHolds=all("enterprise_ai_native_request_hold");var beforeSources=all("enterprise_ai_native_authenticated_request");
        var beforeActivations=all("enterprise_ai_native_turn_activation");var beforeLimits=all("enterprise_ai_task_limit");
'''+setup+'''        try{
            server.start();var client=tls.client("worker");String base="https://localhost:"+transport.localPort()+"/enterprise/internal/ai/native-request-holds";
            for(String path:List.of(base,base+"/"+original.id()+":claim")){
                var request=java.net.http.HttpRequest.newBuilder(java.net.URI.create(path)).timeout(Duration.ofSeconds(10)).header("Content-Type","application/json").POST(java.net.http.HttpRequest.BodyPublishers.ofString("not-json")).build();
                var response=client.send(request,java.net.http.HttpResponse.BodyHandlers.ofString());assertEquals(410,response.statusCode(),response.body());assertEquals("LEGACY_EXECUTION_WRITE_RETIRED",JSON.read(response.body(),Map.class).get("errorCode"));assertEquals("no-store",response.headers().firstValue("cache-control").orElseThrow());
            }
            assertEquals(beforeHolds,all("enterprise_ai_native_request_hold"));assertEquals(beforeSources,all("enterprise_ai_native_authenticated_request"));assertEquals(beforeActivations,all("enterprise_ai_native_turn_activation"));assertEquals(beforeLimits,all("enterprise_ai_task_limit"));
            var snapshot=holdHttp(client,base+"/"+original.id(),"GET",null);assertEquals("SEND_CLAIMED",snapshot.get("state"));assertFalse(snapshot.containsKey("maySend"));assertEquals(original.expiresAt().toString(),snapshot.get("expiresAt"));assertEquals(original.nonce(),snapshot.get("nonce"));
            String control=JSON.write(new GatewayRequestHoldController.Control(1));
            var cancelled=holdHttp(client,base+"/"+original.id()+":cancel","POST",control);assertEquals("UNKNOWN",cancelled.get("state"));assertFalse(cancelled.containsKey("maySend"));
            for(boolean finished:new boolean[]{false,true}){
                var result=holdHttp(client,base+"/"+original.id()+":finish","POST",JSON.write(new GatewayRequestHoldController.Completion(1,finished)));
                assertEquals(finished?"UPSTREAM_FINISHED":"UNKNOWN",result.get("state"));assertFalse(result.containsKey("maySend"));
            }
            var denied=holdHttp(client,base+"/"+original.id()+":authentication-failed","POST",control);assertEquals("NATIVE_AUTHENTICATION_TERMINATED",denied.get("errorCode"));assertEquals(original.id(),denied.get("holdId"));assertFalse(denied.containsKey("maySend"));
            var credentialDenied=holdHttp(client,base+"/credential-authentication-failed","POST",JSON.write(new GatewayRequestHoldController.CredentialFailure(1,original.owner().nativeKeyFingerprint())));assertEquals(original.owner().taskId(),credentialDenied.get("taskId"));assertEquals(original.owner().generation(),credentialDenied.get("generation"));assertEquals("NATIVE_AUTHENTICATION_TERMINATED",credentialDenied.get("errorCode"));assertFalse(credentialDenied.containsKey("maySend"));
            var recovered=holds.currentStore().get(principal,original.id());assertEquals("UPSTREAM_FINISHED",recovered.state());assertEquals(original.expiresAt(),recovered.expiresAt());assertEquals(original.nonce(),recovered.nonce());assertEquals(1L,count("enterprise_ai_native_request_hold"));assertEquals(1L,count("enterprise_ai_native_authentication_failure"));assertEquals(1L,count("enterprise_ai_native_credential_authentication_failure"));
        }finally{server.stop();application.close();}
    }
    @org.springframework.boot.test.context.TestConfiguration(proxyBeanMethods=false)
    @org.springframework.web.servlet.config.annotation.EnableWebMvc
    @org.springframework.context.annotation.Import({GatewayRequestHoldController.class,EnterpriseGateConfig.Errors.class})
    static class CurrentRetiredHoldHttpConfiguration { }
''';s=s[:b]+case+s[b:];p.write_text(s)
# Record method-sized preservation, because the removed writer methods were interleaved between retained blocks.
main=Path('management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway')
def method(text,name):
 lines=text.splitlines(keepends=True);start=next(i for i,l in enumerate(lines) if re.match(r'^    (?:public |private |static |Hold |List<).*\b'+re.escape(name)+r'\(',l));end=start+1
 while end<len(lines) and not re.match(r'^    [^ \n}]',lines[end]):end+=1
 return ''.join(lines[start:end])
checks={}
for name,methods in {'GatewayRequestHoldStore':['cancel','cancelCommit','finish','failAuthentication','failCredentialAuthentication','get','executionDeadline','desktopGetCommit','desktopDiscoverCommit','desktopDiscoverySourceCommit','desktopOwned','confirmationPayload'],'DesktopRequestHoldService':['discover','get','live','commit','view']}.items():
 before=(out/'sources/original'/main/(name+'.java')).read_text();now=(root/main/(name+'.java')).read_text()
 for m in methods:checks[name+'.'+m]=method(before,m)==method(now,m)
assert all(checks.values()),checks
(out/'retained-source-blocks-before-tests.json').write_text(json.dumps(checks,indent=2)+'\n');shutil.copy2('/tmp/litellm-hold-retirement-edit.py',out/'runners/litellm-hold-retirement-edit.py');shutil.copy2(__file__,out/'runners'/Path(__file__).name);print(json.dumps(checks))
