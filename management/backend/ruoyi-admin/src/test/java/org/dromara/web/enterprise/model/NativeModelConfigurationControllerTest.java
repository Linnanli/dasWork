package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.AiJson;
import org.junit.jupiter.api.*;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.web.context.request.*;
import tools.jackson.databind.json.JsonMapper;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class NativeModelConfigurationControllerTest {
    private final NativeModelConfigurationService service=mock(NativeModelConfigurationService.class);
    private final NativeModelCatalogService legacy=mock(NativeModelCatalogService.class);
    private final EnterpriseSessions sessions=mock(EnterpriseSessions.class);
    private final AiJson json=new AiJson(JsonMapper.builder().build());
    private final NativeModelConfigurationController controller=new NativeModelConfigurationController(sessions,service,json);
    private final EnterpriseActor actor=new EnterpriseActor(1,"admin",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.WEB);
    @BeforeEach void setup(){RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(new MockHttpServletRequest()));when(sessions.requireAiAdmin()).thenReturn(actor);when(sessions.aiOriginReference()).thenReturn("origin");}
    @AfterEach void close(){RequestContextHolder.resetRequestAttributes();}
    @Test void rejectsSecretsNativeIdentityDuplicateAndUnknownFields(){
        for(String input:new String[]{"{\"api_key\":\"secret\"}","{\"nativeModelId\":\"caller\"}","{\"commandId\":\"a\",\"commandId\":\"b\"}","{\"pricing\":{\"currency\":\"CNY\",\"raw\":{}}}"})assertThrows(EnterpriseException.class,()->controller.save("90",input));
        verifyNoInteractions(service);
    }
    @Test void oldPriceWriteClosesBeforeDecoderAndCurrentReadNeverInvokesSave(){
        var old=new NativeModelCatalogController(sessions,legacy,null,json);
        assertEquals("LEGACY_MODEL_PRICE_WRITE_CLOSED",assertThrows(EnterpriseException.class,()->old.addPrice("90","invalid old input")).code());verifyNoInteractions(legacy);
        controller.current("90",null);verify(service).current(actor,"90",null);verifyNoMoreInteractions(service);
    }
    @Test void currentEndpointsAndSchemaRequireCurrentAdmin(){
        when(sessions.requireAiAdmin()).thenThrow(new EnterpriseException("FORBIDDEN",403,"revoked"));
        assertThrows(EnterpriseException.class,()->controller.current("90",null));assertThrows(EnterpriseException.class,controller::schema);assertThrows(EnterpriseException.class,()->controller.effectiveCost("90"));assertThrows(EnterpriseException.class,()->controller.save("90","{}"));verifyNoInteractions(service);
    }
    @Test void effectiveCostAcceptsOnlyBusinessPathAndNoCallerNativeIdentityOrCommand(){
        var request=new MockHttpServletRequest();request.addParameter("nativeModelId","caller-native");RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(request));
        assertThrows(EnterpriseException.class,()->controller.effectiveCost("90"));verifyNoInteractions(service);
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(new MockHttpServletRequest()));
        controller.effectiveCost("90");verify(service).effectiveCost(actor,"90");verifyNoMoreInteractions(service);
    }
}
