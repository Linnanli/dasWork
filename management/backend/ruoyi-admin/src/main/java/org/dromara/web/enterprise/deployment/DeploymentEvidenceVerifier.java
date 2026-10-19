package org.dromara.web.enterprise.deployment;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.integration.AiJson;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.time.Instant;
import java.util.*;
import static org.dromara.web.enterprise.deployment.DeploymentLeaseService.*;

/** Independent node/proxy attestations. Verification and canonicalization happen before a PG transaction. */
public final class DeploymentEvidenceVerifier {
    private final AiJson json;
    private final Map<String,PublicKey> nodeKeys,proxyKeys;
    public enum ObservedState { READY, FAILED, UNKNOWN, ABSENT }
    public record Stamp(String eventId,String evidenceRef,String releaseId,String environmentId,String stepId,String workerId,
                        long fence,long servingSetEpoch,String observedAt,String expiresAt) { }
    public record NodeIdentity(String nodeId,String incarnation) implements Comparable<NodeIdentity> {
        @Override public int compareTo(NodeIdentity other) {int result=nodeId.compareTo(other.nodeId);return result==0?incarnation.compareTo(other.incarnation):result;}
    }
    public record NodeEvidence(Stamp stamp,String nodeId,String incarnation,String manifestDigest,Map<String,String> routeDigests,ObservedState state) {
        public NodeEvidence {routeDigests=routeDigests==null?null:Map.copyOf(routeDigests);}
    }
    public record ProxyEvidence(Stamp stamp,String proxyIncarnation,String manifestDigest,List<NodeIdentity> receivers,ObservedState state) {
        public ProxyEvidence {receivers=receivers==null?null:List.copyOf(receivers);}
    }
    public record SignedNode(String keyId,NodeEvidence payload,String signature) { }
    public record SignedProxy(String keyId,ProxyEvidence payload,String signature) { }
    // Private constructors prevent an HTTP handler from passing an unchecked client digest to the authority.
    public static final class VerifiedNode {
        private final SignedNode signed; private final String digest,keyFingerprint;
        private VerifiedNode(SignedNode signed,String digest,String keyFingerprint) {this.signed=signed;this.digest=digest;this.keyFingerprint=keyFingerprint;}
        SignedNode signed() {return signed;} String digest() {return digest;} String keyFingerprint() {return keyFingerprint;}
    }
    public static final class VerifiedProxy {
        private final SignedProxy signed; private final String digest,keyFingerprint;
        private VerifiedProxy(SignedProxy signed,String digest,String keyFingerprint) {this.signed=signed;this.digest=digest;this.keyFingerprint=keyFingerprint;}
        SignedProxy signed() {return signed;} String digest() {return digest;} String keyFingerprint() {return keyFingerprint;}
    }
    public DeploymentEvidenceVerifier(AiJson json,Map<String,PublicKey> nodeKeys,Map<String,PublicKey> proxyKeys) {
        this.json=json;this.nodeKeys=keys(nodeKeys);this.proxyKeys=keys(proxyKeys);
    }
    public VerifiedNode verify(SignedNode signed) {
        outsideTransaction();if(signed==null || signed.payload()==null) throw AiJson.invalid();
        var value=signed.payload();validate(value.stamp());identity(new NodeIdentity(value.nodeId(),value.incarnation()));digest(value.manifestDigest());
        if(value.state()==null || value.routeDigests()==null || value.routeDigests().size()>256) throw AiJson.invalid();
        value.routeDigests().forEach((route,hash)-> {identifier(route,"m-[1-9][0-9]{0,18}-r-[1-9][0-9]{0,18}");digest(hash);});
        byte[] bytes=signingBytes("NODE",signed.keyId(),value);verify(nodeKeys,signed.keyId(),signed.signature(),bytes);
        String fingerprint=nodeFingerprint(signed.keyId());return new VerifiedNode(signed,hash(canonical(Map.of("signedContent",new String(bytes,StandardCharsets.UTF_8),"keyFingerprint",fingerprint))),fingerprint);
    }
    public VerifiedProxy verify(SignedProxy signed) {
        outsideTransaction();if(signed==null || signed.payload()==null) throw AiJson.invalid();
        var value=signed.payload();validate(value.stamp());uuid(value.proxyIncarnation());digest(value.manifestDigest());
        if(value.state()==null || value.receivers()==null || value.receivers().size()>64) throw AiJson.invalid();
        value.receivers().forEach(DeploymentEvidenceVerifier::identity);
        if(!value.receivers().equals(value.receivers().stream().distinct().sorted().toList())) throw AiJson.invalid();
        byte[] bytes=signingBytes("PROXY",signed.keyId(),value);verify(proxyKeys,signed.keyId(),signed.signature(),bytes);
        String fingerprint=proxyFingerprint(signed.keyId());return new VerifiedProxy(signed,hash(canonical(Map.of("signedContent",new String(bytes,StandardCharsets.UTF_8),"keyFingerprint",fingerprint))),fingerprint);
    }
    /** Shared signature wire format for the controlled adapter, with separate NODE and PROXY domains. */
    public byte[] signingBytes(String kind,String keyId,Object payload) {
        if(!Set.of("NODE","PROXY").contains(kind)) throw AiJson.invalid();identifier(keyId,"[A-Za-z0-9._-]{1,64}");
        return canonical(Map.of("domain","DASWORK_DEPLOYMENT_"+kind+"_V1","algorithm","Ed25519","keyId",keyId,"payload",payload));
    }
    /** Digest the complete fixed route, including secret version and adapter inputs, rather than only its inference config. */
    public Map<String,String> routeDigests(DeploymentManifest manifest) {
        var result=new TreeMap<String,String>();for(var route:manifest.routes()) result.put(route.routeId(),hash(canonical(route)));return Map.copyOf(result);
    }
    public String contentDigest(Object value) {return hash(canonical(value));}
    boolean trustedNodeKey(String id) {return nodeKeys.containsKey(id);}
    void requireNodeSigner(String id,PrivateKey key) {
        try {
            byte[] probe="DASWORK_NODE_OBSERVER_KEY_V1".getBytes(StandardCharsets.US_ASCII);
            var signer=Signature.getInstance("Ed25519");signer.initSign(key);signer.update(probe);
            verify(nodeKeys,id,Base64.getEncoder().encodeToString(signer.sign()),probe);
        }catch(Exception failure){throw new EnterpriseException("NODE_OBSERVER_CONFIGURATION_UNAVAILABLE",503,"节点观察器独立签名配置尚不可用");}
    }
    boolean trustedProxyKey(String id) {return proxyKeys.containsKey(id);}
    void requireProxySigner(String id,PrivateKey key) {
        try {
            byte[] probe="DASWORK_PROXY_OBSERVER_KEY_V1".getBytes(StandardCharsets.US_ASCII);
            var signer=Signature.getInstance("Ed25519");signer.initSign(key);signer.update(probe);
            verify(proxyKeys,id,Base64.getEncoder().encodeToString(signer.sign()),probe);
        }catch(Exception failure){throw new EnterpriseException("PROXY_OBSERVER_CONFIGURATION_UNAVAILABLE",503,"代理观察器独立签名配置尚不可用");}
    }
    String nodeFingerprint(String id) {return hash(nodeKeys.get(id).getEncoded());}
    String proxyFingerprint(String id) {return hash(proxyKeys.get(id).getEncoded());}
    private byte[] canonical(Object value) {return json.write(sort(json.map(value))).getBytes(StandardCharsets.UTF_8);}
    private static Object sort(Object value) {
        if(value instanceof Map<?,?> map) {var result=new TreeMap<String,Object>();map.forEach((key,item)->result.put(key.toString(),sort(item)));return result;}
        if(value instanceof List<?> list) return list.stream().map(DeploymentEvidenceVerifier::sort).toList();return value;
    }
    private static Map<String,PublicKey> keys(Map<String,PublicKey> source) {
        if(source==null || source.isEmpty()) throw new IllegalArgumentException("Evidence trust configuration unavailable");
        source.forEach((id,key)-> {identifier(id,"[A-Za-z0-9._-]{1,64}");if(key==null || !Set.of("EdDSA","Ed25519").contains(key.getAlgorithm())) throw new IllegalArgumentException("Evidence key unavailable");});
        return Map.copyOf(source);
    }
    private static void verify(Map<String,PublicKey> keys,String id,String encoded,byte[] bytes) {
        try {
            PublicKey key=keys.get(id);if(key==null || encoded==null) throw new GeneralSecurityException();
            byte[] signature=Base64.getDecoder().decode(encoded);if(signature.length!=64 || !Base64.getEncoder().encodeToString(signature).equals(encoded)) throw new GeneralSecurityException();
            var verifier=Signature.getInstance("Ed25519");verifier.initVerify(key);verifier.update(bytes);if(!verifier.verify(signature)) throw new GeneralSecurityException();
        }catch(Exception failure){throw new EnterpriseException("DEPLOYMENT_EVIDENCE_UNTRUSTED",401,"节点或代理证据未通过独立身份校验");}
    }
    private static String hash(byte[] bytes) {
        try{return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));}
        catch(GeneralSecurityException impossible){throw new IllegalStateException(impossible);}
    }
    private static void validate(Stamp value) {
        if(value==null) throw AiJson.invalid();uuid(value.eventId());uuid(value.evidenceRef());uuid(value.releaseId());uuid(value.stepId());
        identifier(value.environmentId(),"[a-z][a-z0-9-]{0,63}");identifier(value.workerId(),"[A-Za-z0-9._-]{1,64}");
        if(value.fence()<1 || value.servingSetEpoch()<1) throw AiJson.invalid();
        Instant from=instant(value.observedAt()),until=instant(value.expiresAt());
        if(!until.isAfter(from) || until.isAfter(from.plusSeconds(120))) throw AiJson.invalid();
    }
    static Instant instant(String value) {
        try{Instant result=Instant.parse(value);if(!result.toString().equals(value)) throw AiJson.invalid();return result;}
        catch(RuntimeException invalid){throw AiJson.invalid();}
    }
    static void identity(NodeIdentity value) {if(value==null) throw AiJson.invalid();identifier(value.nodeId(),"[A-Za-z0-9._-]{1,64}");uuid(value.incarnation());}
    static void uuid(String value) {if(!AiJson.uuid(value).toString().equals(value)) throw AiJson.invalid();}
    private static void digest(String value) {identifier(value,"[0-9a-f]{64}");}
    private static void outsideTransaction() {
        if(org.springframework.transaction.support.TransactionSynchronizationManager.isActualTransactionActive()) throw new IllegalStateException("Verify deployment evidence before acquiring authority locks");
    }
}
