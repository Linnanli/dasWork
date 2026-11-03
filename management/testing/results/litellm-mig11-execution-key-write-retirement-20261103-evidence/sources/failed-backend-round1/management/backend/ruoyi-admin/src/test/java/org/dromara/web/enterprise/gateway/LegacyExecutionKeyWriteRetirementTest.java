package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.execution.*;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.function.Executable;
import org.springframework.mock.web.*;
import org.springframework.web.context.request.*;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

@Tag("unit")
class LegacyExecutionKeyWriteRetirementTest {
    private final DesktopCredentialService credentials=mock(DesktopCredentialService.class);
    private final EnterpriseSessions sessions=mock(EnterpriseSessions.class);
    private final DesktopCredentialController controller=new DesktopCredentialController(credentials,sessions);
    private final MockHttpServletResponse output=new MockHttpServletResponse();
    @AfterEach void reset(){RequestContextHolder.resetRequestAttributes();}
    private void request(){RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(new MockHttpServletRequest()));}
    private List<Executable> writes(String body){String task=UUID.randomUUID().toString();return List.of(()->controller.challenge(task,body),()->controller.issue(task,body),()->controller.claim(task,body,output));}
    @Test void threeRetiredWritesCheckDesktopThenRejectWithoutParsingOrInvokingAnyProducer(){
        request();for(String body:List.of("not-json","{\"schemaVersion\":1,\"signature\":\"forged\"}","x".repeat(20000)))for(var write:writes(body)){var denied=assertThrows(EnterpriseException.class,write);assertEquals(410,denied.status());assertEquals("LEGACY_EXECUTION_WRITE_RETIRED",denied.code());}
        verify(sessions,times(9)).requireDesktop();verifyNoInteractions(credentials);assertEquals(0,output.getContentAsByteArray().length);
    }
    @Test void retiredWritesCannotBorrowAnUnauthenticatedOrRestrictedSession(){request();when(sessions.requireDesktop()).thenThrow(new EnterpriseException("AUTH_REQUIRED",401,"请登录"));for(var write:writes("not-json"))assertEquals("AUTH_REQUIRED",assertThrows(EnterpriseException.class,write).code());verify(sessions,times(3)).requireDesktop();verifyNoInteractions(credentials);assertEquals(0,output.getContentAsByteArray().length);}
    @Test void queryExpansionCannotReachWritesOrHistory(){var request=new MockHttpServletRequest();request.addParameter("retry","true");RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(request));for(var write:writes("not-json"))assertThrows(EnterpriseException.class,write);String id=UUID.randomUUID().toString();assertThrows(EnterpriseException.class,()->controller.operation(id));verifyNoInteractions(sessions,credentials);}
    @Test void originalReadsDelegateWithoutRecoveringSendOrMaterial(){request();String id=UUID.randomUUID().toString();var original=Map.<String,Object>of("state","UNKNOWN","executionAuthorized",false);when(credentials.operation(id)).thenReturn(original);assertEquals(original,controller.operation(id).getData());verify(credentials).operation(id);verifyNoInteractions(sessions);}
}
