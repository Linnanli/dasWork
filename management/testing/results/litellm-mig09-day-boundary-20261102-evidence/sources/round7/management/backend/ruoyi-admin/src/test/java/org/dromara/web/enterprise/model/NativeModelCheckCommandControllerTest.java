package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.EnterpriseActor;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.integration.AiContracts;
import org.dromara.web.enterprise.integration.AiJson;
import org.dromara.web.enterprise.integration.IntegrationStatusController;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import tools.jackson.databind.json.JsonMapper;

import java.time.Instant;
import java.util.UUID;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

class NativeModelCheckCommandControllerTest {
    @Test void onlyExplicitNativeContractEntersNewCommandAndUnknownFieldsAreRejected() throws Exception {
        var actor = new EnterpriseActor(1, "admin", EnterpriseActor.ADMIN, EnterpriseActor.NORMAL, 1, EnterpriseActor.WEB);
        var sessions = mock(EnterpriseSessions.class);
        var checks = mock(NativeModelCheckCommandService.class);
        when(sessions.requireAiAdmin()).thenReturn(actor);
        when(sessions.aiOriginReference()).thenReturn("origin");
        var json = new AiJson(JsonMapper.builder().build());
        var request = new NativeModelCheckCommandService.Request("LITELLM_NATIVE_V1",
            org.dromara.web.enterprise.gateway.NativeV1Contracts.ExecutionBackend.LITELLM_DB_API,
            UUID.randomUUID().toString(), "检查候选", "1", "2", "3", Instant.now().plusSeconds(120).toString(), "0.10");
        when(checks.start(actor, "origin", "100", request)).thenReturn(new AiContracts.Accepted(request.commandId(),
            UUID.randomUUID().toString(), AiContracts.Kind.MODEL_CHECK, "100", AiContracts.State.ACCEPTED, Instant.now().toString(), 2, AiContracts.TargetType.MODEL));
        var mvc = MockMvcBuilders.standaloneSetup(new NativeModelCheckCommandController(sessions, checks, json),
            new IntegrationStatusController(null, sessions, null, null)).setControllerAdvice(new Faults()).build();
        String body = json.write(request);
        assertEquals(202, mvc.perform(post("/enterprise/ai/models/100/checks").header("X-Daswork-AI-Contract", "LITELLM_NATIVE_V1")
            .contentType(MediaType.APPLICATION_JSON).content(body)).andReturn().getResponse().getStatus());
        verify(checks).start(actor, "origin", "100", request);
        assertEquals(503, mvc.perform(post("/enterprise/ai/models/100/checks").contentType(MediaType.APPLICATION_JSON).content(body))
            .andReturn().getResponse().getStatus());
        assertEquals(400, mvc.perform(post("/enterprise/ai/models/100/checks").header("X-Daswork-AI-Contract", "LITELLM_NATIVE_V1")
            .contentType(MediaType.APPLICATION_JSON).content(body.substring(0, body.length()-1) + ",\"nativeKey\":\"forbidden\"}"))
            .andReturn().getResponse().getStatus());
        assertEquals(400, mvc.perform(post("/enterprise/ai/models/100/checks?bypass=true").header("X-Daswork-AI-Contract", "LITELLM_NATIVE_V1")
            .contentType(MediaType.APPLICATION_JSON).content(body)).andReturn().getResponse().getStatus());
        verifyNoMoreInteractions(checks);
    }

    @RestControllerAdvice static class Faults {
        @ExceptionHandler(EnterpriseException.class) ResponseEntity<String> error(EnterpriseException failure) {
            return ResponseEntity.status(failure.status()).body(failure.code());
        }
    }
}
