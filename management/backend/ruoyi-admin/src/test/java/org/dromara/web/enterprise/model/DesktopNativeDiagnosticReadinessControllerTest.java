package org.dromara.web.enterprise.model;

import cn.hutool.extra.spring.SpringUtil;
import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.AiJson;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.support.DefaultListableBeanFactory;
import org.springframework.mock.web.*;
import org.springframework.web.context.request.*;
import tools.jackson.databind.json.JsonMapper;
import java.nio.charset.StandardCharsets;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class DesktopNativeDiagnosticReadinessControllerTest {
    private final NativeDiagnosticReadinessService service=mock(NativeDiagnosticReadinessService.class);
    private final AiJson json=new AiJson(JsonMapper.builder().build());
    private final DesktopNativeDiagnosticReadinessController controller=new DesktopNativeDiagnosticReadinessController(service,json);
    @BeforeAll static void beans() {
        var beans=new DefaultListableBeanFactory();beans.registerSingleton("jsonMapper",JsonMapper.builder().build());
        new SpringUtil().postProcessBeanFactory(beans);
    }
    @AfterEach void clear(){RequestContextHolder.resetRequestAttributes();}
    private MockHttpServletRequest request(String method,String body) {
        var request=new MockHttpServletRequest(method,NativeDiagnosticReadinessObservation.PATH);
        request.setServletPath(NativeDiagnosticReadinessObservation.PATH);request.setContentType("application/json");
        if(body!=null)request.setContent(body.getBytes(StandardCharsets.UTF_8));
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(request));return request;
    }
    @Test void boundedEnvelopeUsesOnlyReadinessService() throws Exception {
        var input=new DesktopNativeDiagnosticReadinessController.Input(null,"a");
        controller.submit(request("POST",json.write(input)));
        verify(service).submit(null,"a");
    }
    @Test void malformedOversizedExtraDuplicateFieldsAndQueryAreRejected() {
        for(String body:List.of(" ".repeat(4097),"{\"observation\":null,\"signature\":null,\"key\":\"forbidden\"}",
            "{\"signature\":\"a\",\"signature\":\"b\"}")) {
            var request=request("POST",body);assertThrows(EnterpriseException.class,()->controller.submit(request));
        }
        var invalid=request("POST",null);invalid.setContent(new byte[]{(byte)0xc3,0x28});
        assertThrows(EnterpriseException.class,()->controller.submit(invalid));
        var query=request("POST","{}");query.addParameter("ready","true");
        assertThrows(EnterpriseException.class,()->controller.submit(query));verifyNoInteractions(service);
    }
    @Test void canonicalReadinessPostIsRetiredWhileUnsupportedMethodsRemainDenied() throws Exception {
        var sessions=mock(EnterpriseSessions.class);
        when(sessions.resolve(any())).thenReturn(new EnterpriseActor(1,"admin",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.DESKTOP));
        var filter=new EnterpriseGateFilter(mock(EnterpriseAuthService.class),sessions);
        var post=request("POST",null);var chain=mock(jakarta.servlet.FilterChain.class);
        var retired=new MockHttpServletResponse();
        filter.doFilter(post,retired,chain);assertEquals(410,retired.getStatus());verifyNoInteractions(chain);
        for(String method:List.of("GET","PUT","DELETE")) {
            var request=request(method,null);var rejected=mock(jakarta.servlet.FilterChain.class);var response=new MockHttpServletResponse();
            filter.doFilter(request,response,rejected);assertEquals(403,response.getStatus());verifyNoInteractions(rejected);
        }
    }
}
