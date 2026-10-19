package org.dromara.web.enterprise.governance;

import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.*;

import static org.dromara.web.enterprise.governance.GovernanceContracts.*;

/** Server authoring validation for the closed V1 language; Main independently evaluates the fixed AGT source. */
@Component
@ConditionalOnProperty(name = "enterprise.enabled", havingValue = "true")
public class GovernancePolicyCodec {
    public static final String ADAPTER = "AGT_FLAT_RULES_V1";
    public static final String COMBINATION = "DENY_CONFIRM_WARN_ALLOW_V1";
    public static final Set<String> DECISIONS = Set.of("DENY", "CONFIRM", "WARN", "ALLOW");
    public static final Map<String, Set<String>> STAGES = Map.of(
        "TASK_START", Set.of("TASK_ADMIT"), "INPUT_ASSEMBLY", Set.of("INPUT_BUILD", "ARTIFACT_LOAD"),
        "MODEL_PRE", Set.of("MODEL_SEND"), "MODEL_POST", Set.of("MODEL_RECEIVE"),
        "TOOL_PRE", Set.of("FILE_READ", "FILE_WRITE", "COMMAND_EXECUTE", "MCP_CALL", "PIPE_CALL"),
        "TOOL_POST", Set.of("FILE_READ", "FILE_WRITE", "COMMAND_EXECUTE", "MCP_CALL", "PIPE_CALL"),
        "FINAL_OUTPUT", Set.of("OUTPUT_DELIVER"), "CLOSE_INTERRUPT", Set.of("TASK_CLOSE"));
    public static final Set<String> ACTIONS = STAGES.values().stream().flatMap(Set::stream).collect(java.util.stream.Collectors.toUnmodifiableSet());
    private static final Map<String, Set<String>> FIELDS = Map.of(
        "action", ACTIONS, "workspaceRelation", Set.of("INSIDE", "OUTSIDE", "NONE"),
        "classification", Set.of("PUBLIC", "INTERNAL", "RESTRICTED", "UNKNOWN", "SECRET"),
        "destinationKind", Set.of("LOCAL", "MODEL", "TOOL", "USER"),
        "artifactState", Set.of("APPROVED", "REVOKED", "UNKNOWN", "NONE"));
    private static final Set<String> REFS = Set.of("resourceRef", "destinationRef");
    private static final long SAFE_INTEGER = 9_007_199_254_740_991L;
    private final AiJson json;

    public GovernancePolicyCodec(AiJson json) { this.json = json; }

