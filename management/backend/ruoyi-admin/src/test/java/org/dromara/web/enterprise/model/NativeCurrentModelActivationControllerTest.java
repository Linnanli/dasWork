package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.AiJson;
import org.junit.jupiter.api.*;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.web.context.request.*;
import tools.jackson.databind.json.JsonMapper;
import java.util.UUID;
import static org.dromara.web.enterprise.gateway.NativeV1Contracts.ExecutionBackend.LITELLM_DB_API;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class NativeCurrentModelActivationControllerTest {
    private final EnterpriseSessions sessions=mock(EnterpriseSessions.class);
    private final NativeCurrentModelActivationService service=mock(NativeCurrentModelActivationService.class);
    private final AiJson json=new AiJson(JsonMapper.builder().build());
    private final NativeCurrentModelActivationController controller=new NativeCurrentModelActivationController(sessions,service,json);
    private final EnterpriseActor actor=new EnterpriseActor(1,"admin",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.WEB);
    @BeforeEach void setup(){RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(new MockHttpServletRequest()));when(sessions.requireAiAdmin()).thenReturn(actor);when(sessions.aiOriginReference()).thenReturn("origin");}
    @AfterEach void close(){RequestContextHolder.resetRequestAttributes();}
    @Test void acceptsOnlyExplicitBusinessEnableAndOriginalReceiptRead(){
        var input=new NativeCurrentModelActivationService.Enable("LITELLM_NATIVE_V1",LITELLM_DB_API,UUID.randomUUID().toString(),"明确启用","3",UUID.randomUUID().toString());
        controller.enable("90",json.write(input));verify(service).enable(actor,"origin","90",input);
        controller.current("90",input.commandId());verify(service).current(actor,"90",input.commandId());verifyNoMoreInteractions(service);
    }
    @Test void rejectsInjectedProofNativeIdentitySecretAndLegacyPrerequisites(){
        for(String field:new String[]{"cnyProof","nativeModelId","api_key","checkId","priceRevision","healthCommandId"})
            assertThrows(EnterpriseException.class,()->controller.enable("90","{\""+field+"\":\"caller\"}"));
        assertThrows(EnterpriseException.class,()->controller.enable("90","{\"commandId\":\"a\",\"commandId\":\"b\"}"));
        verifyNoInteractions(service);
    }
    @Test void rejectsCallerSelectedSourcesAndRevokedAdmin(){
        var request=new MockHttpServletRequest();request.addParameter("healthCommandId","caller");RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(request));
        assertThrows(EnterpriseException.class,()->controller.enable("90","{}"));assertThrows(EnterpriseException.class,()->controller.current("90",UUID.randomUUID().toString()));
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(new MockHttpServletRequest()));
        when(sessions.requireAiAdmin()).thenThrow(new EnterpriseException("FORBIDDEN",403,"revoked"));
        assertThrows(EnterpriseException.class,()->controller.enable("90","{}"));assertThrows(EnterpriseException.class,()->controller.current("90",UUID.randomUUID().toString()));verifyNoInteractions(service);
    }
}
