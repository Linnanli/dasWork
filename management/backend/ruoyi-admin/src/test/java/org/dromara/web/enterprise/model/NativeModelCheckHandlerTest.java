package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.gateway.NativeDiagnosticKeyContract;
import org.dromara.web.enterprise.gateway.NativeV1Contracts;
import org.dromara.web.enterprise.integration.AiOperationHandler;
import org.dromara.web.enterprise.integration.AiOperationService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import static org.dromara.web.enterprise.integration.AiContracts.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class NativeModelCheckHandlerTest {
    private final EnterpriseSessions sessions = mock(EnterpriseSessions.class);
    private final NativeModelCheckKeyJournal keys = mock(NativeModelCheckKeyJournal.class);
    private final NativeModelCheckKeyIssuanceService issuance = mock(NativeModelCheckKeyIssuanceService.class);
    private final NativeModelCheckLifecycle lifecycle = mock(NativeModelCheckLifecycle.class);
    private final NativeModelCheckKeyCleanupWorker cleanup = mock(NativeModelCheckKeyCleanupWorker.class);
    private final DesktopNativeDiagnosticResultService results = mock(DesktopNativeDiagnosticResultService.class);
    private final AiOperationHandler.LeaseControl lease = mock(AiOperationHandler.LeaseControl.class);
    private final AiOperationService.Snapshot operation = mock(AiOperationService.Snapshot.class);
    private final NativeModelCheckIntentRepository.Plan plan = mock(NativeModelCheckIntentRepository.Plan.class);
    private final NativeDiagnosticKeyContract.Specification spec = mock(NativeDiagnosticKeyContract.Specification.class);
    private final Instant now = Instant.now(), expiry = now.plusSeconds(120);
    private final String id = UUID.randomUUID().toString();
    private final AiOperationService.Authorization auth = new AiOperationService.Authorization("origin", "command", 1, 1, "session");
    private final AiOperationService.Work work = new AiOperationService.Work(UUID.randomUUID().toString(), UUID.randomUUID(),
        1, 1, WorkAction.EXECUTE, operation, auth);
    private NativeModelCheckKeyJournal.Journal original;
    private final NativeModelCheckHandler handler = new NativeModelCheckHandler(sessions, keys, issuance, lifecycle, cleanup, results);

    @BeforeEach void prepare() {
        when(operation.id()).thenReturn(id);
        when(operation.kind()).thenReturn(Kind.MODEL_CHECK);
        when(operation.executionBackend()).thenReturn(NativeV1Contracts.ExecutionBackend.LITELLM_DB_API);
        when(operation.phase()).thenReturn(Phase.CHECK_DEPLOYING);
        when(plan.diagnosticKey()).thenReturn(spec);
        when(spec.expiresAt()).thenReturn(expiry);
        when(spec.maxBudget()).thenReturn(new BigDecimal("0.10"));
        original = journal(true, "PRESENT", BigDecimal.ZERO);
        when(keys.get(id)).thenReturn(original);
        when(issuance.issue(work, lease)).thenReturn(original);
        when(lifecycle.current(plan)).thenReturn(true);
        when(lifecycle.delivery(original)).thenReturn(new NativeModelCheckLifecycle.Delivery("AVAILABLE", now.plusSeconds(25)));
    }

    @Test void readinessCommitsBeforeCheckingAndNeverQualifiesAModel() {
        var ready = handler.perform(work, lease);
        assertEquals(Phase.CHECK_READY, ready.phase());
        assertEquals(State.RUNNING, ready.state());
        assertFalse(ready.appliesBusiness()); assertNull(ready.result());
        when(operation.phase()).thenReturn(Phase.CHECK_READY);
        var checking = handler.perform(work, lease);
        assertEquals(Phase.CHECKING, checking.phase());
        assertEquals(3, handler.continuationDelaySeconds(work, checking));
        assertFalse(handler.allowedActions(operation).contains("RETRY"));
    }

    @Test void cancelledCheckClosesBeforeAnyGenerationAndCleansWithoutOrigin() {
        when(operation.cancelRequested()).thenReturn(true);
        assertEquals(Phase.CLEANUP, handler.perform(work, lease).phase());
        verifyNoInteractions(issuance, sessions);
        when(operation.phase()).thenReturn(Phase.CLEANUP);
        when(cleanup.cleanup(work, lease)).thenReturn(NativeModelCheckKeyCleanupWorker.Outcome.CONFIRMED);
        var result = handler.perform(work, lease);
        assertEquals(State.CANCELLED, result.state());
        assertEquals(CleanupState.CONFIRMED, result.cleanupState());
        verifyNoInteractions(sessions);
    }

    @Test void expiredKeyAndChangedCandidateCloseBeforeIssue() {
        when(spec.expiresAt()).thenReturn(now.minusSeconds(1));
        assertEquals("NATIVE_DIAGNOSTIC_EXPIRED", handler.perform(work, lease).errorCode());
        when(spec.expiresAt()).thenReturn(expiry);
        when(lifecycle.current(plan)).thenReturn(false);
        assertEquals("NATIVE_DIAGNOSTIC_CANDIDATE_CHANGED", handler.perform(work, lease).errorCode());
        verifyNoInteractions(issuance);
    }

    @Test void revokedOriginClosesCallAuthorityAndSchedulesCleanup() {
        when(sessions.requireAiOrigin(1, 1, "session")).thenThrow(new EnterpriseException("FORBIDDEN", 403, "revoked"));
        assertEquals("ORIGIN_AUTHORIZATION_REVOKED", handler.perform(work, lease).errorCode());
        verifyNoInteractions(issuance);
    }

    @Test void lostGenerateResultClosesTheOriginalClaimWithoutRetry() {
        when(issuance.issue(work, lease)).thenThrow(new IllegalStateException("lost reply"));
        var next = handler.perform(work, lease);
        assertEquals(Phase.CLEANUP, next.phase());
        assertEquals("NATIVE_DIAGNOSTIC_KEY_UNCONFIRMED", next.errorCode());
        assertFalse(next.appliesBusiness());
    }

    @Test void missingAckAndMismatchedReadbackCannotBecomeReady() {
        when(issuance.issue(work, lease)).thenReturn(journal(false, "PRESENT", BigDecimal.ZERO));
        assertEquals(Phase.CLEANUP, handler.perform(work, lease).phase());
        when(issuance.issue(work, lease)).thenReturn(journal(true, "UNKNOWN", null));
        assertEquals(Phase.CLEANUP, handler.perform(work, lease).phase());
        verify(lifecycle, never()).delivery(any());
    }

    @Test void exhaustedBudgetAndExpiredUnclaimedDeliveryCloseAuthority() {
        when(issuance.issue(work, lease)).thenReturn(journal(true, "PRESENT", new BigDecimal("0.10")));
        assertEquals("NATIVE_DIAGNOSTIC_BUDGET_EXHAUSTED", handler.perform(work, lease).errorCode());
        when(issuance.issue(work, lease)).thenReturn(original);
        when(lifecycle.delivery(original)).thenReturn(new NativeModelCheckLifecycle.Delivery("CLAIMING", now.minusSeconds(1)));
        assertEquals("NATIVE_DIAGNOSTIC_DELIVERY_EXPIRED", handler.perform(work, lease).errorCode());
        when(operation.phase()).thenReturn(Phase.CHECKING);
        when(lifecycle.delivery(original)).thenReturn(new NativeModelCheckLifecycle.Delivery("CLAIMED", now.minusSeconds(1)));
        assertEquals(State.RUNNING, handler.perform(work, lease).state());
    }

    @Test void unknownCleanupExposesReadOnlyRecoveryAndNeverReturnsSuccess() {
        when(operation.phase()).thenReturn(Phase.CLEANUP);
        when(cleanup.cleanup(work, lease)).thenReturn(NativeModelCheckKeyCleanupWorker.Outcome.UNKNOWN);
        var next = handler.perform(work, lease);
        assertEquals(State.UNKNOWN, next.state()); assertEquals(CleanupState.UNKNOWN, next.cleanupState());
        verifyNoInteractions(issuance, sessions);
    }

    @Test void signedTerminalResultSchedulesCleanupWithoutWaitingForExpiryOrOrigin() {
        var outcome = mock(NativeDiagnosticSuiteOutcome.class);
        when(outcome.state()).thenReturn("PASSED");
        when(results.original(id)).thenReturn(new DesktopNativeDiagnosticResultService.Stored(outcome, null));
        when(spec.expiresAt()).thenReturn(now.minusSeconds(1));
        var next = handler.perform(work, lease);
        assertEquals(Phase.CLEANUP, next.phase());
        assertEquals("NATIVE_DIAGNOSTIC_SUITE_PASSED", next.errorCode());
        verifyNoInteractions(issuance, lifecycle, sessions);
    }

    @Test void functionalSuccessRequiresConfirmedCleanupAndNeverAppliesBusiness() {
        var outcome = mock(NativeDiagnosticSuiteOutcome.class);
        when(outcome.state()).thenReturn("PASSED");
        when(results.original(id)).thenReturn(new DesktopNativeDiagnosticResultService.Stored(outcome, null));
        when(operation.phase()).thenReturn(Phase.CLEANUP);
        when(cleanup.cleanup(work, lease)).thenReturn(NativeModelCheckKeyCleanupWorker.Outcome.UNKNOWN);
        assertEquals(State.UNKNOWN, handler.perform(work, lease).state());
        when(cleanup.cleanup(work, lease)).thenReturn(NativeModelCheckKeyCleanupWorker.Outcome.CONFIRMED);
        var passed = handler.perform(work, lease);
        assertEquals(State.SUCCEEDED, passed.state());
        assertEquals(CleanupState.CONFIRMED, passed.cleanupState());
        assertFalse(passed.appliesBusiness()); assertNull(passed.result()); assertNull(passed.errorCode());
        when(outcome.state()).thenReturn("UNKNOWN");
        assertEquals(State.UNKNOWN, handler.perform(work, lease).state());
        when(outcome.state()).thenReturn("FAILED");
        assertEquals(State.FAILED, handler.perform(work, lease).state());
        when(outcome.state()).thenReturn("PASSED");
        when(operation.cancelRequested()).thenReturn(true);
        assertEquals(State.CANCELLED, handler.perform(work, lease).state());
    }

    private NativeModelCheckKeyJournal.Journal journal(boolean ack, String visibility, BigDecimal spend) {
        return new NativeModelCheckKeyJournal.Journal(plan, now, ack
            ? new NativeModelCheckKeyJournal.Acknowledgement("a".repeat(64), expiry, now) : null,
            List.of(new NativeModelCheckKeyJournal.Observation(visibility, "a".repeat(64), expiry, spend, now)));
    }
}
