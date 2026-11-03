package org.dromara.web.enterprise.gateway;

import cn.hutool.extra.spring.SpringUtil;
import org.dromara.web.enterprise.*;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.support.DefaultListableBeanFactory;
import org.springframework.mock.web.*;
import tools.jackson.databind.json.JsonMapper;
import java.util.List;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class NativeLogManagementGateTest {
    private final EnterpriseSessions sessions=mock(EnterpriseSessions.class);
    private final EnterpriseGateFilter filter=new EnterpriseGateFilter(mock(EnterpriseAuthService.class),sessions);
    @BeforeAll static void json(){var beans=new DefaultListableBeanFactory();beans.registerSingleton("jsonMapper",JsonMapper.builder().build());new SpringUtil().postProcessBeanFactory(beans);}
    @Test void onlyExactVersionedLogGetOpensToWebDepartmentManagement() throws Exception {
        actor(EnterpriseActor.DEPARTMENT_ADMIN,EnterpriseActor.WEB,EnterpriseActor.NORMAL);
        assertEquals(204,read("GET","/enterprise/ai/native-logs",NativeLogContracts.VERSION));
        for(String contract:List.of("","wrong"))assertEquals(403,read("GET","/enterprise/ai/native-logs",contract));
        for(String method:List.of("POST","PUT","DELETE"))assertEquals(403,read(method,"/enterprise/ai/native-logs",NativeLogContracts.VERSION));
        for(String path:List.of("/enterprise/ai/usage","/enterprise/ai/models","/enterprise/ai/native-logs/other"))assertEquals(403,read("GET",path,NativeLogContracts.VERSION));
    }
    @Test void employeeDesktopAndRestrictedSessionRemainDenied() throws Exception {
        for(String role:List.of(EnterpriseActor.ADMIN,EnterpriseActor.DEPARTMENT_ADMIN)){
            actor(role,EnterpriseActor.DESKTOP,EnterpriseActor.NORMAL);assertEquals(403,read("GET","/enterprise/ai/native-logs",NativeLogContracts.VERSION));
            actor(role,EnterpriseActor.WEB,EnterpriseActor.CHANGE_PASSWORD);assertEquals(403,read("GET","/enterprise/ai/native-logs",NativeLogContracts.VERSION));
        }
        actor(EnterpriseActor.EMPLOYEE,EnterpriseActor.WEB,EnterpriseActor.NORMAL);assertEquals(403,read("GET","/enterprise/ai/native-logs",NativeLogContracts.VERSION));
    }
    private void actor(String role,String audience,String purpose){when(sessions.resolve(any())).thenReturn(new EnterpriseActor(1,"fixture",role,purpose,1,audience));}
    private int read(String method,String path,String contract) throws Exception {
        var request=new MockHttpServletRequest(method,path);request.setServletPath(path);request.addHeader("X-Daswork-AI-Contract",contract);
        var response=new MockHttpServletResponse();filter.doFilter(request,response,(a,b)->response.setStatus(204));
        assertEquals("no-store",response.getHeader("Cache-Control"));return response.getStatus();
    }
}
