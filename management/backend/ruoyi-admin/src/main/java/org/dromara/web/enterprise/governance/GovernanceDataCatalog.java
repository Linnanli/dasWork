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

/** Frozen D04 deployment inputs. Registration is not runtime identity, current permission or entry coverage. */
public final class GovernanceDataCatalog {
    public record Category(String sourceCategory, String label) { }
    public record Resource(String resourceRef, String label, String sourceCategory, String classification, String state) { }
    public record Destination(String destinationRef, String label, String kind, List<String> actions, String state) { }
    public record Document(Integer schemaVersion, String enterpriseId, String revision, String issuedAt, String validUntil,
                           List<Category> sourceCategories, List<Resource> resources, List<Destination> destinations) { }
    public record View(String state, String revision, String digest, String validUntil, List<Category> sourceCategories,
                       List<Resource> resources, List<Destination> destinations, List<String> blockedReasons) { }
    private static final int MAX_BYTES = 1_048_576;
    private static final Set<String> CLASSIFICATIONS = Set.of("PUBLIC", "INTERNAL", "RESTRICTED", "UNKNOWN", "SECRET");
    private static final Set<String> KINDS = Set.of("LOCAL", "MODEL", "TOOL", "USER");
    private static final Set<String> STATES = Set.of("ACTIVE", "REVOKED");
    private final Document document;
    private final String digest;

    private GovernanceDataCatalog(Document document, String digest) { this.document = document; this.digest = digest; }

    /** Empty configuration is an explicit unavailable source; malformed supplied configuration fails startup. */
    public static GovernanceDataCatalog load(String file, String expectedDigest, AiJson json) {
        try {
            if (file.isEmpty() && expectedDigest.isEmpty()) return new GovernanceDataCatalog(null, null);
            if (file.isBlank() || !expectedDigest.matches("[a-f0-9]{64}")) throw new IllegalArgumentException();
            Path path = Path.of(file);
            if (!path.isAbsolute() || !Files.isRegularFile(path, LinkOption.NOFOLLOW_LINKS)) throw new IllegalArgumentException();
            byte[] bytes;
            try (var channel = Files.newByteChannel(path, Set.of(StandardOpenOption.READ, LinkOption.NOFOLLOW_LINKS));
                 var output = new ByteArrayOutputStream()) {
                var buffer = ByteBuffer.allocate(8192);
                while (channel.read(buffer) >= 0) {
                    if (output.size() + buffer.position() > MAX_BYTES) throw new IllegalArgumentException();
                    output.write(buffer.array(), 0, buffer.position()); buffer.clear();
                }
                bytes = output.toByteArray();
            }
            String actual = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
            if (!MessageDigest.isEqual(actual.getBytes(StandardCharsets.US_ASCII), expectedDigest.getBytes(StandardCharsets.US_ASCII))) throw new IllegalArgumentException();
            String content = StandardCharsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT)
                .onUnmappableCharacter(CodingErrorAction.REPORT).decode(ByteBuffer.wrap(bytes)).toString();
            return new GovernanceDataCatalog(validate(json.read(content, Document.class)), actual);
        } catch (Exception invalid) {
            // Do not expose paths, customer mappings, parser diagnostics or the submitted file bytes.
            throw new IllegalStateException("D04 catalog configuration unavailable");
        }
    }

    public View view(String enterpriseId, Instant now) {
        String state = document == null ? "NOT_CONFIGURED" : !document.enterpriseId().equals(enterpriseId) ? "ENTERPRISE_MISMATCH"
            : now.isBefore(Instant.parse(document.issuedAt())) ? "NOT_YET_VALID"
            : !now.isBefore(Instant.parse(document.validUntil())) ? "EXPIRED" : "AVAILABLE";
        if (!state.equals("AVAILABLE")) return new View(state, null, null, null, List.of(), List.of(), List.of(), List.of("D04_CATALOG_" + state));
        return new View(state, document.revision(), digest, document.validUntil(), document.sourceCategories(), document.resources(), document.destinations(), List.of());
    }

    private static Document validate(Document input) {
        if (!Objects.equals(1, input.schemaVersion())) throw AiJson.invalid();
        String enterprise = AiJson.uuid(input.enterpriseId()).toString(); AiJson.version(input.revision(), false);
        var issued = Instant.parse(input.issuedAt()); var until = Instant.parse(input.validUntil());
        if (!issued.isBefore(until) || !input.issuedAt().equals(issued.toString()) || !input.validUntil().equals(until.toString())) throw AiJson.invalid();
        if (input.sourceCategories() == null || input.sourceCategories().isEmpty() || input.sourceCategories().size() > 64
            || input.resources() == null || input.resources().isEmpty() || input.resources().size() > 4096
            || input.destinations() == null || input.destinations().isEmpty() || input.destinations().size() > 1024) throw AiJson.invalid();
        var categories = new HashSet<String>();
        for (var row : input.sourceCategories()) {
            if (row == null || !GovernancePolicyCodec.reference(row.sourceCategory()) || !label(row.label()) || !categories.add(row.sourceCategory())) throw AiJson.invalid();
        }
        var resources = new HashSet<String>();
        for (var row : input.resources()) {
            if (row == null || !GovernancePolicyCodec.reference(row.resourceRef()) || !label(row.label()) || !resources.add(row.resourceRef())
                || !categories.contains(row.sourceCategory()) || !member(CLASSIFICATIONS, row.classification()) || !member(STATES, row.state())) throw AiJson.invalid();
        }
        var destinations = new HashSet<String>(); var copied = new ArrayList<Destination>();
        for (var row : input.destinations()) {
            if (row == null || !GovernancePolicyCodec.reference(row.destinationRef()) || !label(row.label()) || !destinations.add(row.destinationRef())
                || !member(KINDS, row.kind()) || !member(STATES, row.state()) || row.actions() == null || row.actions().isEmpty() || row.actions().size() > 12
                || row.actions().stream().anyMatch(action -> !member(GovernancePolicyCodec.ACTIONS, action))
                || new HashSet<>(row.actions()).size() != row.actions().size()
                || row.actions().contains("MODEL_SEND") && !row.kind().equals("MODEL")) throw AiJson.invalid();
            copied.add(new Destination(row.destinationRef(), row.label(), row.kind(), List.copyOf(row.actions()), row.state()));
        }
        return new Document(1, enterprise, input.revision(), issued.toString(), until.toString(), List.copyOf(input.sourceCategories()), List.copyOf(input.resources()), List.copyOf(copied));
    }
    private static boolean member(Set<String> set, String value) { return value != null && set.contains(value); }
    private static boolean label(String value) { return GovernancePolicyCodec.text(value, 100) && value.codePoints().noneMatch(Character::isISOControl); }
}
