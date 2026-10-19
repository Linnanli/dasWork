package org.dromara.web.enterprise.execution;

import org.dromara.web.enterprise.EnterpriseException;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.security.spec.X509EncodedKeySpec;
import java.util.*;

/** EXECUTION_PROOF_V1: canonical bytes shared with Main, using only Ed25519/SPKI and SHA-256. */
public final class ExecutionProof {
    public static final String PROFILE="EXECUTION_PROOF_V1";
    public static final String PATH="/desktop/ai/instances/registrations";
    private ExecutionProof() { }

    public static PublicKey key(String value) {
        try {
            byte[] bytes=Base64.getDecoder().decode(value);
            if(bytes.length!=44 || !Base64.getEncoder().encodeToString(bytes).equals(value)) throw invalid();
            PublicKey key=KeyFactory.getInstance("Ed25519").generatePublic(new X509EncodedKeySpec(bytes));
            if(!Arrays.equals(bytes,key.getEncoded())) throw invalid();
            return key;
        } catch(GeneralSecurityException | IllegalArgumentException | NullPointerException malformed) { throw invalid(); }
    }
    public static String fingerprint(String publicKey) { return hash(key(publicKey).getEncoded()); }
    public static String bodyHash(String challengeId) {
        return hash(("{\"schemaVersion\":1,\"challengeId\":\""+challengeId+"\"}").getBytes(StandardCharsets.US_ASCII));
    }
    public static byte[] payload(String challengeId,String requestId,String instanceId,String sessionRef,String enterpriseId,
        String keyFingerprint,String nonce,String issuedAt,String expiresAt) {
        return String.join("\n",PROFILE,"POST",PATH,bodyHash(challengeId),nonce,issuedAt,expiresAt,
            enterpriseId,sessionRef,instanceId,keyFingerprint,challengeId,requestId,"").getBytes(StandardCharsets.US_ASCII);
    }
    public static void verify(String publicKey,byte[] payload,String encodedSignature) {
        try {
            byte[] bytes=Base64.getDecoder().decode(encodedSignature);
            if(bytes.length!=64 || !Base64.getEncoder().encodeToString(bytes).equals(encodedSignature)) throw invalid();
            Signature signature=Signature.getInstance("Ed25519");signature.initVerify(key(publicKey));signature.update(payload);
            if(!signature.verify(bytes)) throw invalid();
        } catch(GeneralSecurityException | IllegalArgumentException | NullPointerException malformed) { throw invalid(); }
    }
    public static String hash(byte[] bytes) {
        try { return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes)); }
        catch(NoSuchAlgorithmException impossible) { throw new IllegalStateException("SHA-256 unavailable"); }
    }
    private static EnterpriseException invalid() { return new EnterpriseException("INSTANCE_PROOF_INVALID",400,"执行实例签名或公钥无效"); }
}
