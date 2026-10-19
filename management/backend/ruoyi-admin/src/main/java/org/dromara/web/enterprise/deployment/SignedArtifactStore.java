package org.dromara.web.enterprise.deployment;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.integration.AiJson;

import java.nio.ByteBuffer;
import java.nio.channels.FileChannel;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.nio.file.attribute.PosixFilePermissions;
import java.security.*;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.locks.ReentrantLock;
import java.util.function.Supplier;
import static java.nio.file.LinkOption.NOFOLLOW_LINKS;
import static java.nio.file.StandardOpenOption.*;

/** Local immutable Ed25519 artifact adapter. The coordinator reads registered refs, never paths or arbitrary download URLs. */
public final class SignedArtifactStore {
    private static final int MAX_BYTES=1_048_576;
    private static final ConcurrentHashMap<Path,ReentrantLock> LOCKS=new ConcurrentHashMap<>();
    private final Path root;
    private final AiJson json;
    private final String currentKeyId;
    private final PrivateKey signingKey;
    private final Map<String,PublicKey> verificationKeys;
    private final Set<String> endpointOrigins;
    public record ArtifactRef(String releaseId,String digest) {
        public ArtifactRef {releaseId=AiJson.uuid(releaseId).toString(); DeploymentLeaseService.identifier(digest,"[0-9a-f]{64}");}
        public String value() {return "artifact:v1:"+releaseId+":"+digest;}
    }
    public record SignedManifest(String algorithm,String keyId,String digest,DeploymentManifest manifest,String signature) { }

    /** The signing key and public trust ring are independent of Web, command and credential encryption keys. */
    public SignedArtifactStore(Path root,AiJson json,String currentKeyId,PrivateKey signingKey,Map<String,PublicKey> verificationKeys,Set<String> endpointOrigins) {
        if(root==null || !root.isAbsolute() || !root.normalize().equals(root) || root.getNameCount()<2) throw unavailable();
        this.root=root; this.json=Objects.requireNonNull(json); this.currentKeyId=currentKeyId; this.signingKey=signingKey;
        this.verificationKeys=Map.copyOf(verificationKeys); this.endpointOrigins=Set.copyOf(endpointOrigins);
        this.verificationKeys.keySet().forEach(id -> DeploymentLeaseService.identifier(id,"[A-Za-z0-9._-]{1,64}"));
    }

