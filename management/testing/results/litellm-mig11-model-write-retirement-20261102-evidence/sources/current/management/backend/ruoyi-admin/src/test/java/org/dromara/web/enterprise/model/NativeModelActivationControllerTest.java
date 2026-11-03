package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.EnterpriseActor;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.gateway.NativeV1Contracts;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

class NativeModelActivationControllerTest {
    private final EnterpriseSessions sessions=mock(EnterpriseSessions.class);
    private final MockMvc mvc=MockMvcBuilders.standaloneSetup(new NativeModelActivationController(sessions)).setControllerAdvice(new Faults()).build();
    @Test void authenticatedHistoricalActivationAndRollbackAreClosedWithoutDecodingOrRegistering() throws Exception {
        when(sessions.requireAiAdmin()).thenReturn(new EnterpriseActor(1,"admin",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.WEB));
        for(String action:new String[]{"activate","rollback"}) {
            for(String body:new String[]{"{}","{\"apiKey\":\"must-not-enter-a-command\"}","not-json"}) {
                var response=mvc.perform(post("/enterprise/ai/models/100/"+action).header("X-Daswork-AI-Contract",NativeV1Contracts.VERSION)
                    .contentType(MediaType.APPLICATION_JSON).content(body)).andReturn().getResponse();
                assertEquals(410,response.getStatus());assertEquals("LEGACY_MODEL_ACTIVATION_RETIRED",response.getContentAsString());
            }
        }
        verify(sessions,times(6)).requireAiAdmin();verifyNoMoreInteractions(sessions);
    }
    @Test void closureStillRequiresTheExistingAdministratorIdentity() throws Exception {
        when(sessions.requireAiAdmin()).thenThrow(new EnterpriseException("FORBIDDEN",403,"forbidden"));
        for(String action:new String[]{"activate","rollback"}) {
            var response=mvc.perform(post("/enterprise/ai/models/100/"+action).header("X-Daswork-AI-Contract",NativeV1Contracts.VERSION)
                .contentType(MediaType.APPLICATION_JSON).content("{}")).andReturn().getResponse();
            assertEquals(403,response.getStatus());assertEquals("FORBIDDEN",response.getContentAsString());
        }
        verify(sessions,times(2)).requireAiAdmin();verifyNoMoreInteractions(sessions);
    }
    @Test void queryAndContractBoundariesRemainClosed() throws Exception {
        for(String action:new String[]{"activate","rollback"}) {
            String path="/enterprise/ai/models/100/"+action;
            assertEquals(400,mvc.perform(post(path+"?bypass=true").header("X-Daswork-AI-Contract",NativeV1Contracts.VERSION)
                .contentType(MediaType.APPLICATION_JSON).content("{}")).andReturn().getResponse().getStatus());
            assertEquals(404,mvc.perform(post(path).contentType(MediaType.APPLICATION_JSON).content("{}")).andReturn().getResponse().getStatus());
        }
        verifyNoInteractions(sessions);
    }
    @RestControllerAdvice static class Faults {
        @ExceptionHandler(EnterpriseException.class) ResponseEntity<String> error(EnterpriseException value) {
            return ResponseEntity.status(value.status()).body(value.code());
        }
    }
}
