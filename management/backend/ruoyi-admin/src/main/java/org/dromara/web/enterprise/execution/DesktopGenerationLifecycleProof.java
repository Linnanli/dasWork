package org.dromara.web.enterprise.execution;

import org.dromara.web.enterprise.integration.AiJson;
import java.nio.charset.StandardCharsets;
import java.util.Set;

/** A signed denial or Main-reported native result. Neither is independent runtime or Provider evidence. */
public final class DesktopGenerationLifecycleProof {
    public static final String PROFILE="DESKTOP_GENERATION_LIFECYCLE_V1";
    public record Intent(int schemaVersion,String operationId,String taskId,String generation,String preparationOperationId,
        String executionInstanceId,String nativeThreadId,String nativeTurnId,String action,String nativeResult) { }
    private DesktopGenerationLifecycleProof(){ }
    public static String path(String task,String generation){AiJson.version(generation,false);return "/desktop/ai/tasks/"+AiJson.uuid(task)+"/generations/"+generation+"/lifecycle";}
    public static Intent normalize(Intent input){
        if(input==null||input.schemaVersion()!=1||!Set.of("STOP","NATIVE_TERMINAL").contains(input.action()==null?"":input.action()))throw AiJson.invalid();
        nativeId(input.nativeThreadId());if(input.nativeTurnId()!=null)nativeId(input.nativeTurnId());AiJson.version(input.generation(),false);
        if("STOP".equals(input.action())?input.nativeResult()!=null:input.nativeTurnId()==null||!Set.of("COMPLETED","FAILED","INTERRUPTED").contains(input.nativeResult()==null?"":input.nativeResult()))throw AiJson.invalid();
        return new Intent(1,AiJson.uuid(input.operationId()).toString(),AiJson.uuid(input.taskId()).toString(),input.generation(),AiJson.uuid(input.preparationOperationId()).toString(),
            AiJson.uuid(input.executionInstanceId()).toString(),input.nativeThreadId(),input.nativeTurnId(),input.action(),input.nativeResult());
    }
    public static String canonical(Intent value){var i=normalize(value);return "{\"schemaVersion\":1,\"operationId\":\""+i.operationId()+"\",\"taskId\":\""+i.taskId()+"\",\"generation\":\""+i.generation()
        +"\",\"preparationOperationId\":\""+i.preparationOperationId()+"\",\"executionInstanceId\":\""+i.executionInstanceId()+"\",\"nativeThreadId\":\""+i.nativeThreadId()
        +"\",\"nativeTurnId\":"+quoted(i.nativeTurnId())+",\"action\":\""+i.action()+"\",\"nativeResult\":"+quoted(i.nativeResult())+"}";}
    public static String bodyHash(Intent input){return ExecutionProof.hash(canonical(input).getBytes(StandardCharsets.US_ASCII));}
    public static byte[] payload(String task,String generation,String hash,String nonce,String issued,String expires,String enterprise,String session,
        String instance,String fingerprint,String challenge,String operation){return String.join("\n",PROFILE,"POST",path(task,generation),hash,nonce,issued,expires,enterprise,session,instance,fingerprint,challenge,operation,"").getBytes(StandardCharsets.US_ASCII);}
    private static String quoted(String value){return value==null?"null":"\""+value+"\"";}
    private static void nativeId(String value){if(value==null||!value.matches("[A-Za-z0-9._:-]{1,128}"))throw AiJson.invalid();}
}
