package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.*;
import org.junit.jupiter.api.Test;
import org.springframework.http.ResponseEntity;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;

class NativeModelPermissionReadControllerTest {
    @Test void readRequiresOneExplicitContractAndRejectsFiltersAndWrites() throws Exception {
        var sessions=mock(EnterpriseSessions.class);var reads=mock(NativeModelPermissionReadService.class);
        var actor=new EnterpriseActor(2,"admin",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.WEB);
        when(sessions.requireAiAdmin()).thenReturn(actor);
        var mvc=MockMvcBuilders.standaloneSetup(new NativeModelPermissionReadController(sessions,reads)).setControllerAdvice(new Faults()).build();
        String path="/enterprise/ai/grants/DEPARTMENT/102/native-sync",header="X-Daswork-AI-Contract",version="LITELLM_NATIVE_V1";
        assertEquals(200,mvc.perform(get(path).header(header,version)).andReturn().getResponse().getStatus());
        verify(reads).read(actor,"DEPARTMENT","102");
        assertEquals(400,mvc.perform(get(path)).andReturn().getResponse().getStatus());
        assertEquals(400,mvc.perform(get(path).header(header,"other")).andReturn().getResponse().getStatus());
        assertEquals(400,mvc.perform(get(path).header(header,version,version)).andReturn().getResponse().getStatus());
        assertEquals(400,mvc.perform(get(path+"?retry=true").header(header,version)).andReturn().getResponse().getStatus());
        for(var request:java.util.List.of(post(path),put(path),delete(path)))
            assertEquals(405,mvc.perform(request.header(header,version)).andReturn().getResponse().getStatus());
        verifyNoMoreInteractions(reads);
    }
    @Test void currentAdministratorIdentityIsRequiredBeforeReading() throws Exception {
        var sessions=mock(EnterpriseSessions.class);var reads=mock(NativeModelPermissionReadService.class);
        when(sessions.requireAiAdmin()).thenThrow(new EnterpriseException("FORBIDDEN",403,"需要管理员身份"));
        var mvc=MockMvcBuilders.standaloneSetup(new NativeModelPermissionReadController(sessions,reads)).setControllerAdvice(new Faults()).build();
        assertEquals(403,mvc.perform(get("/enterprise/ai/grants/ENTERPRISE/1/native-sync").header("X-Daswork-AI-Contract","LITELLM_NATIVE_V1")).andReturn().getResponse().getStatus());
        verifyNoInteractions(reads);
    }
    @RestControllerAdvice static class Faults {
        @ExceptionHandler(EnterpriseException.class) ResponseEntity<String> error(EnterpriseException failure){
            return ResponseEntity.status(failure.status()).body(failure.code());
        }
    }
}
