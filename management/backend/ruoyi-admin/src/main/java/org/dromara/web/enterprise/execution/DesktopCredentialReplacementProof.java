package org.dromara.web.enterprise.execution;

import org.dromara.web.enterprise.integration.AiJson;
import java.nio.charset.StandardCharsets;

/** Main's immutable renewal/preparation intent. Candidate identifiers are derived by Java, never supplied as authority. */
public final class DesktopCredentialReplacementProof {
    public static final String PROFILE="DESKTOP_CREDENTIAL_REPLACEMENT_V1";
    public record Intent(int schemaVersion,String operationId,String taskId,String generation,String preparationOperationId,
        String executionInstanceId,String expectedVersion,String expectedLeaseSequence) { }
    private DesktopCredentialReplacementProof(){ }
    public static Intent normalize(Intent i){
        if(i==null||i.schemaVersion()!=1)throw AiJson.invalid();
        AiJson.version(i.generation(),false);AiJson.version(i.expectedVersion(),false);
        if(AiJson.version(i.expectedLeaseSequence(),false)==Long.MAX_VALUE)throw AiJson.invalid();
        return new Intent(1,AiJson.uuid(i.operationId()).toString(),AiJson.uuid(i.taskId()).toString(),i.generation(),
            AiJson.uuid(i.preparationOperationId()).toString(),AiJson.uuid(i.executionInstanceId()).toString(),i.expectedVersion(),i.expectedLeaseSequence());
    }
    public static String path(String task,String generation){AiJson.version(generation,false);return "/desktop/ai/tasks/"+AiJson.uuid(task)+"/generations/"+generation+"/credential-replacement";}
    public static String canonical(Intent raw){var i=normalize(raw);return "{\"schemaVersion\":1,\"operationId\":\""+i.operationId()+"\",\"taskId\":\""+i.taskId()
        +"\",\"generation\":\""+i.generation()+"\",\"preparationOperationId\":\""+i.preparationOperationId()+"\",\"executionInstanceId\":\""+i.executionInstanceId()
        +"\",\"expectedVersion\":\""+i.expectedVersion()+"\",\"expectedLeaseSequence\":\""+i.expectedLeaseSequence()+"\"}";}
    public static String bodyHash(Intent i){return ExecutionProof.hash(canonical(i).getBytes(StandardCharsets.US_ASCII));}
    public static byte[] payload(String task,String generation,String hash,String nonce,String issued,String expires,String enterprise,String session,
        String instance,String fingerprint,String challenge,String operation){return String.join("\n",PROFILE,"POST",path(task,generation),hash,nonce,issued,expires,
            enterprise,session,instance,fingerprint,challenge,operation,"").getBytes(StandardCharsets.US_ASCII);}
}
