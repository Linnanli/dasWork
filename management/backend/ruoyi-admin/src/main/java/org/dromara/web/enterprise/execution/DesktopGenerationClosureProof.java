package org.dromara.web.enterprise.execution;

import org.dromara.web.enterprise.integration.AiJson;
import java.nio.charset.StandardCharsets;
import java.util.Set;

/** Business-signed original native activity and terminal. No independent process, Provider-stop or cost proof. */
public final class DesktopGenerationClosureProof {
    public static final String PROFILE="DESKTOP_GENERATION_CLOSURE_V1";
    public record Activity(int schemaVersion,String profile,String nativeThreadId,String nativeTurnId,String nativeResult,
        int itemCount,int observedItemCount,String digest) { }
    public record Intent(int schemaVersion,String operationId,String taskId,String generation,String expectedVersion,
        String preparationOperationId,String lifecycleOperationId,String executionInstanceId,String nativeThreadId,
        String nativeTurnId,String nativeResult,Activity activityEvidence) { }
    private DesktopGenerationClosureProof(){ }
    public static String path(String task,String generation){AiJson.version(generation,false);return "/desktop/ai/tasks/"+AiJson.uuid(task)+"/generations/"+generation+"/closure";}
    public static Intent normalize(Intent i){
        if(i==null||i.schemaVersion()!=1)throw AiJson.invalid();
        nativeId(i.nativeThreadId());nativeId(i.nativeTurnId());AiJson.version(i.generation(),false);
        long version=AiJson.version(i.expectedVersion(),false);if(version==Long.MAX_VALUE)throw AiJson.invalid();
        if(!Set.of("COMPLETED","FAILED","INTERRUPTED").contains(i.nativeResult()==null?"":i.nativeResult()))throw AiJson.invalid();
        var a=i.activityEvidence();
        if(a==null||!((a.schemaVersion()==1&&"MAIN_NATIVE_TEXT_ACTIVITY_V1".equals(a.profile()))
            ||(a.schemaVersion()==2&&"MAIN_NATIVE_WORKBENCH_ACTIVITY_V2".equals(a.profile())))
            ||!i.nativeThreadId().equals(a.nativeThreadId())||!i.nativeTurnId().equals(a.nativeTurnId())||!i.nativeResult().equals(a.nativeResult())
            ||a.itemCount()<1||a.itemCount()>4096||a.observedItemCount()<0||a.observedItemCount()>a.itemCount()
            ||a.digest()==null||!a.digest().matches("[0-9a-f]{64}"))throw AiJson.invalid();
        return new Intent(1,AiJson.uuid(i.operationId()).toString(),AiJson.uuid(i.taskId()).toString(),i.generation(),i.expectedVersion(),
            AiJson.uuid(i.preparationOperationId()).toString(),AiJson.uuid(i.lifecycleOperationId()).toString(),AiJson.uuid(i.executionInstanceId()).toString(),
            i.nativeThreadId(),i.nativeTurnId(),i.nativeResult(),a);
    }
    public static String canonical(Intent value){var i=normalize(value);var a=i.activityEvidence();return "{\"schemaVersion\":1,\"operationId\":\""+i.operationId()+"\",\"taskId\":\""+i.taskId()+"\",\"generation\":\""+i.generation()
        +"\",\"expectedVersion\":\""+i.expectedVersion()+"\",\"preparationOperationId\":\""+i.preparationOperationId()+"\",\"lifecycleOperationId\":\""+i.lifecycleOperationId()+"\",\"executionInstanceId\":\""+i.executionInstanceId()
        +"\",\"nativeThreadId\":\""+i.nativeThreadId()+"\",\"nativeTurnId\":\""+i.nativeTurnId()+"\",\"nativeResult\":\""+i.nativeResult()
        +"\",\"activityEvidence\":{\"schemaVersion\":"+a.schemaVersion()+",\"profile\":\""+a.profile()+"\",\"nativeThreadId\":\""+a.nativeThreadId()+"\",\"nativeTurnId\":\""+a.nativeTurnId()+"\",\"nativeResult\":\""+a.nativeResult()
        +"\",\"itemCount\":"+a.itemCount()+",\"observedItemCount\":"+a.observedItemCount()+",\"digest\":\""+a.digest()+"\"}}";}
    public static String bodyHash(Intent input){return ExecutionProof.hash(canonical(input).getBytes(StandardCharsets.US_ASCII));}
    public static byte[] payload(String task,String generation,String hash,String nonce,String issued,String expires,String enterprise,String session,
        String instance,String fingerprint,String challenge,String operation){return String.join("\n",PROFILE,"POST",path(task,generation),hash,nonce,issued,expires,enterprise,session,instance,fingerprint,challenge,operation,"").getBytes(StandardCharsets.US_ASCII);}
    private static void nativeId(String value){if(value==null||!value.matches("[A-Za-z0-9._:-]{1,128}"))throw AiJson.invalid();}
}
