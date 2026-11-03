package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.gateway.NativeV1Contracts;
import org.dromara.web.enterprise.integration.AiOperationHandler;
import org.dromara.web.enterprise.integration.AiOperationService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.UUID;
import static org.dromara.web.enterprise.integration.AiContracts.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

/** Current worker only retires old work. Issuance component tests retain their original journal scope. */
class NativeModelCheckHandlerTest {
    private final NativeModelCheckKeyCleanupWorker cleanup = mock(NativeModelCheckKeyCleanupWorker.class);
    private final DesktopNativeDiagnosticResultService results = mock(DesktopNativeDiagnosticResultService.class);
    private final AiOperationHandler.LeaseControl lease = mock(AiOperationHandler.LeaseControl.class);
    private final AiOperationService.Snapshot operation = mock(AiOperationService.Snapshot.class);
    private final String id = UUID.randomUUID().toString();
    private final AiOperationService.Work work = new AiOperationService.Work(UUID.randomUUID().toString(), UUID.randomUUID(),
        1, 1, WorkAction.EXECUTE, operation, null);
    private final NativeModelCheckHandler handler = new NativeModelCheckHandler(cleanup, results);

    @BeforeEach void prepare() {
        when(operation.id()).thenReturn(id);
        when(operation.kind()).thenReturn(Kind.MODEL_CHECK);
        when(operation.executionBackend()).thenReturn(NativeV1Contracts.ExecutionBackend.LITELLM_DB_API);
        when(operation.phase()).thenReturn(Phase.CHECK_DEPLOYING);
    }
    @Test void queuedReadyAndRunningWorkAllCloseBeforeAnyNewExecutionAndDoNotRequireOrigin() {
        for (Phase phase : List.of(Phase.CHECK_DEPLOYING, Phase.CHECK_READY, Phase.CHECKING)) {
            when(operation.phase()).thenReturn(phase);
            var next = handler.perform(work, lease);
            assertEquals(State.RUNNING, next.state()); assertEquals(Phase.CLEANUP, next.phase());
            assertEquals(CleanupState.PENDING, next.cleanupState());
            assertEquals("NATIVE_DIAGNOSTIC_EXECUTION_RETIRED", next.errorCode());
            assertFalse(next.appliesBusiness()); assertNull(next.result());
            assertFalse(handler.requiresOrigin(work)); assertEquals(0, handler.continuationDelaySeconds(work, next));
        }
        assertFalse(handler.allowedActions(operation).contains("RETRY")); verifyNoInteractions(cleanup);
    }
    @Test void cleanupRunsAfterRetirementWithoutAnOriginOrIssuanceDependency() {
        when(operation.phase()).thenReturn(Phase.CLEANUP);
        when(operation.errorCode()).thenReturn("NATIVE_DIAGNOSTIC_EXECUTION_RETIRED");
        when(cleanup.cleanup(work, lease)).thenReturn(NativeModelCheckKeyCleanupWorker.Outcome.NOT_REQUIRED);
        var next = handler.perform(work, lease);
        assertEquals(State.FAILED, next.state()); assertEquals(CleanupState.NOT_REQUIRED, next.cleanupState());
        assertEquals("NATIVE_DIAGNOSTIC_EXECUTION_RETIRED", next.errorCode()); assertFalse(next.appliesBusiness());
    }
    @Test void explicitCancellationKeepsItsMeaningAndStillRequiresCleanup() {
        when(operation.cancelRequested()).thenReturn(true);
        assertEquals("NATIVE_DIAGNOSTIC_CANCELLED", handler.perform(work, lease).errorCode());
        when(operation.phase()).thenReturn(Phase.CLEANUP);
        when(cleanup.cleanup(work, lease)).thenReturn(NativeModelCheckKeyCleanupWorker.Outcome.CONFIRMED);
        assertEquals(State.CANCELLED, handler.perform(work, lease).state());
    }
    @Test void signedOriginalResultClosesExecutionWithoutInventingANewResult() {
        var outcome = mock(NativeDiagnosticSuiteOutcome.class); when(outcome.state()).thenReturn("PASSED");
        when(results.original(id)).thenReturn(new DesktopNativeDiagnosticResultService.Stored(outcome, null));
        var next = handler.perform(work, lease);
        assertEquals(Phase.CLEANUP, next.phase()); assertEquals("NATIVE_DIAGNOSTIC_SUITE_PASSED", next.errorCode());
        assertFalse(next.appliesBusiness()); assertNull(next.result()); verifyNoInteractions(cleanup);
    }
    @Test void unknownCleanupNeverBecomesSuccessEvenWithAPassedFunctionalResult() {
        var outcome = mock(NativeDiagnosticSuiteOutcome.class); when(outcome.state()).thenReturn("PASSED");
        when(results.original(id)).thenReturn(new DesktopNativeDiagnosticResultService.Stored(outcome, null));
        when(operation.phase()).thenReturn(Phase.CLEANUP);
        when(cleanup.cleanup(work, lease)).thenReturn(NativeModelCheckKeyCleanupWorker.Outcome.UNKNOWN);
        var next = handler.perform(work, lease);
        assertEquals(State.UNKNOWN, next.state()); assertEquals(CleanupState.UNKNOWN, next.cleanupState());
        assertEquals("NATIVE_DIAGNOSTIC_CLEANUP_UNCONFIRMED", next.errorCode()); assertFalse(next.appliesBusiness());
    }
    @Test void confirmedCleanupPreservesOriginalFunctionalOutcomeAndNeverActivatesAModel() {
        var outcome = mock(NativeDiagnosticSuiteOutcome.class);
        when(results.original(id)).thenReturn(new DesktopNativeDiagnosticResultService.Stored(outcome, null));
        when(operation.phase()).thenReturn(Phase.CLEANUP);
        when(cleanup.cleanup(work, lease)).thenReturn(NativeModelCheckKeyCleanupWorker.Outcome.CONFIRMED);
        for (String functional : List.of("PASSED", "UNKNOWN", "FAILED", "CANCELLED")) {
            when(outcome.state()).thenReturn(functional);
            var next = handler.perform(work, lease);
            assertEquals(switch (functional) { case "PASSED" -> State.SUCCEEDED; case "UNKNOWN" -> State.UNKNOWN;
                case "CANCELLED" -> State.CANCELLED; default -> State.FAILED; }, next.state());
            assertEquals(CleanupState.CONFIRMED, next.cleanupState()); assertFalse(next.appliesBusiness()); assertNull(next.result());
        }
    }
    @Test void lostLeaseStopsBeforeReadingResultsOrStartingCleanup() {
        doThrow(new IllegalStateException("lease lost")).when(lease).requireCurrent();
        assertThrows(IllegalStateException.class, () -> handler.perform(work, lease)); verifyNoInteractions(results, cleanup);
    }
    @Test void unrelatedOperationKindsAreRejected() {
        when(operation.kind()).thenReturn(Kind.MODEL_ACTIVATE);
        assertThrows(IllegalArgumentException.class, () -> handler.perform(work, lease)); verifyNoInteractions(results, cleanup);
    }
}
