package org.dromara.web.enterprise.credential;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.AiJson;
import org.junit.jupiter.api.*;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.web.context.request.*;
import tools.jackson.databind.json.JsonMapper;
import java.util.concurrent.atomic.AtomicReference;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class NativeProviderCredentialControllerTest {
    private final NativeProviderCredentialService service=mock(NativeProviderCredentialService.class);
    private final NativeProviderCredentialQueryService queries=mock(NativeProviderCredentialQueryService.class);
    private final EnterpriseSessions sessions=mock(EnterpriseSessions.class);
    private final NativeProviderCredentialController controller=new NativeProviderCredentialController(service,queries,sessions,new AiJson(JsonMapper.builder().build()));
    private final EnterpriseActor actor=new EnterpriseActor(1,"admin",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.WEB);
    @BeforeEach void setup(){RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(new MockHttpServletRequest()));when(sessions.requireAiAdmin()).thenReturn(actor);when(sessions.aiOriginReference()).thenReturn("origin");}
    @AfterEach void cleanup(){RequestContextHolder.resetRequestAttributes();}
    @Test void oldWriteAndResubmitRoutesAreGoneBeforeAnyIntentOrSecretDecode(){
        assertEquals("LEGACY_CREDENTIAL_WRITE_CLOSED",assertThrows(EnterpriseException.class,()->controller.replace("42","invalid old body")).code());
        assertEquals(410,assertThrows(EnterpriseException.class,()->controller.resubmit("old","{}")).status());verifyNoInteractions(service,queries);
    }
    @Test void directStringInputIsClearedEvenWhenServiceThrows(){
        var captured=new AtomicReference<char[]>();when(service.save(eq(actor),eq("origin"),eq("42"),any())).thenAnswer(call->{captured.set(call.getArgument(3,NativeProviderCredentialContracts.Save.class).apiKey());throw new EnterpriseException("NATIVE_CREDENTIAL_SAVE_UNCONFIRMED",503,"pending");});
        assertThrows(EnterpriseException.class,()->controller.save("42","{\"contractVersion\":\"LITELLM_NATIVE_V1\",\"executionBackend\":\"LITELLM_DB_API\",\"reason\":\"fixture\",\"apiKey\":\" exact 中文 \"}"));
        for(char value:captured.get())assertEquals('\0',value);
    }
    @Test void rejectsLegacyRegistrationFieldsSecretArraysDuplicateKeysAndStaleAuthority(){
        for(String body:new String[]{"{\"apiKey\":[\"a\"]}","{\"apiKey\":1}","{\"commandId\":\"old\",\"apiKey\":\"x\"}","{\"apiKey\":\"x\",\"apiKey\":\"y\"}","{\"expectedVersion\":\"1\"}"})
            assertThrows(EnterpriseException.class,()->controller.save("42",body));verifyNoInteractions(service);
        when(sessions.requireAiAdmin()).thenThrow(new EnterpriseException("FORBIDDEN",403,"revoked"));
        assertEquals(403,assertThrows(EnterpriseException.class,()->controller.current("42")).status());verifyNoInteractions(service);
    }
}
