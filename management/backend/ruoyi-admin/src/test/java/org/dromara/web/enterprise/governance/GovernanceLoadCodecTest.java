package org.dromara.web.enterprise.governance;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.integration.AiJson;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;

class GovernanceLoadCodecTest {
    private final AiJson json = new AiJson(JsonMapper.builder().build());
    private final GovernanceLoadCodec codec = new GovernanceLoadCodec(json, new GovernancePolicyCodec(json));
    private Map<String, Object> report() {
        var status = new LinkedHashMap<String, Object>(); status.put("state", "FAILED"); status.put("authority", null); status.put("targets", List.of()); status.put("blockedReasons", List.of("POLICY_LOAD_FAILED"));
        return new LinkedHashMap<>(Map.of("schemaVersion", 1, "executionInstanceId", "11111111-1111-4111-8111-111111111111", "sequence", "9223372036854775807", "status", status, "signature", Base64.getEncoder().encodeToString(new byte[64])));
    }
    @Test void closedMetadataRejectsMissingUnknownCoercedOverflowAndDuplicateFields() {
        assertEquals("9223372036854775807", codec.read(json.write(report())).sequence());
        for (String field : List.of("schemaVersion", "executionInstanceId", "sequence", "status", "signature")) { var body = report(); body.remove(field); assertThrows(EnterpriseException.class, () -> codec.read(json.write(body))); }
        for (var value : List.of("0", "01", "9223372036854775808", "1e3", "1\n")) { var body = report(); body.put("sequence", value); assertThrows(EnterpriseException.class, () -> codec.read(json.write(body))); }
        var numeric = report(); numeric.put("sequence", 1); assertThrows(EnterpriseException.class, () -> codec.read(json.write(numeric)));
        var injected = report(); injected.put("document", Map.of()); assertThrows(EnterpriseException.class, () -> codec.read(json.write(injected)));
        var missing = report(); ((Map<?, ?>) missing.get("status")).remove("authority"); assertThrows(EnterpriseException.class, () -> codec.read(json.write(missing)));
        assertThrows(EnterpriseException.class, () -> codec.read(json.write(report()).replace("\"sequence\":", "\"sequence\":\"1\",\"sequence\":")));
        assertThrows(EnterpriseException.class, () -> codec.read(json.write(report()) + "{}"));
    }
    @Test void emptyLoadedAndArbitraryReasonTextCannotBeTrusted() {
        var body = report(); var status = json.map(body.get("status")); status.put("state", "LOADED"); status.put("blockedReasons", List.of()); body.put("status", status);
        String emptyLoaded = json.write(body); assertThrows(EnterpriseException.class, () -> codec.read(emptyLoaded));
        for (var reasons : List.of(List.of("arbitrary private text"), List.of("Z", "A"), List.of("A", "A"))) {
            body = report(); status = json.map(body.get("status")); status.put("blockedReasons", reasons); body.put("status", status); String raw = json.write(body);
            assertThrows(EnterpriseException.class, () -> codec.read(raw));
        }
    }
}
