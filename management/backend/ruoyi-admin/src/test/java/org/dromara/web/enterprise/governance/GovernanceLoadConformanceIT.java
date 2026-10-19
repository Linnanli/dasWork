package org.dromara.web.enterprise.governance;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.integration.AiJson;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.TimeUnit;
import static org.junit.jupiter.api.Assertions.*;

/** Actual Main schema/hash/payload and Node signature are verified by actual Java protocol code. */
@Tag("integration")
class GovernanceLoadConformanceIT {
    @Test void allLoadStatesAndWideSequencesUseIdenticalCanonicalBytesAndPurposeSeparatedSignature() throws Exception {
        var json = new AiJson(JsonMapper.builder().build()); var codec = new GovernanceLoadCodec(json, new GovernancePolicyCodec(json));
        var owner = new EnterpriseSessions.DesktopOrigin("11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222", 7, 1, "NORMAL", Instant.now().plusSeconds(3600));
        for (var state : List.of("UNLOADED", "LOADING", "LOADED", "FAILED")) {
            var status = new LinkedHashMap<String, Object>(); status.put("state", state); status.put("authority", null); status.put("targets", List.of()); status.put("blockedReasons", state.equals("FAILED") ? List.of("A", "Z") : List.of());
            if (state.equals("LOADED")) {
                status.put("authority", Map.of("enterpriseId", owner.enterpriseId(), "sessionRef", owner.reference(), "subjectId", "7", "authorizationVersion", "1", "policyEpoch", "9223372036854775807", "controlVersion", "0", "organizationVersion", "9007199254740993", "expiresAt", "2026-10-17T12:30:15.123456Z"));
                var target = new LinkedHashMap<String, Object>(); target.put("state", "LOADED"); target.put("policyId", "44444444-4444-4444-8444-444444444444"); target.put("revision", "9007199254740993"); target.put("digest", "a".repeat(64)); target.put("reason", null); status.put("targets", List.of(target));
            }
            var report = Map.of("schemaVersion", 1, "executionInstanceId", "33333333-3333-4333-8333-333333333333", "sequence", "9223372036854775807", "status", status);
            var input = Map.of("mode", "sign", "report", report, "owner", Map.of("enterpriseId", owner.enterpriseId(), "sessionRef", owner.reference(), "subjectId", "7"));
            Process process = new ProcessBuilder(System.getProperty("governance.test.node", "node"), Path.of("../../testing/governance-load-main.mjs").toAbsolutePath().normalize().toString()).start();
            try {
                process.getOutputStream().write(json.write(input).getBytes(StandardCharsets.UTF_8)); process.getOutputStream().close();
                var output = java.util.concurrent.CompletableFuture.supplyAsync(() -> bytes(process.getInputStream())); var errors = java.util.concurrent.CompletableFuture.supplyAsync(() -> bytes(process.getErrorStream()));
                assertTrue(process.waitFor(30, TimeUnit.SECONDS)); assertEquals(0, process.exitValue(), errors.get(5, TimeUnit.SECONDS));
                var actual = json.read(output.get(5, TimeUnit.SECONDS), Map.class); var signed = codec.read(json.write(actual.get("report")));
                assertEquals(actual.get("hash"), codec.hash(signed)); assertEquals(actual.get("payload"), Base64.getEncoder().encodeToString(codec.payload(signed, owner, actual.get("fingerprint").toString())));
                codec.verify(signed, owner, actual.get("publicKey").toString(), actual.get("fingerprint").toString());
                var changed = new EnterpriseSessions.DesktopOrigin(UUID.randomUUID().toString(), owner.enterpriseId(), 7, 1, "NORMAL", owner.expiresAt());
                assertThrows(EnterpriseException.class, () -> codec.verify(signed, changed, actual.get("publicKey").toString(), actual.get("fingerprint").toString()));
            } finally { process.descendants().forEach(ProcessHandle::destroyForcibly); if (process.isAlive()) process.destroyForcibly(); process.waitFor(5, TimeUnit.SECONDS); }
        }
    }
    private static String bytes(java.io.InputStream stream) { try { return new String(stream.readAllBytes(), StandardCharsets.UTF_8); } catch (java.io.IOException failure) { throw new java.io.UncheckedIOException(failure); } }
}
