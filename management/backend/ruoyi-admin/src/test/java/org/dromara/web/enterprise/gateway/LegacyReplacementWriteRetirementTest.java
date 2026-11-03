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
class LegacyReplacementWriteRetirementTest {
    private final DesktopCredentialReplacementService replacements=mock(DesktopCredentialReplacementService.class);
    private final DesktopReplacementKeyService keys=mock(DesktopReplacementKeyService.class);
    private final EnterpriseSessions sessions=mock(EnterpriseSessions.class);
    private final DesktopCredentialReplacementController replacementController=new DesktopCredentialReplacementController(replacements,sessions);
    private final DesktopReplacementKeyController keyController=new DesktopReplacementKeyController(keys,sessions);
    private final MockHttpServletResponse output=new MockHttpServletResponse();
    @AfterEach void reset(){RequestContextHolder.resetRequestAttributes();}
    private void request(){RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(new MockHttpServletRequest()));}
    private List<Executable> writes(String body){String task=UUID.randomUUID().toString();return List.of(()->replacementController.challenge(task,"1",body),()->replacementController.prepare(task,"1",body),()->keyController.challenge(task,"1",body),()->keyController.issue(task,"1",body),()->keyController.claim(task,"1",body,output));}
    @Test void fiveRetiredWritesCheckDesktopThenRejectWithoutParsingOrInvokingAnyProducer(){
        request();for(String body:List.of("not-json","{\"schemaVersion\":1,\"signature\":\"forged\"}","x".repeat(20000)))for(var write:writes(body)){var denied=assertThrows(EnterpriseException.class,write);assertEquals(410,denied.status());assertEquals("LEGACY_EXECUTION_WRITE_RETIRED",denied.code());}
        verify(sessions,times(15)).requireDesktop();verifyNoInteractions(replacements,keys);assertEquals(0,output.getContentAsByteArray().length);
    }
    @Test void retiredWritesCannotBorrowAnUnauthenticatedOrRestrictedSession(){request();when(sessions.requireDesktop()).thenThrow(new EnterpriseException("AUTH_REQUIRED",401,"请登录"));for(var write:writes("not-json"))assertEquals("AUTH_REQUIRED",assertThrows(EnterpriseException.class,write).code());verify(sessions,times(5)).requireDesktop();verifyNoInteractions(replacements,keys);assertEquals(0,output.getContentAsByteArray().length);}
    @Test void queryExpansionCannotReachWritesOrHistory(){var request=new MockHttpServletRequest();request.addParameter("retry","true");RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(request));for(var write:writes("not-json"))assertThrows(EnterpriseException.class,write);String id=UUID.randomUUID().toString();assertThrows(EnterpriseException.class,()->replacementController.operation(id));assertThrows(EnterpriseException.class,()->keyController.operation(id));verifyNoInteractions(sessions,replacements,keys);}
    @Test void originalReadsDelegateWithoutRecoveringSendOrMaterial(){request();String id=UUID.randomUUID().toString();var original=Map.<String,Object>of("state","UNKNOWN","executionAuthorized",false);when(replacements.operation(id)).thenReturn(original);when(keys.operation(id)).thenReturn(original);assertEquals(original,replacementController.operation(id).getData());assertEquals(original,keyController.operation(id).getData());verify(replacements).operation(id);verify(keys).operation(id);verifyNoInteractions(sessions);}
}
