package org.dromara.web.enterprise.governance;

import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.execution.ExecutionProof;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.*;
import static org.dromara.web.enterprise.governance.GovernanceLoadContracts.*;

/** Strict, purpose-separated cross-language metadata proof. All signed strings are bounded ASCII. */
@Component
@ConditionalOnProperty(name = "enterprise.enabled", havingValue = "true")
public class GovernanceLoadCodec {
    public static final String PROFILE = "GOVERNANCE_LOAD_FEEDBACK_V1";
    public static final String PATH = "/desktop/ai/governance/load-reports";
    private final AiJson json;
    private final GovernancePolicyCodec canonical;
    public GovernanceLoadCodec(AiJson json, GovernancePolicyCodec canonical) { this.json = json; this.canonical = canonical; }

    public Report read(String body) {
        if (body == null || body.getBytes(StandardCharsets.UTF_8).length > 262144) throw AiJson.invalid();
        var raw = object(json.read(body, Map.class), "schemaVersion", "executionInstanceId", "sequence", "status", "signature");
        var status = object(raw.get("status"), "state", "authority", "targets", "blockedReasons");
        if (status.get("authority") != null) object(status.get("authority"), "enterpriseId", "subjectId", "sessionRef", "authorizationVersion", "policyEpoch", "controlVersion", "organizationVersion", "expiresAt");
        if (!(status.get("targets") instanceof List<?> targets) || targets.size() > 512) throw AiJson.invalid();
        for (var value : targets) object(value, "state", "policyId", "revision", "digest", "reason");
        return validate(json.read(body, Report.class));
    }
    public Report validate(Report report) {
        if (report == null || !Integer.valueOf(1).equals(report.schemaVersion())) throw AiJson.invalid();
        uuid(report.executionInstanceId()); AiJson.version(report.sequence(), false);
        var status = report.status(); if (status == null || !Set.of("UNLOADED", "LOADING", "LOADED", "FAILED").contains(Objects.toString(status.state(), ""))
            || status.targets() == null || status.targets().size() > 512) throw AiJson.invalid();
        codes(status.blockedReasons()); String previous = "";
        for (var target : status.targets()) {
            if (target == null) throw AiJson.invalid(); uuid(target.policyId()); AiJson.version(target.revision(), false); hash(target.digest());
            if (target.policyId().compareTo(previous) <= 0 || !Set.of("UNLOADED", "LOADING", "LOADED", "FAILED").contains(Objects.toString(target.state(), ""))) throw AiJson.invalid();
            previous = target.policyId(); if (target.reason() != null) code(target.reason());
        }
        var authority = status.authority();
        if (authority != null) {
            uuid(authority.enterpriseId()); uuid(authority.sessionRef()); AiJson.version(authority.subjectId(), false); AiJson.version(authority.authorizationVersion(), false);
            AiJson.version(authority.policyEpoch(), false); AiJson.version(authority.controlVersion(), true); AiJson.version(authority.organizationVersion(), true); instant(authority.expiresAt());
        }
        if (!status.targets().isEmpty() && authority == null) throw AiJson.invalid();
        if (Set.of("UNLOADED", "LOADING").contains(status.state()) && (authority != null || !status.targets().isEmpty() || !status.blockedReasons().isEmpty())) throw AiJson.invalid();
        if ("LOADED".equals(status.state()) && (authority == null || status.targets().isEmpty() || !status.blockedReasons().isEmpty()
            || status.targets().stream().anyMatch(target -> !"LOADED".equals(target.state()) || target.reason() != null))) throw AiJson.invalid();
        if ("FAILED".equals(status.state()) && (status.blockedReasons().isEmpty() || status.targets().stream().anyMatch(target -> !"FAILED".equals(target.state()) || target.reason() == null))) throw AiJson.invalid();
        try {
            if (report.signature() == null || report.signature().length() != 88 || Base64.getDecoder().decode(report.signature()).length != 64
                || !Base64.getEncoder().encodeToString(Base64.getDecoder().decode(report.signature())).equals(report.signature())) throw AiJson.invalid();
        } catch (IllegalArgumentException ignored) { throw AiJson.invalid(); }
        return report;
    }
    public String hash(Report report) {
        var root = new LinkedHashMap<String, Object>(); root.put("schemaVersion", report.schemaVersion()); root.put("executionInstanceId", report.executionInstanceId()); root.put("sequence", report.sequence());
        var status = new LinkedHashMap<String, Object>(); status.put("state", report.status().state()); status.put("blockedReasons", report.status().blockedReasons());
        var authority = report.status().authority(); status.put("authority", authority == null ? null : json.map(authority));
        status.put("targets", report.status().targets().stream().map(target -> { var row = new LinkedHashMap<String, Object>(); row.put("state", target.state()); row.put("policyId", target.policyId()); row.put("revision", target.revision()); row.put("digest", target.digest()); row.put("reason", target.reason()); return row; }).toList());
        root.put("status", status); return canonical.digest(root);
    }
    public byte[] payload(Report report, EnterpriseSessions.DesktopOrigin owner, String fingerprint) {
        return String.join("\n", PROFILE, "POST", PATH, hash(report), owner.enterpriseId(), owner.reference(), Long.toString(owner.userId()),
            report.executionInstanceId(), fingerprint, report.sequence(), "").getBytes(StandardCharsets.US_ASCII);
    }
    public void verify(Report report, EnterpriseSessions.DesktopOrigin owner, String publicKey, String fingerprint) {
        var authority = report.status().authority();
        if (authority != null && (!authority.enterpriseId().equals(owner.enterpriseId()) || !authority.sessionRef().equals(owner.reference()) || !authority.subjectId().equals(Long.toString(owner.userId())))) throw AiJson.invalid();
        if (!ExecutionProof.fingerprint(publicKey).equals(fingerprint)) throw AiJson.invalid();
        ExecutionProof.verify(publicKey, payload(report, owner, fingerprint), report.signature());
    }
    static Instant instant(String value) {
        if (value == null || value.length() > 40 || !value.matches("[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\\.[0-9]{1,9})?(Z|[+-][0-9]{2}:[0-9]{2})")) throw AiJson.invalid();
        try { return Instant.parse(value); } catch (RuntimeException ignored) { throw AiJson.invalid(); }
    }
    private static void uuid(String value) { if (!AiJson.uuid(value).toString().equals(value)) throw AiJson.invalid(); }
    private static void hash(String value) { if (value == null || !value.matches("[a-f0-9]{64}")) throw AiJson.invalid(); }
    private static void code(String value) { if (value == null || !value.matches("[A-Z][A-Z0-9_]{0,95}")) throw AiJson.invalid(); }
    private static void codes(List<String> values) { if (values == null || values.size() > 128) throw AiJson.invalid(); String previous = ""; for (var value : values) { code(value); if (value.compareTo(previous) <= 0) throw AiJson.invalid(); previous = value; } }
    private static Map<?, ?> object(Object value, String... keys) { if (!(value instanceof Map<?, ?> map) || !map.keySet().equals(Set.of(keys))) throw AiJson.invalid(); return map; }
}
