package org.dromara.web.enterprise.governance;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.integration.AiJson;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.dromara.web.enterprise.governance.GovernanceContracts.*;
import static org.dromara.web.enterprise.governance.GovernanceFixtures.*;

class GovernancePolicyCodecTest {
    private final AiJson json = new AiJson(JsonMapper.builder().build());
    private final GovernancePolicyCodec codec = new GovernancePolicyCodec(json);

    @Test void closedJsonRejectsUnknownFieldsDuplicatesCoercionAndTrailingInputs() {
        String valid = json.write(content()); assertTrue(codec.issues(json.read(valid, Content.class)).isEmpty());
        for (String invalid : List.of(valid.replace("\"schemaVersion\":1", "\"schemaVersion\":\"1\""),
            valid.replace("\"schemaVersion\":1", "\"schemaVersion\":1,\"schemaVersion\":1"), valid.replace("\"schemaVersion\":1", "\"schemaVersion\":1,\"qualified\":true"), valid + "{}"))
            assertThrows(EnterpriseException.class, () -> json.read(invalid, Content.class));
    }
    @Test void conflictsMergeWithoutReorderingAuthorityAndKeepAllReasons() {
        var base = content(); var rules = new ArrayList<>(base.rules());
        rules.add(new Rule("EXPORT-DENY", List.of("TOOL_PRE"), Map.of("workspaceRelation", "OUTSIDE"), "DENY", "出口拒绝", null));
        var policy = rules(base, rules, base.samples()); var actual = codec.evaluate(policy, facts("OUTSIDE"));
        assertEquals("DENY", actual.decision()); assertEquals(List.of("EXPORT-DENY", "OUTSIDE-DENY", "READ-ALLOW"), actual.matches().stream().map(Match::ruleId).toList());
        assertEquals(List.of("EXPORT-DENY", "OUTSIDE-DENY"), actual.reasons().stream().map(RuleReason::ruleId).toList());
        Collections.reverse(rules); assertEquals(actual, codec.evaluate(rules(base, rules, base.samples()), facts("OUTSIDE")));
    }
    @Test void confirmationTakesShortestTtlAndNeverOverridesDeny() {
        var base = content(); var rules = new ArrayList<>(base.rules());
        rules.add(new Rule("CONFIRM-A", List.of("TOOL_PRE"), Map.of(), "CONFIRM", "确认", new Confirmation("operation", 300)));
        rules.add(new Rule("CONFIRM-B", List.of("TOOL_PRE"), Map.of(), "CONFIRM", "再次核对", new Confirmation("operation", 15)));
        var policy = rules(base, rules, base.samples()); assertEquals(15, codec.evaluate(policy, facts("INSIDE")).confirmationTtlSeconds());
        assertEquals("DENY", codec.evaluate(policy, facts("OUTSIDE")).decision()); assertNull(codec.evaluate(policy, facts("OUTSIDE")).confirmationTtlSeconds());
    }
    @Test void minimumGuardsAndNoMatchFailClosed() {
        var base = content();
        for (var change : List.of(Map.of("classification", "SECRET"), Map.of("classification", "UNKNOWN", "destinationKind", "MODEL"), Map.of("artifactState", "REVOKED"), Map.of("artifactState", "UNKNOWN"))) {
            var facts = new HashMap<>(facts("INSIDE")); facts.putAll(change); assertEquals("DENY", codec.evaluate(base, facts).decision()); assertFalse(codec.evaluate(base, facts).faults().isEmpty());
        }
        var unknown = new HashMap<>(facts("INSIDE")); unknown.put("action", "NETWORK_POST"); assertEquals(List.of("INVALID_GOVERNANCE_FACTS"), codec.evaluate(base, unknown).faults());
        var unmatched = new HashMap<>(facts("INSIDE")); unmatched.put("stage", "MODEL_PRE"); unmatched.put("action", "MODEL_SEND"); assertEquals(List.of("NO_MATCHING_RULE"), codec.evaluate(base, unmatched).faults());
    }
    @Test void errorsIdentifyDuplicateRulesUnsupportedDecisionsAndConfirmationScope() {
        var base = content(); var rules = List.of(base.rules().getFirst(), base.rules().getFirst(),
            new Rule("UNSUPPORTED", List.of("TOOL_PRE"), Map.of(), "LOG_ONLY", "不可转换", null),
            new Rule("CONFIRM", List.of("TOOL_POST"), Map.of(), "CONFIRM", "当前操作", new Confirmation("task", 301)));
        var errors = codec.issues(rules(base, rules, base.samples()));
        for (String code : List.of("DUPLICATE_RULE_ID", "UNSUPPORTED_DECISION", "INVALID_CONFIRMATION_SCOPE", "INVALID_CONFIRMATION_TTL", "UNSUPPORTED_CONFIRMATION_STAGE", "MISSING_CONFIRM_SAMPLE")) assertTrue(errors.stream().anyMatch(issue -> issue.code().equals(code)), code);
        assertTrue(errors.stream().anyMatch(issue -> issue.code().equals("DUPLICATE_RULE_ID") && issue.ruleId().equals("READ-ALLOW")));
    }
    @Test void finiteLimitsRejectMissingFractionalHugeZeroAndInvalidRelationships() {
        var base = content();
        for (Limits limits : List.of(new Limits(null, 1L, 1L, 1L, 1L, 1L), new Limits(0L, 1L, 1L, 1L, 1L, 1L),
            new Limits(1L, 2L, 1L, 1L, 1L, 1L), new Limits(2L, 1L, 1L, 1L, 1L, 2L), new Limits(Long.MAX_VALUE, 1L, 1L, 1L, 1L, 1L))) {
            var policy = new Content(1, base.adapter(), base.combination(), limits, base.rules(), base.samples()); assertTrue(codec.issues(policy).stream().anyMatch(issue -> issue.code().equals("INVALID_EXECUTION_LIMITS")));
        }
        assertThrows(EnterpriseException.class, () -> json.read(json.write(base).replace("\"totalToolCalls\":10", "\"totalToolCalls\":1.5"), Content.class));
    }
    @Test void sampleMismatchAndOptionalNormalizationAreExplicit() {
        var base = content(); assertTrue(codec.samples(base).stream().allMatch(SampleResult::passed));
        var wrong = rules(base, base.rules(), List.of(new Sample("allow", facts("OUTSIDE"), "ALLOW", List.of("READ-ALLOW")), base.samples().getLast()));
        assertFalse(codec.samples(wrong).getFirst().passed());
        var document = codec.document(command(), command(), "1", base); assertFalse(((Map<?, ?>) ((List<?>) document.get("rules")).getFirst()).containsKey("confirmation"));
        assertEquals(codec.digest(document), codec.digest(new LinkedHashMap<>(document)));
    }
    @Test void nullElementsInvalidFactsAndStageCombinationsProduceSafeFieldErrors() {
        var base = content();
        var rule = new Rule("RULE", Arrays.asList("TOOL_PRE", null), Map.of("extra", "value"), "ALLOW", "允许", null);
        assertFalse(codec.issues(rules(base, Arrays.asList(rule, null), Arrays.asList(base.samples().getFirst(), null))).isEmpty());
        var bad = new Rule("RULE", List.of("MODEL_PRE"), Map.of("action", "FILE_READ"), "ALLOW", "允许", null);
        assertTrue(codec.issues(rules(base, List.of(bad), base.samples())).stream().anyMatch(issue -> issue.code().equals("INVALID_STAGE_ACTION")));
    }
    @Test void oversizedArraysProduceBoundedFieldErrorsAndCannotCompile() {
        var base = content();
        var oversized = rules(base, Collections.nCopies(10_000, null), Collections.nCopies(10_000, null));
        var issues = codec.issues(oversized);
        assertEquals(772, issues.size());
        assertFalse(issues.stream().anyMatch(issue -> issue.field().equals("rules.256") || issue.field().equals("samples.512")));
        assertThrows(EnterpriseException.class, () -> codec.document(command(), command(), "1", oversized));
    }
    @Test void nulAndUnpairedSurrogatesCannotReachStorageOrCrossLanguageDigests() {
        assertTrue(GovernancePolicyCodec.text("规则 😀", 240));
        assertTrue(GovernancePolicyCodec.storageJson(Map.of("reason", List.of("规则 😀"))));
        for (String unsafe : List.of("bad" + (char) 0, String.valueOf((char) 0xD800), String.valueOf((char) 0xDC00), "bad" + (char) 0xD800 + "x")) {
            assertFalse(GovernancePolicyCodec.text(unsafe, 240));
            assertFalse(GovernancePolicyCodec.storageJson(Map.of("reason", List.of(unsafe))));
            assertFalse(GovernancePolicyCodec.storageJson(Map.of(unsafe, "value")));
            var base = content(); var rule = new Rule("UNSAFE", List.of("TOOL_PRE"), Map.of(), "ALLOW", unsafe, null);
            assertTrue(codec.issues(rules(base, List.of(rule), base.samples())).stream().anyMatch(issue -> issue.field().equals("rules.0.reason")));
        }
    }
    @Test void qualificationSourcesCannotBeReplacedByInputOrMissingProviderSuccess() {
        var draft = new Draft(command(), "1", "策略", "", scope(), content(), null, "2026-01-01T00:00:00Z");
        var missing = new GovernancePublicationGate(List.of(), codec).check(draft); assertEquals(8, missing.blockedReasons().size());
        var sources = new ArrayList<>(sources(() -> "test-evidence-1", List::of)); assertTrue(new GovernancePublicationGate(sources, codec).check(draft).blockedReasons().isEmpty());
        sources.add(sources.getFirst()); assertTrue(new GovernancePublicationGate(sources, codec).check(draft).blockedReasons().contains("CLASSIFICATIONS_SOURCE_AMBIGUOUS"));
        var broken = new GovernancePublicationSource() { public Kind kind() { return Kind.CLASSIFICATIONS; } public Assessment assess(Draft ignored) { throw new IllegalStateException("raw-sensitive-error"); } };
        sources.removeFirst(); sources.removeLast(); sources.add(broken); var failure = new GovernancePublicationGate(sources, codec).check(draft);
        assertTrue(failure.blockedReasons().contains("CLASSIFICATIONS_SOURCE_UNAVAILABLE")); assertFalse(json.write(failure).contains("raw-sensitive-error"));
    }
}
