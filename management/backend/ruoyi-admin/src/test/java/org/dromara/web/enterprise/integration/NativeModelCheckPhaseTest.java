package org.dromara.web.enterprise.integration;

import org.dromara.web.enterprise.gateway.NativeV1Contracts.ExecutionBackend;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.util.List;

import static org.dromara.web.enterprise.integration.AiContracts.*;
import static org.junit.jupiter.api.Assertions.*;

class NativeModelCheckPhaseTest {
    @Test void nativeCheckAdvancesInOrderOrExitsToCleanup() {
        assertEquals(List.of(Phase.CHECK_DEPLOYING, Phase.CHECK_READY, Phase.CHECKING, Phase.CLEANUP),
            AiOperationService.phases(Kind.MODEL_CHECK, ExecutionBackend.LITELLM_DB_API));

        assertTrue(allowed(Phase.CHECK_DEPLOYING, Phase.CHECK_READY));
        assertTrue(allowed(Phase.CHECK_READY, Phase.CHECKING));
        assertTrue(allowed(Phase.CHECKING, Phase.CLEANUP));
        for (Phase phase : List.of(Phase.CHECK_DEPLOYING, Phase.CHECK_READY, Phase.CHECKING)) {
            assertTrue(allowed(phase, Phase.CLEANUP), "Cancellation cleanup from " + phase);
            assertTrue(allowed(phase, phase), "Reconcile the original phase " + phase);
        }

        assertFalse(allowed(Phase.CHECK_DEPLOYING, Phase.CHECKING));
        assertFalse(allowed(Phase.CHECK_READY, Phase.CHECK_DEPLOYING));
        assertFalse(allowed(Phase.CHECKING, Phase.CHECK_READY));
        assertFalse(allowed(Phase.CLEANUP, Phase.CHECKING));
        assertFalse(allowed(Phase.CHECKING, Phase.COMMITTING));
    }

    private static boolean allowed(Phase current, Phase next) {
        var operation = new AiOperationService.Snapshot("operation", "command", 1, "actor", 1,
            "session", Kind.MODEL_CHECK, TargetType.MODEL, "1", 1, State.RUNNING, current,
            CleanupState.NOT_REQUIRED, false, null, null, "1", null, null, null,
            Instant.EPOCH, Instant.EPOCH, ExecutionBackend.LITELLM_DB_API);
        return AiOperationService.validPhase(operation, next);
    }
}
