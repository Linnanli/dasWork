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
        for(String body:List.of("{\"schemaVersion\":1,\"schemaVersion\":1}","{\"schemaVersion\":1,\"maySend\":true}","{\"schemaVersion\":\"1\"}","{\"schemaVersion\":2}","null","x".repeat(2049))){var r=request(body,true);assertThrows(EnterpriseException.class,()->controller.cancel(original.id(),r));}
        var malformed=request("",true);malformed.setContent(new byte[]{(byte)0xc3,0x28});assertThrows(EnterpriseException.class,()->controller.cancel(original.id(),malformed));verifyNoInteractions(holds);
    }
    @Test void retiredObservationNeverParsesOrWritesCallerSuppliedScope() throws Exception {
        for(String body:List.of("{\"schemaVersion\":1,\"maySend\":true}","not-json","x".repeat(2049))){
            var failure=assertThrows(EnterpriseException.class,()->controller.observe(request(body,true)));
            assertEquals("LEGACY_EXECUTION_WRITE_RETIRED",failure.code());
        }
        assertEquals("SERVICE_IDENTITY_UNTRUSTED",assertThrows(EnterpriseException.class,()->controller.observe(request("not-json",false))).code());verifyNoInteractions(holds);
    }
    @Test void retiredClaimCannotGrantSendAndOriginalGetRemainsReadOnly() throws Exception {
        for(String body:List.of("{\"schemaVersion\":1}","not-json","x".repeat(2049)))
            assertEquals("LEGACY_EXECUTION_WRITE_RETIRED",assertThrows(EnterpriseException.class,()->controller.claim(original.id(),request(body,true))).code());
        verifyNoInteractions(holds);when(holds.get(principal,original.id())).thenReturn(original);
        var result=controller.get(original.id(),request("",true)).getData();assertEquals(original.id(),result.get("id"));assertEquals("SEND_CLAIMED",result.get("state"));assertFalse(result.containsKey("maySend"));verify(holds).get(principal,original.id());verifyNoMoreInteractions(holds);
    }
    @Test void completionRequiresExplicitTransportBooleanAndCancelDelegatesTheOriginalOnly() throws Exception {
        for(String body:List.of("{\"schemaVersion\":1}","{\"schemaVersion\":1,\"transportFinished\":null}","{\"schemaVersion\":1,\"transportFinished\":\"true\"}","{\"schemaVersion\":1,\"transportFinished\":true,\"cost\":0}")){var r=request(body,true);assertThrows(EnterpriseException.class,()->controller.finish(original.id(),r));}
        when(holds.finish(principal,original.id(),false)).thenReturn(original);when(holds.cancel(principal,original.id())).thenReturn(original);
        assertFalse(controller.finish(original.id(),request("{\"schemaVersion\":1,\"transportFinished\":false}",true)).getData().containsKey("maySend"));
        controller.cancel(original.id(),request("{\"schemaVersion\":1}",true));verify(holds).finish(principal,original.id(),false);verify(holds).cancel(principal,original.id());verifyNoMoreInteractions(holds);
    }
    @Test void queryExtensionsAndMalformedIdsCannotReachStore(){
        var query=request("",true);query.addParameter("claim","true");assertThrows(EnterpriseException.class,()->controller.get(original.id(),query));
        var r=request("",true);assertThrows(EnterpriseException.class,()->controller.get("not-a-uuid",r));verifyNoInteractions(holds);
    }
}
