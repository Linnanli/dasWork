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
import static org.dromara.web.enterprise.gateway.GatewayRequestHoldStore.*;
import static org.mockito.Mockito.*;
import static org.junit.jupiter.api.Assertions.*;

/** Controller envelope/route tests. Principal and authority are explicit mocks; real TLS/PG tests are separate. */
class GatewayRequestHoldControllerTest {
    private static final JsonMapper MAPPER=JsonMapper.builder().build();private final AiJson json=new AiJson(MAPPER);
    private GatewayRequestHoldStore holds;private GatewayRequestHoldController controller;private GatewayServiceIdentity.Principal principal;private Hold original;
    @BeforeAll static void beans(){var beans=new DefaultListableBeanFactory();beans.registerSingleton("jsonMapper",MAPPER);new SpringUtil().postProcessBeanFactory(beans);}
    @BeforeEach void setup(){holds=mock(GatewayRequestHoldStore.class);controller=new GatewayRequestHoldController(holds,json);principal=mock(GatewayServiceIdentity.Principal.class);
        original=new Hold(UUID.randomUUID().toString(),"service","gateway",null,"turn","b".repeat(64),"c".repeat(64),"d".repeat(64),Instant.parse("2026-10-16T05:00:00Z"),Instant.parse("2026-10-16T05:00:10Z"),"SEND_CLAIMED",3,"e".repeat(64),Instant.parse("2026-10-16T05:00:01Z"));}
    @AfterEach void clear(){RequestContextHolder.resetRequestAttributes();}
    private MockHttpServletRequest request(String body,boolean authenticated){var r=new MockHttpServletRequest();r.setContent(body.getBytes(StandardCharsets.UTF_8));if(authenticated)new GatewayServiceIdentity(null).attach(r,principal);RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(r));return r;}
    @Test void absenceOfPhysicalPrincipalCannotBorrowAnAuthorizationOrForwardedHeader(){
        var r=request("{\"schemaVersion\":1}",false);r.addHeader("Authorization","Bearer fixture");r.addHeader("X-SSL-Client-Verify","SUCCESS");
        assertEquals("SERVICE_IDENTITY_UNTRUSTED",assertThrows(EnterpriseException.class,()->controller.claim(original.id(),r)).code());verifyNoInteractions(holds);
    }
    @Test void strictControlEnvelopeRejectsDuplicatesExtensionsWrongTypesOversizeAndMalformedUtf8() throws Exception {
        for(String body:List.of("{\"schemaVersion\":1,\"schemaVersion\":1}","{\"schemaVersion\":1,\"maySend\":true}","{\"schemaVersion\":\"1\"}","{\"schemaVersion\":2}","null","x".repeat(2049))){var r=request(body,true);assertThrows(EnterpriseException.class,()->controller.claim(original.id(),r));}
        var malformed=request("",true);malformed.setContent(new byte[]{(byte)0xc3,0x28});assertThrows(EnterpriseException.class,()->controller.cancel(original.id(),malformed));verifyNoInteractions(holds);
    }
    @Test void observationCannotAcceptCallerCredentialIdBodyOrGrantAndDelegatesOnlyAuthenticatedHash() throws Exception {
        var input=new GatewayRequestHoldController.Observation(1,"a".repeat(64),UUID.randomUUID().toString(),"thread","turn","b".repeat(64));String body=json.write(input);
        for(String extension:List.of("credentialId","body","maySend")){var r=request(body.substring(0,body.length()-1)+",\""+extension+"\":\"forged\"}",true);assertThrows(EnterpriseException.class,()->controller.observe(r));}
        var r=request(body,true);when(holds.observeAuthenticated(principal,input.authenticatedKeyFingerprint(),input.logicalRequestId(),input.nativeThreadId(),input.nativeTurnId(),input.requestDigest())).thenReturn(original);
        var result=controller.observe(r).getData();assertEquals(original.id(),result.get("id"));assertFalse(result.containsKey("maySend"));
        verify(holds).observeAuthenticated(principal,input.authenticatedKeyFingerprint(),input.logicalRequestId(),input.nativeThreadId(),input.nativeTurnId(),input.requestDigest());verifyNoMoreInteractions(holds);
    }
    @Test void onlyFreshClaimReplyContainsEphemeralPermissionAndGetCannotRecoverIt() throws Exception {
        when(holds.claim(principal,original.id())).thenReturn(new Claim(original,true),new Claim(original,false));when(holds.get(principal,original.id())).thenReturn(original);
        assertEquals(true,controller.claim(original.id(),request("{\"schemaVersion\":1}",true)).getData().get("maySend"));
        assertFalse(controller.get(original.id(),request("",true)).getData().containsKey("maySend"));
        assertEquals(false,controller.claim(original.id(),request("{\"schemaVersion\":1}",true)).getData().get("maySend"));
    }
    @Test void completionRequiresExplicitTransportBooleanAndCancelDelegatesTheOriginalOnly() throws Exception {
        for(String body:List.of("{\"schemaVersion\":1}","{\"schemaVersion\":1,\"transportFinished\":null}","{\"schemaVersion\":1,\"transportFinished\":\"true\"}","{\"schemaVersion\":1,\"transportFinished\":true,\"cost\":0}")){var r=request(body,true);assertThrows(EnterpriseException.class,()->controller.finish(original.id(),r));}
        when(holds.finish(principal,original.id(),false)).thenReturn(original);when(holds.cancel(principal,original.id())).thenReturn(original);
        assertFalse(controller.finish(original.id(),request("{\"schemaVersion\":1,\"transportFinished\":false}",true)).getData().containsKey("maySend"));
        controller.cancel(original.id(),request("{\"schemaVersion\":1}",true));verify(holds).finish(principal,original.id(),false);verify(holds).cancel(principal,original.id());verifyNoMoreInteractions(holds);
    }
    @Test void authenticationFailureAcceptsOnlyOriginalIdAndReturnsNoSendGrant() throws Exception {
        var absent=request("{\"schemaVersion\":1}",false);assertThrows(EnterpriseException.class,()->controller.authenticationFailed(original.id(),absent));
        var extended=request("{\"schemaVersion\":1,\"generation\":\"2\"}",true);assertThrows(EnterpriseException.class,()->controller.authenticationFailed(original.id(),extended));verifyNoInteractions(holds);
        var failed=new AuthenticationFailure(UUID.randomUUID().toString(),"1",original.id(),"thread","turn",original.issuedAt());when(holds.failAuthentication(principal,original.id())).thenReturn(failed);
        var result=controller.authenticationFailed(original.id(),request("{\"schemaVersion\":1}",true)).getData();assertEquals("NATIVE_AUTHENTICATION_TERMINATED",result.get("errorCode"));assertEquals(original.id(),result.get("holdId"));assertFalse(result.containsKey("maySend"));verify(holds).failAuthentication(principal,original.id());
    }
    @Test void credentialFailureCannotInventScopeOrBorrowWebAuthentication() throws Exception {
        String valid=json.write(new GatewayRequestHoldController.CredentialFailure(1,"a".repeat(64)));
        var absent=request(valid,false);absent.addHeader("Authorization","Bearer fixture");absent.addHeader("X-SSL-Client-Verify","SUCCESS");
        assertThrows(EnterpriseException.class,()->controller.credentialAuthenticationFailed(absent));
        for(String field:List.of("credentialId","taskId","generation","nativeThreadId","nativeTurnId","maySend","key")) {
            var extended=request(valid.substring(0,valid.length()-1)+",\""+field+"\":\"forged\"}",true);
            assertThrows(EnterpriseException.class,()->controller.credentialAuthenticationFailed(extended));
        }
        for(String body:List.of("{\"schemaVersion\":1,\"schemaVersion\":1}","{\"schemaVersion\":2}","{\"schemaVersion\":1,\"presentedKeyFingerprint\":7}","null","x".repeat(2049)))
            assertThrows(EnterpriseException.class,()->controller.credentialAuthenticationFailed(request(body,true)));
        var malformed=request("",true);malformed.setContent(new byte[]{(byte)0xc3,0x28});assertThrows(EnterpriseException.class,()->controller.credentialAuthenticationFailed(malformed));
        var query=request(valid,true);query.addParameter("generation","2");assertThrows(EnterpriseException.class,()->controller.credentialAuthenticationFailed(query));verifyNoInteractions(holds);
    }
    @Test void credentialFailureReturnsOnlyOriginalGenerationDenialWithoutTurnOrSendGrant() throws Exception {
        var failed=new CredentialAuthenticationFailure(UUID.randomUUID().toString(),"1",original.issuedAt());
        when(holds.failCredentialAuthentication(principal,"a".repeat(64))).thenReturn(failed);
        var response=controller.credentialAuthenticationFailed(request(json.write(new GatewayRequestHoldController.CredentialFailure(1,"a".repeat(64))),true)).getData();
        assertEquals(Set.of("taskId","generation","detectedAt","errorCode"),response.keySet());assertEquals(failed.taskId(),response.get("taskId"));assertEquals("NATIVE_AUTHENTICATION_TERMINATED",response.get("errorCode"));
        assertFalse(new GatewayRequestHoldController.CredentialFailure(1,"a".repeat(64)).toString().contains("a".repeat(64)));
        verify(holds).failCredentialAuthentication(principal,"a".repeat(64));verifyNoMoreInteractions(holds);
    }
    @Test void queryExtensionsAndMalformedIdsCannotReachStore(){
        var query=request("",true);query.addParameter("claim","true");assertThrows(EnterpriseException.class,()->controller.get(original.id(),query));
        var r=request("",true);assertThrows(EnterpriseException.class,()->controller.get("not-a-uuid",r));verifyNoInteractions(holds);
    }
}
