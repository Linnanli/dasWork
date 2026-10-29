package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseActor;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.integration.AiContracts;
import org.junit.jupiter.api.Test;
import org.springframework.http.ResponseEntity;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

class NativeTaskKeyDiagnosticControllerTest {
    @Test void explicitVersionSelectedTaskAndGetOnlyContractRejectsUnexpectedInputsAndLostWebAdmin() throws Exception {
        var actor = new EnterpriseActor(1,"admin",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.WEB);
        var sessions = mock(EnterpriseSessions.class);
        var reads = mock(NativeTaskKeyDiagnosticService.class);
        when(sessions.requireAiAdmin()).thenReturn(actor);
        String task=UUID.randomUUID().toString(), credential=UUID.randomUUID().toString();
        when(reads.list(actor,task,null,1,20)).thenReturn(new AiContracts.Page<>(List.of(),0L,1,20,Instant.now().toString()));
        var mvc=MockMvcBuilders.standaloneSetup(new NativeTaskKeyDiagnosticController(sessions,reads))
            .setControllerAdvice(new Faults()).build();
        String path="/enterprise/ai/tasks/"+task+"/execution-keys";
        String header="X-Daswork-AI-Contract", version=NativeV1Contracts.VERSION;
        assertEquals(200,mvc.perform(get(path).header(header,version)).andReturn().getResponse().getStatus());
        assertEquals(200,mvc.perform(get(path+"/"+credential).header(header,version)).andReturn().getResponse().getStatus());
        verify(reads).list(actor,task,null,1,20); verify(reads).read(actor,task,credential);
        for(String url:List.of(path,path+"/"+credential)) {
            assertEquals(404,mvc.perform(get(url)).andReturn().getResponse().getStatus());
            assertEquals(400,mvc.perform(get(url+"?token=forbidden").header(header,version)).andReturn().getResponse().getStatus());
            assertEquals(405,mvc.perform(post(url).header(header,version)).andReturn().getResponse().getStatus());
        }
        when(sessions.requireAiAdmin()).thenThrow(new EnterpriseException("FORBIDDEN",403,"lost fixture"));
        assertEquals(403,mvc.perform(get(path).header(header,version)).andReturn().getResponse().getStatus());
        verifyNoMoreInteractions(reads);
    }
    @RestControllerAdvice static class Faults {
        @ExceptionHandler(EnterpriseException.class) ResponseEntity<String> failure(EnterpriseException failure) {
            return ResponseEntity.status(failure.status()).body(failure.code());
        }
    }
}
