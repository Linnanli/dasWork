package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.AiJson;
import org.junit.jupiter.api.*;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.web.context.request.*;
import tools.jackson.databind.json.JsonMapper;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class NativeModelHealthControllerTest {
    private final NativeModelHealthService service=mock(NativeModelHealthService.class);
    private final EnterpriseSessions sessions=mock(EnterpriseSessions.class);
    private final NativeModelHealthController controller=new NativeModelHealthController(sessions,service,new AiJson(JsonMapper.builder().build()));
    private final EnterpriseActor actor=new EnterpriseActor(1,"admin",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.WEB);
    @BeforeEach void setup(){RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(new MockHttpServletRequest()));when(sessions.requireAiAdmin()).thenReturn(actor);when(sessions.aiOriginReference()).thenReturn("origin");}
    @AfterEach void close(){RequestContextHolder.resetRequestAttributes();}
    @Test void rejectsNativeIdentitySecretsDuplicatesAndUnknownQueryParameters(){
        for(String body:new String[]{"{\"api_key\":\"secret\"}","{\"deploymentId\":\"caller\"}","{\"commandId\":\"a\",\"commandId\":\"b\"}","{\"duration\":24}"})
            assertThrows(EnterpriseException.class,()->controller.check("90",body));
        var request=new MockHttpServletRequest();request.addParameter("model_id","caller");RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(request));
        assertThrows(EnterpriseException.class,()->controller.current("90",null));assertThrows(EnterpriseException.class,()->controller.check("90","{}"));verifyNoInteractions(service);
    }
    @Test void currentOnlyReadsOriginalReceipt(){controller.current("90","original");verify(service).current(actor,"90","original");verifyNoMoreInteractions(service);}
    @Test void revokedAdministratorCannotReadOrSend(){
        when(sessions.requireAiAdmin()).thenThrow(new EnterpriseException("FORBIDDEN",403,"revoked"));
        assertThrows(EnterpriseException.class,()->controller.current("90",null));assertThrows(EnterpriseException.class,()->controller.check("90","{}"));verifyNoInteractions(service);
    }
    @Test void eachNonWebNormalAdminRoleIsRejectedAtTheSessionBoundary(){
        for(var denied:new EnterpriseActor[]{new EnterpriseActor(1,"employee",EnterpriseActor.EMPLOYEE,EnterpriseActor.NORMAL,1,EnterpriseActor.WEB),
            new EnterpriseActor(1,"department",EnterpriseActor.DEPARTMENT_ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.WEB),
            new EnterpriseActor(1,"desktop",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.DESKTOP),
            new EnterpriseActor(1,"restricted",EnterpriseActor.ADMIN,EnterpriseActor.CHANGE_PASSWORD,1,EnterpriseActor.WEB)})assertThrows(EnterpriseException.class,denied::requireAiAdmin);
    }
}
