package org.dromara.web.enterprise.execution;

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
class NativeThreadBootstrapControllerTest {
    private final NativeThreadBootstrapService service=mock(NativeThreadBootstrapService.class);
    private final NativeThreadBootstrapController controller=new NativeThreadBootstrapController(service);
    @BeforeAll static void beans(){var beans=new DefaultListableBeanFactory();beans.registerSingleton("jsonMapper",JsonMapper.builder().build());new SpringUtil().postProcessBeanFactory(beans);}
    @AfterEach void clear(){RequestContextHolder.resetRequestAttributes();}
    @Test void exactFieldsDelegateToTheAuthenticatedService(){
        var input=scope();var request=request(input);when(service.current(any())).thenReturn(Map.of("profile",NativeThreadBootstrapService.PROFILE));
        controller.current(input,request);
        verify(service).current(new NativeThreadBootstrapService.Input(1,input.get("creationOperationId"),input.get("clientTaskId"),input.get("executionInstanceId")));
    }
    @Test void versionTwoIsExplicitAndDoesNotFallBackToVersionOne(){
        var input=scope();input.put("schemaVersion","2");controller.current(input,request(input));
        verify(service).current(new NativeThreadBootstrapService.Input(2,input.get("creationOperationId"),input.get("clientTaskId"),input.get("executionInstanceId")));
    }
    @Test void sessionVersionUsesOnlyCorrelationAndNeverAcceptsTheLegacyProofOrCallerAuthority(){
        var input=scope();input.put("schemaVersion","3");input.remove("executionInstanceId");
        controller.current(input,request(input));
        verify(service).currentSession(new NativeThreadBootstrapService.SessionInput(input.get("creationOperationId"),input.get("clientTaskId")));
        clearInvocations(service);
        for(String field:List.of("executionInstanceId","proofKeyFingerprint","enterpriseId","subjectId","sessionRef","key","modelId","maySend")){
            var changed=new LinkedHashMap<>(input);changed.put(field,"caller-selected");
            assertThrows(EnterpriseException.class,()->controller.current(changed,request(changed)));
        }
        for(String field:input.keySet()){
            var missing=new LinkedHashMap<>(input);missing.remove(field);
            assertThrows(EnterpriseException.class,()->controller.current(missing,request(missing)));
            var repeated=request(input);repeated.addParameter(field,"second-value");
            assertThrows(EnterpriseException.class,()->controller.current(input,repeated));
        }
        verifyNoInteractions(service);
    }
    @Test void everyRequiredFieldAndUnknownOrCallerSelectedIdentifiersAreRejected(){
        for(String field:scope().keySet()){
            var input=scope();input.remove(field);var request=request(input);
            assertThrows(EnterpriseException.class,()->controller.current(input,request));
        }
        for(String field:List.of("enterpriseId","sessionRef","inferenceBaseUrl","command","modelId","key","maySend")){
            var input=scope();input.put(field,"caller-selected");var request=request(input);
            assertThrows(EnterpriseException.class,()->controller.current(input,request));
        }
        verifyNoInteractions(service);
    }
    @Test void schemaVersionMustBeTheExactFixedWireValue(){
        for(String version:List.of("0","01","1.0"," 1","02","2.0","3")){
            var input=scope();input.put("schemaVersion",version);var request=request(input);
            assertThrows(EnterpriseException.class,()->controller.current(input,request));
        }
        verifyNoInteractions(service);
    }
    @Test void repeatedParametersCannotSilentlySelectAFirstOrLastValue(){
        for(String field:scope().keySet()){
            var input=scope();var request=request(input);request.addParameter(field,"second-value");
            assertThrows(EnterpriseException.class,()->controller.current(input,request));
        }
        verifyNoInteractions(service);
    }
    @Test void collectionGetRequiresNormalDesktopAudienceAndOtherMethodsRemainClosed() throws Exception {
        var sessions=mock(EnterpriseSessions.class);var filter=new EnterpriseGateFilter(mock(EnterpriseAuthService.class),sessions);
        String path="/desktop/ai/native-bootstrap-config";
        for(String audience:List.of(EnterpriseActor.DESKTOP,EnterpriseActor.WEB))for(String purpose:List.of(EnterpriseActor.NORMAL,EnterpriseActor.CHANGE_PASSWORD)){
            when(sessions.resolve(any())).thenReturn(new EnterpriseActor(42,"fixture",EnterpriseActor.EMPLOYEE,purpose,1,audience));
            var request=new MockHttpServletRequest("GET",path);request.setServletPath(path);var response=new MockHttpServletResponse();var entered=new AtomicBoolean();
            filter.doFilter(request,response,(a,b)->entered.set(true));
            assertEquals(audience.equals(EnterpriseActor.DESKTOP)&&purpose.equals(EnterpriseActor.NORMAL),entered.get());assertEquals("no-store",response.getHeader("Cache-Control"));
        }
        when(sessions.resolve(any())).thenReturn(new EnterpriseActor(42,"fixture",EnterpriseActor.EMPLOYEE,EnterpriseActor.NORMAL,1,EnterpriseActor.DESKTOP));
        for(String method:List.of("POST","PUT","PATCH","DELETE","HEAD","OPTIONS")){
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
        for(String field:List.of("creationOperationId","clientTaskId","executionInstanceId"))fields.put(field,UUID.randomUUID().toString());
        fields.put("schemaVersion","1");return fields;
    }
    private static MockHttpServletRequest request(Map<String,String> fields){
        var request=new MockHttpServletRequest();fields.forEach(request::addParameter);RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(request));return request;
    }
}
