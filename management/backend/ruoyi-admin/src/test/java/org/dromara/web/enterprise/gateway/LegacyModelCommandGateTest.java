package org.dromara.web.enterprise.gateway;

import cn.hutool.extra.spring.SpringUtil;
import org.dromara.web.enterprise.*;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.support.DefaultListableBeanFactory;
import org.springframework.mock.web.*;
import tools.jackson.databind.json.JsonMapper;
import java.util.List;
import java.util.concurrent.atomic.AtomicBoolean;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class LegacyModelCommandGateTest {
    private final EnterpriseAuthService auth=mock(EnterpriseAuthService.class);
    private final EnterpriseSessions sessions=mock(EnterpriseSessions.class);
    private final EnterpriseGateFilter filter=new EnterpriseGateFilter(auth,sessions);
    @BeforeAll static void json(){
        var beans=new DefaultListableBeanFactory();beans.registerSingleton("jsonMapper",JsonMapper.builder().build());
        new SpringUtil().postProcessBeanFactory(beans);
    }
    @BeforeEach void admin(){actor(EnterpriseActor.WEB,EnterpriseActor.NORMAL,EnterpriseActor.ADMIN);}
    @Test void oldActivationAndRollbackCloseBeforeBodyOrContractParsing() throws Exception {
        for(String command:List.of("activate","rollback"))for(String contract:List.of("","LITELLM_NATIVE_V1")){
            var response=invoke("POST","/enterprise/ai/models/100/"+command,contract);
            assertEquals(410,response.getStatus());assertTrue(response.getContentAsString().contains("LEGACY_MODEL_ACTIVATION_RETIRED"));
            assertFalse(response.getContentAsString().contains("fixture-secret"));
        }
    }
    @Test void mvcSegmentParametersCannotReopenEitherCommand() throws Exception {
        for(String command:List.of("activate","rollback"))for(String segment:List.of("ai","models","100",command))
            assertEquals(410,invoke("POST",("/enterprise/ai/models/100/"+command).replace("/"+segment,"/"+segment+";x=1"),"").getStatus());
        // The root segment is rejected earlier by the existing template-route allowlist.
        for(String command:List.of("activate","rollback"))
            assertEquals(404,invoke("POST","/enterprise;x=1/ai/models/100/"+command,"").getStatus());
    }
    @Test void existingAuthenticationAudienceAndAdminChecksRemainFirst() throws Exception {
        String path="/enterprise/ai/models/100/activate";
        when(sessions.resolve(any())).thenThrow(new EnterpriseException("SESSION_EXPIRED",401,"会话失效"));
        assertEquals(401,invoke("POST",path,"").getStatus());
        actor(EnterpriseActor.DESKTOP,EnterpriseActor.NORMAL,EnterpriseActor.ADMIN);assertEquals(403,invoke("POST",path,"").getStatus());
        actor(EnterpriseActor.WEB,EnterpriseActor.NORMAL,EnterpriseActor.EMPLOYEE);assertEquals(403,invoke("POST",path,"").getStatus());
        actor(EnterpriseActor.WEB,EnterpriseActor.CHANGE_PASSWORD,EnterpriseActor.ADMIN);assertEquals(403,invoke("POST",path,"").getStatus());
        admin();doThrow(new EnterpriseException("SERVICE_UNAVAILABLE",503,"暂不可用")).when(auth).requireReady();
        assertEquals(503,invoke("POST",path,"").getStatus());
    }
    @Test void currentConfigurationAndEnableAndOriginalHistoryRemainReachable() throws Exception {
        for(String suffix:List.of("configuration","configuration/qualification","checks","revisions","prices"))
            assertEquals(204,invoke("GET","/enterprise/ai/models/100/"+suffix,"").getStatus());
        for(String suffix:List.of("configuration/health","configuration/enable"))
            assertEquals(204,invoke("POST","/enterprise/ai/models/100/"+suffix,"").getStatus());
        assertEquals(204,invoke("PUT","/enterprise/ai/models/100/configuration","").getStatus());
        assertEquals(204,invoke("GET","/enterprise/ai/operations/11111111-1111-4111-8111-111111111111","").getStatus());
    }
    private void actor(String audience,String purpose,String role){doReturn(new EnterpriseActor(42,"fixture",role,purpose,1,audience)).when(sessions).resolve(any());}
    private MockHttpServletResponse invoke(String method,String path,String contract) throws Exception {
        var request=new MockHttpServletRequest(method,path);request.setServletPath(path);request.addHeader("X-Daswork-AI-Contract",contract);
        request.setContent("{invalid fixture-secret".getBytes(java.nio.charset.StandardCharsets.UTF_8));
        var response=new MockHttpServletResponse();var entered=new AtomicBoolean();
        filter.doFilter(request,response,(a,b)->{entered.set(true);response.setStatus(204);});
        assertEquals(entered.get(),response.getStatus()==204);assertEquals("no-store",response.getHeader("Cache-Control"));
        assertNotNull(response.getHeader("X-Correlation-Id"));return response;
    }
}
