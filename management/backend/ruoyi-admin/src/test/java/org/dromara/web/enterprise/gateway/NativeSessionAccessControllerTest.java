package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.AiJson;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.web.context.request.*;
import tools.jackson.databind.json.JsonMapper;
import java.nio.charset.StandardCharsets;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class NativeSessionAccessControllerTest {
    private final EnterpriseSessions sessions=mock(EnterpriseSessions.class);
    private final NativeSessionAccessService service=mock(NativeSessionAccessService.class);
    @SuppressWarnings("unchecked") private final ObjectProvider<NativeSessionAccessService> provider=mock(ObjectProvider.class);
    private final NativeSessionAccessController controller=new NativeSessionAccessController(sessions,provider,new AiJson(JsonMapper.builder().build()));
    private final EnterpriseActor actor=new EnterpriseActor(1,"admin",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.WEB);
    @BeforeEach void setup(){when(provider.getIfAvailable()).thenReturn(service);when(sessions.requireAiAdmin()).thenReturn(actor);}
    @AfterEach void clear(){RequestContextHolder.resetRequestAttributes();}
    private MockHttpServletRequest request(String body){var request=new MockHttpServletRequest();request.setContent(body.getBytes(StandardCharsets.UTF_8));
        request.addHeader("X-Daswork-AI-Contract",NativeSessionKeyContract.VERSION);RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(request));return request;}
    @Test void onlyExplicitCurrentWebAdministratorCanRunTheManualAction() throws Exception {
        controller.reconcile("USER","2",request("{}"));verify(service).reconcile(actor,"USER","2");verify(sessions).requireAiAdmin();
        doThrow(new EnterpriseException("WEB_SESSION_REQUIRED",403,"no")).when(sessions).requireAiAdmin();
        assertThrows(EnterpriseException.class,()->controller.reconcile("USER","2",request("{}")));verifyNoMoreInteractions(service);
    }
    @Test void rejectsNativeIdentifiersCallerChosenTargetsExpiryReplacementAndMalformedBodies(){
        for(String input:new String[]{"null","[]","", "{} {}","{\"key\":\"forged\"}","{\"models\":[]}","{\"expires\":null}","{\"newKey\":true}"," ".repeat(513)})
            assertThrows(EnterpriseException.class,()->controller.reconcile("USER","2",request(input)));
        var malformed=request("");malformed.setContent(new byte[]{(byte)0xc3,0x28});
        assertThrows(EnterpriseException.class,()->controller.reconcile("USER","2",malformed));verifyNoInteractions(service);
    }
    @Test void explicitSingleContractAndNoQueriesAreRequiredBeforeService(){
        var missing=request("{}");missing.removeHeader("X-Daswork-AI-Contract");assertThrows(EnterpriseException.class,()->controller.view("USER","2",missing));
        var duplicate=request("{}");duplicate.addHeader("X-Daswork-AI-Contract",NativeSessionKeyContract.VERSION);assertThrows(EnterpriseException.class,()->controller.view("USER","2",duplicate));
        var query=request("{}");query.addParameter("key","forged");assertThrows(EnterpriseException.class,()->controller.reconcile("USER","2",query));verifyNoInteractions(service);
    }
    @Test void missingRuntimeServiceIsExplicitlyUnavailable(){
        when(provider.getIfAvailable()).thenReturn(null);
        assertEquals("SESSION_ACCESS_UNAVAILABLE",assertThrows(EnterpriseException.class,()->controller.view("USER","2",request("{}"))).code());
    }
}
