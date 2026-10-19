package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.integration.AiJson;
import java.time.*;
import java.nio.*;
import java.nio.charset.*;
import java.util.*;

/** Core 1.106.0 credentials API. Original write ACK and worker-local masked observation are deliberately separate evidence. */
public final class NativeCredentialApiAdapter {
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

    /** First supported profile requires a complete api_key. KEEP/partial replacement must be resolved before this API, without a Java secret store. */
    public WriteAcknowledgement createApiKey(Reference reference,char[] apiKey){
        if(reference==null || apiKey==null || apiKey.length==0 || apiKey.length>8192)throw AiJson.invalid();
        ByteBuffer validation=null;
        try{validation=java.nio.charset.StandardCharsets.UTF_8.newEncoder().onMalformedInput(CodingErrorAction.REPORT).encode(CharBuffer.wrap(apiKey));}
        catch(CharacterCodingException failure){throw AiJson.invalid();}
        finally{if(validation!=null && validation.hasArray())Arrays.fill(validation.array(),(byte)0);}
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
