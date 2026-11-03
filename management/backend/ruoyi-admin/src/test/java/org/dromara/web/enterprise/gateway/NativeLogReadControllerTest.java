package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.*;
import org.junit.jupiter.api.Test;
import org.springframework.http.ResponseEntity;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.bind.annotation.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;

class NativeLogReadControllerTest {
    @Test void closedBusinessContractRequiresWebManagementAndNeverAcceptsNativeOverrides() throws Exception {
        var actor=new EnterpriseActor(1,"admin",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.WEB);
        var sessions=mock(EnterpriseSessions.class);when(sessions.requireManagement()).thenReturn(actor);var reads=mock(NativeLogReadService.class);
        var mvc=MockMvcBuilders.standaloneSetup(new NativeLogReadController(sessions,reads)).setControllerAdvice(new Faults()).build();
        String path="/enterprise/ai/native-logs?startDate=2026-10-21&endDate=2026-10-22",header="X-Daswork-AI-Contract";
        assertEquals(200,mvc.perform(get(path).header(header,NativeLogContracts.VERSION)).andReturn().getResponse().getStatus());
        verify(reads).read(actor,new NativeLogContracts.Query("2026-10-21","2026-10-22",null,null,null,null,null,1,20));
        for(String value:new String[]{"api_key=private","organization_id=other","team_id=foreign","taskId=task","employeeId=0","pageSize=51","requestId="+"a".repeat(64),"status=unknown"})
            assertEquals(400,mvc.perform(get(path+"&"+value).header(header,NativeLogContracts.VERSION)).andReturn().getResponse().getStatus(),value);
        assertEquals(404,mvc.perform(get(path)).andReturn().getResponse().getStatus());assertEquals(405,mvc.perform(post(path).header(header,NativeLogContracts.VERSION)).andReturn().getResponse().getStatus());
        verifyNoMoreInteractions(reads);
    }
    @RestControllerAdvice static class Faults {@ExceptionHandler(EnterpriseException.class) ResponseEntity<String> failure(EnterpriseException e){return ResponseEntity.status(e.status()).body(e.code());}}
}
