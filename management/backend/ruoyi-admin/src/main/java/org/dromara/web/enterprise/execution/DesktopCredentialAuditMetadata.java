package org.dromara.web.enterprise.execution;

import java.util.*;

/** Fixed metadata projection for ordinary audit. Material and generic credential objects never enter this view. */
public final class DesktopCredentialAuditMetadata {
    private DesktopCredentialAuditMetadata() { }
    public static Map<String,Object> from(Map<String,Object> receipt) {
        var result=new LinkedHashMap<String,Object>();
        for(String field:List.of("schemaVersion","profile","operationId","enterpriseId","taskId","sessionRef","executionInstanceId",
            "action","expectedVersion","version","generation","expectedLeaseSequence","replacementOperationId","preparationOperationId","credentialOperationId","bodyHash","state","errorCode","httpStatus","createdAt","executionAuthorized"))
            if(receipt.containsKey(field))result.put(field,receipt.get(field));
        if(receipt.get("credential") instanceof Map<?,?> metadata) {
            for(var field:Map.of("id","nativeCredentialId","deliveryId","nativeDeliveryId","state","nativeCredentialState","version","nativeCredentialVersion","cleanupState","nativeCleanupState").entrySet())
                if(metadata.containsKey(field.getKey()))result.put(field.getValue(),metadata.get(field.getKey()));
        }
        return Collections.unmodifiableMap(result);
    }
}
