package org.dromara.web.enterprise.governance;

import org.dromara.web.enterprise.integration.AiJson;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import tools.jackson.databind.json.JsonMapper;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.dromara.web.enterprise.governance.GovernanceContracts.*;
import static org.dromara.web.enterprise.governance.GovernanceExecutionLimits.*;

/** Synthetic measurement references/ranges only; no production measurement or runtime enforcement claim. */
class GovernanceExecutionLimitsTest {
    @TempDir Path temp;
    private static final byte[] EVIDENCE = "fixture-measurement-evidence-v1\n".getBytes(StandardCharsets.UTF_8);
    private static final String EVIDENCE_SHA256 = "689738bb619f95240028c562df73879b4027d4ef263dacca48071d9534760c38";
    private final AiJson json = new AiJson(JsonMapper.builder().build());
    private static final String ENTERPRISE = "843ac3a5-d4ad-48e4-9f68-71c2457d7c99";
    private static final Instant NOW = Instant.parse("2026-10-17T00:00:00Z");
    private Document document() {
        var ranges = new TreeMap<String, Range>(); FIELDS.forEach(key -> ranges.put(key, new Range(1L, 1000L)));
        return new Document(1, ENTERPRISE, "9007199254740993", "2026-10-16T00:00:00Z", "2026-10-18T00:00:00Z",
            new Measurement("fixture-evidence", EVIDENCE_SHA256, "2026-10-15T00:00:00Z", "fixture-environment", "fixture-workload"), List.of("FILE_READ"), ranges);
    }
    private GovernanceExecutionLimits load(Object input) throws Exception { return load(json.write(input)); }
    private GovernanceExecutionLimits load(String text) throws Exception {
        Path file = temp.resolve(UUID.randomUUID() + ".json"); byte[] bytes = text.getBytes(StandardCharsets.UTF_8); Files.write(file, bytes);
        return GovernanceExecutionLimits.load(file.toString(), digest(bytes), evidenceFile(), EVIDENCE_SHA256, json);
    }
    private String evidenceFile() throws Exception {
        Path file = temp.resolve(UUID.randomUUID() + ".evidence"); Files.write(file, EVIDENCE); return file.toString();
    }
    private String digest(byte[] bytes) throws Exception { return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes)); }
    private Draft draft(Limits limits) {
        var base = GovernanceFixtures.content();
        return new Draft(UUID.randomUUID().toString(), "1", "合成限额", "", GovernanceFixtures.scope(),
            new Content(base.schemaVersion(), base.adapter(), base.combination(), limits, base.rules(), base.samples()), null, NOW.toString());
    }
    @Test void noDefaultsAndSuppliedConfigurationFailureDoesNotDisclosePathOrParserDetails() throws Exception {
        assertEquals("NOT_CONFIGURED", GovernanceExecutionLimits.load("", "", "", "", json).view(ENTERPRISE, NOW).state());
        String evidence = evidenceFile();
        for (var pair : List.of(List.of("/private/measurement.json", ""), List.of("", "a".repeat(64)), List.of("relative.json", "a".repeat(64)))) {
            var failure = assertThrows(IllegalStateException.class, () -> GovernanceExecutionLimits.load(pair.getFirst(), pair.getLast(), evidence, EVIDENCE_SHA256, json));
            assertEquals("D06 execution limits configuration unavailable", failure.getMessage()); assertNull(failure.getCause());
        }
        assertThrows(IllegalStateException.class, () -> GovernanceExecutionLimits.load("", "", evidence, EVIDENCE_SHA256, json));
    }
    @Test void exactBytePinSymlinkBoundAndStrictUtf8AreEnforced() throws Exception {
        Path file = temp.resolve("d06.json"); byte[] bytes = json.write(document()).getBytes(StandardCharsets.UTF_8); Files.write(file, bytes);
        String evidence = evidenceFile();
        assertThrows(IllegalStateException.class, () -> GovernanceExecutionLimits.load(file.toString(), "a".repeat(64), evidence, EVIDENCE_SHA256, json));
        Path link = temp.resolve("link.json"); Files.createSymbolicLink(link, file);
        assertThrows(IllegalStateException.class, () -> GovernanceExecutionLimits.load(link.toString(), digest(bytes), evidence, EVIDENCE_SHA256, json));
        Files.write(file, new byte[] {(byte) 0xc3, (byte) 0x28});
        assertThrows(IllegalStateException.class, () -> GovernanceExecutionLimits.load(file.toString(), digest(Files.readAllBytes(file)), evidence, EVIDENCE_SHA256, json));
        Files.write(file, new byte[65_537]);
        assertThrows(IllegalStateException.class, () -> GovernanceExecutionLimits.load(file.toString(), digest(Files.readAllBytes(file)), evidence, EVIDENCE_SHA256, json));
    }
    @Test void originalMeasurementBytesMustMatchBothPinsAndRejectLinksOrMissingInputs() throws Exception {
        Path file = temp.resolve("d06.json"); byte[] bytes = json.write(document()).getBytes(StandardCharsets.UTF_8); Files.write(file, bytes);
        String evidence = evidenceFile();
        assertThrows(IllegalStateException.class, () -> GovernanceExecutionLimits.load(file.toString(), digest(bytes), "", "", json));
        assertThrows(IllegalStateException.class, () -> GovernanceExecutionLimits.load(file.toString(), digest(bytes), evidence, "a".repeat(64), json));
        Path link = temp.resolve("evidence-link"); Files.createSymbolicLink(link, Path.of(evidence));
        assertThrows(IllegalStateException.class, () -> GovernanceExecutionLimits.load(file.toString(), digest(bytes), link.toString(), EVIDENCE_SHA256, json));
        Files.write(Path.of(evidence), "changed".getBytes(StandardCharsets.UTF_8));
        assertThrows(IllegalStateException.class, () -> GovernanceExecutionLimits.load(file.toString(), digest(bytes), evidence, EVIDENCE_SHA256, json));
        byte[] oversized = new byte[16_777_217]; Files.write(Path.of(evidence), oversized);
        String oversizedDigest = digest(oversized);
        var original = document();
        var large = new Document(original.schemaVersion(), original.enterpriseId(), original.revision(), original.issuedAt(), original.validUntil(),
            new Measurement(original.measurement().evidenceRef(), oversizedDigest, original.measurement().measuredAt(),
                original.measurement().environmentRef(), original.measurement().workloadRef()), original.actions(), original.ranges());
        byte[] largeDocument = json.write(large).getBytes(StandardCharsets.UTF_8); Files.write(file, largeDocument);
        assertThrows(IllegalStateException.class, () -> GovernanceExecutionLimits.load(file.toString(), digest(largeDocument), evidence, oversizedDigest, json));
    }
    @Test void strictJsonRejectsQualificationFlagsDuplicateFieldsCoercionAndTrailingValues() {
        String input = json.write(document());
        for (String bad : List.of(input.replace("\"schemaVersion\":1", "\"schemaVersion\":\"1\""), input.replace("\"schemaVersion\":1", "\"schemaVersion\":1,\"qualified\":true"),
            input.replace("\"schemaVersion\":1", "\"schemaVersion\":1,\"schemaVersion\":1"), input.replace("\"min\":1", "\"min\":1.5"),
            input.replace("\"min\":1", "\"min\":\"1\""), input + "{}")) assertThrows(IllegalStateException.class, () -> load(bad));
    }
    @Test void measuredEvidenceIdentityActionsTimesAndAllSixRangesAreRequired() {
        String input = json.write(document());
        for (String bad : List.of(input.replace("fixture-evidence", "*"), input.replace("fixture-workload", "/private/workload"),
            input.replace(EVIDENCE_SHA256, "unverified"), input.replace("2026-10-15T00:00:00Z", "2026-10-17T00:00:00Z"),
            input.replace("2026-10-18T00:00:00Z", "2026-10-16T00:00:00Z"), input.replace("FILE_READ", "UNKNOWN_ACTION"),
            input.replace("\"actions\":[\"FILE_READ\"]", "\"actions\":[\"FILE_READ\",\"FILE_READ\"]"),
            input.replace("\"activeSeconds\"", "\"notMeasured\""), input.replace("\"min\":1", "\"min\":0"),
            input.replace("\"min\":1", "\"min\":1001"), input.replace("\"max\":1000", "\"max\":9007199254740992"),
            input.replace("\"revision\":\"9007199254740993\"", "\"revision\":\"0\""))) assertThrows(IllegalStateException.class, () -> load(bad));
    }
    @Test void anImpossibleConcurrentTotalAndProbeRangeCannotBecomeAvailable() {
        var input = json.map(document()); var ranges = new TreeMap<>(document().ranges());
        ranges.put("totalToolCalls", new Range(1L, 2L)); ranges.put("concurrentToolCalls", new Range(3L, 5L)); input.put("ranges", ranges);
        assertThrows(IllegalStateException.class, () -> load(input));
        ranges.put("concurrentToolCalls", new Range(1L, 2L)); ranges.put("probeConcurrency", new Range(3L, 5L));
        assertThrows(IllegalStateException.class, () -> load(input));
    }
    @Test void expiryFutureAndOtherEnterpriseReturnNoMeasurementOrRanges() throws Exception {
        var limits = load(document()); var current = limits.view(ENTERPRISE, NOW);
        assertEquals("AVAILABLE", current.state()); assertEquals("9007199254740993", current.revision());
        for (var view : List.of(limits.view(UUID.randomUUID().toString(), NOW), limits.view(ENTERPRISE, Instant.parse(document().validUntil())),
            limits.view(ENTERPRISE, Instant.parse(document().issuedAt()).minusNanos(1)))) {
            assertNotEquals("AVAILABLE", view.state()); assertNull(view.revision()); assertNull(view.digest()); assertNull(view.validUntil());
            assertNull(view.measurement()); assertTrue(view.ranges().isEmpty()); assertTrue(view.actions().isEmpty()); assertEquals(1, view.blockedReasons().size());
        }
    }
    @Test void loadedSnapshotIsImmutableAndNeverReadsFilesInsideBusinessTransactions() throws Exception {
        var limits = load(document()); var view = limits.view(ENTERPRISE, NOW);
        try (var files = Files.list(temp)) { for (var file : files.toList()) Files.delete(file); }
        assertEquals(view, limits.view(ENTERPRISE, NOW));
        assertThrows(UnsupportedOperationException.class, () -> view.ranges().clear());
        assertThrows(UnsupportedOperationException.class, () -> view.actions().clear());
    }
    @Test void exactInclusiveMeasuredRangesAndEveryFieldAreEnforced() throws Exception {
        var view = load(document()).view(ENTERPRISE, NOW);
        assertTrue(GovernanceExecutionLimitsService.assess(draft(new Limits(1L, 1L, 1L, 1L, 1L, 1L)), view).blockedReasons().isEmpty());
        assertTrue(GovernanceExecutionLimitsService.assess(draft(new Limits(1000L, 1000L, 1000L, 1000L, 1000L, 1000L)), view).blockedReasons().isEmpty());
        var bad = GovernanceExecutionLimitsService.assess(draft(new Limits(1001L, 1001L, 1001L, 1001L, 1001L, 1001L)), view).blockedReasons();
        assertEquals(6, bad.size()); assertTrue(bad.stream().allMatch(code -> code.endsWith("_OUT_OF_RANGE")));
        assertTrue(GovernanceExecutionLimitsService.assess(draft(new Limits(2L, 3L, 1L, 1L, 1L, 4L)), view).blockedReasons().contains("EXECUTION_LIMITS_RELATION_INVALID"));
        assertTrue(GovernanceExecutionLimitsService.assess(draft(new Limits(null, 1L, 1L, 1L, 1L, 1L)), view).blockedReasons().contains("EXECUTION_LIMITS_TOTAL_TOOL_CALLS_OUT_OF_RANGE"));
    }
    @Test void unmeasuredActionsAndMissingPolicyAreNotQualified() throws Exception {
        var view = load(document()).view(ENTERPRISE, NOW); var original = draft(GovernanceFixtures.content().limits());
        var other = new Draft(original.policyId(), "1", original.name(), "", new Scope("ENTERPRISE", "1", List.of("FILE_READ", "FILE_WRITE")), original.content(), null, NOW.toString());
        assertEquals(List.of("EXECUTION_LIMITS_ACTION_NOT_MEASURED"), GovernanceExecutionLimitsService.assess(other, view).blockedReasons());
        assertEquals(List.of("EXECUTION_LIMITS_POLICY_INVALID"), GovernanceExecutionLimitsService.assess(null, view).blockedReasons());
    }
    @Test void measurementChangesAndExpiryChangeGateFingerprintButDoNotQualifyOtherSevenSources() throws Exception {
        var limits = load(document()); var draft = draft(GovernanceFixtures.content().limits()); var codec = new GovernancePolicyCodec(json);
        var active = GovernanceExecutionLimitsService.assess(draft, limits.view(ENTERPRISE, NOW));
        var changed = GovernanceExecutionLimitsService.assess(draft, load(json.write(document()).replace("fixture-workload", "changed-workload")).view(ENTERPRISE, NOW));
        var expired = GovernanceExecutionLimitsService.assess(draft, limits.view(ENTERPRISE, Instant.parse(document().validUntil())));
        assertNotEquals(active.evidenceRevision(), changed.evidenceRevision()); assertNotEquals(active.evidenceRevision(), expired.evidenceRevision());
        assertEquals(List.of("EXECUTION_LIMITS_EXPIRED"), expired.blockedReasons());
        var source = new GovernancePublicationSource() {
            public Kind kind() { return Kind.EXECUTION_LIMITS; }
            public Assessment assess(Draft input) { return active; }
        };
        var result = new GovernancePublicationGate(List.of(source), codec).check(draft);
        assertEquals(7, result.blockedReasons().size()); assertNull(result.affectedClients());
    }
}
