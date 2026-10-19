package org.dromara.web.enterprise.governance;

import org.dromara.web.enterprise.integration.AiJson;
import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.*;

/** Server-owned D06 measured ranges; a configured range is not evidence of runtime enforcement. */
public final class GovernanceExecutionLimits {
    public record Range(Long min, Long max) { }
    public record Measurement(String evidenceRef, String evidenceSha256, String measuredAt,
                              String environmentRef, String workloadRef) { }
    public record Document(Integer schemaVersion, String enterpriseId, String revision, String issuedAt, String validUntil,
                           Measurement measurement, List<String> actions, Map<String, Range> ranges) { }
    public record View(String state, String revision, String digest, String validUntil, Measurement measurement,
                       List<String> actions, Map<String, Range> ranges, List<String> blockedReasons) { }
    public static final Set<String> FIELDS = Set.of("totalToolCalls", "concurrentToolCalls", "activeSeconds",
        "consecutiveTechnicalFailures", "cooldownSeconds", "probeConcurrency");
    private static final long SAFE_INTEGER = 9_007_199_254_740_991L;
    private static final int MAX_BYTES = 65_536;
    private static final int MAX_EVIDENCE_BYTES = 16_777_216;
    private final Document document;
    private final String digest;
    private GovernanceExecutionLimits(Document document, String digest) { this.document = document; this.digest = digest; }

    /** Both the range document and its original measurement bytes must be pinned before publication. */
    public static GovernanceExecutionLimits load(String file, String expectedDigest,
                                                  String evidenceFile, String evidenceDigest, AiJson json) {
        try {
            if (file.isEmpty() && expectedDigest.isEmpty() && evidenceFile.isEmpty() && evidenceDigest.isEmpty())
                return new GovernanceExecutionLimits(null, null);
            if (file.isBlank() || !sha256(expectedDigest) || evidenceFile.isBlank() || !sha256(evidenceDigest))
                throw new IllegalArgumentException();
            byte[] bytes = pinned(file, expectedDigest, MAX_BYTES);
            String content = StandardCharsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT)
                .onUnmappableCharacter(CodingErrorAction.REPORT).decode(ByteBuffer.wrap(bytes)).toString();
            Document document = validate(json.read(content, Document.class));
            if (!document.measurement().evidenceSha256().equals(evidenceDigest)) throw new IllegalArgumentException();
            pinned(evidenceFile, evidenceDigest, MAX_EVIDENCE_BYTES);
            return new GovernanceExecutionLimits(document, expectedDigest);
        } catch (Exception invalid) {
            throw new IllegalStateException("D06 execution limits configuration unavailable");
        }
    }

    private static byte[] pinned(String file, String expectedDigest, int maximum) throws Exception {
        Path path = Path.of(file);
        if (!path.isAbsolute() || !Files.isRegularFile(path, LinkOption.NOFOLLOW_LINKS)) throw new IllegalArgumentException();
        byte[] bytes;
        try (var channel = Files.newByteChannel(path, Set.of(StandardOpenOption.READ, LinkOption.NOFOLLOW_LINKS));
             var output = new ByteArrayOutputStream()) {
            var buffer = ByteBuffer.allocate(8192);
            while (channel.read(buffer) >= 0) {
                if (output.size() + buffer.position() > maximum) throw new IllegalArgumentException();
                output.write(buffer.array(), 0, buffer.position()); buffer.clear();
            }
            bytes = output.toByteArray();
        }
        if (bytes.length == 0 || !MessageDigest.isEqual(
            HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes)).getBytes(StandardCharsets.US_ASCII),
            expectedDigest.getBytes(StandardCharsets.US_ASCII))) throw new IllegalArgumentException();
        return bytes;
    }

    public View view(String enterpriseId, Instant now) {
        String state = document == null ? "NOT_CONFIGURED" : !document.enterpriseId().equals(enterpriseId) ? "ENTERPRISE_MISMATCH"
            : now.isBefore(Instant.parse(document.issuedAt())) ? "NOT_YET_VALID"
            : !now.isBefore(Instant.parse(document.validUntil())) ? "EXPIRED" : "AVAILABLE";
        if (!state.equals("AVAILABLE")) return new View(state, null, null, null, null, List.of(), Map.of(), List.of("D06_EXECUTION_LIMITS_" + state));
        return new View(state, document.revision(), digest, document.validUntil(), document.measurement(), document.actions(), document.ranges(), List.of());
    }

    private static Document validate(Document input) {
        if (!Objects.equals(1, input.schemaVersion())) throw AiJson.invalid();
        String enterprise = AiJson.uuid(input.enterpriseId()).toString(); AiJson.version(input.revision(), false);
        var issued = instant(input.issuedAt()); var until = instant(input.validUntil());
        if (!issued.isBefore(until)) throw AiJson.invalid();
        var measured = input.measurement();
        if (measured == null || !GovernancePolicyCodec.reference(measured.evidenceRef()) || !sha256(measured.evidenceSha256())
            || !GovernancePolicyCodec.reference(measured.environmentRef()) || !GovernancePolicyCodec.reference(measured.workloadRef())
            || instant(measured.measuredAt()).isAfter(issued)) throw AiJson.invalid();
        if (input.actions() == null || input.actions().isEmpty() || input.actions().size() > GovernancePolicyCodec.ACTIONS.size()
            || input.actions().stream().anyMatch(action -> action == null || !GovernancePolicyCodec.ACTIONS.contains(action))
            || new HashSet<>(input.actions()).size() != input.actions().size()) throw AiJson.invalid();
        var ranges = input.ranges();
        if (ranges == null || !ranges.keySet().equals(FIELDS)) throw AiJson.invalid();
        for (Range range : ranges.values()) if (range == null || range.min() == null || range.max() == null
            || range.min() < 1 || range.max() > SAFE_INTEGER || range.min() > range.max()) throw AiJson.invalid();
        if (Math.max(ranges.get("concurrentToolCalls").min(), ranges.get("probeConcurrency").min())
            > Math.min(ranges.get("concurrentToolCalls").max(), ranges.get("totalToolCalls").max())) throw AiJson.invalid();
        return new Document(1, enterprise, input.revision(), issued.toString(), until.toString(), measured,
            List.copyOf(input.actions()), Collections.unmodifiableMap(new TreeMap<>(ranges)));
    }
    private static Instant instant(String text) {
        var value = Instant.parse(text);
        if (!value.toString().equals(text)) throw AiJson.invalid();
        return value;
    }
    private static boolean sha256(String value) { return value != null && value.matches("[a-f0-9]{64}"); }
}
