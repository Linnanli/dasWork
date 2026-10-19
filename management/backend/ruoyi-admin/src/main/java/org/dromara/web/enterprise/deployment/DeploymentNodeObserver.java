package org.dromara.web.enterprise.deployment;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.AiJson;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.channels.FileChannel;
import java.nio.file.*;
import java.nio.file.attribute.PosixFilePermissions;
import java.security.*;
import java.security.spec.PKCS8EncodedKeySpec;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.locks.ReentrantLock;
import static java.nio.file.LinkOption.NOFOLLOW_LINKS;
import static java.nio.file.StandardOpenOption.*;
import static org.dromara.web.enterprise.deployment.DeploymentEvidenceVerifier.*;

/** Host-owned NODE observer. It signs only its own fresh Docker readback, never a caller-supplied ready flag or digest. */
public final class DeploymentNodeObserver {
    private static final ConcurrentHashMap<Path,ReentrantLock> LOCKS=new ConcurrentHashMap<>();
    private final Path root;private final String keyId;private final PrivateKey key;private final AiJson json;
    private final EnterpriseStore store;private final ServingSetService serving;private final DeploymentEvidenceVerifier verifier;private final DockerPackageLoader loader;
    private record Context(DeploymentLeaseService.Lease lease,long epoch,Instant now) { }
    private record Intent(String leaseId,String releaseId,String environmentId,String stepId,String workerId,long fence,long epoch,
                          ServingSetService.Target target,String evidenceRef) { }
    public DeploymentNodeObserver(Path root,String keyId,Path keyFile,AiJson json,EnterpriseStore store,ServingSetService serving,
                                  DeploymentEvidenceVerifier verifier,DockerPackageLoader loader) {
        try {
            directory(root);secure(keyFile);if(Files.size(keyFile)>8192) throw new IOException();
            byte[] encoded=Files.readAllBytes(keyFile);
            try{key=KeyFactory.getInstance("Ed25519").generatePrivate(new PKCS8EncodedKeySpec(encoded));}finally{Arrays.fill(encoded,(byte)0);}
            verifier.requireNodeSigner(keyId,key);this.root=root;this.keyId=keyId;this.json=json;this.store=store;this.serving=serving;this.verifier=verifier;this.loader=loader;
        }catch(Exception failure){throw new EnterpriseException("NODE_OBSERVER_CONFIGURATION_UNAVAILABLE",503,"节点观察器持久存储或独立签名配置尚不可用");}
    }
    /** Write evidence durably before returning it. An event retry returns the original bytes, not a second physical observation. */
    public SignedNode probe(DeploymentLoadAuthority.Grant grant,String eventId,String evidenceRef) {
        if(org.springframework.transaction.support.TransactionSynchronizationManager.isActualTransactionActive())
            throw new IllegalStateException("Node observation must run outside the authority transaction");
        if(grant==null) throw AiJson.invalid();uuid(eventId);uuid(evidenceRef);
        if(!keyId.equals(grant.target().keyId())) throw new EnterpriseException("NODE_OBSERVER_IDENTITY_DENIED",403,"节点观察器不能签发另一固定节点身份的证据");
        Path lock=root.resolve(eventId+".lock"),environmentLock=root.resolve("environment-"+grant.lease().environmentId()+".lock");
        var process=LOCKS.computeIfAbsent(lock,p->new ReentrantLock());var environmentProcess=LOCKS.computeIfAbsent(environmentLock,p->new ReentrantLock());process.lock();environmentProcess.lock();
        try {
            writeOnce(lock,new byte[0]);writeOnce(environmentLock,new byte[0]);
            // Order actual observations per environment, so a later fresh failure cannot receive an earlier request timestamp.
            try(var channel=FileChannel.open(lock,WRITE,NOFOLLOW_LINKS);var ignored=channel.lock();
                var environmentChannel=FileChannel.open(environmentLock,WRITE,NOFOLLOW_LINKS);var environmentIgnored=environmentChannel.lock()) {
                var before=context(grant);var lease=before.lease();
                var intent=new Intent(lease.id(),grant.release().id(),lease.environmentId(),lease.stepId(),lease.workerId(),lease.fence(),before.epoch(),grant.target(),evidenceRef);
                Path intentFile=root.resolve(eventId+".intent.json"),resultFile=root.resolve(eventId+".result.json");
                byte[] intentBytes=json.write(intent).getBytes(java.nio.charset.StandardCharsets.UTF_8);
                boolean pending=Files.exists(intentFile,NOFOLLOW_LINKS);writeOnce(intentFile,intentBytes);
                if(Files.exists(resultFile,NOFOLLOW_LINKS)) {
                    var saved=json.read(read(resultFile),SignedNode.class);verifier.verify(saved);var value=saved.payload();var stamp=value.stamp();
                    if(!keyId.equals(saved.keyId()) || !eventId.equals(stamp.eventId()) || !evidenceRef.equals(stamp.evidenceRef())
                        || !intent.releaseId().equals(stamp.releaseId()) || !intent.environmentId().equals(stamp.environmentId())
                        || !intent.stepId().equals(stamp.stepId()) || !intent.workerId().equals(stamp.workerId()) || intent.fence()!=stamp.fence()
                        || intent.epoch()!=stamp.servingSetEpoch() || !intent.target().nodeId().equals(value.nodeId()) || !intent.target().incarnation().equals(value.incarnation())
                        || !grant.release().manifestDigest().equals(value.manifestDigest())) throw conflict();
                    requireFresh(stamp,before.now());var after=context(grant);if(after.epoch()!=before.epoch()) throw conflict();requireFresh(stamp,after.now());return saved;
                }
                if(pending) throw unknown(); // a prior unfinished event is retained; a new physical probe needs a new event ID
                var actual=loader.inspect(grant);var after=context(grant);if(after.epoch()!=before.epoch()) throw conflict();
                Instant expires=before.now().plusSeconds(60);if(lease.until().isBefore(expires)) expires=lease.until();
                var stamp=new Stamp(eventId,evidenceRef,intent.releaseId(),intent.environmentId(),intent.stepId(),intent.workerId(),intent.fence(),intent.epoch(),before.now().toString(),expires.toString());
                requireFresh(stamp,after.now());
                var payload=new NodeEvidence(stamp,actual.nodeId(),actual.incarnation(),actual.manifestDigest(),actual.routeDigests(),actual.ready()?ObservedState.READY:ObservedState.UNKNOWN);
                var signer=Signature.getInstance("Ed25519");signer.initSign(key);signer.update(verifier.signingBytes("NODE",keyId,payload));
                var signed=new SignedNode(keyId,payload,Base64.getEncoder().encodeToString(signer.sign()));verifier.verify(signed);
                writeOnce(resultFile,json.write(signed).getBytes(java.nio.charset.StandardCharsets.UTF_8));return signed;
            }
        }catch(EnterpriseException failure){throw failure;}catch(Exception failure){throw unknown();}finally{environmentProcess.unlock();process.unlock();}
    }
    private Context context(DeploymentLoadAuthority.Grant grant) {
        return store.tx(()-> {
            var lease=grant.requireCurrent();var snapshot=serving.snapshot(lease.environmentId());
            var fingerprint=store.jdbc().queryForObject("select key_fingerprint from enterprise_ai_serving_member where environment_id=? and node_id=? and incarnation=?::uuid",String.class,lease.environmentId(),grant.target().nodeId(),grant.target().incarnation());
            if(!verifier.nodeFingerprint(keyId).equals(fingerprint)) throw conflict();
            return new Context(lease,snapshot.epoch(),EnterpriseStore.instant(store.jdbc().queryForObject("select clock_timestamp()",java.sql.Timestamp.class)));
        });
    }
    private static void requireFresh(Stamp stamp,Instant now) {
        if(instant(stamp.observedAt()).isAfter(now) || !instant(stamp.expiresAt()).isAfter(now))
            throw new EnterpriseException("NODE_OBSERVATION_EXPIRED",409,"原观察事件已过期，须使用新事件重新读取实际节点");
    }
    private static void directory(Path path) throws IOException {
        canonical(path);if(!Files.exists(path,NOFOLLOW_LINKS)) Files.createDirectories(path,PosixFilePermissions.asFileAttribute(PosixFilePermissions.fromString("rwx------")));
        if(!Files.isDirectory(path,NOFOLLOW_LINKS) || !Files.getPosixFilePermissions(path).equals(PosixFilePermissions.fromString("rwx------"))) throw new IOException();owner(path);
    }
    private static void canonical(Path path) throws IOException {
        if(!path.isAbsolute() || !path.normalize().equals(path)) throw new IOException();
        for(Path current=path;current!=null;current=current.getParent()) if(Files.isSymbolicLink(current)) throw new IOException();
    }
    private static void secure(Path path) throws IOException {
        canonical(path);if(!Files.isRegularFile(path,NOFOLLOW_LINKS) || !Files.getPosixFilePermissions(path).equals(PosixFilePermissions.fromString("rw-------"))
            || ((Number)Files.getAttribute(path,"unix:nlink",NOFOLLOW_LINKS)).longValue()!=1) throw new IOException();owner(path);
    }
    private static void owner(Path path) throws IOException {
        var expected=path.getFileSystem().getUserPrincipalLookupService().lookupPrincipalByName(System.getProperty("user.name"));
        if(!Files.getOwner(path,NOFOLLOW_LINKS).equals(expected)) throw new IOException();
    }
    private static String read(Path path) throws IOException {secure(path);if(Files.size(path)>131072) throw new IOException();return Files.readString(path);}
    private static void writeOnce(Path path,byte[] bytes) throws IOException {
        if(Files.exists(path,NOFOLLOW_LINKS)){secure(path);if(!MessageDigest.isEqual(Files.readAllBytes(path),bytes)) throw conflict();return;}
        Path temporary=Files.createTempFile(path.getParent(),".observation-",".tmp",PosixFilePermissions.asFileAttribute(PosixFilePermissions.fromString("rw-------")));
        try {
            try(var file=FileChannel.open(temporary,WRITE,NOFOLLOW_LINKS)){var buffer=ByteBuffer.wrap(bytes);while(buffer.hasRemaining())file.write(buffer);file.force(true);}
            try{Files.createLink(path,temporary);}catch(FileAlreadyExistsException race){secure(path);if(!MessageDigest.isEqual(Files.readAllBytes(path),bytes)) throw conflict();}
            Files.delete(temporary);try(var directory=FileChannel.open(path.getParent(),READ)){directory.force(true);}
        }finally{Files.deleteIfExists(temporary);}
    }
    private static EnterpriseException conflict(){return new EnterpriseException("NODE_OBSERVATION_CONFLICT",409,"固定观察事件的身份、租约或服务集合版本冲突");}
    private static EnterpriseException unknown(){return new EnterpriseException("NODE_OBSERVATION_UNKNOWN",503,"节点观察事件尚未核实，保留原事件并使用新事件重新取证");}
}
