package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.AiJson;
import org.dromara.web.enterprise.integration.IntegrationStatusController;
import org.junit.jupiter.api.*;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.web.context.request.*;
import tools.jackson.databind.json.JsonMapper;
import java.util.UUID;
import static org.dromara.web.enterprise.gateway.NativeV1Contracts.ExecutionBackend.LITELLM_DB_API;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

class NativeProviderActivationControllerTest {
    private final EnterpriseSessions sessions=mock(EnterpriseSessions.class);
    private final NativeProviderActivationService service=mock(NativeProviderActivationService.class);
    private final AiJson json=new AiJson(JsonMapper.builder().build());
    private final NativeProviderActivationController controller=new NativeProviderActivationController(sessions,service,json);
    private final EnterpriseActor actor=new EnterpriseActor(1,"admin",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.WEB);
    @BeforeEach void setup(){RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(new MockHttpServletRequest()));when(sessions.requireAiAdmin()).thenReturn(actor);when(sessions.aiOriginReference()).thenReturn("origin");}
    @AfterEach void close(){RequestContextHolder.resetRequestAttributes();}
    @Test void acceptsOnlyExplicitProviderAndCurrentBusinessModel(){
        var input=new NativeProviderActivationService.Enable("LITELLM_NATIVE_V1",LITELLM_DB_API,UUID.randomUUID().toString(),"明确启用","1","90","3",UUID.randomUUID().toString());
        controller.enable("42",json.write(input));verify(service).enable(actor,"origin","42",input);verifyNoMoreInteractions(service);
    }
    @Test void rejectsCallerProofNativeIdentityAndInjectedModelActivation(){
        for(String field:new String[]{"cnyProof","api_key","nativeModelId","checkId","activateAllModels","models"})
            assertThrows(EnterpriseException.class,()->controller.enable("42","{\""+field+"\":\"caller\"}"));
        assertThrows(EnterpriseException.class,()->controller.enable("42","{\"commandId\":\"a\",\"commandId\":\"b\"}"));verifyNoInteractions(service);
    }
    @Test void queryInjectionAndRevokedAdministratorCannotEnable(){
        var request=new MockHttpServletRequest();request.addParameter("currency","CNY");RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(request));
        assertThrows(EnterpriseException.class,()->controller.enable("42","{}"));RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(new MockHttpServletRequest()));
        when(sessions.requireAiAdmin()).thenThrow(new EnterpriseException("FORBIDDEN",403,"revoked"));assertThrows(EnterpriseException.class,()->controller.enable("42","{}"));verifyNoInteractions(service);
    }
    @Test void nativeContractSelectsEnableInsteadOfHistoricalUnavailableRoute() throws Exception {
        var input=new NativeProviderActivationService.Enable("LITELLM_NATIVE_V1",LITELLM_DB_API,UUID.randomUUID().toString(),"明确启用","1","90","3",UUID.randomUUID().toString());
        var value=new NativeProviderActivationService.View("42",input.commandId(),"2","ENABLED","90",input.configurationCommandId());
        when(service.enable(actor,"origin","42",input)).thenReturn(value);
        var mvc=MockMvcBuilders.standaloneSetup(controller,new IntegrationStatusController(null,sessions,null,null)).setControllerAdvice(new Faults()).build();
        var response=mvc.perform(post("/enterprise/ai/providers/42/enable").header("X-Daswork-AI-Contract","LITELLM_NATIVE_V1").contentType("application/json").content(json.write(input))).andReturn().getResponse();
        assertEquals(200,response.getStatus());assertTrue(response.getContentAsString().contains("ENABLED"));verify(service).enable(actor,"origin","42",input);clearInvocations(service);
        var legacy=mvc.perform(post("/enterprise/ai/providers/42/enable").contentType("application/json").content(json.write(input))).andReturn().getResponse();
        assertEquals(503,legacy.getStatus());assertEquals("CAPABILITY_UNAVAILABLE",legacy.getContentAsString());verifyNoInteractions(service);
    }
    @RestControllerAdvice static class Faults {
        @ExceptionHandler(EnterpriseException.class) ResponseEntity<String> failure(EnterpriseException error){return ResponseEntity.status(error.status()).body(error.code());}
    }
}
