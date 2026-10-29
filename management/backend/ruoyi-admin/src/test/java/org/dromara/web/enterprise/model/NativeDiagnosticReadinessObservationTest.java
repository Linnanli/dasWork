package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.execution.ExecutionProof;
import org.dromara.web.enterprise.integration.AiJson;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;
import static org.junit.jupiter.api.Assertions.*;

class NativeDiagnosticReadinessObservationTest {
    @Test void canonicalPayloadMatchesTheMainWireVectorAndRejectsInvalidTimesAndIdentity() {
        var value=new NativeDiagnosticReadinessObservation(1,NativeDiagnosticReadinessObservation.PROFILE,
            "00000000-0000-4000-8000-000000000001","00000000-0000-4000-8000-000000000002",
            "00000000-0000-4000-8000-000000000003","00000000-0000-4000-8000-000000000004","1",
            "main-client-appserver","1","READY","2026-10-22T00:00:00.000Z","2026-10-22T00:01:00.000Z");
        assertEquals("b574a9bceff552ea2783b0fc888feaa01c5f94afdff5e1981f0d640a3508f331",ExecutionProof.hash(value.payload()));
        var json=new AiJson(JsonMapper.builder().build());
        for(var entry:java.util.List.of(java.util.Map.entry("observedAt","2026-13-22T00:00:00.000Z"),
            java.util.Map.entry("expiresAt","2026-10-22T00:01:00Z"),java.util.Map.entry("sequence","10000000000000000"),
            java.util.Map.entry("state","QUALIFIED"),java.util.Map.entry("suiteVersion","2"))) {
            var changed=json.map(value);changed.put(entry.getKey(),entry.getValue());
            assertThrows(EnterpriseException.class,()->json.read(json.write(changed),NativeDiagnosticReadinessObservation.class).payload());
        }
    }
}
