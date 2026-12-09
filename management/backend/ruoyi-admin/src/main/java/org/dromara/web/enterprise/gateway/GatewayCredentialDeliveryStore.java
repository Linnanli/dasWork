package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.integration.AiJson;
import org.redisson.api.RedissonClient;
import org.redisson.client.codec.StringCodec;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import javax.crypto.Cipher;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.time.*;
import java.time.temporal.ChronoUnit;
import java.util.*;

/** Isolated Redis holds authenticated ciphertext. PG owns identity and original expiry for each delivery contract. */
public final class GatewayCredentialDeliveryStore {
    public record Context(String deliveryId,String credentialId,String sessionRef,String executionInstanceId,String fingerprint,Instant expiresAt) {
        public Context {
            AiJson.uuid(deliveryId);AiJson.uuid(credentialId);AiJson.uuid(sessionRef);AiJson.uuid(executionInstanceId);
            if(fingerprint==null || !fingerprint.matches("[0-9a-f]{64}") || expiresAt==null)throw AiJson.invalid();
            // Issuance and claim must authenticate the same persisted deadline.
            expiresAt = expiresAt.truncatedTo(ChronoUnit.MICROS);
        }
        byte[] aad(){return ("DW_NATIVE_DELIVERY_V1\n"+deliveryId+"\n"+credentialId+"\n"+sessionRef+"\n"+executionInstanceId+"\n"+fingerprint+"\n"+expiresAt).getBytes(StandardCharsets.US_ASCII);}
    }
    /** Repeated delivery is bound to both original deadlines and never extends either of them. */
    public record SessionContext(String sessionRef,String fingerprint,Instant nativeExpiresAt,Instant sessionExpiresAt) {
        public SessionContext {
            AiJson.uuid(sessionRef);
            if(fingerprint==null || !fingerprint.matches("[0-9a-f]{64}") || nativeExpiresAt==null || sessionExpiresAt==null)throw AiJson.invalid();
        }
        public Instant expiresAt(){return nativeExpiresAt.isBefore(sessionExpiresAt)?nativeExpiresAt:sessionExpiresAt;}
        byte[] aad(){return ("DW_SESSION_KEY_DELIVERY_V1\n"+sessionRef+"\n"+fingerprint+"\n"+nativeExpiresAt+"\n"+sessionExpiresAt).getBytes(StandardCharsets.US_ASCII);}
    }
    public static final class PreparedSession {
        private final SessionContext context;private final String encoded;
        private PreparedSession(SessionContext context,String encoded){this.context=context;this.encoded=encoded;}
        public String ciphertextHash(){return org.dromara.web.enterprise.integration.AiContentHash.sha256(encoded.getBytes(StandardCharsets.US_ASCII));}
        @Override public String toString(){return "PreparedSession[encrypted]";}
    }
    private final RedissonClient redis;private final SecretKeySpec key;private final SecureRandom random=new SecureRandom();
    public GatewayCredentialDeliveryStore(RedissonClient redis,byte[] encryptionKey) {
        if(redis==null || encryptionKey==null || encryptionKey.length!=32)throw AiJson.invalid();this.redis=redis;this.key=new SecretKeySpec(encryptionKey,"AES");
    }
    /** Set once outside PG. Replays cannot replace a copy or extend its original expiry. Returns a ciphertext digest only. */
    public String publish(Context context,char[] material) {
        external();byte[] plaintext=bytes(material);byte[] nonce=new byte[12];random.nextBytes(nonce);
        try {
            Duration remaining=Duration.between(Instant.now(),context.expiresAt());if(remaining.isNegative() || remaining.isZero() || remaining.compareTo(Duration.ofSeconds(31))>0)throw unavailable();
            String encoded=seal(context.aad(),plaintext,nonce);
            if(!redis.<String>getBucket(name(context.deliveryId()),StringCodec.INSTANCE).setIfAbsent(encoded,remaining))throw unavailable();
            return org.dromara.web.enterprise.integration.AiContentHash.sha256(encoded.getBytes(StandardCharsets.US_ASCII));
        }catch(EnterpriseException failure){throw failure;}catch(Exception ignored){throw unavailable();}finally{Arrays.fill(plaintext,(byte)0);}
    }
    /** PG must have irreversibly committed CLAIMING before this atomic GETDEL. A failed confirmation never restores plaintext. */
    public char[] take(Context context,String ciphertextHash) {
        external();byte[] plaintext=null;char[] material=null;boolean returned=false;
        try {
            String encoded=redis.<String>getBucket(name(context.deliveryId()),StringCodec.INSTANCE).getAndDelete();
            if(encoded==null || encoded.length()>1600 || !org.dromara.web.enterprise.integration.AiContentHash.sha256(encoded.getBytes(StandardCharsets.US_ASCII)).equals(ciphertextHash))throw unavailable();
            plaintext=open(context.aad(),encoded);
            if(!context.expiresAt().isAfter(Instant.now()) || !org.dromara.web.enterprise.integration.AiContentHash.sha256(plaintext).equals(context.fingerprint()))throw unavailable();
            material=new char[plaintext.length];for(int i=0;i<plaintext.length;i++)material[i]=(char)(plaintext[i]&255);
            byte[] validated=bytes(material);Arrays.fill(validated,(byte)0);returned=true;return material;
        }catch(EnterpriseException failure){throw failure;}catch(Exception ignored){throw unavailable();}finally{if(plaintext!=null)Arrays.fill(plaintext,(byte)0);if(material!=null && !returned)Arrays.fill(material,'\0');}
    }
    public void delete(String deliveryId){external();AiJson.uuid(deliveryId);try{redis.getBucket(name(deliveryId),StringCodec.INSTANCE).delete();}catch(Exception ignored){throw unavailable();}}

