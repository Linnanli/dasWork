package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.*;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.beans.factory.support.DefaultListableBeanFactory;
import cn.hutool.extra.spring.SpringUtil;
import java.util.concurrent.atomic.AtomicBoolean;
import org.dromara.web.enterprise.integration.AiJson;
import org.junit.jupiter.api.*;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.web.context.request.*;
import tools.jackson.databind.json.JsonMapper;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

/** Servlet query decoding and controller delegation only; bearer and PG authority are covered separately. */
class DesktopRequestHoldDiscoveryControllerTest {
    private final DesktopRequestHoldService service=mock(DesktopRequestHoldService.class);
    private final DesktopRequestHoldController controller=new DesktopRequestHoldController(service,new AiJson(JsonMapper.builder().build()));
    @BeforeAll static void beans(){var beans=new DefaultListableBeanFactory();beans.registerSingleton("jsonMapper",JsonMapper.builder().build());new SpringUtil().postProcessBeanFactory(beans);}
    @AfterEach void clear(){RequestContextHolder.resetRequestAttributes();}
    @Test void exactFieldsDelegateToTheAuthenticatedService(){
        var input=scope();var request=request(input);when(service.discover(any())).thenReturn(Map.of("holds",List.of()));
        controller.discover(input,request);
        verify(service).discover(new GatewayRequestHoldStore.DiscoveryScope(input.get("taskId"),"1",input.get("credentialId"),input.get("bindingId"),input.get("leaseId"),input.get("executionInstanceId"),"thread-fixture","turn-fixture"));
    }
    @Test void everyRequiredFieldAndUnknownOrCallerSelectedIdentifiersAreRejected(){
        for(String field:scope().keySet()){
            var input=scope();input.remove(field);var request=request(input);
            assertThrows(EnterpriseException.class,()->controller.discover(input,request));
        }
        for(String field:List.of("enterpriseId","sessionRef","logicalRequestId","limit","cursor","maySend")){
            var input=scope();input.put(field,"caller-selected");var request=request(input);
            assertThrows(EnterpriseException.class,()->controller.discover(input,request));
        }
        verifyNoInteractions(service);
    }
    @Test void repeatedParametersCannotSilentlySelectAFirstOrLastValue(){
        for(String field:scope().keySet()){
            var input=scope();var request=request(input);request.addParameter(field,"second-value");
            assertThrows(EnterpriseException.class,()->controller.discover(input,request));
        }
        verifyNoInteractions(service);
    }
    @Test void collectionGetRequiresNormalDesktopAudienceAndOtherMethodsRemainClosed() throws Exception {
        var sessions=mock(EnterpriseSessions.class);var filter=new EnterpriseGateFilter(mock(EnterpriseAuthService.class),sessions);
        String path="/desktop/ai/native-request-holds";
        for(String audience:List.of(EnterpriseActor.DESKTOP,EnterpriseActor.WEB))for(String purpose:List.of(EnterpriseActor.NORMAL,EnterpriseActor.CHANGE_PASSWORD)){
            when(sessions.resolve(any())).thenReturn(new EnterpriseActor(42,"fixture",EnterpriseActor.EMPLOYEE,purpose,1,audience));
            var request=new MockHttpServletRequest("GET",path);request.setServletPath(path);var response=new MockHttpServletResponse();var entered=new AtomicBoolean();
            filter.doFilter(request,response,(a,b)->entered.set(true));
            assertEquals(audience.equals(EnterpriseActor.DESKTOP)&&purpose.equals(EnterpriseActor.NORMAL),entered.get());assertEquals("no-store",response.getHeader("Cache-Control"));
        }
        when(sessions.resolve(any())).thenReturn(new EnterpriseActor(42,"fixture",EnterpriseActor.EMPLOYEE,EnterpriseActor.NORMAL,1,EnterpriseActor.DESKTOP));
        for(String method:List.of("POST","PUT","PATCH","DELETE")){
            var request=new MockHttpServletRequest(method,path);request.setServletPath(path);var entered=new AtomicBoolean();
            filter.doFilter(request,new MockHttpServletResponse(),(a,b)->entered.set(true));assertFalse(entered.get());
        }
        for(String suffix:List.of("/",":claim",":confirm")){
            var request=new MockHttpServletRequest("GET",path+suffix);request.setServletPath(path+suffix);var entered=new AtomicBoolean();
            filter.doFilter(request,new MockHttpServletResponse(),(a,b)->entered.set(true));assertFalse(entered.get());
        }
    }
    private static Map<String,String> scope(){
        var fields=new LinkedHashMap<String,String>();
        for(String field:List.of("taskId","credentialId","bindingId","leaseId","executionInstanceId"))fields.put(field,UUID.randomUUID().toString());
        fields.put("generation","1");fields.put("nativeThreadId","thread-fixture");fields.put("nativeTurnId","turn-fixture");return fields;
    }
    private static MockHttpServletRequest request(Map<String,String> fields){
        var request=new MockHttpServletRequest();fields.forEach(request::addParameter);RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(request));return request;
    }
}
