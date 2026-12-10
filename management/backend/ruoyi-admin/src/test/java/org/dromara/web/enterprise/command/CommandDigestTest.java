package org.dromara.web.enterprise.command;

import org.dromara.web.enterprise.EnterpriseException;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;

import java.nio.charset.StandardCharsets;
import java.util.*;

import static org.junit.jupiter.api.Assertions.*;

/** Golden vectors and historical verification, independent of any session/JWT key. */
@Tag("dev")
class CommandDigestTest {
    private static final String OLD = Base64.getEncoder().encodeToString("0123456789abcdef0123456789abcdef".getBytes(StandardCharsets.UTF_8));
    private static final String NEW = Base64.getEncoder().encodeToString("abcdef0123456789abcdef0123456789".getBytes(StandardCharsets.UTF_8));

    @Test
    void exactLegacyVectorPreservesNullUnicodeAndStepOrder() {
        var input = new LinkedHashMap<String, Object>();
        input.put("steps", List.of("b", "a")); input.put("nested", Map.of("z", 2, "a", 1));
        input.put("name", "中文\n\""); input.put("empty", null);
        var digest = ring("new", "old:" + OLD + ",new:" + NEW);
        assertEquals("{\"input\":{\"empty\":null,\"name\":\"中文\\n\\\"\",\"nested\":{\"a\":1,\"z\":2},\"steps\":[\"b\",\"a\"]},\"target\":\"PERSON:7\",\"type\":\"UPDATE_PERSON\"}",
            new String(digest.canonicalBytes("UPDATE_PERSON", "PERSON:7", input, CommandDigest.LEGACY), StandardCharsets.UTF_8));
        digest.verify("UPDATE_PERSON", "PERSON:7", input, new CommandDigest.Stamp(
            "5b865cce4423b0a650777f02f264e72c878ecdf9caba779c9294703f36fa348b", "old", CommandDigest.ALGORITHM, CommandDigest.LEGACY));
    }

    @Test
    void rotationVerifiesOriginalStampAndUsesNewKeyOnlyForNewWrites() {
        var old = ring("old", "old:" + OLD).create("WRITE", "x", Map.of("version", "1"));
        var rotated = ring("new", "old:" + OLD + ",new:" + NEW);
        rotated.verify("WRITE", "x", Map.of("version", "1"), old);
        assertEquals("new", rotated.create("WRITE", "x", Map.of("version", "1")).keyId());
        assertNotEquals(old.hash(), rotated.create("WRITE", "x", Map.of("version", "1")).hash());
        assertError("COMMAND_CONFLICT", 409, () -> rotated.verify("WRITE", "x", Map.of("version", "2"), old));
        assertError("COMMAND_CONFLICT", 409, () -> rotated.verify("WRITE", "y", Map.of("version", "1"), old));
        assertError("COMMAND_CONFLICT", 409, () -> rotated.verify("OTHER", "x", Map.of("version", "1"), old));
    }

    @Test
    void currentKeyAbsenceDoesNotBlockHistoricalVerification() {
        var stamp = ring("old", "old:" + OLD).create("WRITE", "x", Map.of());
        var reader = ring("", "old:" + OLD);
        reader.verify("WRITE", "x", Map.of(), stamp);
        assertError("COMMAND_VERIFICATION_UNAVAILABLE", 503, () -> reader.create("WRITE", "x", Map.of()));
        assertError("COMMAND_VERIFICATION_UNAVAILABLE", 503, () -> ring("new", "new:" + NEW).verify("WRITE", "x", Map.of(), stamp));
    }

    @Test
    void malformedConfigurationAndUnknownMetadataFailClosedWithoutLeakingValues() {
        for (String entry : List.of("old:bad!", "old:" + OLD + ",old:" + NEW, "old:YWJj", "oops")) {
            var failure = assertThrows(EnterpriseException.class, () -> ring("old", entry).create("WRITE", "x", Map.of()));
            assertEquals(503, failure.status()); assertFalse(failure.getMessage().contains(entry));
        }
        var digest = ring("old", "old:" + OLD);
        for (var stamp : List.of(new CommandDigest.Stamp("0".repeat(64), null, null, null),
            new CommandDigest.Stamp("0".repeat(64), "old", "OTHER", CommandDigest.CURRENT),
            new CommandDigest.Stamp("0".repeat(64), "old", CommandDigest.ALGORITHM, "UNKNOWN"),
            new CommandDigest.Stamp("bad", "old", CommandDigest.ALGORITHM, CommandDigest.CURRENT))) {
            assertError("COMMAND_VERIFICATION_UNAVAILABLE", 503, () -> digest.verify("WRITE", "x", Map.of(), stamp));
        }
    }

    @Test
    void declaredSetsNormalizeButLegacyAndOrderedInputsRemainOrdered() {
        var digest = ring("old", "old:" + OLD);
        var first = Map.<String, Object>of("allowModelIds", List.of("2", "1", "2"), "steps", List.of("b", "a"));
        var same = Map.<String, Object>of("steps", List.of("b", "a"), "allowModelIds", List.of("1", "2"));
        var stamp = digest.create("AI_DEFAULT_GRANT_SET", "grant", first);
        digest.verify("AI_DEFAULT_GRANT_SET", "grant", same, stamp);
        assertFalse(Arrays.equals(digest.canonicalBytes("AI_DEFAULT_GRANT_SET", "grant", first, CommandDigest.LEGACY),
            digest.canonicalBytes("AI_DEFAULT_GRANT_SET", "grant", same, CommandDigest.LEGACY)));
        assertError("COMMAND_CONFLICT", 409, () -> digest.verify("AI_DEFAULT_GRANT_SET", "grant",
            Map.of("allowModelIds", List.of("1", "2"), "steps", List.of("a", "b")), stamp));
        assertNotEquals(digest.create("W02", "x", first).hash(), digest.create("W02", "x", same).hash());
    }

    private static CommandDigest ring(String current, String entries) { return new CommandDigest(JsonMapper.builder().build(), current, entries); }
    private static void assertError(String code, int status, Runnable action) {
        var failure = assertThrows(EnterpriseException.class, action::run);
        assertEquals(code, failure.code()); assertEquals(status, failure.status());
    }
}
