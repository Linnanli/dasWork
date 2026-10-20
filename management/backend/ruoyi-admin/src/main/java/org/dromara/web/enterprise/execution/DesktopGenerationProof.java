package org.dromara.web.enterprise.execution;

import org.dromara.web.enterprise.integration.AiJson;
import java.nio.charset.StandardCharsets;

/** Signed generation intent. Every logical field and the task-specific path are covered. */
public final class DesktopGenerationProof {
    public static final String PROFILE="DESKTOP_GENERATION_CREATE_V1";
    public record Selection(String modelId,String revision,String priceRevision,String policyEpoch,String catalogVersion,String capabilityDigest) { }
    public record Intent(int schemaVersion,String operationId,String taskId,String expectedVersion,String executionInstanceId,
        String nativeThreadId,String contextMode,String resumeFromGeneration,Selection selection,String executionMode) {
        public Intent(int schemaVersion,String operationId,String taskId,String expectedVersion,String executionInstanceId,
            String nativeThreadId,String contextMode,String resumeFromGeneration,Selection selection){
            this(schemaVersion,operationId,taskId,expectedVersion,executionInstanceId,nativeThreadId,contextMode,resumeFromGeneration,selection,null);
        }
    }
    private DesktopGenerationProof() { }
    public static String path(String task){return "/desktop/ai/tasks/"+AiJson.uuid(task)+"/generations";}
    public static Intent normalize(Intent input) {
        if(input==null || input.schemaVersion()!=1 || input.nativeThreadId()==null || !input.nativeThreadId().matches("[A-Za-z0-9._:-]{1,128}")
            || !("REUSE".equals(input.contextMode())||"CLEAN".equals(input.contextMode())))throw AiJson.invalid();
        if(AiJson.version(input.expectedVersion(),false)==Long.MAX_VALUE)throw AiJson.invalid();
        if(input.executionMode()!=null&&!"GOAL".equals(input.executionMode()))throw AiJson.invalid();
        if(input.resumeFromGeneration()!=null)AiJson.version(input.resumeFromGeneration(),false);
        var selection=input.selection();
        if(selection!=null) {
            for(String value:new String[]{selection.modelId(),selection.revision(),selection.priceRevision(),selection.policyEpoch(),selection.catalogVersion()})AiJson.version(value,false);
            if(selection.capabilityDigest()==null||!selection.capabilityDigest().matches("[0-9a-f]{64}"))throw AiJson.invalid();
        }
        return new Intent(1,AiJson.uuid(input.operationId()).toString(),AiJson.uuid(input.taskId()).toString(),input.expectedVersion(),
            AiJson.uuid(input.executionInstanceId()).toString(),input.nativeThreadId(),input.contextMode(),input.resumeFromGeneration(),selection,input.executionMode());
    }
    public static String canonical(Intent value) {
        var input=normalize(value);var choice=input.selection();
        String selection=choice==null?"null":"{\"modelId\":\""+choice.modelId()+"\",\"revision\":\""+choice.revision()+"\",\"priceRevision\":\""+choice.priceRevision()
            +"\",\"policyEpoch\":\""+choice.policyEpoch()+"\",\"catalogVersion\":\""+choice.catalogVersion()+"\",\"capabilityDigest\":\""+choice.capabilityDigest()+"\"}";
        return "{\"schemaVersion\":1,\"operationId\":\""+input.operationId()+"\",\"taskId\":\""+input.taskId()+"\",\"expectedVersion\":\""+input.expectedVersion()
            +"\",\"executionInstanceId\":\""+input.executionInstanceId()+"\",\"nativeThreadId\":\""+input.nativeThreadId()+"\",\"contextMode\":\""+input.contextMode()
            +"\",\"resumeFromGeneration\":"+(input.resumeFromGeneration()==null?"null":"\""+input.resumeFromGeneration()+"\"")+",\"selection\":"+selection+(input.executionMode()==null?"":",\"executionMode\":\"GOAL\"")+"}";
    }
    public static String bodyHash(Intent input){return ExecutionProof.hash(canonical(input).getBytes(StandardCharsets.US_ASCII));}
    public static byte[] payload(String taskId,String bodyHash,String nonce,String issuedAt,String expiresAt,String enterpriseId,String sessionRef,
        String instanceId,String keyFingerprint,String challengeId,String operationId) {
        return String.join("\n",PROFILE,"POST",path(taskId),bodyHash,nonce,issuedAt,expiresAt,enterpriseId,sessionRef,instanceId,keyFingerprint,challengeId,operationId,"").getBytes(StandardCharsets.US_ASCII);
    }
}
