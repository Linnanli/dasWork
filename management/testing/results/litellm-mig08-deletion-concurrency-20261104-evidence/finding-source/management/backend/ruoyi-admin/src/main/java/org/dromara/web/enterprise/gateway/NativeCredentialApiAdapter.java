package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.integration.AiJson;
import java.time.*;
import java.nio.*;
import java.nio.charset.*;
import java.util.*;

/** Core 1.106.0 credentials API. Original write ACK and worker-local masked observation are deliberately separate evidence. */
public final class NativeCredentialApiAdapter {
    /** Stable business-to-native association. It carries no operation, secret version or content proof. */
    public record ManagedReference(long providerId,String name) {
        public ManagedReference {
            if(providerId<1 || name==null || !name.matches("dw-provider-"+providerId+"-(managed|c[1-9][0-9]*)"))throw AiJson.invalid();
        }
        public static ManagedReference forProvider(long providerId){return new ManagedReference(providerId,"dw-provider-"+providerId+"-managed");}
    }
    public record SaveAcknowledgement(ManagedReference reference,Instant acknowledgedAt) { }
    public record ManagedDeleteAcknowledgement(ManagedReference reference,Instant acknowledgedAt) { }
    /** A worker-local observation never confirms the value submitted by an administrator. */
    public record ManagedObservation(ManagedReference reference,boolean present,List<String> nativeFieldNames,Instant observedAt) { }
    public record Reference(long providerId,long credentialVersion,String originCommandId,String operationId) {
        public Reference {
            if(providerId<1 || credentialVersion<1)throw AiJson.invalid();originCommandId=AiJson.uuid(originCommandId).toString();operationId=AiJson.uuid(operationId).toString();
        }
        public String name(){return "dw-provider-"+providerId+"-c"+credentialVersion;}
        Map<String,Object> metadata(){return Map.of("dw_contract",NativeV1Contracts.VERSION,"dw_provider_id",String.valueOf(providerId),"dw_credential_version",String.valueOf(credentialVersion),
            "dw_origin_command_id",originCommandId,"dw_operation_id",operationId);}
    }
    /** Internal metadata only; this does not establish actual secret content or adoption by other workers. */
    public record Observation(Reference reference,List<String> nativeFieldNames,Instant observedAt) { }
    /** May only be persisted by the owner of the original SEND_CLAIMED transition. No lookup can recreate this ACK. */
    public record WriteAcknowledgement(Reference reference,Instant acknowledgedAt) { }
    public record DeleteAcknowledgement(Reference reference,Instant acknowledgedAt,boolean locallyAbsent) { }
    private final LiteLlmAdminAdapter transport;private final AiJson json;private final Clock clock;
    public NativeCredentialApiAdapter(LiteLlmAdminAdapter transport,AiJson json,Clock clock){this.transport=Objects.requireNonNull(transport);this.json=Objects.requireNonNull(json);this.clock=Objects.requireNonNull(clock);}

