package org.dromara.web.enterprise.execution;

import org.dromara.web.enterprise.integration.AiJson;
import java.nio.charset.StandardCharsets;

/** A fixed task-create intent. Proof fields are excluded from the canonical logical body, not from the covered intent. */
public final class DesktopTaskProof {
    public static final String PROFILE="DESKTOP_TASK_CREATE_V1", PATH="/desktop/ai/tasks";
    public record Intent(int schemaVersion,String operationId,String executionInstanceId,String clientTaskId,String nativeThreadId) { }
    private DesktopTaskProof() { }
    public static Intent normalize(Intent input) {
        if(input==null || input.schemaVersion()!=1 || input.nativeThreadId()==null || !input.nativeThreadId().matches("[A-Za-z0-9._:-]{1,128}"))throw AiJson.invalid();
        return new Intent(1,AiJson.uuid(input.operationId()).toString(),AiJson.uuid(input.executionInstanceId()).toString(),AiJson.uuid(input.clientTaskId()).toString(),input.nativeThreadId());
    }
    public static String bodyHash(Intent value) {
        var input=normalize(value);
        return ExecutionProof.hash(("{\"schemaVersion\":1,\"operationId\":\""+input.operationId()+"\",\"executionInstanceId\":\""+input.executionInstanceId()+"\",\"clientTaskId\":\""+input.clientTaskId()+"\",\"nativeThreadId\":\""+input.nativeThreadId()+"\"}").getBytes(StandardCharsets.US_ASCII));
    }
    public static byte[] payload(String bodyHash,String nonce,String issuedAt,String expiresAt,String enterpriseId,String sessionRef,String instanceId,String keyFingerprint,String challengeId,String operationId) {
        return String.join("\n",PROFILE,"POST",PATH,bodyHash,nonce,issuedAt,expiresAt,enterpriseId,sessionRef,instanceId,keyFingerprint,challengeId,operationId,"").getBytes(StandardCharsets.US_ASCII);
    }
}
