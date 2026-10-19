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
import java.util.*;

/** Isolated temporary Redis holds only authenticated ciphertext. PG owns identity, original expiry and one-use consumption. */
public final class GatewayCredentialDeliveryStore {
    public record Context(String deliveryId,String credentialId,String sessionRef,String executionInstanceId,String fingerprint,Instant expiresAt) {
        public Context {AiJson.uuid(deliveryId);AiJson.uuid(credentialId);AiJson.uuid(sessionRef);AiJson.uuid(executionInstanceId);
            if(fingerprint==null || !fingerprint.matches("[0-9a-f]{64}") || expiresAt==null)throw AiJson.invalid();}
        byte[] aad(){return ("DW_NATIVE_DELIVERY_V1\n"+deliveryId+"\n"+credentialId+"\n"+sessionRef+"\n"+executionInstanceId+"\n"+fingerprint+"\n"+expiresAt).getBytes(StandardCharsets.US_ASCII);}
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
            Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");cipher.init(Cipher.ENCRYPT_MODE,key,new GCMParameterSpec(128,nonce));cipher.updateAAD(context.aad());byte[] encrypted=cipher.doFinal(plaintext);
            byte[] envelope=new byte[1+nonce.length+encrypted.length];envelope[0]=1;System.arraycopy(nonce,0,envelope,1,nonce.length);System.arraycopy(encrypted,0,envelope,13,encrypted.length);
            String encoded=Base64.getEncoder().encodeToString(envelope);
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
            byte[] envelope=Base64.getDecoder().decode(encoded);if(envelope.length<32 || envelope[0]!=1)throw unavailable();
            Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");cipher.init(Cipher.DECRYPT_MODE,key,new GCMParameterSpec(128,Arrays.copyOfRange(envelope,1,13)));cipher.updateAAD(context.aad());
            plaintext=cipher.doFinal(envelope,13,envelope.length-13);
            if(!context.expiresAt().isAfter(Instant.now()) || !org.dromara.web.enterprise.integration.AiContentHash.sha256(plaintext).equals(context.fingerprint()))throw unavailable();
            material=new char[plaintext.length];for(int i=0;i<plaintext.length;i++)material[i]=(char)(plaintext[i]&255);
            byte[] validated=bytes(material);Arrays.fill(validated,(byte)0);returned=true;return material;
        }catch(EnterpriseException failure){throw failure;}catch(Exception ignored){throw unavailable();}finally{if(plaintext!=null)Arrays.fill(plaintext,(byte)0);if(material!=null && !returned)Arrays.fill(material,'\0');}
    }
    public void delete(String deliveryId){external();AiJson.uuid(deliveryId);try{redis.getBucket(name(deliveryId),StringCodec.INSTANCE).delete();}catch(Exception ignored){throw unavailable();}}
    private static byte[] bytes(char[] material){
        if(material==null || material.length<19 || material.length>259 || material[0]!='s' || material[1]!='k' || material[2]!='-')throw unavailable();
        for(char c:material)if(c>127 || !(c>='a' && c<='z' || c>='A' && c<='Z' || c>='0' && c<='9' || c=='_' || c=='-'))throw unavailable();
        byte[] output=new byte[material.length];for(int i=0;i<material.length;i++)output[i]=(byte)material[i];return output;
    }
    static String name(String id){return "enterprise:ai-native-delivery:"+id;}
    private static void external(){if(TransactionSynchronizationManager.isActualTransactionActive())throw new IllegalStateException("Temporary delivery I/O must stay outside PG transactions");}
    private static EnterpriseException unavailable(){return new EnterpriseException("NATIVE_DELIVERY_UNAVAILABLE",410,"一次性交付已消费、丢失或无法核验");}
}
