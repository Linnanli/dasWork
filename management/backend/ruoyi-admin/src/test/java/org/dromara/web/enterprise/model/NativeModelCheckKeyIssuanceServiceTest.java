package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.execution.NativeDiagnosticKeyDeliveryService;
import org.dromara.web.enterprise.gateway.LiteLlmAdminAdapter;
import org.dromara.web.enterprise.gateway.NativeDiagnosticKeyContract;
import org.dromara.web.enterprise.gateway.NativeV1AdminAdapter;
import org.dromara.web.enterprise.gateway.NativeV1Contracts;
import org.dromara.web.enterprise.integration.AiContracts;
import org.dromara.web.enterprise.integration.AiOperationHandler;
import org.dromara.web.enterprise.integration.AiOperationService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.Arrays;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicBoolean;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class NativeModelCheckKeyIssuanceServiceTest {
    private final String operationId = UUID.randomUUID().toString();
    private final Instant now = Instant.now();
    private final NativeModelCheckKeyJournal keys = mock(NativeModelCheckKeyJournal.class);
    private final NativeV1AdminAdapter admin = mock(NativeV1AdminAdapter.class);
    private final NativeDiagnosticKeyDeliveryService delivery = mock(NativeDiagnosticKeyDeliveryService.class);
    @SuppressWarnings("unchecked")
    private final ObjectProvider<NativeV1AdminAdapter> admins = mock(ObjectProvider.class);
    @SuppressWarnings("unchecked")
    private final ObjectProvider<NativeDiagnosticKeyDeliveryService> deliveries = mock(ObjectProvider.class);
    private final AiOperationHandler.LeaseControl lease = mock(AiOperationHandler.LeaseControl.class);
    private final AiOperationService.Snapshot snapshot = mock(AiOperationService.Snapshot.class);
    private final AiOperationService.Work work = new AiOperationService.Work(UUID.randomUUID().toString(),
        UUID.randomUUID(), 1, 1, AiContracts.WorkAction.EXECUTE, snapshot, null);
    private final NativeModelCheckIntentRepository.Plan plan = mock(NativeModelCheckIntentRepository.Plan.class);
    private final NativeDiagnosticKeyContract.Specification specification = mock(NativeDiagnosticKeyContract.Specification.class);
    private final NativeModelCheckKeyJournal.Claim claim = new NativeModelCheckKeyJournal.Claim(
        operationId, UUID.randomUUID().toString(), specification);
    private final LiteLlmAdminAdapter.NativeKey metadata = new LiteLlmAdminAdapter.NativeKey(
        "a".repeat(64), "dw-diagnostic-" + UUID.randomUUID(), now.plusSeconds(120));
    private final NativeV1AdminAdapter.DiagnosticKeyObservation observation = new NativeV1AdminAdapter.DiagnosticKeyObservation(
        metadata, new BigDecimal("0.10"), BigDecimal.ZERO);
    private final AtomicBoolean claimed = new AtomicBoolean(), acknowledged = new AtomicBoolean();
    private final char[] material = "sk-testdiagnosticabcdefghijklmnopqrstuvwxyz".toCharArray();

    @BeforeEach void prepare() {
        when(snapshot.id()).thenReturn(operationId);
        when(snapshot.kind()).thenReturn(AiContracts.Kind.MODEL_CHECK);
        when(snapshot.executionBackend()).thenReturn(NativeV1Contracts.ExecutionBackend.LITELLM_DB_API);
        when(snapshot.state()).thenReturn(AiContracts.State.RUNNING);
        when(snapshot.phase()).thenReturn(AiContracts.Phase.CHECK_DEPLOYING);
        when(plan.operationId()).thenReturn(operationId);
        when(plan.diagnosticKey()).thenReturn(specification);
        when(admins.getIfAvailable()).thenReturn(admin);
        when(deliveries.getIfAvailable()).thenReturn(delivery);
        when(keys.get(operationId)).thenAnswer(call -> new NativeModelCheckKeyJournal.Journal(plan,
            claimed.get() ? now : null, acknowledged.get()
                ? new NativeModelCheckKeyJournal.Acknowledgement(metadata.fingerprint(), metadata.expiresAt(), now)
                : null, List.of()));
        when(keys.claim(work, lease)).thenAnswer(call -> claimed.compareAndSet(false, true)
            ? Optional.of(claim) : Optional.empty());
        doAnswer(call -> { acknowledged.set(true); return null; }).when(keys).acknowledge(claim, metadata);
        when(admin.observeDiagnostic(specification)).thenReturn(Optional.of(observation));
        doAnswer(call -> {
            try { call.<LiteLlmAdminAdapter.KeyConsumer>getArgument(1).accept(metadata, material); }
            finally { Arrays.fill(material, '\0'); }
            return null;
        }).when(admin).generateDiagnostic(eq(specification), any());
    }

    @Test void originalCallbackCommitsAckAndObservationBeforePublishing() {
        var result = service().issue(work, lease);
        assertNotNull(result.acknowledgement());
        var order = inOrder(keys, admin, delivery);
        order.verify(keys).claim(work, lease);
        order.verify(admin).generateDiagnostic(eq(specification), any());
        order.verify(keys).acknowledge(claim, metadata);
        order.verify(keys).observe(operationId, Optional.of(observation));
        order.verify(delivery).publish(operationId, material);
        for (char value : material) assertEquals('\0', value);
        service().issue(work, lease);
        verify(admin, times(1)).generateDiagnostic(eq(specification), any());
        verify(delivery, times(1)).publish(eq(operationId), any());
    }

    @Test void lostGenerateResponseAndMissingReadbackNeverCreateAnotherKey() {
        doThrow(unknown()).when(admin).generateDiagnostic(eq(specification), any());
        when(admin.observeDiagnostic(specification)).thenReturn(Optional.empty());
        assertNull(service().issue(work, lease).acknowledgement());
        assertNull(service().issue(work, lease).acknowledgement());
        verify(admin, times(1)).generateDiagnostic(eq(specification), any());
        verify(keys, times(1)).claim(work, lease);
        verify(keys).observeUnknown(operationId);
        verifyNoInteractions(delivery);
    }

    @Test void failedPublicationRetainsAckAndNeverReconstructsMaterial() {
        doThrow(unknown()).when(delivery).publish(eq(operationId), any());
        assertNotNull(service().issue(work, lease).acknowledgement());
        assertNotNull(service().issue(work, lease).acknowledgement());
        verify(admin, times(1)).generateDiagnostic(eq(specification), any());
        verify(delivery, times(1)).publish(eq(operationId), any());
        for (char value : material) assertEquals('\0', value);
    }

    @Test void lostLeaseAfterAckPreservesFactButPreventsPublication() {
        var revoked = new AtomicBoolean();
        doAnswer(call -> {
            acknowledged.set(true);
            revoked.set(true);
            return null;
        }).when(keys).acknowledge(claim, metadata);
        doAnswer(call -> { if (revoked.get()) throw unknown(); return null; }).when(lease).requireCurrent();
        assertThrows(EnterpriseException.class, () -> service().issue(work, lease));
        assertTrue(acknowledged.get());
        verifyNoInteractions(delivery);
        for (char value : material) assertEquals('\0', value);
    }

    @Test void missingDeliveryDependencyDoesNotConsumeIssuanceClaim() {
        when(deliveries.getIfAvailable()).thenReturn(null);
        assertThrows(EnterpriseException.class, () -> service().issue(work, lease));
        verify(keys, never()).claim(any(), any());
        verify(admin, never()).generateDiagnostic(any(), any());
    }

    @Test void cancellationBeforeClaimDoesNotGenerate() {
        when(snapshot.cancelRequested()).thenReturn(true);
        assertNull(service().issue(work, lease).claimedAt());
        verify(keys, never()).claim(any(), any());
        verify(admin, never()).generateDiagnostic(any(), any());
        verifyNoInteractions(delivery);
    }

    @Test void unavailableOriginalObservationClosesPublicationWithoutReplacingKey() {
        when(admin.observeDiagnostic(specification)).thenReturn(Optional.empty());
        assertNotNull(service().issue(work, lease).acknowledgement());
        service().issue(work, lease);
        verify(admin, times(1)).generateDiagnostic(eq(specification), any());
        verifyNoInteractions(delivery);
    }

    @Test void checkingPhaseCannotStartANewGeneration() {
        when(snapshot.phase()).thenReturn(AiContracts.Phase.CHECKING);
        assertThrows(EnterpriseException.class, () -> service().issue(work, lease));
        verify(keys, never()).claim(any(), any());
        verify(admin, never()).generateDiagnostic(any(), any());
    }

    private NativeModelCheckKeyIssuanceService service() {
        return new NativeModelCheckKeyIssuanceService(keys, admins, deliveries);
    }

    private static EnterpriseException unknown() {
        return new EnterpriseException("NATIVE_DIAGNOSTIC_TEST_UNKNOWN", 409, "unknown original result");
    }
}
