package org.dromara.web.enterprise.execution;

import org.junit.jupiter.api.Test;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;

class DesktopCredentialAuditMetadataTest {
    @Test void acceptedAuditKeepsOriginalTargetMetadataAndExcludesAllMaterialFields() {
        var source=new LinkedHashMap<String,Object>();source.put("operationId",UUID.randomUUID().toString());source.put("executionAuthorized",false);
        source.put("credential",Map.of("id","original-id","deliveryId","original-delivery","state","REVOKED","version","2","cleanupState","PENDING","key","must-not-enter-audit"));
        source.put("secret","must-not-enter-audit");var result=DesktopCredentialAuditMetadata.from(source);
        assertEquals(source.get("operationId"),result.get("operationId"));assertEquals("original-id",result.get("nativeCredentialId"));assertEquals("original-delivery",result.get("nativeDeliveryId"));assertEquals("PENDING",result.get("nativeCleanupState"));
        assertFalse(result.containsKey("credential"));assertFalse(result.toString().contains("must-not-enter-audit"));assertThrows(UnsupportedOperationException.class,()->result.put("key","unavailable"));
    }
    @Test void originalRefusalPreservesNullReasonMetadataWithoutInventingNativeTarget() {
        var source=new LinkedHashMap<String,Object>();source.put("state","REJECTED");source.put("errorCode","CREDENTIAL_SOURCE_UNAVAILABLE");source.put("preparationOperationId",null);
        var result=DesktopCredentialAuditMetadata.from(source);assertEquals(source,result);assertFalse(result.containsKey("nativeCredentialId"));
    }
}
