package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.EnterpriseActor;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseStore;
import org.dromara.web.enterprise.gateway.LiteLlmAdminAdapter;
import org.dromara.web.enterprise.gateway.NativeDiagnosticKeyContract;
import org.dromara.web.enterprise.gateway.NativeV1Contracts;
import org.dromara.web.enterprise.integration.AiContracts;
import org.dromara.web.enterprise.integration.AiOperationService;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import java.util.function.Supplier;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

class NativeModelCheckKeyDiagnosticTest {
    private final Instant now = Instant.parse("2026-10-22T08:00:00Z");
    private final String operation = UUID.randomUUID().toString(), check = UUID.randomUUID().toString();
    private final String fingerprint = "e".repeat(64);
    private final NativeDiagnosticKeyContract.Specification spec = new NativeDiagnosticKeyContract.Specification(
        check, "dw-model-100-r1-p2", LiteLlmAdminAdapter.Protocol.RESPONSES,
        new NativeV1Contracts.KeyBinding("dw-org", "dw-diagnostic-user", "dw-diagnostic-team",
            List.of("dw-root", "dw-parent", "dw-leaf"), 3, 4), "main-client-appserver", "1", 7,
        now.plusSeconds(120), new BigDecimal("0.05"));
    private final NativeModelCheckIntentRepository.Plan plan = new NativeModelCheckIntentRepository.Plan(
        operation, UUID.randomUUID().toString(), 1, 100, 1, 2, 3, UUID.randomUUID().toString(),
        "a".repeat(64), "b".repeat(64), spec, "c".repeat(64), "d".repeat(64), now);

    @Test void whitelistKeepsOriginalPathAndRoutesWithoutKeyMaterialOrExecutionAuthority() {
        var view = NativeModelCheckKeyDiagnostic.project(facts(), journal(List.of(present(fingerprint))));
        assertEquals(check, view.businessCredentialId());
        assertEquals(List.of("dw-root", "dw-parent", "dw-leaf"), view.issuedSubjects().ancestorTags());
        assertEquals("dw-diagnostic-user", view.issuedSubjects().userId());
        assertEquals("dw-model-100-r1-p2", view.issuedModel().route());
        assertEquals(List.of("/responses", "/v1/responses"), view.issuedModel().allowedEndpoints());
        assertEquals("MATCHED", view.nativeObservation().identityState());
        assertEquals(now.plusSeconds(100).toString(), view.nativeObservation().expiresAt());
        assertEquals("NOT_CHECKED", view.currentAuthorizationState());
        assertEquals("NOT_OBSERVED", view.currentSubjectsState());
        assertEquals("CURRENT", view.currentModelBinding().state());
        assertNull(view.businessRevokedAt());
        assertNull(view.nativeCreatedAt());
        String json = JsonMapper.builder().build().writeValueAsString(view);
        for (String forbidden : List.of(fingerprint, spec.alias(), "fingerprint", "token", "metadata", "apiKey", "deliveryId", "originCommandId"))
            assertFalse(json.contains(forbidden), forbidden);
    }

    @Test void unknownAndMissingLatestReadbacksDoNotCarryAnOlderExpiryOrClaimNonexecution() {
        for (String visibility : List.of("UNKNOWN", "MISSING")) {
            var last = new NativeModelCheckKeyJournal.Observation(visibility, null, null, null, now.plusSeconds(20));
            var view = NativeModelCheckKeyDiagnostic.project(facts(), journal(List.of(present(fingerprint), last)));
            assertEquals(visibility, view.nativeObservation().visibility());
            assertEquals(now.plusSeconds(20).toString(), view.nativeObservation().observedAt());
            assertNull(view.nativeObservation().expiresAt());
            assertNull(view.businessRevokedAt());
            assertEquals("NOT_VISIBLE", view.nativeObservation().identityState());
            if (visibility.equals("MISSING")) assertTrue(view.reasonCodes().contains("ABSENCE_IS_NOT_NONEXECUTION_PROOF"));
        }
    }

    @Test void conflictingKeyCannotSupplyExpiryAndAcknowledgementAloneDoesNotInventAnObservation() {
        var conflict = NativeModelCheckKeyDiagnostic.project(facts(), journal(List.of(present("f".repeat(64)))));
        assertEquals("CONFLICT", conflict.nativeObservation().identityState());
        assertNull(conflict.nativeObservation().expiresAt());
        var unobserved = NativeModelCheckKeyDiagnostic.project(facts(), journal(List.of()));
        assertEquals("UNOBSERVED", unobserved.nativeObservation().visibility());
        assertNull(unobserved.nativeObservation().observedAt());
        assertNull(unobserved.nativeObservation().expiresAt());
    }

