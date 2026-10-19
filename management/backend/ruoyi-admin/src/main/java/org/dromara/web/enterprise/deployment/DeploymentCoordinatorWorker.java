package org.dromara.web.enterprise.deployment;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.integration.AiJson;
import tools.jackson.databind.json.JsonMapper;
import javax.net.ssl.*;
import java.io.*;
import java.net.URI;
import java.net.http.*;
import java.nio.ByteBuffer;
import java.nio.channels.FileChannel;
import java.nio.file.*;
import java.nio.file.attribute.PosixFilePermissions;
import java.security.*;
import java.time.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.Consumer;
import static java.nio.file.LinkOption.NOFOLLOW_LINKS;
import static java.nio.file.StandardOpenOption.*;
import static org.dromara.web.enterprise.deployment.DeploymentCoordinatorService.*;

/** External mTLS coordinator. Durable requests survive process death; model activity remains a separate Java CAS. */
public final class DeploymentCoordinatorWorker {
    public record Configuration(int schemaVersion,String baseUri,String workerId,String environmentId,String journalRoot,
                                String keyStore,String trustStore,String keyStorePassword,String trustStorePassword,String phase) {
        public Configuration(int schemaVersion,String baseUri,String workerId,String environmentId,String journalRoot,
                             String keyStore,String trustStore,String keyStorePassword,String trustStorePassword) {
            this(schemaVersion,baseUri,workerId,environmentId,journalRoot,keyStore,trustStore,keyStorePassword,trustStorePassword,"NODES");
        }
        public Configuration {if(phase==null)phase="NODES";}
        @Override public String toString(){return "DeploymentWorkerConfiguration[workerId="+workerId+"]";}
    }
    public record Result(String status,String releaseId,int observedNodes,int qualifiedNodes) { }
    private record Attempt(String releaseId,long epoch,DeploymentCoordinatorController.ProbeRequest request) { }
    private record Observed(Attempt attempt,DeploymentEvidenceVerifier.SignedNode evidence) { }
    private record ProxyAttempt(String releaseId,long epoch,String incarnation,String keyId,DeploymentCoordinatorController.ProxyProbeRequest request) { }
    private record ProxyObserved(ProxyAttempt attempt,DeploymentEvidenceVerifier.SignedProxy evidence) { }
    private static final ConcurrentHashMap<Path,java.util.concurrent.locks.ReentrantLock> LOCKS=new ConcurrentHashMap<>();
    private final AiJson json=new AiJson(JsonMapper.builder().build());private final Configuration configuration;private final Path root;private final URI base;
    private final HttpClient client;private final AtomicReference<DeploymentLeaseService.Lease> lease=new AtomicReference<>();
    private final AtomicReference<EnterpriseException> renewalFailure=new AtomicReference<>();
    public DeploymentCoordinatorWorker(Path configurationFile) {
        try {
            configuration=json.read(read(configurationFile),Configuration.class);if(configuration.schemaVersion()!=1 || !Set.of("NODES","RECEIVING_SET").contains(configuration.phase())) throw AiJson.invalid();
            DeploymentLeaseService.identifier(configuration.workerId(),"[A-Za-z0-9._-]{1,64}");DeploymentLeaseService.identifier(configuration.environmentId(),"[a-z][a-z0-9-]{0,63}");
            base=URI.create(configuration.baseUri());
            if(!"https".equals(base.getScheme()) || base.getHost()==null || base.getPort()<1 || base.getPort()>65535 || base.getUserInfo()!=null
                || !"/internal/ai/deployment".equals(base.getRawPath()) || base.getRawQuery()!=null || base.getRawFragment()!=null) throw AiJson.invalid();
            root=Path.of(configuration.journalRoot());directory(root);
            var keys=KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm());char[] password=configuration.keyStorePassword().toCharArray();
            try{keys.init(keyStore(Path.of(configuration.keyStore()),password),password);}finally{Arrays.fill(password,'\0');}
            var trust=TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm());password=configuration.trustStorePassword().toCharArray();
            try{trust.init(keyStore(Path.of(configuration.trustStore()),password));}finally{Arrays.fill(password,'\0');}
            var ssl=SSLContext.getInstance("TLS");ssl.init(keys.getKeyManagers(),trust.getTrustManagers(),new SecureRandom());
            var parameters=new SSLParameters();parameters.setProtocols(new String[]{"TLSv1.3","TLSv1.2"});parameters.setEndpointIdentificationAlgorithm("HTTPS");
            client=HttpClient.newBuilder().sslContext(ssl).sslParameters(parameters).connectTimeout(Duration.ofSeconds(5)).version(HttpClient.Version.HTTP_1_1).build();
        }catch(Exception failure){throw new EnterpriseException("DEPLOYMENT_WORKER_CONFIGURATION_UNAVAILABLE",503,"协调工作者私有配置或 mTLS 信任不可用");}
    }
    public Result runOnce(){return runOnce(phase->{});}
    /** Progress callbacks carry phase names only. Their failure leaves the original durable event available for recovery. */
    public Result runOnce(Consumer<String> progress) {
        if(org.springframework.transaction.support.TransactionSynchronizationManager.isActualTransactionActive())throw new IllegalStateException("External coordination must run outside the authority transaction");
        Path lock=root.resolve("worker.lock");var process=LOCKS.computeIfAbsent(lock,p->new java.util.concurrent.locks.ReentrantLock());process.lock();
        try {
            writeOnce(lock,new byte[0]);
            try(var channel=FileChannel.open(lock,WRITE,NOFOLLOW_LINKS);var ignored=channel.lock()) {
                renewalFailure.set(null);
                Claim claimed=call("POST","/claims",new ClaimsRequest(configuration.workerId(),configuration.environmentId()),Claim.class,true);
                if(claimed==null) return new Result("NO_CURRENT_DESIRED",null,0,0);
                DeploymentEvidenceVerifier.uuid(claimed.releaseId());DeploymentEvidenceVerifier.uuid(claimed.lease().id());DeploymentEvidenceVerifier.uuid(claimed.lease().operationId());DeploymentEvidenceVerifier.uuid(claimed.lease().stepId());
                DeploymentLeaseService.identifier(claimed.desiredDigest(),"[0-9a-f]{64}");if(claimed.lease().fence()<1 || claimed.lease().sequence()<1)throw unknown();
                if(!configuration.workerId().equals(claimed.lease().workerId()) || !configuration.environmentId().equals(claimed.lease().environmentId())) throw unknown();
                lease.set(claimed.lease());renew();
                var heartbeat=Executors.newSingleThreadScheduledExecutor(r->{var thread=new Thread(r,"deployment-coordinator-lease");thread.setDaemon(true);return thread;});
                long interval=Math.max(1,Math.min(10,Duration.between(Instant.now(),lease.get().until()).getSeconds()/3));
                heartbeat.scheduleWithFixedDelay(()-> {try{if(renewalFailure.get()==null)renew();}catch(EnterpriseException failure){renewalFailure.compareAndSet(null,failure);}catch(RuntimeException failure){renewalFailure.compareAndSet(null,unknown());}},interval,interval,TimeUnit.SECONDS);
                try {
                    requireLease();var projection=call("GET","/releases/"+claimed.releaseId(),null,Projection.class,false);
                    if(!projection.currentDesired() || !"REGISTERED".equals(projection.state()) || !claimed.releaseId().equals(projection.releaseId())
                        || !lease.get().operationId().equals(projection.operationId()) || !configuration.environmentId().equals(projection.environmentId())
                        || !claimed.desiredDigest().equals(projection.manifestDigest()) || !claimed.manifestRef().equals(projection.manifestRef())) throw unknown();
                    var steps=projection.steps().stream().filter(step->step.action().equals("LOAD_FIXED_PACKAGE")).toList();
                    if(steps.size()!=1 || !lease.get().stepId().equals(steps.getFirst().id()) || steps.getFirst().targets().isEmpty() || steps.getFirst().targets().size()>64
                        || steps.getFirst().targets().stream().distinct().count()!=steps.getFirst().targets().size()) throw unknown();
                    Result result=null;
                    for(int round=0;round<(configuration.phase().equals("RECEIVING_SET")?2:1);round++) {
                        result=observeNodes(claimed,steps.getFirst().targets(),progress);
                        if(!configuration.phase().equals("RECEIVING_SET") || !result.status().equals("NODES_OBSERVED"))return result;
                        var reconciliation=receiveAndObserve(claimed,steps.getFirst().targets(),progress);
                        requireLease();
                        if(reconciliation==null)return new Result("PROXY_UNREADY",claimed.releaseId(),result.observedNodes(),result.qualifiedNodes());
                        if(reconciliation.readyProof()!=null)return new Result("RECEIVING_SET_OBSERVED",claimed.releaseId(),result.observedNodes(),result.qualifiedNodes());
                        // A first admission changes the epoch; all nodes and the actual proxy must be observed again.
                    }
                    requireLease();return new Result("RECEIVING_SET_UNREADY",claimed.releaseId(),result.observedNodes(),result.qualifiedNodes());
                }finally{heartbeat.shutdownNow();if(!heartbeat.awaitTermination(5,TimeUnit.SECONDS))throw unknown();}
            }
        }catch(EnterpriseException failure){throw failure;}catch(Exception failure){throw unknown();}finally{process.unlock();}
    }
    private Result observeNodes(Claim claimed,List<ServingSetService.Target> targets,Consumer<String> progress) throws IOException {
        int observed=0,qualified=0;
        for(var target:targets) {
            DeploymentEvidenceVerifier.identity(target.identity());DeploymentLeaseService.identifier(target.keyId(),"[A-Za-z0-9._-]{1,64}");
            requireLease();var current=lease.get();
            var loaded=call("POST","/releases/"+claimed.releaseId()+"/actions/load",new DeploymentCoordinatorController.LoadRequest(1,current.id(),current.fence(),target),DockerPackageLoader.LoadedNode.class,false);
            if(!target.nodeId().equals(loaded.nodeId()) || !target.incarnation().equals(loaded.incarnation()) || !claimed.desiredDigest().equals(loaded.manifestDigest())) throw unknown();
            requireLease();var latest=call("GET","/releases/"+claimed.releaseId(),null,Projection.class,false);
            if(!latest.currentDesired() || !latest.manifestDigest().equals(claimed.desiredDigest()) || latest.servingSet().epoch()<1
                || !configuration.environmentId().equals(latest.servingSet().environmentId())) throw unknown();
            Path selected=root.resolve(claimed.releaseId()+"-"+target.incarnation()+"-"+current.fence()+"-"+latest.servingSet().epoch()+".selected.json");
            Attempt attempt;
            if(Files.exists(selected,NOFOLLOW_LINKS)) {
                attempt=json.read(read(selected),Attempt.class);validate(attempt,claimed,target,latest.servingSet().epoch());
                if(Files.exists(receiptFile(attempt),NOFOLLOW_LINKS)) {
                    var saved=json.read(read(receiptFile(attempt)),ServingSetService.Receipt.class);if(!attempt.request().eventId().equals(saved.eventId()))throw unknown();
                    attempt=attempt(claimed,target,latest.servingSet().epoch());replace(selected,bytes(json.write(attempt)));
                }
            }else {attempt=attempt(claimed,target,latest.servingSet().epoch());writeOnce(selected,bytes(json.write(attempt)));}
            var observation=observe(attempt,selected,claimed,target);attempt=observation.attempt();var signed=observation.evidence();validate(signed,attempt,claimed,target);
            writeOnce(root.resolve(attempt.request().eventId()+".signed.json"),bytes(json.write(signed)));progress.accept("NODE_EVIDENCE_PERSISTED");requireLease();
            var receipt=call("POST","/releases/"+claimed.releaseId()+"/observations",new ObservationRequest(lease.get().id(),signed),ServingSetService.Receipt.class,false);
            if(!attempt.request().eventId().equals(receipt.eventId())) throw unknown();writeOnce(receiptFile(attempt),bytes(json.write(receipt)));observed++;if(receipt.applied() && receipt.qualified())qualified++;
        }
        requireLease();return new Result(qualified==observed?"NODES_OBSERVED":"NODES_UNREADY",claimed.releaseId(),observed,qualified);
    }
    private Reconciliation receiveAndObserve(Claim claim,List<ServingSetService.Target> targets,Consumer<String> progress) throws IOException {
        requireLease();var current=lease.get();
        var loaded=call("POST","/releases/"+claim.releaseId()+"/actions/receive",new DeploymentCoordinatorController.ReceiveRequest(1,current.id(),current.fence()),DockerPackageLoader.LoadedProxy.class,false);
        if(!claim.desiredDigest().equals(loaded.manifestDigest()))throw unknown();if(!loaded.ready())return null;
        var expected=targets.stream().map(ServingSetService.Target::identity).sorted().toList();if(!expected.equals(loaded.receivers()))throw unknown();
        requireLease();var projection=call("GET","/releases/"+claim.releaseId(),null,Projection.class,false);var set=projection.servingSet();
        if(!projection.currentDesired() || !claim.desiredDigest().equals(projection.manifestDigest()) || !configuration.environmentId().equals(set.environmentId()) || !loaded.incarnation().equals(set.proxyIncarnation()))throw unknown();
        DeploymentEvidenceVerifier.uuid(set.proxyIncarnation());DeploymentLeaseService.identifier(set.proxyKeyId(),"[A-Za-z0-9._-]{1,64}");
        Path selected=root.resolve("proxy-"+claim.releaseId()+"-"+set.proxyIncarnation()+"-"+current.fence()+"-"+set.epoch()+".selected.json");ProxyAttempt attempt;
        if(Files.exists(selected,NOFOLLOW_LINKS)) {
            attempt=json.read(read(selected),ProxyAttempt.class);validate(attempt,claim,set);
            if(Files.exists(proxyReceiptFile(attempt),NOFOLLOW_LINKS)) {
                var saved=json.read(read(proxyReceiptFile(attempt)),Reconciliation.class);if(!attempt.request().eventId().equals(saved.receipt().eventId()))throw unknown();
                attempt=proxyAttempt(claim,set);replace(selected,bytes(json.write(attempt)));
            }
        }else {attempt=proxyAttempt(claim,set);writeOnce(selected,bytes(json.write(attempt)));}
        var observed=observeProxy(attempt,selected,claim,set);attempt=observed.attempt();var signed=observed.evidence();var value=signed.payload();var stamp=value.stamp();
        if(!attempt.keyId().equals(signed.keyId()) || !attempt.incarnation().equals(value.proxyIncarnation()) || !claim.desiredDigest().equals(value.manifestDigest())
            || !attempt.request().eventId().equals(stamp.eventId()) || !attempt.request().evidenceRef().equals(stamp.evidenceRef()) || !claim.releaseId().equals(stamp.releaseId())
            || !configuration.environmentId().equals(stamp.environmentId()) || !configuration.workerId().equals(stamp.workerId()) || !lease.get().stepId().equals(stamp.stepId())
            || lease.get().fence()!=stamp.fence() || attempt.epoch()!=stamp.servingSetEpoch()
            || (value.state()==DeploymentEvidenceVerifier.ObservedState.READY && !expected.equals(value.receivers())))throw unknown();
        writeOnce(root.resolve("proxy-"+attempt.request().eventId()+".signed.json"),bytes(json.write(signed)));progress.accept("PROXY_EVIDENCE_PERSISTED");requireLease();
        var reconciliation=call("POST","/releases/"+claim.releaseId()+"/reconcile",new ReconcileRequest(lease.get().id(),lease.get().fence(),signed),Reconciliation.class,false);
        if(!attempt.request().eventId().equals(reconciliation.receipt().eventId()) || !configuration.environmentId().equals(reconciliation.servingSet().environmentId())
            || reconciliation.servingSet().epoch()<attempt.epoch())throw unknown();
        var ready=reconciliation.readyProof();if(ready!=null && (!claim.releaseId().equals(ready.releaseId()) || !configuration.environmentId().equals(ready.environmentId())
            || lease.get().fence()!=ready.fence() || ready.epoch()!=reconciliation.servingSet().epoch() || !expected.equals(reconciliation.servingSet().receivers())))throw unknown();
        writeOnce(proxyReceiptFile(attempt),bytes(json.write(reconciliation)));return reconciliation;
    }
    private ProxyObserved observeProxy(ProxyAttempt attempt,Path selected,Claim claim,ServingSetService.Snapshot set) throws IOException {
        writeOnce(root.resolve("proxy-"+attempt.request().eventId()+".request.json"),bytes(json.write(attempt)));
        try{return new ProxyObserved(attempt,call("POST","/releases/"+claim.releaseId()+"/observations/proxy-probe",attempt.request(),DeploymentEvidenceVerifier.SignedProxy.class,false));}
        catch(EnterpriseException failure) {
            if(!Set.of("PROXY_OBSERVATION_EXPIRED","PROXY_OBSERVATION_UNKNOWN").contains(failure.code()))throw failure;
            var next=proxyAttempt(claim,set);replace(selected,bytes(json.write(next)));writeOnce(root.resolve("proxy-"+next.request().eventId()+".request.json"),bytes(json.write(next)));
            return new ProxyObserved(next,call("POST","/releases/"+claim.releaseId()+"/observations/proxy-probe",next.request(),DeploymentEvidenceVerifier.SignedProxy.class,false));
        }
    }
    private ProxyAttempt proxyAttempt(Claim claim,ServingSetService.Snapshot set){var current=lease.get();return new ProxyAttempt(claim.releaseId(),set.epoch(),set.proxyIncarnation(),set.proxyKeyId(),new DeploymentCoordinatorController.ProxyProbeRequest(1,current.id(),current.fence(),UUID.randomUUID().toString(),UUID.randomUUID().toString()));}
    private void validate(ProxyAttempt attempt,Claim claim,ServingSetService.Snapshot set) {
        var request=attempt.request();if(!claim.releaseId().equals(attempt.releaseId()) || request.schemaVersion()!=1 || !lease.get().id().equals(request.leaseId()) || lease.get().fence()!=request.fence()
            || set.epoch()<1 || set.epoch()!=attempt.epoch() || !set.proxyIncarnation().equals(attempt.incarnation()) || !set.proxyKeyId().equals(attempt.keyId()))throw unknown();
        DeploymentEvidenceVerifier.uuid(request.eventId());DeploymentEvidenceVerifier.uuid(request.evidenceRef());
    }
    private Path proxyReceiptFile(ProxyAttempt attempt){return root.resolve("proxy-"+attempt.request().eventId()+".receipt.json");}
    private Observed observe(Attempt attempt,Path selected,Claim claim,ServingSetService.Target target) throws IOException {
        writeOnce(root.resolve(attempt.request().eventId()+".request.json"),bytes(json.write(attempt)));
        try{return new Observed(attempt,call("POST","/releases/"+claim.releaseId()+"/observations/probe",attempt.request(),DeploymentEvidenceVerifier.SignedNode.class,false));}
        catch(EnterpriseException failure) {
            if(!Set.of("NODE_OBSERVATION_EXPIRED","NODE_OBSERVATION_UNKNOWN").contains(failure.code())) throw failure;
            // Preserve an unfinished event as history; only an explicit observer result permits a new read-only probe event.
            var next=attempt(claim,target,attempt.epoch());replace(selected,bytes(json.write(next)));writeOnce(root.resolve(next.request().eventId()+".request.json"),bytes(json.write(next)));
            return new Observed(next,call("POST","/releases/"+claim.releaseId()+"/observations/probe",next.request(),DeploymentEvidenceVerifier.SignedNode.class,false));
        }
    }
    private Attempt attempt(Claim claim,ServingSetService.Target target,long epoch){var current=lease.get();return new Attempt(claim.releaseId(),epoch,new DeploymentCoordinatorController.ProbeRequest(1,current.id(),current.fence(),target,UUID.randomUUID().toString(),UUID.randomUUID().toString()));}
    private void validate(Attempt attempt,Claim claim,ServingSetService.Target target,long epoch) {
        var request=attempt.request();if(!claim.releaseId().equals(attempt.releaseId()) || request.schemaVersion()!=1 || !lease.get().id().equals(request.leaseId())
            || lease.get().fence()!=request.fence() || !target.equals(request.target()) || epoch<1 || epoch!=attempt.epoch()) throw unknown();DeploymentEvidenceVerifier.uuid(request.eventId());DeploymentEvidenceVerifier.uuid(request.evidenceRef());
    }
    private void validate(DeploymentEvidenceVerifier.SignedNode signed,Attempt attempt,Claim claim,ServingSetService.Target target) {
        var value=signed.payload();var stamp=value.stamp();
        if(!target.keyId().equals(signed.keyId()) || !target.nodeId().equals(value.nodeId()) || !target.incarnation().equals(value.incarnation()) || !claim.desiredDigest().equals(value.manifestDigest())
            || !attempt.request().eventId().equals(stamp.eventId()) || !attempt.request().evidenceRef().equals(stamp.evidenceRef()) || !claim.releaseId().equals(stamp.releaseId())
            || !configuration.environmentId().equals(stamp.environmentId()) || !configuration.workerId().equals(stamp.workerId()) || !lease.get().stepId().equals(stamp.stepId())
            || lease.get().fence()!=stamp.fence() || attempt.epoch()!=stamp.servingSetEpoch())throw unknown();
    }
    private Path receiptFile(Attempt attempt){return root.resolve(attempt.request().eventId()+".receipt.json");}
    private void renew() {
        var current=lease.get();var renewed=call("POST","/claims/"+current.operationId()+"/renew",new RenewRequest(current.id(),current.fence(),current.sequence()),DeploymentLeaseService.Lease.class,false);
        if(!current.id().equals(renewed.id()) || current.fence()!=renewed.fence() || renewed.sequence()!=current.sequence()+1
            || !current.operationId().equals(renewed.operationId()) || !current.workerId().equals(renewed.workerId()) || !current.environmentId().equals(renewed.environmentId()) || !current.stepId().equals(renewed.stepId())) throw unknown();lease.set(renewed);
    }
    private void requireLease(){var failure=renewalFailure.get();if(failure!=null) throw failure;if(!lease.get().until().isAfter(Instant.now().plusSeconds(1))) throw DeploymentLeaseService.stale();}
    private <T>T call(String method,String path,Object body,Class<T> type,boolean emptyAllowed) {
        try {
            var request=HttpRequest.newBuilder(URI.create(base.toString()+path)).timeout(Duration.ofSeconds(40)).header("Content-Type","application/json")
                .method(method,body==null?HttpRequest.BodyPublishers.noBody():HttpRequest.BodyPublishers.ofString(json.write(body))).build();
            var response=client.send(request,HttpResponse.BodyHandlers.ofInputStream());
            try(var input=response.body()) {
                byte[] encoded=input.readNBytes(4194305);if(encoded.length>4194304) throw unknown();
                if(response.statusCode()==204 && emptyAllowed) return null;var outer=json.read(new String(encoded,java.nio.charset.StandardCharsets.UTF_8),Map.class);
                if(response.statusCode()!=200) {Object code=outer.get("errorCode");if(!(code instanceof String value) || !value.matches("[A-Z][A-Z0-9_]{0,79}")) throw unknown();throw new EnterpriseException(value,response.statusCode(),"受控协调请求未确认");}
                return json.read(json.write(outer.get("data")),type);
            }
        }catch(EnterpriseException failure){throw failure;}catch(Exception failure){throw unknown();}
    }
    private static KeyStore keyStore(Path path,char[] password) throws Exception {secure(path);var result=KeyStore.getInstance("PKCS12");try(var input=Files.newInputStream(path,READ,NOFOLLOW_LINKS)){result.load(input,password);}return result;}
    private static void directory(Path path) throws IOException {canonical(path);if(!Files.exists(path,NOFOLLOW_LINKS))Files.createDirectories(path,PosixFilePermissions.asFileAttribute(PosixFilePermissions.fromString("rwx------")));if(!Files.isDirectory(path,NOFOLLOW_LINKS) || !Files.getPosixFilePermissions(path).equals(PosixFilePermissions.fromString("rwx------")))throw new IOException();owner(path);}
    private static void canonical(Path path) throws IOException {if(!path.isAbsolute() || !path.normalize().equals(path))throw new IOException();for(Path current=path;current!=null;current=current.getParent())if(Files.isSymbolicLink(current))throw new IOException();}
    private static void owner(Path path) throws IOException {if(!Files.getOwner(path,NOFOLLOW_LINKS).equals(path.getFileSystem().getUserPrincipalLookupService().lookupPrincipalByName(System.getProperty("user.name"))))throw new IOException();}
    private static void secure(Path path) throws IOException {canonical(path);if(!Files.isRegularFile(path,NOFOLLOW_LINKS) || !Files.getPosixFilePermissions(path).equals(PosixFilePermissions.fromString("rw-------")) || ((Number)Files.getAttribute(path,"unix:nlink",NOFOLLOW_LINKS)).longValue()!=1)throw new IOException();owner(path);}
    private static String read(Path path) throws IOException {secure(path);if(Files.size(path)>4194304)throw new IOException();return Files.readString(path);}
    private static byte[] bytes(String value){return value.getBytes(java.nio.charset.StandardCharsets.UTF_8);}
    private static void writeOnce(Path path,byte[] bytes) throws IOException {
        if(Files.exists(path,NOFOLLOW_LINKS)){secure(path);if(!MessageDigest.isEqual(Files.readAllBytes(path),bytes))throw unknown();return;}Path temporary=temporary(path,bytes);
        try {try{Files.createLink(path,temporary);}catch(FileAlreadyExistsException race){secure(path);if(!MessageDigest.isEqual(Files.readAllBytes(path),bytes))throw unknown();}Files.delete(temporary);forceDirectory(path.getParent());}finally{Files.deleteIfExists(temporary);}
    }
    private static void replace(Path path,byte[] bytes) throws IOException {
        if(Files.exists(path,NOFOLLOW_LINKS))secure(path);Path temporary=temporary(path,bytes);
        try{Files.move(temporary,path,StandardCopyOption.ATOMIC_MOVE,StandardCopyOption.REPLACE_EXISTING);forceDirectory(path.getParent());}finally{Files.deleteIfExists(temporary);}
    }
    private static Path temporary(Path path,byte[] bytes) throws IOException {
        Path result=Files.createTempFile(path.getParent(),".worker-",".tmp",PosixFilePermissions.asFileAttribute(PosixFilePermissions.fromString("rw-------")));
        try(var channel=FileChannel.open(result,WRITE,NOFOLLOW_LINKS)){var buffer=ByteBuffer.wrap(bytes);while(buffer.hasRemaining())channel.write(buffer);channel.force(true);}return result;
    }
    private static void forceDirectory(Path directory) throws IOException {try(var channel=FileChannel.open(directory,READ)){channel.force(true);}}
    private static EnterpriseException unknown(){return new EnterpriseException("DEPLOYMENT_WORKER_RESULT_UNKNOWN",503,"协调工作者结果尚未核实，保留原实例和事件供恢复");}
    public static void main(String[] arguments) {
        try {if(arguments.length!=1)throw AiJson.invalid();var worker=new DeploymentCoordinatorWorker(Path.of(arguments[0]));System.out.println(worker.json.write(worker.runOnce()));}
        catch(EnterpriseException failure){System.err.println(failure.code());System.exit(1);}
        catch(Exception failure){System.err.println("DEPLOYMENT_WORKER_RESULT_UNKNOWN");System.exit(1);}
    }
}
