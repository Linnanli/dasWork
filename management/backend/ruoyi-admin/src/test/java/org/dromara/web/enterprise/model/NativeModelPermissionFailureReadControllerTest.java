package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.*;
import org.junit.jupiter.api.Test;
import org.springframework.http.ResponseEntity;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.bind.annotation.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;

class NativeModelPermissionFailureReadControllerTest {
    @Test void historyRequiresCurrentAdministratorOneContractAndOnlyPagination() throws Exception {
        var sessions=mock(EnterpriseSessions.class);var reads=mock(NativeModelPermissionFailureReadService.class);
        var actor=new EnterpriseActor(2,"admin",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.WEB);
        when(sessions.requireAiAdmin()).thenReturn(actor);
        var mvc=MockMvcBuilders.standaloneSetup(new NativeModelPermissionFailureReadController(sessions,reads)).setControllerAdvice(new Faults()).build();
        String path="/enterprise/ai/grants/native-sync/authentication-failures",header="X-Daswork-AI-Contract",version="LITELLM_NATIVE_V1";
        assertEquals(200,mvc.perform(get(path).header(header,version)).andReturn().getResponse().getStatus());verify(reads).read(actor,1,20);
        assertEquals(200,mvc.perform(get(path+"?page=2&pageSize=50").header(header,version)).andReturn().getResponse().getStatus());verify(reads).read(actor,2,50);
        assertEquals(400,mvc.perform(get(path)).andReturn().getResponse().getStatus());
        assertEquals(400,mvc.perform(get(path).header(header,version,version)).andReturn().getResponse().getStatus());
        assertEquals(400,mvc.perform(get(path).header(header,"other")).andReturn().getResponse().getStatus());
        assertEquals(400,mvc.perform(get(path+"?retry=true").header(header,version)).andReturn().getResponse().getStatus());
        for(var request:java.util.List.of(post(path),put(path),delete(path)))assertEquals(405,mvc.perform(request.header(header,version)).andReturn().getResponse().getStatus());
        when(sessions.requireAiAdmin()).thenThrow(new EnterpriseException("FORBIDDEN",403,"需要管理员身份"));
        assertEquals(403,mvc.perform(get(path).header(header,version)).andReturn().getResponse().getStatus());verifyNoMoreInteractions(reads);
    }
    @RestControllerAdvice static class Faults {
        @ExceptionHandler(EnterpriseException.class) ResponseEntity<String> error(EnterpriseException failure){return ResponseEntity.status(failure.status()).body(failure.code());}
    }
}
