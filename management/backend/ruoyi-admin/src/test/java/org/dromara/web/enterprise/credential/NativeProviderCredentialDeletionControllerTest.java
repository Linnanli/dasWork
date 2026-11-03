package org.dromara.web.enterprise.credential;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.AiJson;
import org.junit.jupiter.api.*;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.web.context.request.*;
import tools.jackson.databind.json.JsonMapper;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class NativeProviderCredentialDeletionControllerTest {
    private final NativeProviderCredentialDeletionService service=mock(NativeProviderCredentialDeletionService.class);
    private final EnterpriseSessions sessions=mock(EnterpriseSessions.class);
    private final NativeProviderCredentialDeletionController controller=new NativeProviderCredentialDeletionController(sessions,service,new AiJson(JsonMapper.builder().build()));
    private final EnterpriseActor actor=new EnterpriseActor(1,"admin",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.WEB);
    @BeforeEach void setup(){RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(new MockHttpServletRequest()));when(sessions.requireAiAdmin()).thenReturn(actor);when(sessions.aiOriginReference()).thenReturn("origin");}
    @AfterEach void close(){RequestContextHolder.resetRequestAttributes();}
    @Test void rejectsCallerNativeIdentitySecretsAndUnknownOrDuplicateFieldsBeforeService(){
        for(String input:new String[]{"{\"nativeCredentialName\":\"caller\"}","{\"api_key\":\"secret\"}","{\"commandId\":\"a\",\"commandId\":\"b\"}","{\"autoRetry\":true}"})
            assertThrows(EnterpriseException.class,()->controller.delete("42",input));verifyNoInteractions(service);
    }
    @Test void readRoutesToReadOnlyOriginalResultAndForbidsCallerNativeQuery(){
        controller.current("42","original");verify(service).current(actor,"42","original");verifyNoMoreInteractions(service);
        var request=new MockHttpServletRequest();request.addParameter("nativeCredentialName","caller");RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(request));
        assertThrows(EnterpriseException.class,()->controller.current("42",null));verifyNoMoreInteractions(service);
    }
    @Test void revokedAdministratorCannotReadOrDelete(){
        when(sessions.requireAiAdmin()).thenThrow(new EnterpriseException("FORBIDDEN",403,"revoked"));
        assertThrows(EnterpriseException.class,()->controller.current("42",null));assertThrows(EnterpriseException.class,()->controller.delete("42","{}"));verifyNoInteractions(service);
    }
}
