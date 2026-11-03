package org.dromara.web.enterprise.gateway;

import cn.hutool.extra.spring.SpringUtil;
import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.AiJson;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.support.DefaultListableBeanFactory;
import org.springframework.mock.web.*;
import org.springframework.web.context.request.*;
import tools.jackson.databind.json.JsonMapper;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.atomic.AtomicBoolean;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

/** Strict versioned envelopes and audience gates; actual gateway TLS, PostgreSQL and signatures are tested separately. */
class NativeRequestRegistrationControllerTest {
    private static final AiJson JSON=new AiJson(JsonMapper.builder().build());
    private final NativeRequestRegistrationStore registrations=mock(NativeRequestRegistrationStore.class);
    private final NativeRequestAdmissionStore admissions=mock(NativeRequestAdmissionStore.class);
    private final GatewayRequestRegistrationController gateway=new GatewayRequestRegistrationController(registrations,admissions,JSON);
    private final DesktopRequestRegistrationController desktop=new DesktopRequestRegistrationController(registrations,JSON);
    private final GatewayServiceIdentity.Principal principal=mock(GatewayServiceIdentity.Principal.class);
    private final String id=UUID.randomUUID().toString();
    @BeforeAll static void beans(){var beans=new DefaultListableBeanFactory();beans.registerSingleton("jsonMapper",JsonMapper.builder().build());new SpringUtil().postProcessBeanFactory(beans);}
    @AfterEach void clear(){RequestContextHolder.resetRequestAttributes();}
    private MockHttpServletRequest request(String body,boolean authenticated){
        var r=new MockHttpServletRequest();r.setContent(body.getBytes(StandardCharsets.UTF_8));if(authenticated)new GatewayServiceIdentity(null).attach(r,principal);
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(r));return r;
    }
    private String control(){return JSON.write(new GatewayRequestRegistrationController.Control(2,NativeRequestAdmissionStore.PROFILE));}
    @Test void absentPhysicalPrincipalCannotUseBearerOrForwardedCertificateHeaders(){
        var r=request(control(),false);r.addHeader("Authorization","Bearer fixture");r.addHeader("X-SSL-Client-Verify","SUCCESS");
        assertEquals("SERVICE_IDENTITY_UNTRUSTED",assertThrows(EnterpriseException.class,()->gateway.admit(id,r)).code());verifyNoInteractions(registrations,admissions);
    }
    @Test void finalControlRejectsV1MissingProfilesDuplicatesExtensionsTypesAndMalformedContent(){
        for(String body:List.of("{\"schemaVersion\":1}","{\"schemaVersion\":2}","{\"schemaVersion\":2,\"profile\":\"NATIVE_REQUEST_REGISTRATION_V2\"}",
            control().replace("2","\"2\""),control().replace("2","2,\"schemaVersion\":2"),control().replace("}",",\"maySend\":true}"),"null","x".repeat(2049))){
            var r=request(body,true);assertThrows(EnterpriseException.class,()->gateway.admit(id,r));
        }
        var malformed=request("",true);malformed.setContent(new byte[]{(byte)0xc3,0x28});assertThrows(EnterpriseException.class,()->gateway.cancel(id,malformed));
        var query=request(control(),true);query.addParameter("claim","true");assertThrows(EnterpriseException.class,()->gateway.admit(id,query));
        verifyNoInteractions(registrations,admissions);
    }
    @Test void registrationAcceptsActualFingerprintAndRouteButNoCallerSelectedOwnerOrPermission() throws Exception {
        var original=original();var input=new GatewayRequestRegistrationController.Registration(2,NativeRequestRegistrationStore.PROFILE,"a".repeat(64),id,"thread","turn","route","b".repeat(64));String body=JSON.write(input);
        for(String extra:List.of("credentialId","taskId","owner","maySend","key")){
            var r=request(body.substring(0,body.length()-1)+",\""+extra+"\":\"forged\"}",true);assertThrows(EnterpriseException.class,()->gateway.register(r));
        }
        when(registrations.register(principal,input.authenticatedKeyFingerprint(),id,"thread","turn","route",input.requestDigest())).thenReturn(original);
        var result=gateway.register(request(body,true)).getData();assertEquals(2,result.get("schemaVersion"));assertEquals(NativeRequestRegistrationStore.PROFILE,result.get("profile"));
        assertEquals("route",result.get("route"));assertFalse(result.containsKey("maySend"));assertFalse(input.toString().contains("a".repeat(64)));
        verifyNoInteractions(admissions);
    }
    @Test void onlyFreshFinalReplyMaySendAndSnapshotsHaveSeparateV2ExecutionSemantics() throws Exception {
        var execution=execution();when(admissions.admit(principal,id)).thenReturn(new NativeRequestAdmissionStore.Result(NativeRequestAdmissionStore.PROFILE,id,execution,true),new NativeRequestAdmissionStore.Result(NativeRequestAdmissionStore.PROFILE,id,execution,false));
        when(registrations.snapshot(principal,id)).thenReturn(new NativeRequestRegistrationStore.Snapshot(original(),execution));
        assertEquals(true,gateway.admit(id,request(control(),true)).getData().get("maySend"));
        var snapshot=gateway.get(id,request("",true)).getData();assertEquals("NATIVE_REQUEST_SNAPSHOT_V2",snapshot.get("profile"));assertFalse(snapshot.containsKey("maySend"));
        var sent=JSON.map(snapshot.get("execution"));assertEquals("NATIVE_REQUEST_EXECUTION_V2",sent.get("profile"));assertEquals("SEND_CLAIMED",sent.get("state"));assertFalse(sent.containsKey("maySend"));
        assertEquals(false,gateway.admit(id,request(control(),true)).getData().get("maySend"));
    }
    @Test void completionNeedsExplicitTransportBooleanAndCannotAcceptCostOrResendFlags() throws Exception {
        for(String body:List.of(control(),control().replace("}",",\"transportFinished\":null}"),control().replace("}",",\"transportFinished\":\"true\"}"),control().replace("}",",\"transportFinished\":true,\"cost\":0}"))){
            var r=request(body,true);assertThrows(EnterpriseException.class,()->gateway.finish(id,r));
        }
        when(admissions.cancel(principal,id)).thenReturn(new NativeRequestAdmissionStore.Result(NativeRequestAdmissionStore.PROFILE,id,null,false));
        assertEquals(false,gateway.cancel(id,request(control(),true)).getData().get("maySend"));verify(admissions).cancel(principal,id);verifyNoMoreInteractions(admissions);
    }
    @Test void executionDeadlineIsAnAuthenticatedReadWithNoCallerControlledExtension(){
        var until=Instant.parse("2026-10-16T05:01:00Z");var original=new NativeRequestAdmissionStore.ExecutionDeadline(2,"NATIVE_SENT_REQUEST_EXECUTION_DEADLINE_V2",id,"a".repeat(64),"b".repeat(64),"1",until.minusSeconds(1),until,until,false);
        assertThrows(EnterpriseException.class,()->gateway.executionDeadline(id,request("",false)));
        var expanded=request("",true);expanded.addParameter("expiresAt","2099");assertThrows(EnterpriseException.class,()->gateway.executionDeadline(id,expanded));
        when(admissions.executionDeadline(principal,id)).thenReturn(original);assertEquals(original,gateway.executionDeadline(id,request("",true)).getData());
        verify(admissions).executionDeadline(principal,id);verifyNoMoreInteractions(admissions);verifyNoInteractions(registrations);
    }
    @Test void desktopProofRequiresExactV2ProfileSignatureAndNoGrantFields() throws Exception {
        String signature=Base64.getEncoder().encodeToString(new byte[64]);var input=new DesktopRequestRegistrationController.Proof(2,NativeRequestRegistrationStore.PROFILE,signature);String body=JSON.write(input);
        for(String invalid:List.of(body.replace("2","1"),body.replace(NativeRequestRegistrationStore.PROFILE,GatewayRequestHoldStore.PROFILE),body.replace("}",",\"maySend\":true}"),body.replace(signature,"invalid"),body.replace("2","\"2\""))){
            var r=request(invalid,false);assertThrows(EnterpriseException.class,()->desktop.prove(id,r));
        }
        when(registrations.prove(id,signature)).thenReturn(original());assertEquals(NativeRequestRegistrationStore.PROFILE,desktop.prove(id,request(body,false)).getData().get("profile"));
        assertFalse(input.toString().contains(signature));verify(registrations).prove(id,signature);verifyNoMoreInteractions(registrations);verifyNoInteractions(admissions);
    }
    @Test void discoveryRequiresExactlyOneValueForEachScopeFieldAndRejectsCallerSelectedRequestIds(){
        for(String field:scope().keySet()){
            var missing=scope();missing.remove(field);var r=request("",false);missing.forEach(r::addParameter);assertThrows(EnterpriseException.class,()->desktop.discover(missing,r));
            var exact=scope();var repeated=request("",false);exact.forEach(repeated::addParameter);repeated.addParameter(field,"second");assertThrows(EnterpriseException.class,()->desktop.discover(exact,repeated));
        }
        var expanded=scope();expanded.put("logicalRequestId",id);var r=request("",false);expanded.forEach(r::addParameter);assertThrows(EnterpriseException.class,()->desktop.discover(expanded,r));verifyNoInteractions(registrations,admissions);
    }
    @Test void batchedDiscoveryRetainsStrictFieldsUniqueBoundedCredentialsAndOneStoreRead(){
        String candidate=UUID.randomUUID().toString();var input=scope();input.put("additionalCredentialIds",candidate);
        var r=request("",false);input.forEach(r::addParameter);
        when(registrations.desktopDiscover(any(),eq(List.of(candidate)))).thenReturn(List.of());
        desktop.discover(input,r);verify(registrations).desktopDiscover(any(),eq(List.of(candidate)));verifyNoMoreInteractions(registrations);reset(registrations);
        for(String invalid:List.of("",id,candidate+","+candidate,candidate+",",String.join(",",Collections.nCopies(16,candidate)),"invalid")){
            var wrong=scope();wrong.put("additionalCredentialIds",invalid);var malformed=request("",false);wrong.forEach(malformed::addParameter);
            assertThrows(EnterpriseException.class,()->desktop.discover(wrong,malformed));
        }
        var repeated=request("",false);input.forEach(repeated::addParameter);repeated.addParameter("additionalCredentialIds",UUID.randomUUID().toString());
        assertThrows(EnterpriseException.class,()->desktop.discover(input,repeated));verifyNoInteractions(registrations,admissions);
    }
    @Test void normalDesktopAudienceCanDiscoverAndReadButCannotCreateAnotherProof() throws Exception {
        var sessions=mock(EnterpriseSessions.class);var filter=new EnterpriseGateFilter(mock(EnterpriseAuthService.class),sessions);String base="/desktop/ai/native-request-registrations";
        for(String audience:List.of(EnterpriseActor.DESKTOP,EnterpriseActor.WEB))for(String purpose:List.of(EnterpriseActor.NORMAL,EnterpriseActor.CHANGE_PASSWORD)){
            when(sessions.resolve(any())).thenReturn(new EnterpriseActor(42,"fixture",EnterpriseActor.EMPLOYEE,purpose,1,audience));
            for(String route:List.of("GET "+base,"GET "+base+"/"+id,"POST "+base+"/"+id+":prove")){
                var parts=route.split(" ");var r=request("",false);r.setMethod(parts[0]);r.setServletPath(parts[1]);var entered=new AtomicBoolean();var response=new MockHttpServletResponse();
                filter.doFilter(r,response,(a,b)->entered.set(true));boolean normal=audience.equals(EnterpriseActor.DESKTOP)&&purpose.equals(EnterpriseActor.NORMAL);assertEquals(normal&&parts[0].equals("GET"),entered.get());if(normal&&parts[0].equals("POST"))assertEquals(410,response.getStatus());assertEquals("no-store",response.getHeader("Cache-Control"));
            }
        }
        when(sessions.resolve(any())).thenReturn(new EnterpriseActor(42,"fixture",EnterpriseActor.EMPLOYEE,EnterpriseActor.NORMAL,1,EnterpriseActor.DESKTOP));
        for(String suffix:List.of(":admit",":claim",":confirm",":cancel",":finish","/prove","")){
            var r=request("",false);r.setMethod("POST");r.setServletPath(base+"/"+id+suffix);var entered=new AtomicBoolean();filter.doFilter(r,new MockHttpServletResponse(),(a,b)->entered.set(true));assertFalse(entered.get());
        }
    }
    private Map<String,String> scope(){var fields=new LinkedHashMap<String,String>();for(String field:List.of("taskId","credentialId","bindingId","leaseId","executionInstanceId"))fields.put(field,id);fields.put("generation","1");fields.put("nativeThreadId","thread");fields.put("nativeTurnId","turn");return fields;}
    private NativeRequestRegistrationStore.Registration original(){return new NativeRequestRegistrationStore.Registration(id,"service","gateway",null,"turn","route","b".repeat(64),"c".repeat(64),"d".repeat(64),Instant.parse("2026-10-16T05:00:00Z"),Instant.parse("2026-10-16T05:00:10Z"),"REGISTERED",1,null);}
    private GatewayRequestHoldStore.Hold execution(){return new GatewayRequestHoldStore.Hold(id,"service","gateway",null,"turn","b".repeat(64),"c".repeat(64),"d".repeat(64),Instant.parse("2026-10-16T05:00:00Z"),Instant.parse("2026-10-16T05:00:10Z"),"SEND_CLAIMED",3,"e".repeat(64),Instant.parse("2026-10-16T05:00:01Z"));}
}