    /** Prepare before PG reserves the ciphertext hash; plaintext never enters the prepared object. */
    public PreparedSession prepareSession(SessionContext context,char[] material){
        external();if(context==null)throw AiJson.invalid();byte[] plaintext=null,nonce=new byte[12];random.nextBytes(nonce);
        try{
            plaintext=bytes(material);
            if(!context.expiresAt().isAfter(Instant.now()) || !org.dromara.web.enterprise.integration.AiContentHash.sha256(plaintext).equals(context.fingerprint()))throw sessionUnavailable();
            return new PreparedSession(context,seal(context.aad(),plaintext,nonce));
        }catch(Exception failure){throw sessionUnavailable();}finally{if(plaintext!=null)Arrays.fill(plaintext,(byte)0);}
    }
    /** PG must already hold this exact hash. No retry overwrites the copy or refreshes its TTL. */
    public void publishSession(PreparedSession prepared){
        external();if(prepared==null)throw AiJson.invalid();
        try{
            Duration remaining=Duration.between(Instant.now(),prepared.context.expiresAt());
            if(remaining.isNegative() || remaining.isZero() || !redis.<String>getBucket(sessionName(prepared.context.sessionRef()),StringCodec.INSTANCE)
                .setIfAbsent(prepared.encoded,remaining))throw sessionUnavailable();
        }catch(Exception failure){throw sessionUnavailable();}
    }
    /** The caller must recheck the live Java session after this external read and before returning the secret. */
    public char[] readSession(SessionContext context,String ciphertextHash){
        external();if(context==null || ciphertextHash==null || !ciphertextHash.matches("[0-9a-f]{64}"))throw AiJson.invalid();
        byte[] plaintext=null;char[] material=null;boolean returned=false;
        try{
            if(!context.expiresAt().isAfter(Instant.now()))throw sessionUnavailable();
            String encoded=redis.<String>getBucket(sessionName(context.sessionRef()),StringCodec.INSTANCE).get();
            if(encoded==null || encoded.length()>1600 || !org.dromara.web.enterprise.integration.AiContentHash.sha256(encoded.getBytes(StandardCharsets.US_ASCII)).equals(ciphertextHash))throw sessionUnavailable();
            plaintext=open(context.aad(),encoded);
            if(!context.expiresAt().isAfter(Instant.now()) || !org.dromara.web.enterprise.integration.AiContentHash.sha256(plaintext).equals(context.fingerprint()))throw sessionUnavailable();
            material=new char[plaintext.length];for(int i=0;i<plaintext.length;i++)material[i]=(char)(plaintext[i]&255);
            byte[] checked=bytes(material);Arrays.fill(checked,(byte)0);returned=true;return material;
        }catch(Exception failure){throw sessionUnavailable();}finally{if(plaintext!=null)Arrays.fill(plaintext,(byte)0);if(material!=null && !returned)Arrays.fill(material,'\0');}
    }
    public void deleteSession(String sessionRef){external();AiJson.uuid(sessionRef);try{redis.getBucket(sessionName(sessionRef),StringCodec.INSTANCE).delete();}catch(Exception failure){throw sessionUnavailable();}}
    /** A tombstone excludes a delayed setIfAbsent publication until the original delivery deadline. */
    public void revokeSession(String sessionRef,Instant expiresAt){
        external();AiJson.uuid(sessionRef);if(expiresAt==null)throw AiJson.invalid();
        try{
            var bucket=redis.<String>getBucket(sessionName(sessionRef),StringCodec.INSTANCE);
            Duration remaining=Duration.between(Instant.now(),expiresAt);
            if(remaining.isNegative()||remaining.isZero())bucket.delete();
            else bucket.set("REVOKED",remaining);
        }catch(Exception failure){throw sessionUnavailable();}
    }
    static String sessionName(String id){return "enterprise:ai-session-key:"+id;}

