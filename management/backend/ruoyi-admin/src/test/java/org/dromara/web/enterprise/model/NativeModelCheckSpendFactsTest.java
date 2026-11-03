package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.EnterpriseActor;
import org.dromara.web.enterprise.EnterpriseStore;
import org.dromara.web.enterprise.gateway.LiteLlmAdminAdapter;
import org.dromara.web.enterprise.gateway.NativeDiagnosticKeyContract;
import org.dromara.web.enterprise.gateway.NativeV1Contracts;
import org.dromara.web.enterprise.integration.AiContracts;
import org.dromara.web.enterprise.integration.AiOperationService;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import java.util.function.Supplier;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class NativeModelCheckSpendFactsTest {
    @Test void latestUnknownReadbackDoesNotPresentAnOlderNativeSpendAsCurrent() {
        String operationId = UUID.randomUUID().toString();
        String checkId = UUID.randomUUID().toString();
        Instant observedAt = Instant.parse("2026-10-18T08:00:00Z");
        Instant expiresAt = observedAt.plusSeconds(120);
        var actor = new EnterpriseActor(1, "admin", EnterpriseActor.ADMIN,
            EnterpriseActor.NORMAL, 1, EnterpriseActor.WEB);
        var store = mock(EnterpriseStore.class);
        var jdbc = mock(JdbcTemplate.class);
        when(store.jdbc()).thenReturn(jdbc);
        when(store.tx(any())).thenAnswer(call -> ((Supplier<?>) call.getArgument(0)).get());
        when(jdbc.queryForList(contains("enterprise_ai_native_model_check_call_claim"), eq(operationId)))
            .thenReturn(List.of());
        when(jdbc.queryForObject(contains("qualification_binding"), eq(String.class), eq(operationId)))
            .thenReturn("CURRENT");
        var operations = mock(AiOperationService.class);
        when(operations.get(actor, operationId)).thenReturn(new AiContracts.OperationView(
            operationId, AiContracts.Kind.MODEL_CHECK, "100", "1", AiContracts.State.RUNNING,
            AiContracts.Phase.CHECKING, "1", null, null, null,
            AiContracts.CleanupState.NOT_REQUIRED, observedAt.toString(), 2, List.of(),
            NativeV1Contracts.ExecutionBackend.LITELLM_DB_API, UUID.randomUUID().toString(), AiContracts.TargetType.MODEL));
        var key = new NativeDiagnosticKeyContract.Specification(checkId, "dw-model-100-r1-p1",
            LiteLlmAdminAdapter.Protocol.RESPONSES,
            new NativeV1Contracts.KeyBinding("dw-org", "dw-diagnostic-user-test", "dw-diagnostic-team-test",
                List.of("dw-tag"), 1, 1), "main-client-appserver", "1", 7, expiresAt,
            new BigDecimal("1.00"));
        var plan = new NativeModelCheckIntentRepository.Plan(operationId, UUID.randomUUID().toString(),
            1, 100, 1, 1, 1, UUID.randomUUID().toString(), "a".repeat(64), "b".repeat(64),
            key, "c".repeat(64), "d".repeat(64), observedAt);
        var latest = new NativeModelCheckKeyJournal.Observation("PRESENT", "e".repeat(64),
            expiresAt, new BigDecimal("0.12"), observedAt);
        var unknown = new NativeModelCheckKeyJournal.Observation("UNKNOWN", null, null,
            null, observedAt.plusSeconds(10));
        var keys = mock(NativeModelCheckKeyJournal.class);
        var acknowledged = new NativeModelCheckKeyJournal.Acknowledgement("e".repeat(64), expiresAt, observedAt);
        when(keys.get(operationId)).thenReturn(
            new NativeModelCheckKeyJournal.Journal(plan, observedAt, acknowledged, List.of(latest)),
            new NativeModelCheckKeyJournal.Journal(plan, observedAt, acknowledged, List.of(latest, unknown)));
        var reads = new NativeModelCheckReadService(store, operations, keys, mock(DesktopNativeDiagnosticResultService.class));

        var present = reads.read(actor, operationId);
        assertEquals("PRESENT", present.keyVisibility());
        assertEquals("MATCHED", present.keyIdentityState());
        assertEquals("1.00", present.maxBudgetCny());
        assertNotNull(present.nativeSpendObservation());
        assertEquals("0.12", present.nativeSpendObservation().rawAmount());
        assertEquals("UNVERIFIED", present.nativeSpendObservation().currencyEvidence());
        assertEquals(observedAt.toString(), present.nativeSpendObservation().observedAt());
        assertEquals("LITELLM_KEY_LIST", present.nativeSpendObservation().source());

        var lost = reads.read(actor, operationId);
        assertEquals("UNKNOWN", lost.keyVisibility());
        assertEquals("NOT_VISIBLE", lost.keyIdentityState());
        assertNull(lost.nativeSpendObservation());
        assertEquals("1.00", lost.maxBudgetCny());
    }

    @Test void aSameAliasKeyWithAnotherFingerprintCannotSupplyOriginalSpend() {
        String operationId = UUID.randomUUID().toString();
        String checkId = UUID.randomUUID().toString();
        Instant now = Instant.parse("2026-10-18T08:00:00Z");
        var actor = new EnterpriseActor(1, "admin", EnterpriseActor.ADMIN,
            EnterpriseActor.NORMAL, 1, EnterpriseActor.WEB);
        var store = mock(EnterpriseStore.class);
        var jdbc = mock(JdbcTemplate.class);
        when(store.jdbc()).thenReturn(jdbc);
        when(store.tx(any())).thenAnswer(call -> ((Supplier<?>) call.getArgument(0)).get());
        when(jdbc.queryForList(contains("enterprise_ai_native_model_check_call_claim"), eq(operationId)))
            .thenReturn(List.of());
        when(jdbc.queryForObject(contains("qualification_binding"), eq(String.class), eq(operationId)))
            .thenReturn("CURRENT");
        var operations = mock(AiOperationService.class);
        when(operations.get(actor, operationId)).thenReturn(new AiContracts.OperationView(
            operationId, AiContracts.Kind.MODEL_CHECK, "100", "1", AiContracts.State.RUNNING,
            AiContracts.Phase.CHECKING, "1", null, null, null,
            AiContracts.CleanupState.NOT_REQUIRED, now.toString(), 2, List.of(),
            NativeV1Contracts.ExecutionBackend.LITELLM_DB_API, UUID.randomUUID().toString(), AiContracts.TargetType.MODEL));
        var spec = new NativeDiagnosticKeyContract.Specification(checkId, "dw-model-100-r1-p1",
            LiteLlmAdminAdapter.Protocol.RESPONSES,
            new NativeV1Contracts.KeyBinding("dw-org", "dw-diagnostic-user-test", "dw-diagnostic-team-test",
                List.of("dw-tag"), 1, 1), "main-client-appserver", "1", 7, now.plusSeconds(120),
            new BigDecimal("1.00"));
        var plan = new NativeModelCheckIntentRepository.Plan(operationId, UUID.randomUUID().toString(),
            1, 100, 1, 1, 1, UUID.randomUUID().toString(), "a".repeat(64), "b".repeat(64),
            spec, "c".repeat(64), "d".repeat(64), now);
        var conflicting = new NativeModelCheckKeyJournal.Observation("PRESENT", "f".repeat(64),
            now.plusSeconds(120), new BigDecimal("0.99"), now);
        var keys = mock(NativeModelCheckKeyJournal.class);
        when(keys.get(operationId)).thenReturn(new NativeModelCheckKeyJournal.Journal(plan, now,
            new NativeModelCheckKeyJournal.Acknowledgement("e".repeat(64), now.plusSeconds(120), now),
            List.of(conflicting)));

        var facts = new NativeModelCheckReadService(store, operations, keys, mock(DesktopNativeDiagnosticResultService.class)).read(actor, operationId);
        assertEquals("PRESENT", facts.keyVisibility());
        assertEquals("CONFLICT", facts.keyIdentityState());
        assertNull(facts.nativeSpendObservation());

        when(keys.get(operationId)).thenReturn(new NativeModelCheckKeyJournal.Journal(plan, now, null,
            List.of(conflicting)));
        var unconfirmed = new NativeModelCheckReadService(store, operations, keys, mock(DesktopNativeDiagnosticResultService.class)).read(actor, operationId);
        assertEquals("UNCONFIRMED", unconfirmed.keyIdentityState());
        assertNull(unconfirmed.nativeSpendObservation());
    }
}
