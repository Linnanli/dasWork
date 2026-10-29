package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.EnterpriseActor;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.integration.AiContracts;
import org.dromara.web.enterprise.integration.IntegrationStatusController;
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

/** Original facts must stay separate from the unavailable report contract. */
class NativeModelCheckReadControllerTest {
    private static final String HEADER = "X-Daswork-AI-Contract";
    private static final String VERSION = "LITELLM_NATIVE_V1";

    @Test void originalFactsDoNotMasqueradeAsCheckReports() throws Exception {
        var actor = new EnterpriseActor(1, "admin", EnterpriseActor.ADMIN, EnterpriseActor.NORMAL, 1,
            EnterpriseActor.WEB);
        var sessions = mock(EnterpriseSessions.class);
        var checks = mock(NativeModelCheckReadService.class);
        var refresh = mock(NativeModelCheckKeyRefreshService.class);
        var spend = mock(NativeModelCheckSpendLogReadService.class);
        when(sessions.requireAiAdmin()).thenReturn(actor);
        when(checks.list(actor, "100", 1, 20)).thenReturn(new AiContracts.Page<>(List.of(), 0L, 1, 20,
            Instant.now().toString()));
        var mvc = MockMvcBuilders.standaloneSetup(
            new NativeModelCheckReadController(sessions, checks),
            new NativeModelCheckKeyRefreshController(sessions, refresh),
            new NativeModelCheckSpendLogReadController(sessions, spend),
            new IntegrationStatusController(null, sessions, null, null))
            .setControllerAdvice(new Faults()).build();

        assertEquals(200, mvc.perform(get("/enterprise/ai/native-model-checks/by-model/100").header(HEADER, VERSION))
            .andReturn().getResponse().getStatus());
        verify(checks).list(actor, "100", 1, 20);

        String checkId = UUID.randomUUID().toString();
        assertEquals(200, mvc.perform(get("/enterprise/ai/native-model-checks/by-check-id/" + checkId)
            .header(HEADER, VERSION))
            .andReturn().getResponse().getStatus());
        verify(checks).byCheckId(actor, checkId);

        String operationId = UUID.randomUUID().toString();
        assertEquals(200, mvc.perform(get("/enterprise/ai/native-model-checks/" + operationId)
            .header(HEADER, VERSION)).andReturn().getResponse().getStatus());
        verify(checks).read(actor, operationId);
        String diagnosticPath = "/enterprise/ai/native-model-checks/" + operationId + "/execution-key";
        assertEquals(200, mvc.perform(get(diagnosticPath).header(HEADER, VERSION)).andReturn().getResponse().getStatus());
        verify(checks).executionKey(actor, operationId);
        assertEquals(404, mvc.perform(get(diagnosticPath)).andReturn().getResponse().getStatus());
        assertEquals(400, mvc.perform(get(diagnosticPath + "?token=forbidden").header(HEADER, VERSION))
            .andReturn().getResponse().getStatus());
        assertEquals(405, mvc.perform(post(diagnosticPath).header(HEADER, VERSION)).andReturn().getResponse().getStatus());
        assertEquals(200, mvc.perform(post("/enterprise/ai/native-model-checks/" + operationId + "/key:refresh")
            .header(HEADER, VERSION)).andReturn().getResponse().getStatus());
        verify(refresh).refresh(actor, operationId);
        assertEquals(200, mvc.perform(post("/enterprise/ai/native-model-checks/" + operationId
            + "/calls/connection/spend:refresh").header(HEADER, VERSION))
            .andReturn().getResponse().getStatus());
        verify(spend).refresh(actor, operationId, "connection");
        assertEquals(404, mvc.perform(post("/enterprise/ai/native-model-checks/" + operationId
            + "/calls/connection/spend:refresh")).andReturn().getResponse().getStatus());
        assertEquals(404, mvc.perform(post("/enterprise/ai/native-model-checks/" + operationId + "/key:refresh"))
            .andReturn().getResponse().getStatus());

        var report = mvc.perform(get("/enterprise/ai/models/100/checks").header(HEADER, VERSION))
            .andReturn().getResponse();
        assertEquals(503, report.getStatus());
        assertEquals("CAPABILITY_UNAVAILABLE", report.getContentAsString());
        assertEquals(503, mvc.perform(get("/enterprise/ai/models/100/checks"))
            .andReturn().getResponse().getStatus());
        assertEquals(503, mvc.perform(post("/enterprise/ai/models/100/checks").header(HEADER, VERSION))
            .andReturn().getResponse().getStatus());
        assertEquals(503, mvc.perform(get("/enterprise/ai/model-checks/" + checkId).header(HEADER, VERSION))
            .andReturn().getResponse().getStatus());
        assertEquals(503, mvc.perform(get("/enterprise/ai/model-checks/" + checkId))
            .andReturn().getResponse().getStatus());
        assertEquals(404, mvc.perform(get("/enterprise/ai/native-model-checks/by-check-id/" + checkId))
            .andReturn().getResponse().getStatus());
        verifyNoMoreInteractions(checks);
    }

    @RestControllerAdvice
    static class Faults {
        @ExceptionHandler(EnterpriseException.class)
        ResponseEntity<String> failure(EnterpriseException failure) {
            return ResponseEntity.status(failure.status()).body(failure.code());
        }
    }
}
