package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.integration.AiJson;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/** Signed functional observations from the original Main; no spend or production qualification fields. */
public record NativeDiagnosticSuiteOutcome(Integer schemaVersion, String profile, String operationId,
    String checkId, String executionInstanceId, String sessionRef, String authenticatedKeyFingerprint,
    String suiteId, String suiteVersion, String state, String nativeThreadId, Boolean runtimeClosed,
    String startedAt, String completedAt, String failureStage, List<CaseOutcome> cases) {
    public static final String PROFILE = "NATIVE_DIAGNOSTIC_SUITE_OUTCOME_V1";
    private static final Set<String> TERMINAL = Set.of("PASSED", "FAILED", "CANCELLED", "EXPIRED", "UNKNOWN");
    private static final List<String> SUCCESS_REASONS = List.of("EXACT_RESPONSE_MATCH", "EXACT_RESPONSE_MATCH",
        "ACTUAL_TOOL_EXECUTED", "TOOL_RESULT_MATCH", "EXACT_RESPONSE_MATCH", "CONTEXT_MATCH",
        "STREAM_DELTAS_OBSERVED", "LOCAL_INPUT_REJECTED");

    public record CaseOutcome(String caseId, String state, String nativeTurnId, String holdId,
        String logicalRequestId, String confirmationId, String outputSha256, Integer textDeltaCount,
        String reason, String startedAt, String completedAt) { }

    public NativeDiagnosticSuiteOutcome {
        if (cases != null) {
            if (cases.stream().anyMatch(java.util.Objects::isNull)) throw AiJson.invalid();
            cases = List.copyOf(cases);
        }
    }

    /** Fixed field order and ASCII domains are shared with Main, including null markers and trailing newline. */
    public byte[] payload() {
        validate();
        var fields = new ArrayList<>(List.of(PROFILE, "POST", path(operationId), operationId, checkId,
            executionInstanceId, sessionRef, authenticatedKeyFingerprint, suiteId, suiteVersion, state,
            field(nativeThreadId), runtimeClosed.toString(), startedAt, completedAt, field(failureStage)));
        for (var item : cases) fields.addAll(List.of(item.caseId(), item.state(), field(item.nativeTurnId()),
            field(item.holdId()), field(item.logicalRequestId()), field(item.confirmationId()),
            field(item.outputSha256()), field(item.textDeltaCount()), item.reason(), field(item.startedAt()), item.completedAt()));
        fields.add("");
        return String.join("\n", fields).getBytes(StandardCharsets.US_ASCII);
    }

    /** Reject partial, reordered, contradictory and unbounded results before any signature or DB work. */
    public void validate() {
        if (!Integer.valueOf(1).equals(schemaVersion) || !PROFILE.equals(profile)
            || !NativeModelDiagnosticSuite.ID.equals(suiteId) || !NativeModelDiagnosticSuite.VERSION.equals(suiteVersion)
            || !TERMINAL.contains(state == null ? "" : state) || runtimeClosed == null
            || cases == null || cases.size() != NativeModelDiagnosticSuite.CASES.size()
            || failureStage != null && !Set.of("SETUP", "KEY_DELIVERY", "SUITE", "CLOSE").contains(failureStage)) throw AiJson.invalid();
        uuid(operationId); uuid(checkId); uuid(executionInstanceId); uuid(sessionRef);
        hash(authenticatedKeyFingerprint, false); nativeId(nativeThreadId, true);
        Instant start = time(startedAt), end = time(completedAt);
        if (end.isBefore(start)) throw AiJson.invalid();
        Set<String> holds = new HashSet<>(), requests = new HashSet<>(), confirmations = new HashSet<>();
        List<CaseOutcome> previous = new ArrayList<>();
        boolean stopped = false;
        for (int index = 0; index < cases.size(); index++) {
            CaseOutcome item = cases.get(index);
            if (!NativeModelDiagnosticSuite.CASES.get(index).id().equals(item.caseId()) || item.state() == null
                || !TERMINAL.contains(item.state()) && !"NOT_RUN".equals(item.state())) throw AiJson.invalid();
            if (stopped && !"NOT_RUN".equals(item.state())
                && !("tools_result".equals(item.caseId()) && !"NOT_RUN".equals(previous.getLast().state()))) throw AiJson.invalid();
            if (!"PASSED".equals(item.state())) stopped = true;
            nativeId(item.nativeTurnId(), true); nullableUuid(item.holdId()); nullableUuid(item.logicalRequestId());
            nullableUuid(item.confirmationId()); hash(item.outputSha256(), true);
            if (item.textDeltaCount() != null && (item.textDeltaCount() < 0 || item.textDeltaCount() > 1_000_000)
                || item.nativeTurnId() != null && nativeThreadId == null
                || item.holdId() == null && (item.logicalRequestId() != null || item.confirmationId() != null)
                || item.holdId() != null && (item.nativeTurnId() == null || item.logicalRequestId() == null)
                || item.startedAt() == null && !"NOT_RUN".equals(item.state())
                || item.startedAt() != null && "NOT_RUN".equals(item.state())) throw AiJson.invalid();
            Instant caseEnd = time(item.completedAt());
            if (caseEnd.isBefore(start) || caseEnd.isAfter(end)
                || item.startedAt() != null && (time(item.startedAt()).isBefore(start)
                    || time(item.startedAt()).isAfter(caseEnd))) throw AiJson.invalid();
            String expectedReason = switch (item.state()) {
                case "PASSED" -> SUCCESS_REASONS.get(index);
                case "EXPIRED" -> "EXPIRED";
                case "UNKNOWN" -> "ORIGINAL_OUTCOME_UNKNOWN";
                case "NOT_RUN" -> "PREVIOUS_CASE_NOT_PASSED";
                default -> null;
            };
            if (expectedReason != null && !expectedReason.equals(item.reason())
                || "FAILED".equals(item.state()) && !Set.of("RESPONSE_MISMATCH", "STREAM_DELTAS_MISSING", "NATIVE_FAILED").contains(item.reason() == null ? "" : item.reason())
                || "CANCELLED".equals(item.state()) && !Set.of("CANCELLED", "NATIVE_INTERRUPTED").contains(item.reason() == null ? "" : item.reason())) throw AiJson.invalid();
            boolean local = "input_limit".equals(item.caseId());
            if (local && (item.nativeTurnId() != null || item.holdId() != null || item.logicalRequestId() != null
                || item.confirmationId() != null || item.outputSha256() != null || item.textDeltaCount() != null)
                || "NOT_RUN".equals(item.state()) && (item.nativeTurnId() != null || item.holdId() != null
                    || item.outputSha256() != null || item.textDeltaCount() != null)
                || !local && "PASSED".equals(item.state()) && (item.nativeTurnId() == null
                    || item.holdId() == null || item.confirmationId() == null)
                || "PASSED".equals(item.state()) && "streaming".equals(item.caseId())
                    && (item.textDeltaCount() == null || item.textDeltaCount() == 0)) throw AiJson.invalid();
            if (item.holdId() != null && !holds.add(item.holdId())
                || item.logicalRequestId() != null && !requests.add(item.logicalRequestId())
                || item.confirmationId() != null && !confirmations.add(item.confirmationId())) throw AiJson.invalid();
            for (var other : previous) if (item.nativeTurnId() != null && item.nativeTurnId().equals(other.nativeTurnId())
                && !("tools_request".equals(other.caseId()) && "tools_result".equals(item.caseId()))) throw AiJson.invalid();
            previous.add(item);
        }
        if ("PASSED".equals(state) && (!runtimeClosed || failureStage != null || stopped)
            || !"PASSED".equals(state) && cases.stream().allMatch(item -> "PASSED".equals(item.state()))
                && !"CLOSE".equals(failureStage)) throw AiJson.invalid();
    }

    public static String path(String operationId) {
        uuid(operationId);
        return "/desktop/ai/native-diagnostic-results/" + operationId;
    }

    private static String field(Object value) { return value == null ? "-" : value.toString(); }
    private static void uuid(String value) {
        if (value == null || !AiJson.uuid(value).toString().equals(value)) throw AiJson.invalid();
    }
    private static void nullableUuid(String value) { if (value != null) uuid(value); }
    private static void hash(String value, boolean nullable) {
        if (value == null ? !nullable : !value.matches("[0-9a-f]{64}")) throw AiJson.invalid();
    }
    private static void nativeId(String value, boolean nullable) {
        if (value == null ? !nullable : !value.matches("[A-Za-z0-9._:-]{1,128}")) throw AiJson.invalid();
    }
    private static Instant time(String value) {
        try {
            if (value == null || !value.matches("[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\\.[0-9]{3}Z")) throw AiJson.invalid();
            return Instant.parse(value);
        } catch (RuntimeException invalid) { throw AiJson.invalid(); }
    }
}