    private String seal(byte[] aad,byte[] plaintext,byte[] nonce)throws java.security.GeneralSecurityException{
        Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");cipher.init(Cipher.ENCRYPT_MODE,key,new GCMParameterSpec(128,nonce));cipher.updateAAD(aad);byte[] encrypted=cipher.doFinal(plaintext);
        byte[] envelope=new byte[1+nonce.length+encrypted.length];envelope[0]=1;System.arraycopy(nonce,0,envelope,1,nonce.length);System.arraycopy(encrypted,0,envelope,13,encrypted.length);
        return Base64.getEncoder().encodeToString(envelope);
    }
    private byte[] open(byte[] aad,String encoded)throws java.security.GeneralSecurityException{
        byte[] envelope=Base64.getDecoder().decode(encoded);if(envelope.length<32 || envelope[0]!=1)throw unavailable();
        Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");cipher.init(Cipher.DECRYPT_MODE,key,new GCMParameterSpec(128,Arrays.copyOfRange(envelope,1,13)));cipher.updateAAD(aad);
        return cipher.doFinal(envelope,13,envelope.length-13);
    }
    private static byte[] bytes(char[] material){
        if(material==null || material.length<19 || material.length>259 || material[0]!='s' || material[1]!='k' || material[2]!='-')throw unavailable();
        for(char c:material)if(c>127 || !(c>='a' && c<='z' || c>='A' && c<='Z' || c>='0' && c<='9' || c=='_' || c=='-'))throw unavailable();
        byte[] output=new byte[material.length];for(int i=0;i<material.length;i++)output[i]=(byte)material[i];return output;
    }
    static String name(String id){return "enterprise:ai-native-delivery:"+id;}
    private static void external(){if(TransactionSynchronizationManager.isActualTransactionActive())throw new IllegalStateException("Temporary delivery I/O must stay outside PG transactions");}
    private static EnterpriseException unavailable(){return new EnterpriseException("NATIVE_DELIVERY_UNAVAILABLE",410,"一次性交付已消费、丢失或无法核验");}
    private static EnterpriseException sessionUnavailable(){return new EnterpriseException("SESSION_KEY_DELIVERY_UNAVAILABLE",503,"原会话 Key 交付副本丢失、失效或无法核验");}
}
