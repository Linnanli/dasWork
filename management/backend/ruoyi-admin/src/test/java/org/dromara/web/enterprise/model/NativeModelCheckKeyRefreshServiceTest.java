package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.EnterpriseActor;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.gateway.NativeDiagnosticKeyContract;
import org.dromara.web.enterprise.gateway.NativeV1AdminAdapter;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;

import java.time.Instant;
import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class NativeModelCheckKeyRefreshServiceTest {
    private final String operationId = UUID.randomUUID().toString();
    private final String sessionRef = UUID.randomUUID().toString();
    private final EnterpriseActor actor = new EnterpriseActor(1, "admin", EnterpriseActor.ADMIN,
        EnterpriseActor.NORMAL, 1, EnterpriseActor.WEB);
    private final EnterpriseSessions sessions = mock(EnterpriseSessions.class);
    private final NativeModelCheckReadService checks = mock(NativeModelCheckReadService.class);
    private final NativeModelCheckKeyJournal keys = mock(NativeModelCheckKeyJournal.class);
    private final NativeV1AdminAdapter admin = mock(NativeV1AdminAdapter.class);
    @SuppressWarnings("unchecked")
    private final ObjectProvider<NativeV1AdminAdapter> provider = mock(ObjectProvider.class);

    @Test void missingClaimNeverReadsNativeKey() {
        var journal = journal(null);
        when(keys.get(operationId)).thenReturn(journal);
        when(provider.getIfAvailable()).thenReturn(admin);
        var error = assertThrows(EnterpriseException.class, () -> service().refresh(actor, operationId));
        assertEquals("NATIVE_DIAGNOSTIC_KEY_NOT_CLAIMED", error.code());
        verifyNoInteractions(admin);
        verify(keys, never()).observeAsAdmin(any(), any(), any(), any());
    }

    @Test void uncertainNativeReadAppendsUnknownOnlyAfterSameAdminReauthorization() {
        var journal = journal(Instant.now());
        when(keys.get(operationId)).thenReturn(journal);
        when(provider.getIfAvailable()).thenReturn(admin);
        liveSession();
        when(admin.observeDiagnostic(journal.original().diagnosticKey())).thenThrow(new IllegalStateException("native read lost"));

        service().refresh(actor, operationId);

        verify(keys).observeUnknownAsAdmin(actor, sessionRef, operationId);
        verify(keys, never()).observeAsAdmin(any(), any(), any(), any());
    }

    @Test void changedAdminCannotAppendAfterNativeRead() {
        var journal = journal(Instant.now());
        when(keys.get(operationId)).thenReturn(journal);
        when(provider.getIfAvailable()).thenReturn(admin);
        when(sessions.aiOriginReference()).thenReturn(sessionRef);
        when(sessions.requireAiAdmin()).thenReturn(new EnterpriseActor(2, "other", EnterpriseActor.ADMIN,
            EnterpriseActor.NORMAL, 1, EnterpriseActor.WEB));
        when(admin.observeDiagnostic(journal.original().diagnosticKey())).thenReturn(Optional.empty());

        var error = assertThrows(EnterpriseException.class, () -> service().refresh(actor, operationId));
        assertEquals("FORBIDDEN", error.code());
        verify(keys, never()).observeAsAdmin(any(), any(), any(), any());
        verify(keys, never()).observeUnknownAsAdmin(any(), any(), any());
    }

    @Test void missingNativeKeyRecordsMissingWithoutIssuingAReplacement() {
        var journal = journal(Instant.now());
        when(keys.get(operationId)).thenReturn(journal);
        when(provider.getIfAvailable()).thenReturn(admin);
        liveSession();
        when(admin.observeDiagnostic(journal.original().diagnosticKey())).thenReturn(Optional.empty());

        service().refresh(actor, operationId);

        verify(keys).observeAsAdmin(actor, sessionRef, operationId, Optional.empty());
        verify(admin, only()).observeDiagnostic(journal.original().diagnosticKey());
    }

    @Test void logoutDuringNativeReadPreventsObservationCommit() {
        var journal = journal(Instant.now());
        when(keys.get(operationId)).thenReturn(journal);
        when(provider.getIfAvailable()).thenReturn(admin);
        when(sessions.aiOriginReference()).thenReturn(sessionRef);
        when(sessions.requireAiAdmin()).thenReturn(actor);
        when(sessions.requireAiOrigin(actor.userId(), actor.authVersion(), sessionRef))
            .thenThrow(new EnterpriseException("UNAUTHORIZED", 401, "logged out"));
        when(admin.observeDiagnostic(journal.original().diagnosticKey())).thenReturn(Optional.empty());

        assertThrows(EnterpriseException.class, () -> service().refresh(actor, operationId));
        verify(keys, never()).observeAsAdmin(any(), any(), any(), any());
        verify(keys, never()).observeUnknownAsAdmin(any(), any(), any());
    }

    private void liveSession() {
        when(sessions.aiOriginReference()).thenReturn(sessionRef);
        when(sessions.requireAiAdmin()).thenReturn(actor);
        when(sessions.requireAiOrigin(actor.userId(), actor.authVersion(), sessionRef)).thenReturn(actor);
    }

    private NativeModelCheckKeyRefreshService service() {
        return new NativeModelCheckKeyRefreshService(sessions, checks, keys, provider);
    }

    private NativeModelCheckKeyJournal.Journal journal(Instant claimedAt) {
        var plan = mock(NativeModelCheckIntentRepository.Plan.class);
        var specification = mock(NativeDiagnosticKeyContract.Specification.class);
        when(plan.diagnosticKey()).thenReturn(specification);
        return new NativeModelCheckKeyJournal.Journal(plan, claimedAt, null, java.util.List.of());
    }
}
