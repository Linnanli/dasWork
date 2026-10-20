package org.dromara.web.enterprise.integration;

import org.dromara.web.enterprise.EnterpriseException;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;
import static org.junit.jupiter.api.Assertions.*;
import static org.dromara.web.enterprise.integration.AiContracts.*;

class AiJsonTest {
    private final AiJson json = new AiJson(JsonMapper.builder().build());
    @Test void versionStringsDoNotAcceptNumericOrBooleanCoercion() {
        for (String value : new String[] {"1", "1.0", "true"}) {
            assertRejected("{\"commandId\":\"a\",\"reason\":\"x\",\"expectedVersion\":" + value + "}", CancelRequest.class);
        }
        assertEquals("1", json.read("{\"commandId\":\"a\",\"reason\":\"x\",\"expectedVersion\":\"1\"}", CancelRequest.class).expectedVersion());
    }
    @Test void unknownDuplicateAndTrailingFieldsAreRejectedWithoutEchoingSecrets() {
        for (String body : new String[] {"{\"unexpected\":\"private-secret\"}", "{\"reason\":\"a\",\"reason\":\"private-secret\"}", "{} {}"})
            assertRejected(body, CancelRequest.class);
        assertRejected("{\"action\":\"CREDENTIAL_REPLACE\",\"targetId\":\"1\",\"expectedVersion\":\"1\",\"proposed\":{\"apiKey\":\"private-secret\"}}", PreviewRequest.class);
    }
    @Test void enumAndIdentifierValidationRejectsUnlistedValuesAndOverflow() {
        assertRejected("{\"mode\":\"FORCE_SUCCESS\"}", RecoveryRequest.class);
        assertRejected("{\"action\":\"RECONCILE\"}", RecoveryRequest.class);
        assertEquals(RecoveryAction.RECONCILE,json.read("{\"mode\":\"RECONCILE\"}",RecoveryRequest.class).mode());
        assertThrows(EnterpriseException.class, () -> AiJson.version("9223372036854775808", false));
        assertThrows(EnterpriseException.class, () -> AiJson.uuid("1-1-1-1-1"));
        assertThrows(EnterpriseException.class, () -> AiJson.page(1, 10));
    }
    @Test void removedLegacyPreviewContractsAreRejected(){
        for(String action:new String[]{"CREDENTIAL_DELETE","REVISION_RETIRE"})
            assertRejected("{\"action\":\""+action+"\",\"targetId\":\"1\",\"expectedVersion\":\"1\",\"proposed\":{}}",PreviewRequest.class);
        for(String old:new String[]{"\"fieldNames\":[\"apiKey\"]","\"scope\":\"ALL\"","\"fields\":[{\"name\":\"apiKey\",\"action\":\"DELETE\"}]"})
            assertRejected("{\"action\":\"CREDENTIAL_REPLACE\",\"targetId\":\"1\",\"expectedVersion\":\"1\",\"proposed\":{"+old+"}}",PreviewRequest.class);
    }
    private void assertRejected(String body, Class<?> type) {
        var failure = assertThrows(EnterpriseException.class, () -> json.read(body, type));
        assertEquals(400, failure.status()); assertFalse(failure.getMessage().contains("private-secret"));
    }
}
