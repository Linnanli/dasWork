package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.integration.AiJson;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.List;

/** Signed short-lived Main readiness. It cannot report model success, charges or independent runtime trust. */
public record NativeDiagnosticReadinessObservation(int schemaVersion, String profile, String id,
    String executionInstanceId, String sessionRef, String enterpriseId, String sequence,
    String suiteId, String suiteVersion, String state, String observedAt, String expiresAt) {
    public static final String PROFILE="NATIVE_DIAGNOSTIC_READINESS_V1";
    public static final String PATH="/desktop/ai/native-diagnostic-readiness";

    public byte[] payload() {
        if(id==null || executionInstanceId==null || sessionRef==null || enterpriseId==null || sequence==null
            || state==null || observedAt==null || expiresAt==null || schemaVersion!=1 || !PROFILE.equals(profile) || !NativeModelDiagnosticSuite.ID.equals(suiteId)
            || !NativeModelDiagnosticSuite.VERSION.equals(suiteVersion) || !List.of("READY","UNAVAILABLE").contains(state))
            throw AiJson.invalid();
        for(String uuid:List.of(id,executionInstanceId,sessionRef,enterpriseId))
            if(!AiJson.uuid(uuid).toString().equals(uuid))throw AiJson.invalid();
        if(!sequence.matches("[1-9][0-9]{0,15}"))throw AiJson.invalid();
        AiJson.version(sequence,false);
        for(String value:List.of(observedAt,expiresAt)) {
            if(!value.matches("[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\\.[0-9]{3}Z"))throw AiJson.invalid();
            try {Instant.parse(value);}catch(java.time.DateTimeException invalid){throw AiJson.invalid();}
        }
        return String.join("\n",PROFILE,"POST",PATH,id,executionInstanceId,sessionRef,enterpriseId,sequence,
            suiteId,suiteVersion,state,observedAt,expiresAt,"").getBytes(StandardCharsets.US_ASCII);
    }
}
