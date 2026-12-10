package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.BeforeAll;
import cn.hutool.extra.spring.SpringUtil;
import org.springframework.beans.factory.support.DefaultListableBeanFactory;
import tools.jackson.databind.json.JsonMapper;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;

class NativeDepartmentUsageControllerTest {
    @BeforeAll static void json(){var beans=new DefaultListableBeanFactory();beans.registerSingleton("jsonMapper",JsonMapper.builder().build());new SpringUtil().postProcessBeanFactory(beans);}
    @Test void exactReadRouteHeaderWebRoleAndBusinessOnlyParametersAreRequired() throws Exception {
        var manager=new EnterpriseActor(3,"manager",EnterpriseActor.DEPARTMENT_ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.WEB);
        var sessions=mock(EnterpriseSessions.class);when(sessions.requireActor()).thenReturn(manager);when(sessions.resolve(any())).thenReturn(manager);
        var reads=mock(NativeDepartmentUsageReadService.class);var auth=mock(EnterpriseAuthService.class);
        var mvc=MockMvcBuilders.standaloneSetup(new NativeDepartmentUsageController(sessions,reads))
            .setControllerAdvice(new NativeUsageReadControllerTest.Faults()).addFilters(new EnterpriseGateFilter(auth,sessions)).build();
        String path="/enterprise/ai/usage/departments/101?startDate=2026-10-01&endDate=2026-10-22",header="X-Daswork-AI-Contract",version=NativeDepartmentUsageContracts.VERSION;
        assertEquals(200,mvc.perform(get(path).servletPath("/enterprise/ai/usage/departments/101").header(header,version)).andReturn().getResponse().getStatus());
        verify(reads).read(manager,101,new NativeUsageContracts.Range("2026-10-01","2026-10-22"));
        for(String extra:new String[]{"&tags=foreign","&organization_ids=other","&api_key=key","&page=2","&startDate=2026-10-02"})
            assertEquals(400,mvc.perform(get(path+extra).servletPath("/enterprise/ai/usage/departments/101").header(header,version)).andReturn().getResponse().getStatus());
        assertEquals(400,mvc.perform(get(path.replace("2026-10-22","2026-02-30")).servletPath("/enterprise/ai/usage/departments/101").header(header,version)).andReturn().getResponse().getStatus());
        assertEquals(403,mvc.perform(post(path).servletPath("/enterprise/ai/usage/departments/101").header(header,version)).andReturn().getResponse().getStatus());
        assertEquals(403,mvc.perform(get(path).servletPath("/enterprise/ai/usage/departments/101").header(header,"wrong")).andReturn().getResponse().getStatus());
        when(sessions.resolve(any())).thenReturn(new EnterpriseActor(2,"employee",EnterpriseActor.EMPLOYEE,EnterpriseActor.NORMAL,1,EnterpriseActor.WEB));
        assertEquals(403,mvc.perform(get(path).servletPath("/enterprise/ai/usage/departments/101").header(header,version)).andReturn().getResponse().getStatus());verifyNoMoreInteractions(reads);
    }
}
