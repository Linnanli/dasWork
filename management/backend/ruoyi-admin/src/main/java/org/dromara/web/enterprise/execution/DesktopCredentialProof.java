package org.dromara.web.enterprise.execution;

import org.dromara.web.enterprise.integration.AiJson;
import java.nio.charset.StandardCharsets;

/** Separate signed issue/claim intents. An operation can only address its original preparation and current process proof. */
public final class DesktopCredentialProof {
    public record Intent(int schemaVersion,String operationId,String taskId,String expectedVersion,String executionInstanceId,String preparationOperationId,String action) { }
    private DesktopCredentialProof() { }
    public static Intent normalize(Intent input) {
        if(input==null || input.schemaVersion()!=1 || !("ISSUE".equals(input.action())||"CLAIM".equals(input.action())))throw AiJson.invalid();
        AiJson.version(input.expectedVersion(),false);
        return new Intent(1,AiJson.uuid(input.operationId()).toString(),AiJson.uuid(input.taskId()).toString(),input.expectedVersion(),
            AiJson.uuid(input.executionInstanceId()).toString(),AiJson.uuid(input.preparationOperationId()).toString(),input.action());
    }
    public static String profile(String action) {if(!"ISSUE".equals(action)&&!"CLAIM".equals(action))throw AiJson.invalid();return "DESKTOP_CREDENTIAL_"+action+"_V1";}
    public static String path(String task,String action) {profile(action);return "/desktop/ai/tasks/"+AiJson.uuid(task)+"/credentials:"+("ISSUE".equals(action)?"issue":"claim");}
    public static String canonical(Intent raw) {
        var value=normalize(raw);
        return "{\"schemaVersion\":1,\"operationId\":\""+value.operationId()+"\",\"taskId\":\""+value.taskId()+"\",\"expectedVersion\":\""+value.expectedVersion()
            +"\",\"executionInstanceId\":\""+value.executionInstanceId()+"\",\"preparationOperationId\":\""+value.preparationOperationId()+"\",\"action\":\""+value.action()+"\"}";
    }
    public static String bodyHash(Intent input){return ExecutionProof.hash(canonical(input).getBytes(StandardCharsets.US_ASCII));}
    public static byte[] payload(String action,String taskId,String bodyHash,String nonce,String issuedAt,String expiresAt,String enterpriseId,
        String sessionRef,String instanceId,String keyFingerprint,String challengeId,String operationId) {
        return String.join("\n",profile(action),"POST",path(taskId,action),bodyHash,nonce,issuedAt,expiresAt,enterpriseId,sessionRef,instanceId,keyFingerprint,challengeId,operationId,"").getBytes(StandardCharsets.US_ASCII);
    }
}