    @Test void unacknowledgedOrUnclaimedIntentNeverPretendsToBeCreated() {
        var unack = new NativeModelCheckKeyJournal.Journal(plan, now, null, List.of(present(fingerprint)));
        var view = NativeModelCheckKeyDiagnostic.project(facts(), unack);
        assertEquals("UNCONFIRMED", view.nativeObservation().identityState());
        assertNull(view.nativeObservation().expiresAt());
        var intent = new NativeModelCheckKeyJournal.Journal(plan, null, null, List.of());
        var unclaimed = NativeModelCheckKeyDiagnostic.project(facts(), intent);
        assertNull(unclaimed.issuanceClaimedAt());
        assertNull(unclaimed.nativeCreatedAt());
        assertEquals(now.toString(), unclaimed.plannedAt());
    }

    @Test void differentOriginalIdentityIsRejected() {
        var wrongCheck = facts();
        when(wrongCheck.checkId()).thenReturn(UUID.randomUUID().toString());
        assertThrows(EnterpriseException.class, () -> NativeModelCheckKeyDiagnostic.project(wrongCheck, journal(List.of())));
        var otherPrice = facts();
        when(otherPrice.priceRevision()).thenReturn("3");
        assertThrows(EnterpriseException.class, () -> NativeModelCheckKeyDiagnostic.project(otherPrice, journal(List.of())));
    }

    @Test void serviceRejectsNonWebNonAdminAndStaleActorsBeforeReadingOriginalKey() {
        var store = mock(EnterpriseStore.class);
        when(store.tx(any())).thenAnswer(call -> ((Supplier<?>) call.getArgument(0)).get());
        var keys = mock(NativeModelCheckKeyJournal.class);
        var operations = mock(AiOperationService.class);
        var service = new NativeModelCheckReadService(store, operations, keys, mock(DesktopNativeDiagnosticResultService.class));
        for (var actor : List.of(
            new EnterpriseActor(1,"admin",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.DESKTOP),
            new EnterpriseActor(1,"department",EnterpriseActor.DEPARTMENT_ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.WEB),
            new EnterpriseActor(1,"employee",EnterpriseActor.EMPLOYEE,EnterpriseActor.NORMAL,1,EnterpriseActor.WEB),
            new EnterpriseActor(1,"reset",EnterpriseActor.ADMIN,EnterpriseActor.CHANGE_PASSWORD,1,EnterpriseActor.WEB)))
            assertThrows(EnterpriseException.class, () -> service.executionKey(actor, operation));
        var stale = new EnterpriseActor(1,"admin",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.WEB);
        doThrow(new EnterpriseException("FORBIDDEN",403,"stale fixture")).when(store).requireCurrentActor(stale);
        assertThrows(EnterpriseException.class, () -> service.executionKey(stale, operation));
        verifyNoInteractions(keys, operations);
    }

    private NativeModelCheckReadService.View facts() {
        var facts = mock(NativeModelCheckReadService.View.class);
        when(facts.operationId()).thenReturn(operation); when(facts.checkId()).thenReturn(check);
        when(facts.modelId()).thenReturn("100"); when(facts.modelRevision()).thenReturn("1"); when(facts.priceRevision()).thenReturn("2");
        when(facts.deploymentId()).thenReturn(plan.deploymentId());
        when(facts.state()).thenReturn(AiContracts.State.UNKNOWN); when(facts.phase()).thenReturn(AiContracts.Phase.CLEANUP);
        when(facts.keyCleanupState()).thenReturn("UNKNOWN"); when(facts.asOf()).thenReturn(now.plusSeconds(30).toString());
        when(facts.reportBinding()).thenReturn(new NativeModelCheckReadService.ReportBinding("CURRENT", null));
        return facts;
    }
    private NativeModelCheckKeyJournal.Journal journal(List<NativeModelCheckKeyJournal.Observation> observations) {
        return new NativeModelCheckKeyJournal.Journal(plan, now,
            new NativeModelCheckKeyJournal.Acknowledgement(fingerprint, now.plusSeconds(100), now), observations);
    }
    private NativeModelCheckKeyJournal.Observation present(String identity) {
        return new NativeModelCheckKeyJournal.Observation("PRESENT", identity, now.plusSeconds(100), BigDecimal.ZERO, now.plusSeconds(10));
    }
}
