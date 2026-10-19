package org.dromara.web.enterprise.execution;

import org.dromara.web.enterprise.integration.AiJson;
import java.nio.charset.StandardCharsets;

/** Cleanup has a distinct profile and an immutable original operation target, never material or execution rights. */
public final class DesktopCredentialCleanupProof {
    public static final String PROFILE="DESKTOP_CREDENTIAL_CLEANUP_V1";
    public record Intent(int schemaVersion,String operationId,String taskId,String executionInstanceId,String credentialOperationId) { }
    private DesktopCredentialCleanupProof() { }
    public static Intent normalize(Intent input) {
        if(input==null||input.schemaVersion()!=1)throw AiJson.invalid();
        return new Intent(1,AiJson.uuid(input.operationId()).toString(),AiJson.uuid(input.taskId()).toString(),
            AiJson.uuid(input.executionInstanceId()).toString(),AiJson.uuid(input.credentialOperationId()).toString());
    }
    public static String path(String task){return "/desktop/ai/tasks/"+AiJson.uuid(task)+"/credentials:revoke";}
    public static String canonical(Intent raw) {
        var value=normalize(raw);
        return "{\"schemaVersion\":1,\"operationId\":\""+value.operationId()+"\",\"taskId\":\""+value.taskId()+"\",\"executionInstanceId\":\""
            +value.executionInstanceId()+"\",\"credentialOperationId\":\""+value.credentialOperationId()+"\"}";
    }
    public static String bodyHash(Intent input){return ExecutionProof.hash(canonical(input).getBytes(StandardCharsets.US_ASCII));}
    public static byte[] payload(String taskId,String bodyHash,String nonce,String issuedAt,String expiresAt,String enterpriseId,
        String sessionRef,String instanceId,String keyFingerprint,String challengeId,String operationId) {
        return String.join("\n",PROFILE,"POST",path(taskId),bodyHash,nonce,issuedAt,expiresAt,enterpriseId,sessionRef,instanceId,keyFingerprint,challengeId,operationId,"").getBytes(StandardCharsets.US_ASCII);
    }
}
