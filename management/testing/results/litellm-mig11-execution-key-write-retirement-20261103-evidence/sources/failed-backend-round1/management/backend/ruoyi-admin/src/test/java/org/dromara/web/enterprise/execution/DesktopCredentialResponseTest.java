package org.dromara.web.enterprise.execution;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.gateway.LiteLlmAdminAdapter;
import org.dromara.web.enterprise.integration.AiJson;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;

/** Real JSON byte serialization only; this does not assert qualified public HTTP delivery or Main adoption. */
class DesktopCredentialResponseTest {
    private final JsonMapper mapper=JsonMapper.builder().build();private final AiJson json=new AiJson(mapper);
    private final LiteLlmAdminAdapter.NativeKey metadata=new LiteLlmAdminAdapter.NativeKey("a".repeat(64),"original",Instant.parse("2026-10-14T01:00:00Z"));
    @Test void oneUseBytesHaveExactlyOneBoundedKeyInsideDataAndNoExecutionGrant() throws Exception {
        var output=new ByteArrayOutputStream();char[] material=("sk-"+"a".repeat(32)).toCharArray();
        HistoricalDesktopCredentialControllerFixture.writeClaim(json,output,"original-operation",metadata,material);
        var body=mapper.readTree(output.toByteArray());assertEquals(200,body.get("code").asInt());assertEquals("OK",body.get("msg").asText());
        var data=body.get("data");assertEquals(new String(material),data.get("key").asText());assertEquals(metadata.fingerprint(),data.get("fingerprint").asText());assertFalse(data.get("executionAuthorized").asBoolean());
        assertNull(body.get("key"));assertEquals(1,output.toString(StandardCharsets.UTF_8).split("\"key\"",-1).length-1);
    }
    @Test void invalidOrOversizedMaterialCannotWriteAnyResponsePrefix() {
        for(char[] material:List.of(new char[0],("sk-"+"a".repeat(257)).toCharArray(),("sk-"+"a".repeat(15)+"\"").toCharArray(),("sk-"+"a".repeat(15)+"中").toCharArray(),("bad"+"a".repeat(16)).toCharArray())){
            var output=new ByteArrayOutputStream();assertThrows(EnterpriseException.class,()->HistoricalDesktopCredentialControllerFixture.writeClaim(json,output,"original",metadata,material));assertEquals(0,output.size());
        }
    }
}
