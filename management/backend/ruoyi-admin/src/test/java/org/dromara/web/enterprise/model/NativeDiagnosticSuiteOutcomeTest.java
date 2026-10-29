package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.execution.ExecutionProof;
import org.dromara.web.enterprise.integration.AiJson;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;

import java.nio.charset.StandardCharsets;
import java.util.*;

import static org.junit.jupiter.api.Assertions.*;

class NativeDiagnosticSuiteOutcomeTest {
    private final AiJson json = new AiJson(JsonMapper.builder().build());
    private record Golden(NativeDiagnosticSuiteOutcome outcome, String payloadSha256) { }

    @Test void matchesTheSameIndependentCanonicalDigestAsMain() throws Exception {
        var source = json.read(java.nio.file.Files.readString(java.nio.file.Path.of("../../testing/fixtures/native-diagnostic-outcome-v1.json")), Golden.class);
        assertEquals(source.payloadSha256(), ExecutionProof.hash(source.outcome().payload()));
    }

    static NativeDiagnosticSuiteOutcome passed() {
        String time = "2026-10-21T14:00:00.000Z", toolTurn = uuid();
        String[] reasons = {"EXACT_RESPONSE_MATCH", "EXACT_RESPONSE_MATCH", "ACTUAL_TOOL_EXECUTED", "TOOL_RESULT_MATCH",
            "EXACT_RESPONSE_MATCH", "CONTEXT_MATCH", "STREAM_DELTAS_OBSERVED", "LOCAL_INPUT_REJECTED"};
        var cases = new ArrayList<NativeDiagnosticSuiteOutcome.CaseOutcome>();
        for (int index = 0; index < 8; index++) {
            boolean local = index == 7;
            cases.add(new NativeDiagnosticSuiteOutcome.CaseOutcome(NativeModelDiagnosticSuite.CASES.get(index).id(),
                "PASSED", local ? null : index == 2 || index == 3 ? toolTurn : uuid(), local ? null : uuid(),
                local ? null : uuid(), local ? null : uuid(), local ? null : "b".repeat(64), local ? null : 2,
                reasons[index], time, time));
        }
        return new NativeDiagnosticSuiteOutcome(1, NativeDiagnosticSuiteOutcome.PROFILE, uuid(), uuid(), uuid(), uuid(),
            "a".repeat(64), "main-client-appserver", "1", "PASSED", uuid(), true, time, time, null, cases);
    }

    @Test void canonicalProofBindsEveryOriginalIdentityAndExcludesRawBodyAndFees() {
        var value = passed(); value.validate();
        String text = new String(value.payload(), StandardCharsets.US_ASCII);
        assertTrue(text.startsWith(NativeDiagnosticSuiteOutcome.PROFILE + "\nPOST\n" + NativeDiagnosticSuiteOutcome.path(value.operationId()) + "\n"));
        assertTrue(text.endsWith("LOCAL_INPUT_REJECTED\n2026-10-21T14:00:00.000Z\n2026-10-21T14:00:00.000Z\n"));
        assertEquals(104, text.lines().count());
        assertFalse(text.contains("sk-")); assertFalse(text.contains("CNY"));
        var changed = json.map(value); changed.put("checkId", uuid());
        assertNotEquals(ExecutionProof.hash(value.payload()), ExecutionProof.hash(decode(changed).payload()));
        assertArrayEquals(value.payload(), decode(json.map(value)).payload());
    }

    @Test void rejectsReorderedDuplicateAndContradictoryResults() {
        var value = passed();
        for (String field : List.of("operationId", "executionInstanceId", "sessionRef")) {
            var source = json.map(value); source.put(field, "x\n" + uuid());
            assertThrows(EnterpriseException.class, () -> decode(source).validate());
        }
        var open = json.map(value); open.put("runtimeClosed", false);
        assertThrows(EnterpriseException.class, () -> decode(open).validate());
        var reversed = new ArrayList<>(value.cases()); Collections.swap(reversed, 0, 1);
        var source = json.map(value); source.put("cases", reversed);
        assertThrows(EnterpriseException.class, () -> decode(source).validate());
        for (var mutation : List.of(Map.entry("holdId", value.cases().getFirst().holdId()),
            Map.entry("nativeTurnId", value.cases().getFirst().nativeTurnId()), Map.entry("reason", "EXACT_RESPONSE_MATCH"))) {
            var cases = caseMaps(value); cases.get(6).put(mutation.getKey(), mutation.getValue());
            var input = json.map(value); input.put("cases", cases);
            assertThrows(EnterpriseException.class, () -> decode(input).validate());
        }
        var cases = caseMaps(value); cases.get(7).put("nativeTurnId", uuid());
        var input = json.map(value); input.put("cases", cases);
        assertThrows(EnterpriseException.class, () -> decode(input).validate());
    }

    @Test void unknownExtraFieldsAndNullCasesCannotEnterTheProof() {
        var source = json.map(passed()); source.put("productionQualified", true);
        assertThrows(EnterpriseException.class, () -> decode(source));
        source.remove("productionQualified"); source.put("cases", Arrays.asList(new Object[8]));
        assertThrows(EnterpriseException.class, () -> decode(source));
    }

    private NativeDiagnosticSuiteOutcome decode(Map<String,Object> source) {
        return json.read(json.write(source), NativeDiagnosticSuiteOutcome.class);
    }
    private List<Map<String,Object>> caseMaps(NativeDiagnosticSuiteOutcome value) {
        return new ArrayList<>(value.cases().stream().map(json::map).toList());
    }
    private static String uuid() { return UUID.randomUUID().toString(); }
}
