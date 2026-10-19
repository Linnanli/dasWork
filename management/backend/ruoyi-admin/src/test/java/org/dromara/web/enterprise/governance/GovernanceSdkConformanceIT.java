package org.dromara.web.enterprise.governance;

import org.dromara.web.enterprise.integration.AiJson;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.util.*;
import java.util.concurrent.TimeUnit;
import static org.junit.jupiter.api.Assertions.*;
import static org.dromara.web.enterprise.governance.GovernanceContracts.*;
import static org.dromara.web.enterprise.governance.GovernanceFixtures.*;

/** Runs the actual pinned SDK/Main adapter in Node, not generated expected decision fixtures. */
@Tag("integration")
class GovernanceSdkConformanceIT {
    @Test void serverAuthoringPredicatesDigestsSamplesAndMergesMatchActualSdkAdapter() throws Exception {
        var json = new AiJson(JsonMapper.builder().build()); var codec = new GovernancePolicyCodec(json);
        var documents = new ArrayList<Map<String, Object>>(); var expected = new ArrayList<Map<String, Object>>();
        var facts = new ArrayList<Map<String, String>>(); facts.add(facts("INSIDE")); facts.add(facts("OUTSIDE"));
        for (var change : List.of(Map.of("classification", "SECRET"), Map.of("classification", "UNKNOWN", "destinationKind", "MODEL"),
            Map.of("classification", "UNKNOWN"), Map.of("artifactState", "UNKNOWN"), Map.of("artifactState", "REVOKED"),
            Map.of("stage", "MODEL_PRE", "action", "MODEL_SEND"), Map.of("action", "UNSUPPORTED"))) {
            var value = new HashMap<>(facts("INSIDE")); value.putAll(change); facts.add(value);
        }
        for (String decision : List.of("ALLOW", "WARN", "CONFIRM", "DENY")) for (int order = 0; order < 3; order++) {
            var base = content(); var rules = new ArrayList<>(base.rules());
            rules.add(new Rule("MERGE-A", List.of("TOOL_PRE"), Map.of("workspaceRelation", "INSIDE"), decision, "\u00a0\uFEFF理由：\"引号\" / 🙂\n", "CONFIRM".equals(decision) ? new Confirmation("operation", 300) : null));
            rules.add(new Rule("MERGE-B", List.of("TOOL_PRE"), Map.of("workspaceRelation", "INSIDE"), decision, "同级理由", "CONFIRM".equals(decision) ? new Confirmation("operation", 15) : null));
            if (order == 1) Collections.reverse(rules); if (order == 2) Collections.rotate(rules, 1);
            var samples = new ArrayList<>(base.samples());
            if (Set.of("CONFIRM", "WARN").contains(decision)) {
                samples.add(new Sample("covered-" + decision, facts("INSIDE"), decision, List.of("READ-ALLOW", "MERGE-A", "MERGE-B")));
            }
            var content = rules(base, rules, samples); assertTrue(codec.issues(content).isEmpty());
            var document = codec.document("11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222", "9007199254740991", content);
            documents.add(Map.of("document", document, "facts", facts)); expected.add(Map.of("digest", codec.digest(document), "samples", codec.samples(content), "evaluations", facts.stream().map(fact -> codec.evaluate(content, fact)).toList()));
        }
        Process process = new ProcessBuilder(System.getProperty("governance.test.node", "node"), Path.of("../../testing/governance-sdk-conformance.mjs").toAbsolutePath().normalize().toString()).start();
        try {
            process.getOutputStream().write(json.write(documents).getBytes(StandardCharsets.UTF_8)); process.getOutputStream().close();
            var stdout = java.util.concurrent.CompletableFuture.supplyAsync(() -> bytes(process.getInputStream()));
            var stderr = java.util.concurrent.CompletableFuture.supplyAsync(() -> bytes(process.getErrorStream()));
            assertTrue(process.waitFor(30, TimeUnit.SECONDS), "SDK conformance process timed out");
            String output = stdout.get(5, TimeUnit.SECONDS); String errors = stderr.get(5, TimeUnit.SECONDS);
            assertEquals(0, process.exitValue(), errors); var actual = json.read(output, Map.class);
            assertEquals("5233029078c6d90ed2d9e4bc6875e87e504291dd", actual.get("sourceCommit"));
            // Decode both sides into the same JSON number/list representation before comparison.
            assertEquals(json.read(json.write(expected), List.class), actual.get("results"));
            assertEquals(12, documents.size()); assertEquals(108, documents.size() * facts.size());
        } finally {
            process.descendants().forEach(ProcessHandle::destroyForcibly); if (process.isAlive()) process.destroyForcibly(); process.waitFor(5, TimeUnit.SECONDS);
        }
    }
    private static String bytes(java.io.InputStream stream) { try { return new String(stream.readAllBytes(), StandardCharsets.UTF_8); } catch (java.io.IOException failure) { throw new java.io.UncheckedIOException(failure); } }
}
