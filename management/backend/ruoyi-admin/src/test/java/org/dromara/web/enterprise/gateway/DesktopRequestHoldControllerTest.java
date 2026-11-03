package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.AiJson;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.support.DefaultListableBeanFactory;
import org.springframework.mock.web.*;
import org.springframework.web.context.request.*;
import tools.jackson.databind.json.JsonMapper;
import cn.hutool.extra.spring.SpringUtil;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.atomic.AtomicBoolean;
import static org.mockito.Mockito.*;
import static org.junit.jupiter.api.Assertions.*;

class DesktopRequestHoldControllerTest {
    private static final JsonMapper MAPPER=JsonMapper.builder().build();
    private final AiJson json=new AiJson(MAPPER);
    @BeforeAll static void beans(){var beans=new DefaultListableBeanFactory();beans.registerSingleton("jsonMapper",MAPPER);new SpringUtil().postProcessBeanFactory(beans);}
    @AfterEach void clear(){RequestContextHolder.resetRequestAttributes();}
    private MockHttpServletRequest request(String method,String path){var r=new MockHttpServletRequest(method,path);r.setServletPath(path);RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(r));return r;}
    @Test void retiredConfirmationNeverParsesOrWritesCallerSignature() throws Exception {
        var service=mock(DesktopRequestHoldService.class);var sessions=mock(EnterpriseSessions.class);var controller=new DesktopRequestHoldController(service,sessions);
        for(String body:List.of("{\"schemaVersion\":1,\"signature\":\"forged\"}","not-json","x".repeat(1025))){
            var r=request("POST","/");r.setContent(body.getBytes(StandardCharsets.UTF_8));
            assertEquals("LEGACY_EXECUTION_WRITE_RETIRED",assertThrows(EnterpriseException.class,()->controller.confirm(UUID.randomUUID().toString(),r)).code());
        }
        verify(sessions,times(3)).requireDesktop();verifyNoInteractions(service);
    }
    @Test void retiredConfirmationStillRequiresDesktopAndReadQueryCannotExpandScope() throws Exception {
        var service=mock(DesktopRequestHoldService.class);var sessions=mock(EnterpriseSessions.class);var controller=new DesktopRequestHoldController(service,sessions);String id=UUID.randomUUID().toString();
        when(sessions.requireDesktop()).thenThrow(new EnterpriseException("AUTH_REQUIRED",401,"请登录"));var r=request("POST","/");r.setContent("not-json".getBytes(StandardCharsets.UTF_8));
        assertEquals("AUTH_REQUIRED",assertThrows(EnterpriseException.class,()->controller.confirm(id,r)).code());verify(sessions).requireDesktop();
        var query=request("GET","/");query.addParameter("claim","true");assertThrows(EnterpriseException.class,()->controller.get(id));verifyNoInteractions(service);
    }
    @Test void desktopGateRetainsNormalDesktopReadsAndRetiresConfirmationWrites() throws Exception {
        var auth=mock(EnterpriseAuthService.class);var sessions=mock(EnterpriseSessions.class);var filter=new EnterpriseGateFilter(auth,sessions);String base="/desktop/ai/native-request-holds/"+UUID.randomUUID();
        for(String audience:List.of(EnterpriseActor.DESKTOP,EnterpriseActor.WEB))for(String purpose:List.of(EnterpriseActor.NORMAL,EnterpriseActor.CHANGE_PASSWORD)){
            var actor=new EnterpriseActor(42,"fixture",EnterpriseActor.EMPLOYEE,purpose,1,audience);when(sessions.resolve(any())).thenReturn(actor);
            for(String method:List.of("GET","POST")){var r=request(method,base+(method.equals("POST")?":confirm":""));var response=new MockHttpServletResponse();var entered=new AtomicBoolean();filter.doFilter(r,response,(a,b)->entered.set(true));boolean normal=audience.equals(EnterpriseActor.DESKTOP)&&purpose.equals(EnterpriseActor.NORMAL);assertEquals(normal&&method.equals("GET"),entered.get());if(normal&&method.equals("POST"))assertEquals(410,response.getStatus());assertEquals("no-store",response.getHeader("Cache-Control"));}
        }
        when(sessions.resolve(any())).thenReturn(new EnterpriseActor(42,"fixture",EnterpriseActor.EMPLOYEE,EnterpriseActor.NORMAL,1,EnterpriseActor.DESKTOP));
        for(String suffix:List.of(":claim",":cancel","/confirm")){var response=new MockHttpServletResponse();var entered=new AtomicBoolean();filter.doFilter(request("POST",base+suffix),response,(a,b)->entered.set(true));assertFalse(entered.get());}
        var entered=new AtomicBoolean();filter.doFilter(request("PUT",base),new MockHttpServletResponse(),(a,b)->entered.set(true));assertFalse(entered.get());
    }
    @Test void javaCanonicalOwnerAndMicrosecondTranscriptMatchTheFrozenMainVector(){
        String canonical="{\"enterpriseId\":\"11111111-1111-4111-8111-111111111111\",\"credentialId\":\"11111111-1111-4111-8111-111111111111\",\"logicalRequestId\":\"11111111-1111-4111-8111-111111111111\",\"taskId\":\"11111111-1111-4111-8111-111111111111\",\"generation\":\"1\",\"taskVersion\":\"1\",\"authVersion\":\"1\",\"policyEpoch\":\"1\",\"bindingId\":\"11111111-1111-4111-8111-111111111111\",\"leaseId\":\"11111111-1111-4111-8111-111111111111\",\"leaseSequence\":\"1\",\"sessionRef\":\"11111111-1111-4111-8111-111111111111\",\"executionInstanceId\":\"11111111-1111-4111-8111-111111111111\",\"processGeneration\":\"1\",\"nativeThreadId\":\"thread-vector\",\"nativeKeyFingerprint\":\"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\",\"proofKeyFingerprint\":\"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb\",\"publicKey\":\"MCowBQYDK2VwAyEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=\",\"expiresAt\":\"2026-10-16T06:00:00Z\"}";var owner=json.read(canonical,GatewayRequestHoldStore.Owner.class);
        assertEquals(canonical,json.write(owner));assertEquals("f1f8435540f38dc93c616f68cab4f2a21df160c98b16204700f5a874abf73833",org.dromara.web.enterprise.execution.ExecutionProof.hash(canonical.getBytes(StandardCharsets.UTF_8)));
        var hold=new GatewayRequestHoldStore.Hold("11111111-1111-4111-8111-111111111111","service-vector","gateway-vector",owner,"turn-vector","c".repeat(64),"f1f8435540f38dc93c616f68cab4f2a21df160c98b16204700f5a874abf73833","d".repeat(64),java.time.Instant.parse("2026-10-16T05:00:00.123456Z"),java.time.Instant.parse("2026-10-16T05:00:10.123456Z"),"HELD",1,null,null);
        assertEquals("5193cbdabf03671e5d5a1e58861ceede4b9089eb81d18bdc2f946126fa4c09ea",org.dromara.web.enterprise.execution.ExecutionProof.hash(GatewayRequestHoldStore.confirmationPayload(hold)));
    }
    @Test void configuredStoreDefaultsToNoAuthorityAndRejectsAmbiguousAuthorities(){
        var beans=new DefaultListableBeanFactory();var config=new GatewayServiceConfiguration();var store=mock(EnterpriseStore.class);var identities=mock(GatewayServiceIdentity.class);
        assertNotNull(config.gatewayRequestHoldStore(store,json,identities,beans.getBeanProvider(GatewayRequestHoldStore.Authority.class)));
        beans.registerSingleton("one",mock(GatewayRequestHoldStore.Authority.class));beans.registerSingleton("two",mock(GatewayRequestHoldStore.Authority.class));
        assertThrows(org.springframework.beans.factory.NoUniqueBeanDefinitionException.class,()->config.gatewayRequestHoldStore(store,json,identities,beans.getBeanProvider(GatewayRequestHoldStore.Authority.class)));
    }
}