    /** Returns safe field errors, never raw policy values or parser diagnostics. */
    public List<Issue> issues(Content content) {
        var errors = new ArrayList<Issue>();
        if (content == null) return List.of(new Issue("content", "INVALID_POLICY_FIELD", null));
        check(errors, Objects.equals(1, content.schemaVersion()), "schemaVersion", "INVALID_POLICY_FIELD", null);
        check(errors, ADAPTER.equals(content.adapter()), "adapter", "UNSUPPORTED_ADAPTER", null);
        check(errors, COMBINATION.equals(content.combination()), "combination", "UNSUPPORTED_COMBINATION", null);
        var limits = content.limits();
        if (limits == null) errors.add(new Issue("limits", "INVALID_EXECUTION_LIMITS", null));
        else {
            var values = Arrays.asList(limits.totalToolCalls(), limits.concurrentToolCalls(), limits.activeSeconds(),
                limits.consecutiveTechnicalFailures(), limits.cooldownSeconds(), limits.probeConcurrency());
            boolean positive = values.stream().allMatch(v -> v != null && v > 0 && v <= SAFE_INTEGER);
            check(errors, positive && limits.concurrentToolCalls() <= limits.totalToolCalls()
                && limits.probeConcurrency() <= limits.concurrentToolCalls(), "limits", "INVALID_EXECUTION_LIMITS", null);
        }
        if (content.rules() == null || content.rules().isEmpty() || content.rules().size() > 256)
            errors.add(new Issue("rules", "INVALID_POLICY_FIELD", null));
        if (content.samples() == null || content.samples().size() < 2 || content.samples().size() > 512)
            errors.add(new Issue("samples", "INVALID_POLICY_FIELD", null));
        var ids = new HashSet<String>(); var required = new HashSet<>(Set.of("ALLOW", "DENY"));
        if (content.rules() != null) for (int index = 0; index < Math.min(content.rules().size(), 256); index++) {
            var rule = content.rules().get(index); String field = "rules." + index;
            if (rule == null) { errors.add(new Issue(field, "INVALID_POLICY_FIELD", null)); continue; }
            String id = ruleId(rule.ruleId()) ? rule.ruleId() : null;
            check(errors, id != null, field + ".ruleId", "INVALID_POLICY_FIELD", null);
            check(errors, ids.add(rule.ruleId()), field + ".ruleId", "DUPLICATE_RULE_ID", id);
            boolean validStages = rule.stages() != null && !rule.stages().isEmpty() && rule.stages().size() <= 8
                && rule.stages().stream().allMatch(stage -> stage != null && STAGES.containsKey(stage));
            check(errors, validStages, field + ".stages", "INVALID_STAGE_ACTION", id);
            if (rule.stages() != null) check(errors, new HashSet<>(rule.stages()).size() == rule.stages().size(), field + ".stages", "DUPLICATE_STAGE", id);
            check(errors, validFacts(rule.when(), false), field + ".when", "INVALID_POLICY_FIELD", id);
            if (validStages && rule.when() != null && rule.when().get("action") != null)
                check(errors, rule.stages().stream().allMatch(stage -> STAGES.get(stage).contains(rule.when().get("action"))), field + ".when.action", "INVALID_STAGE_ACTION", id);
            check(errors, rule.decision() != null && DECISIONS.contains(rule.decision()), field + ".decision", "UNSUPPORTED_DECISION", id);
            if (rule.decision() != null) required.add(rule.decision());
            check(errors, text(rule.reason(), 240), field + ".reason", "INVALID_POLICY_FIELD", id);
            if ("CONFIRM".equals(rule.decision())) {
                var confirmation = rule.confirmation();
                check(errors, confirmation != null && "operation".equals(confirmation.scope()), field + ".confirmation.scope", "INVALID_CONFIRMATION_SCOPE", id);
                check(errors, confirmation != null && confirmation.ttlSeconds() != null && confirmation.ttlSeconds() > 0 && confirmation.ttlSeconds() <= 300,
                    field + ".confirmation.ttlSeconds", "INVALID_CONFIRMATION_TTL", id);
                check(errors, validStages && rule.stages().stream().allMatch("TOOL_PRE"::equals), field + ".stages", "UNSUPPORTED_CONFIRMATION_STAGE", id);
            } else check(errors, rule.confirmation() == null, field + ".confirmation", "UNEXPECTED_CONFIRMATION", id);
        }
        var sampleIds = new HashSet<String>(); var covered = new HashSet<String>();
        if (content.samples() != null) for (int index = 0; index < Math.min(content.samples().size(), 512); index++) {
            var sample = content.samples().get(index); String field = "samples." + index;
            if (sample == null) { errors.add(new Issue(field, "INVALID_POLICY_FIELD", null)); continue; }
            check(errors, reference(sample.sampleId()), field + ".sampleId", "INVALID_POLICY_FIELD", null);
            check(errors, sampleIds.add(sample.sampleId()), field + ".sampleId", "DUPLICATE_SAMPLE_ID", null);
            check(errors, validFacts(sample.facts(), true), field + ".facts", "INVALID_GOVERNANCE_FACTS", null);
            check(errors, sample.expectedDecision() != null && DECISIONS.contains(sample.expectedDecision()), field + ".expectedDecision", "UNSUPPORTED_DECISION", null);
            covered.add(sample.expectedDecision());
            var expected = sample.expectedRuleIds();
            check(errors, expected != null && expected.size() <= 256 && new HashSet<>(expected).size() == expected.size()
                && expected.stream().allMatch(v -> ruleId(v) && ids.contains(v)), field + ".expectedRuleIds", "INVALID_EXPECTED_RULE_IDS", null);
        }
        for (String decision : required.stream().sorted().toList()) if (DECISIONS.contains(decision) && !covered.contains(decision))
            errors.add(new Issue("samples", "MISSING_" + decision + "_SAMPLE", null));
        return List.copyOf(errors);
    }

    /** Compile only validated content, assigning immutable identity on the server. */
    public Map<String, Object> document(String enterpriseId, String policyId, String revision, Content content) {
        if (!issues(content).isEmpty()) throw AiJson.invalid();
        AiJson.uuid(enterpriseId); AiJson.uuid(policyId); AiJson.version(revision, false);
        var value = new TreeMap<String, Object>(json.map(content));
        value.put("enterpriseId", enterpriseId); value.put("policyId", policyId); value.put("revision", revision);
        var rules = new ArrayList<Map<String, Object>>();
        for (Rule rule : content.rules()) {
            var row = new TreeMap<String, Object>(json.map(rule));
            if (rule.confirmation() == null) row.remove("confirmation");
            row.put("reason", trim(rule.reason())); rules.add(row);
        }
        value.put("rules", rules); return Collections.unmodifiableMap(value);
    }

    /** Product sample evaluator, deliberately separate from SDK runtime and real execution qualification. */
    public List<SampleResult> samples(Content content) {
        if (!issues(content).isEmpty()) return List.of();
        return content.samples().stream().map(sample -> {
            Evaluation actual = evaluate(content, sample.facts());
            return new SampleResult(sample.sampleId(), actual.decision().equals(sample.expectedDecision())
                && actual.matches().stream().map(Match::ruleId).toList().equals(sample.expectedRuleIds().stream().sorted().toList()), actual);
        }).toList();
    }

