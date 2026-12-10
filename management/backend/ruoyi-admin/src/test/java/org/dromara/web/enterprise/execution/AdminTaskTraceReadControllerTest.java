package org.dromara.web.enterprise.execution;

import org.dromara.web.enterprise.EnterpriseActor;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.junit.jupiter.api.Test;
import org.springframework.http.ResponseEntity;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

import java.util.List;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

class AdminTaskTraceReadControllerTest {
    @Test void allReadsRequireExplicitContractCurrentWebAdminAndExactQueryAllowlist() throws Exception {
        var actor=new EnterpriseActor(1,"admin",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.WEB);
        var sessions=mock(EnterpriseSessions.class);when(sessions.requireAiAdmin()).thenReturn(actor);
        var reads=mock(AdminTaskTraceReadService.class);
        var mvc=MockMvcBuilders.standaloneSetup(new AdminTaskTraceReadController(sessions,reads)).setControllerAdvice(new Faults()).build();
        String task=UUID.randomUUID().toString(),request=UUID.randomUUID().toString(),prefix="/enterprise/ai/traces";
        List<String> paths=List.of(prefix+"/tasks/"+task,prefix+"/tasks/"+task+"/generations",prefix+"/tasks/"+task+"/requests",prefix+"/requests/"+request);
        String header="X-Daswork-AI-Contract",version="LITELLM_NATIVE_V1";
        for(String path:paths) {
            assertEquals(200,mvc.perform(get(path).header(header,version)).andReturn().getResponse().getStatus());
            assertEquals(404,mvc.perform(get(path)).andReturn().getResponse().getStatus());
            assertEquals(400,mvc.perform(get(path+"?includeBody=true").header(header,version)).andReturn().getResponse().getStatus());
            assertEquals(405,mvc.perform(post(path).header(header,version)).andReturn().getResponse().getStatus());
        }
        verify(reads).task(actor,task);verify(reads).generations(actor,task,1,20);
        verify(reads).requests(actor,task,null,1,20);verify(reads).request(actor,request);
        when(sessions.requireAiAdmin()).thenThrow(new EnterpriseException("FORBIDDEN",403,"fixture"));
        assertEquals(403,mvc.perform(get(paths.getFirst()).header(header,version)).andReturn().getResponse().getStatus());
        verifyNoMoreInteractions(reads);
    }
    @RestControllerAdvice static class Faults {
        @ExceptionHandler(EnterpriseException.class) ResponseEntity<String> failure(EnterpriseException failure) {
            return ResponseEntity.status(failure.status()).body(failure.code());
        }
    }
}
