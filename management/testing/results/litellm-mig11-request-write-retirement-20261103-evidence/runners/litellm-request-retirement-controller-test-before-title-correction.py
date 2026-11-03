from pathlib import Path
import shutil
root=Path('/Users/nallylin/Documents/code/dasCowork');out=root/'management/testing/results/litellm-mig11-request-write-retirement-20261103-evidence';name='management/backend/ruoyi-admin/src/test/java/org/dromara/web/enterprise/gateway/NativeRequestRegistrationControllerTest.java';s=(root/name).read_text()
def swap(start,end,replacement):
 global s
 a=s.index(start);b=s.index(end,a);s=s[:a]+replacement+s[b:]
s=s.replace('    private final DesktopRequestRegistrationController desktop=new DesktopRequestRegistrationController(registrations,JSON);','    private final EnterpriseSessions sessions=mock(EnterpriseSessions.class);\n    private final DesktopRequestRegistrationController desktop=new DesktopRequestRegistrationController(registrations,sessions);')
s=s.replace('/** Strict versioned envelopes and audience gates; actual gateway TLS, PostgreSQL and signatures are tested separately. */','/** Current closure, retained strict read/cleanup envelopes and audience gates; historical producers are test-only. */')
swap('    @Test void absentPhysicalPrincipal','    @Test void finalControl', '''    @Test void absentPhysicalPrincipalCannotUseBearerOrForwardedCertificateHeaders(){
        var r=request(control(),false);r.addHeader("Authorization","Bearer fixture");r.addHeader("X-SSL-Client-Verify","SUCCESS");
        assertEquals("SERVICE_IDENTITY_UNTRUSTED",assertThrows(EnterpriseException.class,()->gateway.admit(id,r)).code());
        assertEquals("SERVICE_IDENTITY_UNTRUSTED",assertThrows(EnterpriseException.class,()->gateway.register(r)).code());
        verifyNoInteractions(registrations,admissions);
    }
''')
s=s.replace('void finalControlRejectsV1MissingProfilesDuplicatesExtensionsTypesAndMalformedContent','void retainedCancellationRejectsV1MissingProfilesDuplicatesExtensionsTypesAndMalformedContent').replace('assertThrows(EnterpriseException.class,()->gateway.admit(id,r));','assertThrows(EnterpriseException.class,()->gateway.cancel(id,r));')
swap('    @Test void registrationAccepts','    @Test void onlyFreshFinal', '''    @Test void oldRegistrationAndAdmissionRemainClosedWithoutDecodingOrCallingStores() throws Exception {
        for(String body:List.of("{}","not-json","{\\"maySend\\":true,\\"key\\":\\"must-not-register\\"}")){
            assertEquals("LEGACY_EXECUTION_WRITE_RETIRED",assertThrows(EnterpriseException.class,()->gateway.register(request(body,true))).code());
            assertEquals("LEGACY_EXECUTION_WRITE_RETIRED",assertThrows(EnterpriseException.class,()->gateway.admit(id,request(body,true))).code());
        }
        var input=new GatewayRequestRegistrationController.Registration(2,NativeRequestRegistrationStore.PROFILE,"a".repeat(64),id,"thread","turn","route","b".repeat(64));
        assertFalse(input.toString().contains("a".repeat(64)));verifyNoInteractions(registrations,admissions);
    }
''')
swap('    @Test void onlyFreshFinal','    @Test void completionNeeds', '''    @Test void gatewayAndDesktopSnapshotsRetainOriginalStateWithoutAnySendOpportunity() throws Exception {
        var original=new NativeRequestRegistrationStore.Snapshot(original(),execution());
        when(registrations.snapshot(principal,id)).thenReturn(original);when(registrations.desktopGet(id)).thenReturn(original);
        var snapshot=gateway.get(id,request("",true)).getData();assertEquals("NATIVE_REQUEST_SNAPSHOT_V2",snapshot.get("profile"));assertFalse(snapshot.containsKey("maySend"));
        var sent=JSON.map(snapshot.get("execution"));assertEquals("NATIVE_REQUEST_EXECUTION_V2",sent.get("profile"));assertEquals("SEND_CLAIMED",sent.get("state"));assertFalse(sent.containsKey("maySend"));
        assertEquals(snapshot,desktop.get(id).getData());verify(registrations).snapshot(principal,id);verify(registrations).desktopGet(id);verifyNoMoreInteractions(registrations);verifyNoInteractions(admissions);
    }
''')
swap('    @Test void desktopProofRequires','    @Test void discoveryRequires', '''    @Test void oldDesktopProofRequiresCurrentDesktopIdentityAndCannotWriteAnotherProof() throws Exception {
        when(sessions.requireDesktop()).thenReturn(new EnterpriseActor(42,"fixture",EnterpriseActor.EMPLOYEE,EnterpriseActor.NORMAL,1,EnterpriseActor.DESKTOP));
        String signature=Base64.getEncoder().encodeToString(new byte[64]);var input=new DesktopRequestRegistrationController.Proof(2,NativeRequestRegistrationStore.PROFILE,signature);
        for(String body:List.of(JSON.write(input),"{}","not-json","{\\"maySend\\":true}")){
            var failure=assertThrows(EnterpriseException.class,()->desktop.prove(id,request(body,false)));assertEquals(410,failure.status());assertEquals("LEGACY_EXECUTION_WRITE_RETIRED",failure.code());
        }
        verify(sessions,times(4)).requireDesktop();assertFalse(input.toString().contains(signature));
        when(sessions.requireDesktop()).thenThrow(new EnterpriseException("AUTH_REVOKED",401,"revoked"));
        assertEquals("AUTH_REVOKED",assertThrows(EnterpriseException.class,()->desktop.prove(id,request("{}",false))).code());
        verifyNoInteractions(registrations,admissions);
    }
''')
# Retain a positive transport completion assertion alongside strict no-cost/no-resend validation.
anchor='    @Test void executionDeadlineIsAnAuthenticatedReadWithNoCallerControlledExtension()'
extra='''    @Test void retainedTransportCompletionReturnsOriginalUnknownStateWithoutGrantingSend() throws Exception {
        var old=execution();when(admissions.finish(principal,id,false)).thenReturn(new NativeRequestAdmissionStore.Result(NativeRequestAdmissionStore.PROFILE,id,old,false));
        var result=gateway.finish(id,request(control().replace("}",",\\"transportFinished\\":false}"),true)).getData();
        assertEquals(false,result.get("maySend"));assertEquals("SEND_CLAIMED",JSON.map(result.get("execution")).get("state"));
        verify(admissions).finish(principal,id,false);verifyNoMoreInteractions(admissions);verifyNoInteractions(registrations);
    }
'''
assert s.count(anchor)==1;s=s.replace(anchor,extra+anchor)
(root/name).write_text(s);shutil.copy2(__file__,out/'runners'/Path(__file__).name);print('Updated controller tests for current closure plus retained snapshots, identity and cleanup.')