    /** PATCH uses the writer DB lookup. Only its explicit 404 permits one POST under the same unique name. */
    public SaveAcknowledgement saveApiKey(ManagedReference reference,char[] apiKey){
        if(reference==null)throw AiJson.invalid();validateSecret(apiKey);
        var values=Map.of("api_key",new String(apiKey));
        var response=exchange("PATCH","/credentials/"+reference.name(),json.write(Map.of("credential_values",values,"credential_info",Map.of())));
        try {
            if(!nativeMissing(response,"Credential not found in DB.")){requireSaveAcknowledgement(response);return new SaveAcknowledgement(reference,clock.instant());}
        }finally{Arrays.fill(response.body(),(byte)0);}
        // This is creation after a known DB miss, never replay after a lost reply or a worker-local GET miss.
        response=exchange("POST","/credentials",json.write(Map.of("credential_name",reference.name(),"credential_values",values,
            "credential_info",Map.of("dw_contract",NativeV1Contracts.VERSION,"dw_provider_id",String.valueOf(reference.providerId())))));
        try {requireSaveAcknowledgement(response);return new SaveAcknowledgement(reference,clock.instant());}
        finally{Arrays.fill(response.body(),(byte)0);}
    }
    public ManagedObservation inspect(ManagedReference reference){
        if(reference==null)throw AiJson.invalid();var response=exchange("GET","/credentials/by_name/"+reference.name(),null);
        try {
            if(nativeMissing(response,"Credential not found. Got credential name: "+reference.name()))
                return new ManagedObservation(reference,false,List.of(),clock.instant());
            requireNativeSuccess(response);var row=decode(response.body());
            if(!reference.name().equals(row.get("credential_name")) || !"db".equals(row.get("source"))
                || !(row.get("credential_values") instanceof Map<?,?> fields) || !fields.keySet().equals(Set.of("api_key")))throw unknown();
            return new ManagedObservation(reference,true,List.of("api_key"),clock.instant());
        }finally{Arrays.fill(response.body(),(byte)0);}
    }
    /** Preflight failures are known unsent. Every error after DELETE is uncertain, including a native 4xx. */
    public ManagedDeleteAcknowledgement deleteManaged(ManagedReference reference){
        if(reference==null)throw AiJson.invalid();
        try{if(!inspect(reference).present())throw new EnterpriseException("NATIVE_CREDENTIAL_ABSENT",409,"原生凭据当前不可见");}
        catch(EnterpriseException failure){throw new EnterpriseException("NATIVE_CREDENTIAL_DELETE_NOT_SENT",409,"删除前无法核对原生凭据，尚未发送删除",
            Map.of("checkpoint","BEFORE_NATIVE_DELETE","causeCode",failure.code()));}
        var response=exchange("DELETE","/credentials/"+reference.name(),null);
        try{
            if(response.status()!=200 || !Boolean.TRUE.equals(decode(response.body()).get("success")))throw unknown();
            return new ManagedDeleteAcknowledgement(reference,clock.instant());
        }finally{Arrays.fill(response.body(),(byte)0);}
    }
    private void requireSaveAcknowledgement(LiteLlmAdminAdapter.Response response){
        requireNativeSuccess(response);if(!Boolean.TRUE.equals(decode(response.body()).get("success")))throw unknown();
    }
    /** An ingress/router rejection is not a native DB miss and must never enable POST creation. */
    private boolean nativeMissing(LiteLlmAdminAdapter.Response response,String message){
        if(response.status()!=404)return false;var row=decode(response.body());
        return row.get("error") instanceof Map<?,?> error && message.equals(error.get("message")) && "404".equals(String.valueOf(error.get("code")));
    }
    private static void requireNativeSuccess(LiteLlmAdminAdapter.Response response){
        if(response.status()>=400 && response.status()<500)throw new EnterpriseException("NATIVE_CREDENTIAL_REJECTED",502,
            "原生凭据接口拒绝请求（HTTP "+response.status()+"），请核对权限、参数或已有凭据后重新保存",Map.of("nativeStatus",response.status()));
        if(response.status()!=200)throw unknown();
    }
    private static void validateSecret(char[] apiKey){
        if(apiKey==null || apiKey.length==0 || apiKey.length>8192)throw AiJson.invalid();
        ByteBuffer validation=null;
        try{validation=StandardCharsets.UTF_8.newEncoder().onMalformedInput(CodingErrorAction.REPORT).encode(CharBuffer.wrap(apiKey));}
        catch(CharacterCodingException failure){throw AiJson.invalid();}
        finally{if(validation!=null && validation.hasArray())Arrays.fill(validation.array(),(byte)0);}
    }

    /** First supported profile requires a complete api_key. KEEP/partial replacement must be resolved before this API, without a Java secret store. */
    public WriteAcknowledgement createApiKey(Reference reference,char[] apiKey){
        if(reference==null)throw AiJson.invalid();validateSecret(apiKey);
        // The transport clears its encoded request buffer. The caller owns and clears the original character buffer.
        var body=Map.of("credential_name",reference.name(),"credential_values",Map.of("api_key",new String(apiKey)),"credential_info",reference.metadata());
        var response=exchange("POST","/credentials",json.write(body));
        try {if(response.status()!=200 || !Boolean.TRUE.equals(decode(response.body()).get("success")))throw unknown();
            return new WriteAcknowledgement(reference,clock.instant());
        }finally{Arrays.fill(response.body(),(byte)0);}
    }
    /** A 404 is only a local observation; never proof that an unknown original POST did not execute. */
    public Optional<Observation> lookup(Reference reference){
        if(reference==null)throw AiJson.invalid();var response=exchange("GET","/credentials/by_name/"+reference.name(),null);
        try {
            if(response.status()==404)return Optional.empty();if(response.status()!=200)throw unknown();var row=decode(response.body());
            if(!reference.name().equals(row.get("credential_name")) || !"db".equals(row.get("source")) || !reference.metadata().equals(row.get("credential_info"))
                || !(row.get("credential_values") instanceof Map<?,?> fields) || !fields.keySet().equals(Set.of("api_key")))throw unknown();
            return Optional.of(new Observation(reference,List.of("api_key"),clock.instant()));
        }finally{Arrays.fill(response.body(),(byte)0);}
    }
    /** Caller must hold a retirement claim that excludes all current, candidate and in-flight references. */
    public DeleteAcknowledgement delete(Reference reference){
        if(lookup(reference).isEmpty())throw unknown();var response=exchange("DELETE","/credentials/"+reference.name(),null);Instant acknowledged;
        try {if(response.status()!=200 || !Boolean.TRUE.equals(decode(response.body()).get("success")))throw unknown();acknowledged=clock.instant();}
        finally{Arrays.fill(response.body(),(byte)0);}
        return new DeleteAcknowledgement(reference,acknowledged,lookup(reference).isEmpty());
    }
    private LiteLlmAdminAdapter.Response exchange(String method,String path,String body){
        try{return transport.exchange(method,path,body);}catch(EnterpriseException unavailable){throw unknown();}
    }
    private Map<String,Object> decode(byte[] body){try{return transport.decode(body);}catch(RuntimeException invalid){throw unknown();}}
    private static EnterpriseException unknown(){return new EnterpriseException("NATIVE_RESULT_UNKNOWN",503,"原生凭据结果尚未核验，不能重复发送写入");}
}
