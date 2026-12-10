package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.EnterpriseActor;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.EnterpriseStore;
import org.dromara.web.enterprise.gateway.LiteLlmAdminAdapter;
import org.dromara.web.enterprise.gateway.NativeDiagnosticKeyContract;
import org.dromara.web.enterprise.gateway.NativeV1AdminAdapter;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.jdbc.core.JdbcTemplate;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class NativeModelCheckSpendLogReadServiceTest {
    private final String operationId = UUID.randomUUID().toString();
    private final String callId = UUID.randomUUID().toString();
    private final String sessionRef = UUID.randomUUID().toString();
    private final String deploymentId = UUID.randomUUID().toString();
    private final String fingerprint = "a".repeat(64);
    private final String channel = "c".repeat(64);
    private final NativeModelCheckFeeJournal.Source source = new NativeModelCheckFeeJournal.Source(operationId,
        UUID.randomUUID().toString(),"connection",UUID.randomUUID().toString(),1,callId,fingerprint,deploymentId,
        "e".repeat(64),"f".repeat(64),"{}",channel);
    private final EnterpriseActor actor = new EnterpriseActor(1, "admin", EnterpriseActor.ADMIN,
        EnterpriseActor.NORMAL, 1, EnterpriseActor.WEB);
    private final EnterpriseStore store = mock(EnterpriseStore.class);
    private final JdbcTemplate jdbc = mock(JdbcTemplate.class);
    private final EnterpriseSessions sessions = mock(EnterpriseSessions.class);
    private final NativeModelCheckReadService checks = mock(NativeModelCheckReadService.class);
    private final NativeModelCheckKeyJournal keys = mock(NativeModelCheckKeyJournal.class);
    private final NativeV1AdminAdapter admin = mock(NativeV1AdminAdapter.class);
    private final NativeModelCheckFeeJournal fees = mock(NativeModelCheckFeeJournal.class);
    @SuppressWarnings("unchecked")
    private final ObjectProvider<NativeV1AdminAdapter> provider = mock(ObjectProvider.class);
    private final NativeDiagnosticKeyContract.Specification specification = mock(NativeDiagnosticKeyContract.Specification.class);

    @Test void absentOriginalCallClaimNeverQueriesNativeSpend() {
        givenJournal();
        when(jdbc.queryForList(anyString(), eq(operationId), eq("connection"))).thenReturn(List.of());

        var error = assertThrows(EnterpriseException.class, () -> service().refresh(actor, operationId, "connection"));

        assertEquals("NATIVE_DIAGNOSTIC_SPEND_SOURCE_UNAVAILABLE", error.code());
        verifyNoInteractions(admin,fees);
    }

    @Test void matchingClaimReadsRawSpendAndKeepsCurrencyUnverified() {
        givenClaim();
        liveSession();
        Instant now = Instant.parse("2026-10-18T00:00:00Z");
        var log = new NativeV1AdminAdapter.SpendLog("native-request-1", callId, fingerprint,
            deploymentId, "dw-model-1-r1-p1", new BigDecimal("0.0123"), "UNVERIFIED", now,
            now.plusSeconds(1), "success", now.plusSeconds(2), null);
        when(admin.observeDiagnosticSpendByPolicyCallId(specification, fingerprint, deploymentId, callId))
            .thenReturn(Optional.of(log));

        var reading = service().refresh(actor, operationId, "connection");

        assertEquals("PRESENT", reading.state());
        assertEquals("native-request-1", reading.nativeRequestId());
        assertEquals("0.0123", reading.rawAmount());
        assertEquals("UNVERIFIED", reading.currencyEvidence());
        assertEquals("LITELLM_SPEND_LOGS_V2", reading.source());
        verify(checks, times(2)).read(actor, operationId);
        verify(sessions).requireAiOrigin(actor.userId(), actor.authVersion(), sessionRef);
        verify(fees).begin(operationId,"connection",channel);
        verify(fees).record(actor,sessionRef,source,reading);
        verify(jdbc, never()).update(anyString(), any(Object[].class));
    }

    @Test void missingAndFailedNativeReadsStayDistinct() {
        givenClaim();
        liveSession();
        when(admin.observeDiagnosticSpendByPolicyCallId(specification, fingerprint, deploymentId, callId))
            .thenReturn(Optional.empty());
        var missing=service().refresh(actor, operationId, "connection");
        assertEquals("MISSING",missing.state());verify(fees).record(actor,sessionRef,source,missing);

        when(admin.observeDiagnosticSpendByPolicyCallId(specification, fingerprint, deploymentId, callId))
            .thenThrow(new IllegalStateException("native unavailable"));
        var unknown=service().refresh(actor, operationId, "connection");
        assertEquals("UNKNOWN",unknown.state());verify(fees).record(actor,sessionRef,source,unknown);
        assertNull(unknown.rawAmount());assertNull(missing.rawAmount());
    }

    @Test void changedAdminCannotReceiveReadback() {
        givenClaim();
        when(sessions.aiOriginReference()).thenReturn(sessionRef);
        when(sessions.requireAiAdmin()).thenReturn(new EnterpriseActor(2, "other", EnterpriseActor.ADMIN,
            EnterpriseActor.NORMAL, 1, EnterpriseActor.WEB));
        when(admin.observeDiagnosticSpendByPolicyCallId(specification, fingerprint, deploymentId, callId))
            .thenReturn(Optional.empty());

        var error = assertThrows(EnterpriseException.class, () -> service().refresh(actor, operationId, "connection"));
        assertEquals("FORBIDDEN", error.code());
        verify(fees,never()).record(any(),any(),any(),any());
    }

    @Test void mismatchedNativeIdentityIsRejected() {
        givenClaim();
        liveSession();
        Instant now = Instant.parse("2026-10-18T00:00:00Z");
        when(admin.observeDiagnosticSpendByPolicyCallId(specification, fingerprint, deploymentId, callId))
            .thenReturn(Optional.of(new NativeV1AdminAdapter.SpendLog("native-request-1", callId,
                "b".repeat(64), deploymentId, "dw-model-1-r1-p1", BigDecimal.ONE, "UNVERIFIED",
                now, now, "success", now, null)));

        var error = assertThrows(EnterpriseException.class, () -> service().refresh(actor, operationId, "connection"));
        assertEquals("NATIVE_DIAGNOSTIC_SPEND_SOURCE_UNAVAILABLE", error.code());
        verify(fees).record(eq(actor),eq(sessionRef),eq(source),argThat(reading->
            "UNKNOWN".equals(reading.state()) && reading.rawAmount()==null && reading.nativeRequestId()==null));
    }

    @Test void failedRetentionDoesNotReturnAnUnretainedSuccessfulObservation() {
        givenClaim();liveSession();
        when(admin.observeDiagnosticSpendByPolicyCallId(specification,fingerprint,deploymentId,callId)).thenReturn(Optional.empty());
        doThrow(new EnterpriseException("NATIVE_DIAGNOSTIC_SPEND_SOURCE_UNAVAILABLE",409,"fixture report changed"))
            .when(fees).record(eq(actor),eq(sessionRef),eq(source),any());
        assertEquals("NATIVE_DIAGNOSTIC_SPEND_SOURCE_UNAVAILABLE",assertThrows(EnterpriseException.class,
            ()->service().refresh(actor,operationId,"connection")).code());
    }

    private NativeModelCheckSpendLogReadService service() {
        return new NativeModelCheckSpendLogReadService(store, sessions, checks, keys, provider,fees);
    }

    private void liveSession() {
        when(sessions.aiOriginReference()).thenReturn(sessionRef);
        when(sessions.requireAiAdmin()).thenReturn(actor);
        when(sessions.requireAiOrigin(actor.userId(), actor.authVersion(), sessionRef)).thenReturn(actor);
    }

    private void givenClaim() {
        givenJournal();
        when(jdbc.queryForList(anyString(), eq(operationId), eq("connection"))).thenReturn(List.of(Map.of(
            "ordinal", 1, "logical_request_id", callId, "authenticated_key_fingerprint", fingerprint)));
        when(provider.getIfAvailable()).thenReturn(admin);
        when(admin.channelDigest()).thenReturn(channel);
        when(fees.begin(operationId,"connection",channel)).thenReturn(source);
    }

    private void givenJournal() {
        when(store.jdbc()).thenReturn(jdbc);
        when(specification.protocol()).thenReturn(LiteLlmAdminAdapter.Protocol.RESPONSES);
        when(specification.maxCalls()).thenReturn(7);
        when(specification.route()).thenReturn("dw-model-1-r1-p1");
        var plan = mock(NativeModelCheckIntentRepository.Plan.class);
        when(plan.diagnosticKey()).thenReturn(specification);
        when(plan.deploymentId()).thenReturn(deploymentId);
        when(keys.get(operationId)).thenReturn(new NativeModelCheckKeyJournal.Journal(plan, Instant.now(),
            new NativeModelCheckKeyJournal.Acknowledgement(fingerprint, Instant.now(), Instant.now()), List.of()));
    }
}
