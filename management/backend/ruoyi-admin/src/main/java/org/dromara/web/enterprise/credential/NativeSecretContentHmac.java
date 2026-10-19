package org.dromara.web.enterprise.credential;

import org.dromara.web.enterprise.command.CommandDigest;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.*;
import java.nio.charset.*;
import java.security.*;
import java.util.*;

/** Native-only irreversible content proof. Its key ring and canonical form never reuse legacy command/volume stamps. */
@Component
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class NativeSecretContentHmac {
    public static final String ALGORITHM="HMAC_SHA256",CANONICAL="NATIVE_SECRET_CONTENT_V1";
    public enum Action { KEEP, REPLACE, DELETE }
    public record FieldPlan(String name,Action action) {
        public FieldPlan {if(name==null || !name.matches("[A-Za-z][A-Za-z0-9_]{0,63}") || action==null)throw AiJson.invalid();}
    }
    /** All identities are the original intent, including during recovery by a different current administrator. */
    public record Intent(long enterpriseId,long actorId,String originCommandId,String operationId,long providerId,long credentialVersion,
                         Long baseCredentialVersion,String expectedVersion,String previewId,List<FieldPlan> fields) {
        public Intent {
            if(enterpriseId!=1 || actorId<1 || providerId<1 || credentialVersion<1 || baseCredentialVersion!=null && baseCredentialVersion<1
                || fields==null || fields.isEmpty() || fields.size()>32)throw AiJson.invalid();
            originCommandId=AiJson.uuid(originCommandId).toString();operationId=AiJson.uuid(operationId).toString();previewId=AiJson.uuid(previewId).toString();AiJson.version(expectedVersion,false);
            var ordered=new TreeMap<String,FieldPlan>();for(var field:fields)if(field==null || ordered.putIfAbsent(field.name(),field)!=null)throw AiJson.invalid();
            fields=List.copyOf(ordered.values());
        }
    }
    public record Stamp(String hash,String keyId,String algorithm,String canonicalVersion) {
        @Override public String toString(){return "NativeSecretStamp[keyId="+keyId+",content=<redacted>]";}
    }
    /** Owns only a short-lived copy. It is never accepted by ordinary command/outbox serialization. */
    public static final class Input implements AutoCloseable {
        private final Map<String,char[]> values;private boolean closed;
        public Input(Map<String,char[]> input){
            if(input==null || input.isEmpty() || input.size()>32)throw AiJson.invalid();var copy=new TreeMap<String,char[]>();
            try {for(var entry:input.entrySet()){
                String name=entry.getKey();char[] value=entry.getValue();
                if(name==null || !name.matches("[A-Za-z][A-Za-z0-9_]{0,63}") || value==null || value.length==0 || value.length>8192)throw AiJson.invalid();
                copy.put(name,value.clone());
            }}catch(RuntimeException failure){copy.values().forEach(value->Arrays.fill(value,'\0'));throw failure;}
            values=Collections.unmodifiableMap(copy);
        }
        /** Gives the winning sender a disposable copy; failures also clear it. No durable handoff is supported. */
        public void useValue(String name,java.util.function.Consumer<char[]> consumer){
            if(closed || consumer==null || !values.containsKey(name))throw AiJson.invalid();char[] material=values.get(name).clone();
            try{consumer.accept(material);}finally{Arrays.fill(material,'\0');}
        }
        @Override public void close(){values.values().forEach(value->Arrays.fill(value,'\0'));closed=true;}
        @Override public String toString(){return "NativeSecretInput[values=<redacted>]";}
    }
    private final String current;private final Map<String,byte[]> keys;private final boolean valid;
    /** A dedicated configuration namespace; JWT, command keys and the legacy secret-volume key ring are never fallbacks. */
    public NativeSecretContentHmac(@Value("${enterprise.native-secret-content.current-key-id:}") String current,
                                   @Value("${enterprise.native-secret-content.keys:}") String entries){
        this.current=current;var parsed=new HashMap<String,byte[]>();boolean ok=true;
        try {if(!entries.isBlank())for(String entry:entries.split(",",-1)){
            String[] pair=entry.split(":",-1);if(pair.length!=2 || !id(pair[0]))throw new IllegalArgumentException();
            byte[] key=Base64.getDecoder().decode(pair[1]);if(key.length<32 || parsed.putIfAbsent(pair[0],key)!=null){Arrays.fill(key,(byte)0);throw new IllegalArgumentException();}
        }}catch(RuntimeException failure){parsed.values().forEach(key->Arrays.fill(key,(byte)0));parsed.clear();ok=false;}
        keys=Collections.unmodifiableMap(parsed);valid=ok;
    }
    /** Local configuration only; does not expose key ids or validate any submitted secret. */
    public boolean createConfigured(){return valid && id(current) && keys.containsKey(current);}
    public boolean verificationConfigured(){return valid && !keys.isEmpty();}
    public Stamp create(Intent intent,Input input){if(!id(current))throw CommandDigest.unavailable();return new Stamp(hash(intent,input,current,ALGORITHM,CANONICAL),current,ALGORITHM,CANONICAL);}
    public void verify(Intent intent,Input input,Stamp original){
        if(original==null || original.hash()==null || !original.hash().matches("[0-9a-f]{64}"))throw CommandDigest.unavailable();
        String actual=hash(intent,input,original.keyId(),original.algorithm(),original.canonicalVersion());
        if(!MessageDigest.isEqual(HexFormat.of().parseHex(actual),HexFormat.of().parseHex(original.hash())))throw CommandDigest.conflict();
    }
    private String hash(Intent intent,Input input,String keyId,String algorithm,String canonical){
        if(!valid || !id(keyId) || !keys.containsKey(keyId) || !ALGORITHM.equals(algorithm) || !CANONICAL.equals(canonical))throw CommandDigest.unavailable();
        if(intent==null || input==null || input.closed)throw AiJson.invalid();
        var required=new TreeSet<String>();intent.fields().stream().filter(field->field.action()==Action.REPLACE).forEach(field->required.add(field.name()));
        if(!required.equals(input.values.keySet()))throw AiJson.invalid();
        try {
            Mac mac=Mac.getInstance("HmacSHA256");mac.init(new SecretKeySpec(keys.get(keyId),"HmacSHA256"));
            part(mac,"DASWORK_NATIVE_SECRET_CONTENT");part(mac,CANONICAL);part(mac,"LITELLM_NATIVE_V1");
            part(mac,String.valueOf(intent.enterpriseId()));part(mac,String.valueOf(intent.actorId()));part(mac,intent.originCommandId());part(mac,intent.operationId());
            part(mac,String.valueOf(intent.providerId()));part(mac,String.valueOf(intent.credentialVersion()));
            part(mac,intent.baseCredentialVersion()==null?null:String.valueOf(intent.baseCredentialVersion()));part(mac,intent.expectedVersion());part(mac,intent.previewId());
            length(mac,intent.fields().size());
            for(var field:intent.fields()){
                part(mac,field.name());part(mac,field.action().name());char[] value=input.values.get(field.name());
                if(value==null){length(mac,-1);continue;}
                ByteBuffer encoded=null;
                try {
                    encoded=StandardCharsets.UTF_8.newEncoder().onMalformedInput(CodingErrorAction.REPORT).onUnmappableCharacter(CodingErrorAction.REPORT).encode(CharBuffer.wrap(value));
                    if(encoded.remaining()>32768)throw AiJson.invalid();length(mac,encoded.remaining());mac.update(encoded);
                }catch(CharacterCodingException failure){throw AiJson.invalid();}
                finally{if(encoded!=null && encoded.hasArray())Arrays.fill(encoded.array(),(byte)0);}
            }
            return HexFormat.of().formatHex(mac.doFinal());
        }catch(GeneralSecurityException failure){throw CommandDigest.unavailable();}
    }
    private static void part(Mac mac,String value){if(value==null){length(mac,-1);return;}byte[] bytes=value.getBytes(StandardCharsets.UTF_8);length(mac,bytes.length);mac.update(bytes);}
    private static void length(Mac mac,int value){mac.update(ByteBuffer.allocate(4).putInt(value).array());}
    private static boolean id(String value){return value!=null && value.matches("[A-Za-z0-9._-]{1,64}");}
}
