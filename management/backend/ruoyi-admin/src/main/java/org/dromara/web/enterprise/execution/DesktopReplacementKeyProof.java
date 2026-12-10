package org.dromara.web.enterprise.execution;

import org.dromara.web.enterprise.integration.AiJson;
import java.nio.charset.StandardCharsets;
import java.util.Set;

/** Separate Main consent for one candidate issue or one-use claim. Renewal consent cannot be reused. */
public final class DesktopReplacementKeyProof {
    public record Intent(int schemaVersion,String operationId,String taskId,String generation,String replacementOperationId,
        String executionInstanceId,String expectedVersion,String expectedLeaseSequence,String action) { }
    private DesktopReplacementKeyProof(){ }
    public static Intent normalize(Intent i){
        if(i==null||i.schemaVersion()!=1||i.action()==null||!Set.of("ISSUE","CLAIM").contains(i.action()))throw AiJson.invalid();
        AiJson.version(i.generation(),false);AiJson.version(i.expectedVersion(),false);AiJson.version(i.expectedLeaseSequence(),false);
        return new Intent(1,AiJson.uuid(i.operationId()).toString(),AiJson.uuid(i.taskId()).toString(),i.generation(),
            AiJson.uuid(i.replacementOperationId()).toString(),AiJson.uuid(i.executionInstanceId()).toString(),i.expectedVersion(),i.expectedLeaseSequence(),i.action());
    }
    public static String profile(String action){if(!Set.of("ISSUE","CLAIM").contains(action))throw AiJson.invalid();return "DESKTOP_REPLACEMENT_KEY_"+action+"_V1";}
    public static String base(String task,String generation){AiJson.version(generation,false);return "/desktop/ai/tasks/"+AiJson.uuid(task)+"/generations/"+generation+"/replacement-key";}
    public static String path(String task,String generation,String action){profile(action);return base(task,generation)+":"+action.toLowerCase(java.util.Locale.ROOT);}
    public static String canonical(Intent raw){var i=normalize(raw);return "{\"schemaVersion\":1,\"operationId\":\""+i.operationId()+"\",\"taskId\":\""+i.taskId()
        +"\",\"generation\":\""+i.generation()+"\",\"replacementOperationId\":\""+i.replacementOperationId()+"\",\"executionInstanceId\":\""+i.executionInstanceId()
        +"\",\"expectedVersion\":\""+i.expectedVersion()+"\",\"expectedLeaseSequence\":\""+i.expectedLeaseSequence()+"\",\"action\":\""+i.action()+"\"}";}
    public static String bodyHash(Intent i){return ExecutionProof.hash(canonical(i).getBytes(StandardCharsets.US_ASCII));}
    public static byte[] payload(String action,String task,String generation,String hash,String nonce,String issued,String expires,String enterprise,String session,
        String instance,String fingerprint,String challenge,String operation){return String.join("\n",profile(action),"POST",path(task,generation,action),hash,nonce,issued,expires,
            enterprise,session,instance,fingerprint,challenge,operation,"").getBytes(StandardCharsets.US_ASCII);}
}
