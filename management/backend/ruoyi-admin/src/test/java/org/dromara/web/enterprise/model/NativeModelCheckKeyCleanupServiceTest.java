package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.EnterpriseActor;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.gateway.LiteLlmAdminAdapter;
import org.dromara.web.enterprise.gateway.NativeDiagnosticKeyContract;
import org.dromara.web.enterprise.gateway.NativeV1AdminAdapter;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class NativeModelCheckKeyCleanupServiceTest {
    private final String operationId = UUID.randomUUID().toString();
    private final String sessionRef = UUID.randomUUID().toString();
    private final EnterpriseActor actor = new EnterpriseActor(1, "admin", EnterpriseActor.ADMIN,
        EnterpriseActor.NORMAL, 1, EnterpriseActor.WEB);
    private final EnterpriseSessions sessions = mock(EnterpriseSessions.class);
    private final NativeModelCheckReadService checks = mock(NativeModelCheckReadService.class);
    private final NativeModelCheckKeyJournal keys = mock(NativeModelCheckKeyJournal.class);
    private final NativeModelCheckKeyCleanupJournal cleanup = mock(NativeModelCheckKeyCleanupJournal.class);
    private final NativeV1AdminAdapter admin = mock(NativeV1AdminAdapter.class);
    @SuppressWarnings("unchecked")
    private final ObjectProvider<NativeV1AdminAdapter> provider = mock(ObjectProvider.class);
    private final NativeDiagnosticKeyContract.Specification specification = mock(NativeDiagnosticKeyContract.Specification.class);
    private final String fingerprint = "a".repeat(64);

    @Test void differentFingerprintIsObservedButNeverDeleted() {
        prepare("b".repeat(64));
        service().cleanup(actor, operationId);
        verify(keys).observeAsAdmin(eq(actor), eq(sessionRef), eq(operationId), any());
        verifyNoInteractions(cleanup);
        verify(admin, never()).deleteDiagnostic(any(), any());
    }

    @Test void missingOriginalAcknowledgementCannotAuthorizeDeletion() {
        prepare(fingerprint);
        var plan = mock(NativeModelCheckIntentRepository.Plan.class);
        when(plan.diagnosticKey()).thenReturn(specification);
        when(keys.get(operationId)).thenReturn(
            new NativeModelCheckKeyJournal.Journal(plan, Instant.now(), null, List.of()));
        service().cleanup(actor, operationId);
        verifyNoInteractions(cleanup);
        verify(admin, never()).deleteDiagnostic(any(), any());
    }

    @Test void uncertainPreDeleteReadDoesNotConsumeDeleteClaim() {
        prepare(fingerprint);
        when(admin.observeDiagnostic(specification)).thenThrow(new IllegalStateException("native read lost"));
        service().cleanup(actor, operationId);
        verify(keys).observeUnknownAsAdmin(actor, sessionRef, operationId);
        verifyNoInteractions(cleanup);
        verify(admin, never()).deleteDiagnostic(any(), any());
    }

    @Test void anEarlierDeleteClaimAllowsReadbackOnly() {
        prepare(fingerprint);
        when(cleanup.claimedAt(operationId)).thenReturn(Instant.now());
        service().cleanup(actor, operationId);
        verify(cleanup, never()).claim(any(), any(), any(), any());
        verify(admin, never()).deleteDiagnostic(any(), any());
    }

    @Test void lostDeleteReplyCannotSendASecondDelete() {
        prepare(fingerprint);
        when(cleanup.claimedAt(operationId)).thenReturn(null, Instant.now());
        when(cleanup.claim(actor, sessionRef, operationId, fingerprint)).thenReturn(true);
        when(admin.deleteDiagnostic(specification, fingerprint)).thenThrow(new IllegalStateException("reply lost"));

        service().cleanup(actor, operationId);
        service().cleanup(actor, operationId);

        verify(cleanup, times(1)).claim(actor, sessionRef, operationId, fingerprint);
        verify(admin, times(1)).deleteDiagnostic(specification, fingerprint);
        verify(keys).observeUnknownAsAdmin(actor, sessionRef, operationId);
    }

    @Test void verifiedDeleteRecordsMissingWithoutCallingAgain() {
        prepare(fingerprint);
        when(cleanup.claim(actor, sessionRef, operationId, fingerprint)).thenReturn(true);
        when(admin.deleteDiagnostic(specification, fingerprint)).thenReturn(true);
        service().cleanup(actor, operationId);
        verify(keys).observeAsAdmin(actor, sessionRef, operationId, Optional.empty());
        verify(admin, times(1)).deleteDiagnostic(specification, fingerprint);
    }

    private NativeModelCheckKeyCleanupService service() {
        return new NativeModelCheckKeyCleanupService(sessions, checks, keys, cleanup, provider);
    }

    private void prepare(String observedFingerprint) {
        var plan = mock(NativeModelCheckIntentRepository.Plan.class);
        when(plan.diagnosticKey()).thenReturn(specification);
        when(keys.get(operationId)).thenReturn(new NativeModelCheckKeyJournal.Journal(plan, Instant.now(),
            new NativeModelCheckKeyJournal.Acknowledgement(fingerprint, Instant.now().plusSeconds(60), Instant.now()),
            List.of()));
        when(provider.getIfAvailable()).thenReturn(admin);
        when(sessions.aiOriginReference()).thenReturn(sessionRef);
        when(sessions.requireAiAdmin()).thenReturn(actor);
        when(sessions.requireAiOrigin(actor.userId(), actor.authVersion(), sessionRef)).thenReturn(actor);
        when(admin.observeDiagnostic(specification)).thenReturn(Optional.of(observation(observedFingerprint)));
    }

    private NativeV1AdminAdapter.DiagnosticKeyObservation observation(String observedFingerprint) {
        return new NativeV1AdminAdapter.DiagnosticKeyObservation(
            new LiteLlmAdminAdapter.NativeKey(observedFingerprint, "diagnostic", Instant.now().plusSeconds(60)),
            BigDecimal.ONE, BigDecimal.ZERO);
    }
}
