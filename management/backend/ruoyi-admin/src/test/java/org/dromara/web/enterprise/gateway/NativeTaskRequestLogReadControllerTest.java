package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseActor;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.junit.jupiter.api.Test;
import org.springframework.http.ResponseEntity;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

class NativeTaskRequestLogReadControllerTest {
    @Test void originalAdmissionGetRequiresNativeHeaderWebAdminAndNoNativeFilterOverrides() throws Exception {
        var actor=new EnterpriseActor(1,"admin",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.WEB);
        var sessions=mock(EnterpriseSessions.class);when(sessions.requireAiAdmin()).thenReturn(actor);
        var reads=mock(NativeTaskRequestLogReadService.class);
        var mvc=MockMvcBuilders.standaloneSetup(new NativeTaskRequestLogReadController(sessions,reads)).setControllerAdvice(new Faults()).build();
        String request=UUID.randomUUID().toString(),path="/enterprise/ai/traces/requests/"+request+"/native-log";
        String header="X-Daswork-AI-Contract",version="LITELLM_NATIVE_V1";
        assertEquals(200,mvc.perform(get(path).header(header,version)).andReturn().getResponse().getStatus());
        verify(reads).read(actor,request);
        assertEquals(404,mvc.perform(get(path)).andReturn().getResponse().getStatus());
        assertEquals(400,mvc.perform(get(path+"?model_id=other").header(header,version)).andReturn().getResponse().getStatus());
        assertEquals(405,mvc.perform(post(path).header(header,version)).andReturn().getResponse().getStatus());
        when(sessions.requireAiAdmin()).thenThrow(new EnterpriseException("FORBIDDEN",403,"fixture"));
        assertEquals(403,mvc.perform(get(path).header(header,version)).andReturn().getResponse().getStatus());
        verifyNoMoreInteractions(reads);
    }
    @RestControllerAdvice static class Faults {
        @ExceptionHandler(EnterpriseException.class) ResponseEntity<String> failure(EnterpriseException failure){return ResponseEntity.status(failure.status()).body(failure.code());}
    }
}
