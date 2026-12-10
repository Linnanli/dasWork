package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.*;
import org.junit.jupiter.api.*;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.web.context.request.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class NativeModelDeletionControllerTest {
    private final NativeModelDeletionService service=mock(NativeModelDeletionService.class);
    private final EnterpriseSessions sessions=mock(EnterpriseSessions.class);
    private final NativeModelDeletionController controller=new NativeModelDeletionController(sessions,service);
    private final EnterpriseActor actor=new EnterpriseActor(1,"admin",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.WEB);
    @BeforeEach void setup(){RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(new MockHttpServletRequest()));when(sessions.requireAiAdmin()).thenReturn(actor);}
    @AfterEach void close(){RequestContextHolder.resetRequestAttributes();}
    @Test void readRoutesToReadOnlyOriginalResultAndForbidsCallerNativeQuery(){
        controller.current("90","original");verify(service).current(actor,"90","original");verifyNoMoreInteractions(service);
        var request=new MockHttpServletRequest();request.addParameter("nativeModelId","caller");RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(request));
        assertThrows(EnterpriseException.class,()->controller.current("90",null));verifyNoMoreInteractions(service);
    }
    @Test void revokedAdministratorCannotRead(){
        when(sessions.requireAiAdmin()).thenThrow(new EnterpriseException("FORBIDDEN",403,"revoked"));
        assertThrows(EnterpriseException.class,()->controller.current("90",null));verifyNoInteractions(service);
    }
}
