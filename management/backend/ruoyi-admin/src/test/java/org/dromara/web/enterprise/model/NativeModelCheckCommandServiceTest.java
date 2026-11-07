package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.EnterpriseActor;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.EnterpriseStore;
import org.dromara.web.enterprise.gateway.NativeDiagnosticKeyContract;
import org.dromara.web.enterprise.gateway.NativeDiagnosticSubjectResolver;
import org.dromara.web.enterprise.gateway.NativeV1Contracts;
import org.dromara.web.enterprise.integration.AiContracts;
import org.dromara.web.enterprise.integration.AiJson;
import org.dromara.web.enterprise.integration.AiOperationService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import tools.jackson.databind.json.JsonMapper;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.function.Supplier;
import static org.dromara.web.enterprise.gateway.NativeV1Contracts.*;
import static org.dromara.web.enterprise.model.NativeModelCatalogContracts.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class NativeModelCheckCommandServiceTest {
    private final EnterpriseActor actor = new EnterpriseActor(1, "admin", EnterpriseActor.ADMIN, EnterpriseActor.NORMAL, 1, EnterpriseActor.WEB);
    private final String origin = UUID.randomUUID().toString(), command = UUID.randomUUID().toString();
    private final EnterpriseStore store = mock(EnterpriseStore.class);
    private final EnterpriseSessions sessions = mock(EnterpriseSessions.class);
    private final AiJson json = new AiJson(JsonMapper.builder().build());
    private final NativeModelCatalogService catalog = mock(NativeModelCatalogService.class);
    private final NativeModelDiagnosticPreflightService preflight = mock(NativeModelDiagnosticPreflightService.class);
    private final NativeDiagnosticSubjectResolver subjects = mock(NativeDiagnosticSubjectResolver.class);
    private final NativeDiagnosticSubjectResolver.Resolution resolved = mock(NativeDiagnosticSubjectResolver.Resolution.class);
    private final AiOperationService operations = mock(AiOperationService.class);
    private final NativeModelCheckIntentRepository intents = mock(NativeModelCheckIntentRepository.class);
    private final NativeModelQualificationCostSource costs = mock(NativeModelQualificationCostSource.class);
    private final NativeModelQualificationConfigurationSource fleet = mock(NativeModelQualificationConfigurationSource.class);
    private final NativeModelCheckCommandService service = new NativeModelCheckCommandService(store, sessions, json,
        catalog, preflight, List.of(subjects), operations, intents,costs,fleet);

    @BeforeEach void setup() {
        when(store.preflightCommand(eq(actor), eq(command), eq("AI_NATIVE_MODEL_CHECK"), eq("100"), anyMap())).thenReturn(Optional.empty());
        when(store.command(eq(actor), eq(command), eq("AI_NATIVE_MODEL_CHECK"), eq("100"), anyMap(), any())).thenAnswer(
            call -> call.<Supplier<Map<String,Object>>>getArgument(5).get());
        when(preflight.inspectForCommand(actor, "100", "2")).thenReturn(inspection("READY", Instant.now(), List.of()));
        when(subjects.configured()).thenReturn(true);
        when(subjects.resolve()).thenReturn(resolved);
        when(resolved.sourceSha256()).thenReturn("c".repeat(64));
        when(resolved.budgetPathSha256()).thenReturn("d".repeat(64));
        when(resolved.maxCheckBudgetCny()).thenReturn(new BigDecimal("0.10"));
        when(resolved.binding()).thenReturn(new KeyBinding("dw-org", "dw-check-user", "dw-check-team", List.of("dw-root"), 2, 3));
        var price = mock(PriceView.class); var revision = mock(RevisionView.class);
        when(catalog.getPrice(actor, "100", "2")).thenReturn(price);
        when(catalog.getRevision(actor, "100", "1")).thenReturn(revision);
        when(price.modelRevision()).thenReturn("1"); when(price.effectiveCostDigest()).thenReturn("b".repeat(64));
        when(revision.configDigest()).thenReturn("a".repeat(64)); when(revision.providerId()).thenReturn("20");
        when(revision.providerConfigVersion()).thenReturn("4"); when(revision.credentialVersion()).thenReturn("5");
        when(operations.acceptNativeCheck(eq(actor), eq(origin), eq(command), eq("100"), any(), eq("诊断测试"), anyString()))
            .thenAnswer(call -> new AiContracts.Accepted(command, call.getArgument(6), AiContracts.Kind.MODEL_CHECK, "100",
                AiContracts.State.ACCEPTED, Instant.now().toString(), 2, AiContracts.TargetType.MODEL));
    }

    @Test void acceptedIntentUsesOnlyServerOwnedSuiteSubjectAndRoute() {
        var receipt = service.start(actor, origin, "100", request(Instant.now().plusSeconds(120), "0.08"));
        assertEquals(command, receipt.commandId());
        var key = ArgumentCaptor.forClass(NativeDiagnosticKeyContract.Specification.class);
        verify(intents).register(eq(actor), eq(receipt.operationId()), eq(100L), eq(1L), eq(2L), eq(7L), key.capture(), eq(resolved));
        assertEquals("dw-model-100-r1-p2", key.getValue().route());
        assertEquals(NativeModelDiagnosticSuite.ID, key.getValue().suiteId()); assertEquals(7, key.getValue().maxCalls());
        assertEquals(new BigDecimal("0.08"), key.getValue().maxBudget());
        assertEquals(resolved.binding(), key.getValue().diagnosticSubject());
        verify(subjects).requireCurrentSnapshot(resolved);
        verify(preflight).requireCurrentSourcesCommit(eq(actor), any());
        verify(costs).recordCommit(eq(receipt.operationId()),any());
        verify(fleet).recordCommit(eq(receipt.operationId()),any());
    }

    @Test void historicalReceiptIsReturnedEvenAfterDeadlineAndCandidateChanged() {
        var original = new AiContracts.Accepted(command, UUID.randomUUID().toString(), AiContracts.Kind.MODEL_CHECK,
            "100", AiContracts.State.ACCEPTED, Instant.now().minusSeconds(600).toString(), 2, AiContracts.TargetType.MODEL);
        when(store.preflightCommand(eq(actor), eq(command), eq("AI_NATIVE_MODEL_CHECK"), eq("100"), anyMap()))
            .thenReturn(Optional.of(json.map(original)));
        assertEquals(original, service.start(actor, origin, "100", request(Instant.now().minusSeconds(300), "0.08")));
        verifyNoInteractions(preflight, subjects, catalog, operations, intents,costs,fleet);
        verify(store, never()).command(any(), any(), any(), any(), any(), any());
    }

    @Test void blockedAndStalePreflightCannotAcceptOrGenerate() {
        when(preflight.inspectForCommand(actor, "100", "2")).thenReturn(inspection("BLOCKED", Instant.now(), List.of("NATIVE_CNY_SOURCE_UNVERIFIED")));
        assertCode("NATIVE_DIAGNOSTIC_PREFLIGHT_BLOCKED", () -> service.start(actor, origin, "100", request(Instant.now().plusSeconds(120), "0.08")));
        when(preflight.inspectForCommand(actor, "100", "2")).thenReturn(inspection("READY", Instant.now().minusSeconds(11), List.of()));
        assertCode("NATIVE_DIAGNOSTIC_SOURCE_UNAVAILABLE", () -> service.start(actor, origin, "100", request(Instant.now().plusSeconds(120), "0.08")));
        verifyNoInteractions(operations, intents);
        verify(store, never()).command(any(), any(), any(), any(), any(), any());
    }

    @Test void callerCannotExceedIndependentDiagnosticBudget() {
        assertCode("NATIVE_DIAGNOSTIC_SOURCE_UNAVAILABLE", () -> service.start(actor, origin, "100", request(Instant.now().plusSeconds(120), "0.11")));
        verifyNoInteractions(operations, intents);
    }

    @Test void mainReadinessChangedBeforeCommitCannotAcceptTheCheck() {
        doThrow(new EnterpriseException("NATIVE_DIAGNOSTIC_SUITE_UNAVAILABLE",409,"changed"))
            .when(preflight).requireCurrentSourcesCommit(eq(actor),any());
        assertCode("NATIVE_DIAGNOSTIC_SUITE_UNAVAILABLE",()->service.start(actor,origin,"100",request(Instant.now().plusSeconds(120),"0.08")));
        verifyNoInteractions(operations,intents);
    }

    @Test void cnyReviewMustCoverTheEntireOriginalDiagnosticDeadline() {
        var original=inspection("READY",Instant.now(),List.of());Instant expiry=Instant.now().plusSeconds(120);
        var source=new NativeCnyPriceSource.Source("f".repeat(64),0,UUID.randomUUID().toString(),"100","1","2",
            "a".repeat(64),"b".repeat(64),"c".repeat(64),expiry.minusSeconds(1));
        when(preflight.inspectForCommand(actor,"100","2")).thenReturn(new NativeModelDiagnosticPreflightService.Inspection(
            original.view(),null,null,null,source));
        assertCode("NATIVE_CNY_SOURCE_UNVERIFIED",()->service.start(actor,origin,"100",request(expiry,"0.08")));
        verifyNoInteractions(operations,intents);
        var covered=new NativeCnyPriceSource.Source(source.documentSha256(),0,source.enterpriseId(),"100","1","2",
            source.configDigest(),source.effectiveCostDigest(),source.pricingDigest(),expiry);
        when(preflight.inspectForCommand(actor,"100","2")).thenReturn(new NativeModelDiagnosticPreflightService.Inspection(
            original.view(),null,null,null,covered));
        assertNotNull(service.start(actor,origin,"100",request(expiry,"0.08")));
    }

    @Test void deadlineIsFiniteAndNotRenewedInsideTheCommand() {
        assertCode("NATIVE_DIAGNOSTIC_DEADLINE_INVALID", () -> service.start(actor, origin, "100", request(Instant.now().plusSeconds(301), "0.08")));
        assertCode("NATIVE_DIAGNOSTIC_DEADLINE_INVALID", () -> service.start(actor, origin, "100", request(Instant.now().plusSeconds(20), "0.08")));
        verifyNoInteractions(preflight, operations, intents);
    }

    @Test void changedSubjectOrCandidateRejectsBeforeOperationAcceptance() {
        when(resolved.sourceSha256()).thenReturn("e".repeat(64));
        assertCode("NATIVE_DIAGNOSTIC_SOURCE_UNAVAILABLE", () -> service.start(actor, origin, "100", request(Instant.now().plusSeconds(120), "0.08")));
        when(resolved.sourceSha256()).thenReturn("c".repeat(64));
        when(catalog.getRevision(actor, "100", "1").configDigest()).thenReturn("f".repeat(64));
        assertCode("NATIVE_DIAGNOSTIC_SOURCE_UNAVAILABLE", () -> service.start(actor, origin, "100", request(Instant.now().plusSeconds(120), "0.08")));
        verifyNoInteractions(operations, intents);
    }

    private NativeModelCheckCommandService.Request request(Instant expiry, String amount) {
        return new NativeModelCheckCommandService.Request(VERSION, ExecutionBackend.LITELLM_DB_API, command,
            "诊断测试", "7", "1", "2", expiry.toString(), amount);
    }
    private NativeModelDiagnosticPreflightService.Inspection inspection(String state, Instant checked, List<String> blockers) {
        return new NativeModelDiagnosticPreflightService.Inspection(new DiagnosticPreflight(VERSION, ExecutionBackend.LITELLM_DB_API, "100", "1", "2", "a".repeat(64),
            "b".repeat(64), checked.toString(), null, new DiagnosticSubjectProjection("CURRENT_SOURCE", "0.10",
            "c".repeat(64), "d".repeat(64)), state, blockers), null);
    }
    private static void assertCode(String code, Runnable action) { assertEquals(code, assertThrows(EnterpriseException.class, action::run).code()); }
}