    /** Same release and canonical content returns the original artifact, including its original signing key. */
    public ArtifactRef put(DeploymentManifest manifest) {
        requireOutsideTransaction(); if(manifest==null) throw AiJson.invalid();
        manifest.validate(endpointOrigins); byte[] payload=canonical(manifest); String digest=sha(payload);
        return locked(()-> {
            ArtifactRef ref=new ArtifactRef(manifest.releaseId(),digest); Path target=path(ref.releaseId());
            if(Files.exists(target,NOFOLLOW_LINKS)) {
                SignedManifest prior=readLocked(ref.releaseId());
                if(!prior.digest().equals(digest)) throw new EnterpriseException("ARTIFACT_CONTENT_CONFLICT",409,"同一发布制品编号不能覆盖为不同内容");
                return ref;
            }
            if(currentKeyId==null || signingKey==null || !verificationKeys.containsKey(currentKeyId))
                throw new EnterpriseException("ARTIFACT_KEY_UNAVAILABLE",503,"制品签名密钥尚不可用");
            SignedManifest document=new SignedManifest("Ed25519",currentKeyId,digest,manifest,sign(signedBytes(currentKeyId,digest,payload)));
            verify(document); byte[] bytes=json.write(document).getBytes(StandardCharsets.UTF_8); if(bytes.length>MAX_BYTES) throw AiJson.invalid();
            persist(target,bytes); SignedManifest committed=readLocked(ref.releaseId());
            if(!committed.digest().equals(digest)) throw integrity(); return ref;
        });
    }
    /** Verifies signature, original key, content digest, typed fields and the deployment-owned endpoint allowlist. */
    public SignedManifest read(ArtifactRef ref) {
        requireOutsideTransaction(); return locked(()-> {
            SignedManifest document=readLocked(ref.releaseId()); if(!document.digest().equals(ref.digest())) throw integrity(); return document;
        });
    }
    private SignedManifest readLocked(String releaseId) {
        Path path=path(releaseId);
        try {
            if(!Files.isRegularFile(path,NOFOLLOW_LINKS) || Files.isSymbolicLink(path) || Files.size(path)>MAX_BYTES) throw integrity();
            if(!Files.getPosixFilePermissions(path,NOFOLLOW_LINKS).equals(PosixFilePermissions.fromString("rw-------"))) throw integrity();
            byte[] bytes;
            try(var channel=FileChannel.open(path,READ,NOFOLLOW_LINKS)) {
                if(channel.size()>MAX_BYTES) throw integrity(); var buffer=ByteBuffer.allocate((int)channel.size());
                while(buffer.hasRemaining()) if(channel.read(buffer)<0) throw integrity(); bytes=buffer.array();
            }
            SignedManifest document=json.read(new String(bytes,StandardCharsets.UTF_8),SignedManifest.class);
            if(document.manifest()==null || !releaseId.equals(document.manifest().releaseId())) throw integrity(); verify(document); return document;
        }catch(EnterpriseException failure){throw failure;}catch(Exception failure){throw integrity();}
    }
    private void verify(SignedManifest document) {
        try {
            if(!"Ed25519".equals(document.algorithm()) || document.keyId()==null || document.signature()==null || document.manifest()==null) throw integrity();
            PublicKey key=verificationKeys.get(document.keyId()); if(key==null) throw new EnterpriseException("ARTIFACT_KEY_UNAVAILABLE",503,"历史制品验证密钥尚不可用");
            document.manifest().validate(endpointOrigins); byte[] bytes=canonical(document.manifest());
            if(!sha(bytes).equals(document.digest())) throw integrity();
            Signature verifier=Signature.getInstance("Ed25519"); verifier.initVerify(key); verifier.update(signedBytes(document.keyId(),document.digest(),bytes));
            if(!verifier.verify(Base64.getDecoder().decode(document.signature()))) throw integrity();
        }catch(EnterpriseException failure){throw failure;}catch(Exception failure){throw integrity();}
    }
    private String sign(byte[] bytes) {
        try {Signature signer=Signature.getInstance("Ed25519");signer.initSign(signingKey);signer.update(bytes);return Base64.getEncoder().encodeToString(signer.sign());}
        catch(GeneralSecurityException failure){throw unavailable();}
    }
    private static byte[] signedBytes(String keyId,String digest,byte[] payload) {
        byte[] header=("DASWORK_ARTIFACT_V1\0Ed25519\0"+keyId+"\0"+digest+"\0").getBytes(StandardCharsets.UTF_8);
        byte[] result=Arrays.copyOf(header,header.length+payload.length); System.arraycopy(payload,0,result,header.length,payload.length); return result;
    }
    private byte[] canonical(DeploymentManifest manifest) {
        var map=new TreeMap<>(json.map(manifest));
        map.put("routes",manifest.routes().stream().sorted(Comparator.comparing(DeploymentManifest.Route::routeId)).map(json::map).toList());
        return json.write(ordered(map)).getBytes(StandardCharsets.UTF_8);
    }
    private static Object ordered(Object value) {
        if(value instanceof Map<?,?> source) {var result=new TreeMap<String,Object>();source.forEach((key,item)->result.put(key.toString(),ordered(item)));return result;}
        if(value instanceof List<?> source) return source.stream().map(SignedArtifactStore::ordered).toList(); return value;
    }
    private Path path(String releaseId) {return root.resolve(AiJson.uuid(releaseId)+".manifest.json");}
    private <T> T locked(Supplier<T> work) {
        ReentrantLock process=LOCKS.computeIfAbsent(root,ignored -> new ReentrantLock()); process.lock();
        try {
            if(!Files.exists(root,NOFOLLOW_LINKS)) Files.createDirectory(root,PosixFilePermissions.asFileAttribute(PosixFilePermissions.fromString("rwx------")));
            if(!Files.isDirectory(root,NOFOLLOW_LINKS) || !root.equals(root.toRealPath())
                || !Files.getPosixFilePermissions(root,NOFOLLOW_LINKS).equals(PosixFilePermissions.fromString("rwx------"))) throw unavailable();
            Path lock=root.resolve(".lock");
            try {Files.createFile(lock,PosixFilePermissions.asFileAttribute(PosixFilePermissions.fromString("rw-------")));}catch(FileAlreadyExistsException ignored){ }
            if(!Files.isRegularFile(lock,NOFOLLOW_LINKS) || Files.isSymbolicLink(lock)
                || !Files.getPosixFilePermissions(lock,NOFOLLOW_LINKS).equals(PosixFilePermissions.fromString("rw-------"))) throw unavailable();
            try(var channel=FileChannel.open(lock,WRITE,NOFOLLOW_LINKS); var ignored=channel.lock()) {return work.get();}
        }catch(EnterpriseException failure){throw failure;}catch(Exception failure){throw unavailable();}finally{process.unlock();}
    }
    private void persist(Path target,byte[] bytes) {
        Path staging=null;
        try {
            staging=Files.createTempFile(root,".artifact-",".staging",PosixFilePermissions.asFileAttribute(PosixFilePermissions.fromString("rw-------")));
            try(var channel=FileChannel.open(staging,WRITE,NOFOLLOW_LINKS)) {var buffer=ByteBuffer.wrap(bytes);while(buffer.hasRemaining())channel.write(buffer);channel.force(true);}
            // Hard-link publication is atomic and cannot replace an existing immutable target.
            Files.createLink(target,staging);
            try(var directory=FileChannel.open(root,READ)) {directory.force(true);}
        }catch(Exception failure){throw unavailable();}finally{if(staging!=null)try{Files.deleteIfExists(staging);}catch(Exception ignored){ }}
    }
    private static String sha(byte[] bytes) {try{return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));}catch(GeneralSecurityException impossible){throw new IllegalStateException(impossible);}}
    private static void requireOutsideTransaction() {
        if(org.springframework.transaction.support.TransactionSynchronizationManager.isActualTransactionActive()) throw new IllegalStateException("Artifact I/O must run outside the business transaction");
    }
    private static EnterpriseException integrity() {return new EnterpriseException("ARTIFACT_INTEGRITY_FAILED",503,"制品完整性无法核对");}
    private static EnterpriseException unavailable() {return new EnterpriseException("ARTIFACT_STORE_UNAVAILABLE",503,"受控制品存储暂时不可用");}
}
