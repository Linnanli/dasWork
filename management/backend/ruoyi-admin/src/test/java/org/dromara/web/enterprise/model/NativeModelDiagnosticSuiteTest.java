package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseStore;
import org.dromara.web.enterprise.gateway.LiteLlmAdminAdapter;
import org.dromara.web.enterprise.gateway.NativeDiagnosticKeyContract;
import org.dromara.web.enterprise.gateway.NativeV1Contracts;
import org.junit.jupiter.api.Test;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class NativeModelDiagnosticSuiteTest {
    @Test void planPinsEveryRequiredCaseAndSevenIrreversibleSends() {
        assertEquals(List.of("connection", "chinese", "tools_request", "tools_result",
                "multi_turn_first", "multi_turn_second", "streaming", "input_limit"),
            NativeModelDiagnosticSuite.CASES.stream().map(NativeModelDiagnosticSuite.Case::id).toList());
        assertEquals(7, NativeModelDiagnosticSuite.maxCalls());
        assertEquals(0, NativeModelDiagnosticSuite.CASES.getLast().modelCallSlots());
        assertTrue(NativeModelDiagnosticSuite.isCallCase("chinese"));
        assertTrue(NativeModelDiagnosticSuite.isCallCase("multi_turn_second"));
        assertFalse(NativeModelDiagnosticSuite.isCallCase("input_limit"));
        assertFalse(NativeModelDiagnosticSuite.isCallCase("arbitrary"));
        assertFalse(NativeModelDiagnosticSuite.isCallCase(null));
        assertTrue(NativeModelDiagnosticSuite.CASES.subList(1, 8).stream()
            .allMatch(item -> item.surface() == NativeModelDiagnosticSuite.Surface.MAIN_CLIENT_APP_SERVER));
    }

    @Test void unknownOrUnderBoundedSuiteCannotEnterOriginalIntent() {
        assertTrue(NativeModelDiagnosticSuite.accepts(spec("main-client-appserver", "1", 7)));
        assertFalse(NativeModelDiagnosticSuite.accepts(spec("main-client-appserver", "2", 7)));
        assertFalse(NativeModelDiagnosticSuite.accepts(spec("server-only", "1", 7)));
        assertFalse(NativeModelDiagnosticSuite.accepts(spec("main-client-appserver", "1", 3)));
    }

    @Test void localRejectionAndUnknownCasesNeverEnterTheCallJournal() {
        var store = mock(EnterpriseStore.class);
        var journal = new NativeModelCheckCallJournal(store, request -> fail("no authority call expected"));
        for (String caseId : List.of("input_limit", "arbitrary")) {
            var request = new NativeModelCheckCallJournal.Request(UUID.randomUUID().toString(), caseId,
                UUID.randomUUID().toString(), "thread-1", "turn-1", "a".repeat(64), "b".repeat(64));
            assertThrows(EnterpriseException.class, () -> journal.recordConfirmedCall(request));
        }
        verifyNoInteractions(store);
    }

    private static NativeDiagnosticKeyContract.Specification spec(String suite, String version, int calls) {
        return new NativeDiagnosticKeyContract.Specification(UUID.randomUUID().toString(), "dw-model-1-r1-p1",
            LiteLlmAdminAdapter.Protocol.RESPONSES,
            new NativeV1Contracts.KeyBinding("organization", "user", "team", List.of("dw-root"), 1, 1),
            suite, version, calls, Instant.now().plusSeconds(120), new BigDecimal("1.00"));
    }
}
