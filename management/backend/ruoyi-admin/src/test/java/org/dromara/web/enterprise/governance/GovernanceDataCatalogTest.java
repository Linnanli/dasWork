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
import static org.dromara.web.enterprise.governance.GovernanceDataCatalog.*;
import static org.dromara.web.enterprise.governance.GovernancePublicationSource.Kind.*;

/** Synthetic customer input bytes only; these tests do not qualify deployment mappings or runtime producers. */
class GovernanceDataCatalogTest {
    @TempDir Path temp;
    private final AiJson json = new AiJson(JsonMapper.builder().build());
    private static final String ENTERPRISE = "843ac3a5-d4ad-48e4-9f68-71c2457d7c99";
    private static final Instant NOW = Instant.parse("2026-10-17T00:00:00Z");
    private Document document() {
        return new Document(1, ENTERPRISE, "9007199254740993", "2026-10-16T00:00:00Z", "2026-10-18T00:00:00Z",
            List.of(new Category("workspace", "工作区")),
            List.of(new Resource("workspace.report", "报告", "workspace", "INTERNAL", "ACTIVE"),
                new Resource("workspace.secret", "凭据", "workspace", "SECRET", "ACTIVE"),
                new Resource("workspace.unknown", "未知", "workspace", "UNKNOWN", "ACTIVE"),
                new Resource("workspace.old", "撤回", "workspace", "INTERNAL", "REVOKED")),
            List.of(new Destination("local.workspace", "工作区", "LOCAL", List.of("FILE_READ"), "ACTIVE"),
                new Destination("model.public", "获准模型出口", "MODEL", List.of("MODEL_SEND"), "ACTIVE"),
                new Destination("model.old", "撤回模型出口", "MODEL", List.of("MODEL_SEND"), "REVOKED")));
    }
    private GovernanceDataCatalog load(Object input) throws Exception { return load(json.write(input)); }
    private GovernanceDataCatalog load(String text) throws Exception {
        Path file = temp.resolve(UUID.randomUUID() + ".json"); byte[] bytes = text.getBytes(StandardCharsets.UTF_8); Files.write(file, bytes);
        return GovernanceDataCatalog.load(file.toString(), digest(bytes), json);
    }
    private String digest(byte[] bytes) throws Exception { return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes)); }
    private Draft draft(Map<String, String> when, String decision) {
        var base = GovernanceFixtures.content();
        return new Draft(UUID.randomUUID().toString(), "1", "合成策略", "", GovernanceFixtures.scope(),
            GovernanceFixtures.rules(base, List.of(new Rule("RULE", List.of("TOOL_PRE"), when, decision, "检查", null)), base.samples()), null, NOW.toString());
    }
    private Set<String> reasons(GovernancePublicationSource.Kind kind, Map<String, String> when, String decision, View view) {
        return Set.copyOf(GovernanceDataCatalogService.assess(kind, draft(when, decision), view).blockedReasons());
    }
    private Map<String, String> selectors() { return Map.of("action", "FILE_READ", "resourceRef", "workspace.report", "classification", "INTERNAL", "destinationKind", "LOCAL", "destinationRef", "local.workspace"); }

    @Test void missingInputIsExplicitAndPartialConfigurationFailsWithoutLeakingValues() {
        assertEquals("NOT_CONFIGURED", GovernanceDataCatalog.load("", "", json).view(ENTERPRISE, NOW).state());
        for (var pair : List.of(List.of("/private/secret/customer.json", ""), List.of("", "a".repeat(64)), List.of("relative.json", "a".repeat(64)))) {
            var failure = assertThrows(IllegalStateException.class, () -> GovernanceDataCatalog.load(pair.getFirst(), pair.getLast(), json));
            assertEquals("D04 catalog configuration unavailable", failure.getMessage()); assertNull(failure.getCause());
        }
    }
    @Test void pinnedDigestExactBytesSymlinkSizeAndMalformedUtf8AreEnforced() throws Exception {
        Path file = temp.resolve("catalog.json"); byte[] bytes = json.write(document()).getBytes(StandardCharsets.UTF_8); Files.write(file, bytes);
        assertThrows(IllegalStateException.class, () -> GovernanceDataCatalog.load(file.toString(), "a".repeat(64), json));
        Path link = temp.resolve("link.json"); Files.createSymbolicLink(link, file);
        assertThrows(IllegalStateException.class, () -> GovernanceDataCatalog.load(link.toString(), digest(bytes), json));
        Files.write(file, new byte[] {(byte) 0xc3, (byte) 0x28});
        assertThrows(IllegalStateException.class, () -> GovernanceDataCatalog.load(file.toString(), digest(Files.readAllBytes(file)), json));
        Files.write(file, new byte[1_048_577]);
        assertThrows(IllegalStateException.class, () -> GovernanceDataCatalog.load(file.toString(), digest(Files.readAllBytes(file)), json));
    }
    @Test void strictJsonRejectsProofFlagsDuplicateFieldsCoercionAndTrailingValues() {
        String input = json.write(document());
        for (String bad : List.of(input.replace("\"schemaVersion\":1", "\"schemaVersion\":\"1\""), input.replace("\"schemaVersion\":1", "\"schemaVersion\":1,\"qualified\":true"),
            input.replace("\"schemaVersion\":1", "\"schemaVersion\":1,\"schemaVersion\":1"), input + "{}"))
            assertThrows(IllegalStateException.class, () -> load(bad));
    }
    @Test void invalidReferencesMappingsDuplicatesAndActionKindsCannotBeLoaded() {
        String input = json.write(document());
        for (String bad : List.of(input.replace("workspace.report", "*"), input.replace("workspace.secret", "workspace.report"),
            input.replace("\"sourceCategory\":\"workspace\",\"classification\"", "\"sourceCategory\":\"missing\",\"classification\""),
            input.replace("\"INTERNAL\"", "\"LOG_ONLY\""), input.replace("\"ACTIVE\"", "\"UNKNOWN\""), input.replace("\"kind\":\"MODEL\"", "\"kind\":\"TOOL\""),
            input.replace("2026-10-18T00:00:00Z", "2026-10-16T00:00:00Z"), input.replace("\"revision\":\"9007199254740993\"", "\"revision\":\"0\"")))
            assertThrows(IllegalStateException.class, () -> load(bad), bad);
    }
    @Test void expiryFutureAndOtherEnterpriseNeverDiscloseCatalogEntries() throws Exception {
        var catalog = load(document());
        assertEquals("AVAILABLE", catalog.view(ENTERPRISE, NOW).state());
        for (var view : List.of(catalog.view(UUID.randomUUID().toString(), NOW), catalog.view(ENTERPRISE, Instant.parse(document().validUntil())), catalog.view(ENTERPRISE, Instant.parse(document().issuedAt()).minusNanos(1)))) {
            assertNotEquals("AVAILABLE", view.state()); assertNull(view.revision()); assertNull(view.digest()); assertNull(view.validUntil());
            assertTrue(view.resources().isEmpty()); assertTrue(view.sourceCategories().isEmpty()); assertTrue(view.destinations().isEmpty()); assertEquals(1, view.blockedReasons().size());
        }
    }
    @Test void loadedSnapshotAndNestedCollectionsAreImmutableAndDoNotReReadUnderRootLock() throws Exception {
        var catalog = load(document()); var view = catalog.view(ENTERPRISE, NOW);
        for (Path file : Files.list(temp).toList()) Files.delete(file);
        assertEquals(view, catalog.view(ENTERPRISE, NOW));
        assertThrows(UnsupportedOperationException.class, () -> view.resources().clear());
        assertThrows(UnsupportedOperationException.class, () -> view.destinations().getFirst().actions().clear());
        assertEquals("9007199254740993", view.revision());
    }
    @Test void classificationRequiresExactMappingAndUnknownSecretOrRevokedCannotPermit() throws Exception {
        var view = load(document()).view(ENTERPRISE, NOW);
        assertTrue(reasons(CLASSIFICATIONS, selectors(), "ALLOW", view).isEmpty());
        assertEquals(Set.of("CLASSIFICATIONS_RESOURCE_SELECTOR_REQUIRED"), reasons(CLASSIFICATIONS, Map.of(), "ALLOW", view));
        assertTrue(reasons(CLASSIFICATIONS, Map.of(), "DENY", view).isEmpty());
        var when = new HashMap<>(selectors()); when.put("classification", "PUBLIC");
        assertTrue(reasons(CLASSIFICATIONS, when, "WARN", view).contains("CLASSIFICATIONS_MAPPING_MISMATCH"));
        when.remove("classification"); assertTrue(reasons(CLASSIFICATIONS, when, "CONFIRM", view).contains("CLASSIFICATIONS_SELECTOR_REQUIRED"));
        when.put("resourceRef", "absent"); assertTrue(reasons(CLASSIFICATIONS, when, "DENY", view).contains("CLASSIFICATIONS_RESOURCE_NOT_REGISTERED"));
        when.put("resourceRef", "workspace.old"); assertTrue(reasons(CLASSIFICATIONS, when, "DENY", view).contains("CLASSIFICATIONS_RESOURCE_REVOKED"));
        for (String value : List.of("SECRET", "UNKNOWN")) {
            when.put("resourceRef", "workspace." + value.toLowerCase(Locale.ROOT)); when.put("classification", value); when.put("destinationKind", "MODEL");
            assertTrue(reasons(CLASSIFICATIONS, when, "ALLOW", view).contains("CLASSIFICATIONS_NOT_ADMITTED"));
        }
        when.put("resourceRef", "workspace.unknown"); when.put("classification", "UNKNOWN"); when.put("destinationKind", "LOCAL");
        assertTrue(reasons(CLASSIFICATIONS, when, "ALLOW", view).isEmpty());
    }
    @Test void destinationRequiresRegisteredReferenceKindAndEveryPossibleAction() throws Exception {
        var view = load(document()).view(ENTERPRISE, NOW);
        assertTrue(reasons(DESTINATIONS, selectors(), "ALLOW", view).isEmpty());
        assertEquals(Set.of("DESTINATIONS_SELECTOR_REQUIRED"), reasons(DESTINATIONS, Map.of(), "ALLOW", view));
        var when = new HashMap<>(selectors()); when.put("destinationKind", "MODEL");
        assertTrue(reasons(DESTINATIONS, when, "WARN", view).contains("DESTINATIONS_KIND_MISMATCH"));
        when.remove("destinationKind"); assertTrue(reasons(DESTINATIONS, when, "CONFIRM", view).contains("DESTINATIONS_KIND_REQUIRED"));
        when.remove("action"); assertTrue(reasons(DESTINATIONS, when, "ALLOW", view).contains("DESTINATIONS_ACTION_NOT_REGISTERED"));
        when.put("destinationRef", "absent"); assertTrue(reasons(DESTINATIONS, when, "DENY", view).contains("DESTINATIONS_NOT_REGISTERED"));
        when.put("destinationRef", "model.old"); assertTrue(reasons(DESTINATIONS, when, "DENY", view).contains("DESTINATIONS_REVOKED"));
    }
    @Test void taskLifecycleWithoutDataSelectorsDoesNotAcquireAnArtificialResourceRequirement() throws Exception {
        var view = load(document()).view(ENTERPRISE, NOW); var base = GovernanceFixtures.content();
        var content = GovernanceFixtures.rules(base, List.of(new Rule("ADMIT", List.of("TASK_START"), Map.of(), "ALLOW", "任务准入", null)), base.samples());
        var draft = new Draft(UUID.randomUUID().toString(), "1", "任务", "", GovernanceFixtures.scope(), content, null, NOW.toString());
        assertTrue(GovernanceDataCatalogService.assess(CLASSIFICATIONS, draft, view).blockedReasons().isEmpty());
        assertTrue(GovernanceDataCatalogService.assess(DESTINATIONS, draft, view).blockedReasons().isEmpty());
    }
    @Test void actualCatalogSourcesStillCannotQualifyOtherSixFamiliesAndExpiryChangesFingerprint() throws Exception {
        var catalog = load(document()); var view = catalog.view(ENTERPRISE, NOW); var draft = draft(selectors(), "ALLOW");
        var codec = new GovernancePolicyCodec(json);
        var sources = List.of(CLASSIFICATIONS, DESTINATIONS).stream().<GovernancePublicationSource>map(kind -> new GovernancePublicationSource() {
            public Kind kind() { return kind; }
            public Assessment assess(Draft input) { return GovernanceDataCatalogService.assess(kind, input, view); }
        }).toList();
        var result = new GovernancePublicationGate(sources, codec).check(draft);
        assertEquals(6, result.blockedReasons().size()); assertNull(result.affectedClients());
        var expired = GovernanceDataCatalogService.assess(CLASSIFICATIONS, draft, catalog.view(ENTERPRISE, Instant.parse(document().validUntil())));
        assertEquals(List.of("CLASSIFICATIONS_CATALOG_EXPIRED"), expired.blockedReasons());
        assertNotEquals(expired.evidenceRevision(), sources.getFirst().assess(draft).evidenceRevision());
    }
}
