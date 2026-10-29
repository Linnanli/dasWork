package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.gateway.LiteLlmAdminAdapter;
import org.dromara.web.enterprise.gateway.NativeDiagnosticKeyContract;
import org.dromara.web.enterprise.gateway.NativeV1AdminAdapter;
import org.dromara.web.enterprise.integration.AiOperationHandler;
import org.dromara.web.enterprise.integration.AiOperationService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import static org.dromara.web.enterprise.model.NativeModelCheckKeyCleanupWorker.Outcome.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class NativeModelCheckKeyCleanupWorkerTest {
    private final String id = UUID.randomUUID().toString(), fingerprint = "a".repeat(64);
    private final Instant expiry = Instant.now().plusSeconds(120);
    private final NativeModelCheckKeyJournal keys = mock(NativeModelCheckKeyJournal.class);
    private final NativeModelCheckKeyCleanupJournal claims = mock(NativeModelCheckKeyCleanupJournal.class);
    private final NativeV1AdminAdapter admin = mock(NativeV1AdminAdapter.class);
    @SuppressWarnings("unchecked") private final ObjectProvider<NativeV1AdminAdapter> provider = mock(ObjectProvider.class);
    private final AiOperationHandler.LeaseControl lease = mock(AiOperationHandler.LeaseControl.class);
    private final AiOperationService.Snapshot operation = mock(AiOperationService.Snapshot.class);
    private final AiOperationService.Work work = new AiOperationService.Work(UUID.randomUUID().toString(), UUID.randomUUID(), 1, 1,
        org.dromara.web.enterprise.integration.AiContracts.WorkAction.CLEANUP, operation, null);
    private final NativeModelCheckIntentRepository.Plan plan = mock(NativeModelCheckIntentRepository.Plan.class);
    private final NativeDiagnosticKeyContract.Specification spec = mock(NativeDiagnosticKeyContract.Specification.class);
    private final NativeModelCheckKeyCleanupWorker worker = new NativeModelCheckKeyCleanupWorker(keys, claims, provider);

    @BeforeEach void prepare() {
        when(operation.id()).thenReturn(id);
        when(plan.diagnosticKey()).thenReturn(spec);
        when(keys.get(id)).thenReturn(journal(true, true));
        when(provider.getIfAvailable()).thenReturn(admin);
        when(admin.observeDiagnostic(spec)).thenReturn(Optional.of(observation(fingerprint)));
        when(claims.claim(work, lease, fingerprint)).thenReturn(true);
    }

    @Test void noGenerationClaimNeedsNoNativeIo() {
        when(keys.get(id)).thenReturn(journal(false, false));
        assertEquals(NOT_REQUIRED, worker.cleanup(work, lease));
        verifyNoInteractions(admin, claims);
    }

    @Test void lostGenerationAckDoesNotTurnMissingIntoConfirmedAbsence() {
        when(keys.get(id)).thenReturn(journal(true, false));
        when(admin.observeDiagnostic(spec)).thenReturn(Optional.empty());
        assertEquals(UNKNOWN, worker.cleanup(work, lease));
        verifyNoInteractions(claims);
        verify(admin, never()).deleteDiagnostic(any(), any());
    }

    @Test void mismatchCannotDeleteAnotherKey() {
        when(admin.observeDiagnostic(spec)).thenReturn(Optional.of(observation("b".repeat(64))));
        assertEquals(UNKNOWN, worker.cleanup(work, lease));
        verifyNoInteractions(claims);
        verify(admin, never()).deleteDiagnostic(any(), any());
    }

    @Test void lostDeleteReplyConsumesClaimAndRecoveryOnlyReads() {
        when(claims.claim(work, lease, fingerprint)).thenReturn(true, false);
        when(admin.deleteDiagnostic(spec, fingerprint)).thenThrow(new IllegalStateException("lost reply"));
        assertEquals(UNKNOWN, worker.cleanup(work, lease));
        assertEquals(UNKNOWN, worker.cleanup(work, lease));
        when(admin.observeDiagnostic(spec)).thenReturn(Optional.empty());
        assertEquals(CONFIRMED, worker.cleanup(work, lease));
        verify(admin, times(1)).deleteDiagnostic(spec, fingerprint);
    }

    @Test void deleteIsClaimedBeforeSendingAndMissingFactIsRecorded() {
        when(admin.deleteDiagnostic(spec, fingerprint)).thenReturn(true);
        assertEquals(CONFIRMED, worker.cleanup(work, lease));
        var order = inOrder(claims, admin, keys);
        order.verify(admin).observeDiagnostic(spec);
        order.verify(keys).observe(id, Optional.of(observation(fingerprint)));
        order.verify(claims).claim(work, lease, fingerprint);
        order.verify(admin).deleteDiagnostic(spec, fingerprint);
        order.verify(keys).observe(id, Optional.empty());
    }

    @Test void lostLeaseDoesNotReportCleanupAsConfirmed() {
        doThrow(new IllegalStateException("lease lost")).when(lease).requireCurrent();
        assertThrows(IllegalStateException.class, () -> worker.cleanup(work, lease));
        verifyNoInteractions(admin, claims);
    }

    private NativeModelCheckKeyJournal.Journal journal(boolean claimed, boolean ack) {
        return new NativeModelCheckKeyJournal.Journal(plan, claimed ? Instant.now() : null,
            ack ? new NativeModelCheckKeyJournal.Acknowledgement(fingerprint, expiry, Instant.now()) : null, List.of());
    }
    private NativeV1AdminAdapter.DiagnosticKeyObservation observation(String identity) {
        return new NativeV1AdminAdapter.DiagnosticKeyObservation(new LiteLlmAdminAdapter.NativeKey(identity, "alias", expiry),
            new BigDecimal("0.10"), BigDecimal.ZERO);
    }
}