    public Evaluation evaluate(Content content, Map<String, String> facts) {
        if (!validFacts(facts, true)) return deny("INVALID_GOVERNANCE_FACTS");
        if ("SECRET".equals(facts.get("classification"))) return deny("SECRET_CONTENT_FORBIDDEN");
        if ("UNKNOWN".equals(facts.get("classification")) && !"LOCAL".equals(facts.get("destinationKind"))) return deny("UNKNOWN_EGRESS_CLASSIFICATION");
        if (Set.of("REVOKED", "UNKNOWN").contains(facts.get("artifactState"))) return deny("ARTIFACT_NOT_ADMITTED");
        var matching = content.rules().stream().filter(rule -> rule.stages().contains(facts.get("stage"))
            && rule.when().entrySet().stream().allMatch(entry -> entry.getValue().equals(facts.get(entry.getKey()))))
            .sorted(Comparator.comparing(Rule::ruleId)).toList();
        if (matching.isEmpty()) return deny("NO_MATCHING_RULE");
        String decision = matching.stream().map(Rule::decision).max(Comparator.comparingInt(GovernancePolicyCodec::rank)).orElseThrow();
        var highest = matching.stream().filter(rule -> decision.equals(rule.decision())).toList();
        return new Evaluation(decision, matching.stream().map(rule -> new Match(rule.ruleId(), rule.decision(), trim(rule.reason()))).toList(),
            highest.stream().map(rule -> new RuleReason(rule.ruleId(), trim(rule.reason()))).toList(), List.of(),
            "CONFIRM".equals(decision) ? highest.stream().mapToInt(rule -> rule.confirmation().ttlSeconds()).min().orElseThrow() : null);
    }

    public String digest(Object value) {
        try { return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(canonical(value).getBytes(StandardCharsets.UTF_8))); }
        catch (NoSuchAlgorithmException impossible) { throw new IllegalStateException(impossible); }
    }
    private String canonical(Object value) {
        if (value instanceof Map<?, ?> map) return "{" + String.join(",", map.keySet().stream().map(Object::toString).sorted()
            .map(key -> json.write(key) + ":" + canonical(map.get(key))).toList()) + "}";
        if (value instanceof List<?> list) return "[" + String.join(",", list.stream().map(this::canonical).toList()) + "]";
        return json.write(value);
    }
    public static boolean reference(String value) { return value != null && value.matches("[A-Za-z0-9][A-Za-z0-9._:-]{0,127}"); }
    private static boolean ruleId(String value) { return value != null && value.matches("[A-Z][A-Z0-9_-]{0,63}"); }
    private static String trim(String value) { return value.replaceAll("^[\\p{Z}\\t\\n\\r\\x0B\\f\\uFEFF]+|[\\p{Z}\\t\\n\\r\\x0B\\f\\uFEFF]+$", ""); }
    public static boolean text(String value, int length) { return storageText(value) && !trim(value).isEmpty() && trim(value).length() <= length; }
    /** PostgreSQL JSONB and cross-language digests require Unicode scalar strings without NUL. */
    public static boolean storageText(String value) {
        if (value == null) return false;
        for (int index = 0; index < value.length(); index++) {
            char unit = value.charAt(index);
            if (unit == 0 || Character.isLowSurrogate(unit)) return false;
            if (Character.isHighSurrogate(unit) && (index + 1 == value.length() || !Character.isLowSurrogate(value.charAt(++index)))) return false;
        }
        return true;
    }
    public static boolean storageJson(Object value) {
        if (value instanceof String string) return storageText(string);
        if (value instanceof Map<?, ?> map) return map.entrySet().stream().allMatch(entry -> entry.getKey() instanceof String key && storageText(key) && storageJson(entry.getValue()));
        if (value instanceof List<?> list) return list.stream().allMatch(GovernancePolicyCodec::storageJson);
        return true;
    }
    private static boolean validFacts(Map<String, String> facts, boolean complete) {
        if (facts == null) return false;
        if (complete && (facts.size() != 8 || !facts.containsKey("stage"))) return false;
        for (var entry : facts.entrySet()) {
            String key = entry.getKey(), value = entry.getValue(); if (value == null) return false;
            if (FIELDS.containsKey(key)) { if (!FIELDS.get(key).contains(value)) return false; }
            else if (REFS.contains(key)) { if (!reference(value)) return false; }
            else if (complete && key.equals("stage")) { if (!STAGES.containsKey(value)) return false; }
            else return false;
        }
        return !complete || facts.keySet().containsAll(FIELDS.keySet()) && facts.keySet().containsAll(REFS)
            && STAGES.get(facts.get("stage")).contains(facts.get("action"));
    }
    private static int rank(String decision) { return switch (decision) { case "ALLOW" -> 0; case "WARN" -> 1; case "CONFIRM" -> 2; case "DENY" -> 3; default -> 4; }; }
    private static Evaluation deny(String code) { return new Evaluation("DENY", List.of(), List.of(), List.of(code), null); }
    private static void check(List<Issue> errors, boolean ok, String field, String code, String id) { if (!ok) errors.add(new Issue(field, code, id)); }
}
