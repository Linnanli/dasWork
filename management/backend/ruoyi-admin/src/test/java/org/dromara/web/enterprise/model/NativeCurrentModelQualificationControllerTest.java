package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.*;
import org.junit.jupiter.api.*;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.web.context.request.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class NativeCurrentModelQualificationControllerTest {
    private final EnterpriseSessions sessions=mock(EnterpriseSessions.class);
    private final NativeCurrentModelQualificationService service=mock(NativeCurrentModelQualificationService.class);
    private final NativeCurrentModelQualificationController controller=new NativeCurrentModelQualificationController(sessions,service);
    private final EnterpriseActor actor=new EnterpriseActor(1,"admin",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.WEB);
    @BeforeEach void setup(){RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(new MockHttpServletRequest()));when(sessions.requireAiAdmin()).thenReturn(actor);}
    @AfterEach void close(){RequestContextHolder.resetRequestAttributes();}
    @Test void readsOnlyCurrentBusinessTarget(){controller.current("90");verify(service).current(actor,"90");verifyNoMoreInteractions(service);}
    @Test void cannotSelectNativeIdentityProofCheckOrUntrustedQualification(){
        for(String field:new String[]{"model_id","checkId","priceRevision","currency","api_key","commandId"}){
            var request=new MockHttpServletRequest();request.addParameter(field,"caller");RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(request));
            assertThrows(EnterpriseException.class,()->controller.current("90"));
        }
        verifyNoInteractions(service);
    }
    @Test void revokedSessionCannotRead(){when(sessions.requireAiAdmin()).thenThrow(new EnterpriseException("FORBIDDEN",403,"revoked"));assertThrows(EnterpriseException.class,()->controller.current("90"));verifyNoInteractions(service);}
}
