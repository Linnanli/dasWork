package org.dromara.web.enterprise.integration;

import org.dromara.web.enterprise.gateway.NativeV1Contracts.ExecutionBackend;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Set;

import static org.dromara.web.enterprise.integration.AiContracts.Kind;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class AiOperationWorkerTest {
    @Test void handlerPresenceRequiresTheRunningSchedulerAndClosesWithItsWorker() {
        var operations = operations(handler(ExecutionBackend.LITELLM_DB_API));
        var worker = new AiOperationWorker(operations);
        try {
            assertFalse(worker.canDispatch(Kind.MODEL_CHECK, ExecutionBackend.LITELLM_DB_API));
            worker.start();
            assertTrue(worker.canDispatch(Kind.MODEL_CHECK, ExecutionBackend.LITELLM_DB_API));
        } finally { worker.close(); }
        assertFalse(worker.canDispatch(Kind.MODEL_CHECK, ExecutionBackend.LITELLM_DB_API));
    }

    @Test void runningSchedulerWithoutTheRequestedHandlerCannotDispatch() {
        try (var worker = new AiOperationWorker(operations())) {
            worker.start();
            assertFalse(worker.canDispatch(Kind.MODEL_CHECK, ExecutionBackend.LITELLM_DB_API));
        }
    }

    @Test void handlerForAnotherOperationCannotEnableNativeDiagnostics() {
        var handler = handler(ExecutionBackend.LITELLM_DB_API);
        when(handler.kinds()).thenReturn(Set.of(Kind.MODEL_REGISTER));
        try (var worker = new AiOperationWorker(operations(handler))) {
            worker.start();
            assertFalse(worker.canDispatch(Kind.MODEL_CHECK, ExecutionBackend.LITELLM_DB_API));
        }
    }

    @Test void conflictingHandlersCannotBeReportedAsAnAvailableExecutor() {
        try (var worker = new AiOperationWorker(operations(handler(ExecutionBackend.LITELLM_DB_API),
            handler(ExecutionBackend.LITELLM_DB_API)))) {
            worker.start();
            assertFalse(worker.canDispatch(Kind.MODEL_CHECK, ExecutionBackend.LITELLM_DB_API));
        }
    }

    private static AiOperationService operations(AiOperationHandler... handlers) {
        return new AiOperationService(null, null, null, List.of(handlers));
    }

    private static AiOperationHandler handler(ExecutionBackend backend) {
        var handler = mock(AiOperationHandler.class);
        when(handler.executionBackend()).thenReturn(backend);
        when(handler.kinds()).thenReturn(Set.of(Kind.MODEL_CHECK));
        return handler;
    }
}
