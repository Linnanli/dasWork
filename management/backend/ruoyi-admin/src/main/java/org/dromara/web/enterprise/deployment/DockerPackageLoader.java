package org.dromara.web.enterprise.deployment;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.credential.DeploymentSecretSource;
import org.dromara.web.enterprise.integration.AiJson;
import java.io.*;
import java.nio.ByteBuffer;
import java.nio.channels.FileChannel;
import java.nio.file.*;
import java.nio.file.attribute.PosixFilePermissions;
import java.security.*;
import java.time.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.locks.ReentrantLock;
import static java.nio.file.LinkOption.NOFOLLOW_LINKS;
import static java.nio.file.StandardOpenOption.*;

/** Single-host Docker execution profile. All writers share the same durable root and environment mutex. */
public final class DockerPackageLoader {
    private static final String BASELINE_IMAGE="ghcr.io/berriai/litellm@sha256:3d88bd757134a00e8c00237b85a021ab1f6d54abb9c1df750f411dbe7256a500";
    private static final ConcurrentHashMap<Path,ReentrantLock> LOCKS=new ConcurrentHashMap<>();
    private final Path root,docker;private final String image,network,owner;private final AiJson json;
    private final SignedArtifactStore artifacts;private final DeploymentEvidenceVerifier evidence;private final DeploymentSecretSource secrets;
    public record LoadedNode(String nodeId,String incarnation,String containerId,String manifestDigest,Map<String,String> routeDigests,boolean ready) { }
    public record LoadedProxy(String incarnation,String containerId,String manifestDigest,List<DeploymentEvidenceVerifier.NodeIdentity> receivers,String configurationDigest,Instant expiresAt,boolean ready) {
        public LoadedProxy {receivers=List.copyOf(receivers);}
    }
    public record DeletedNode(ResourceReferenceService.Resource resource,String cleanupId,String containerId,String state) { }
    private record DeleteIntent(String cleanupId,ResourceReferenceService.Resource resource,String containerId,String registrationDigest,String claimId,long fence) { }
    private static final String PROXY_PROFILE="DASWORK_RECEIVING_PROXY_V1";
    public DockerPackageLoader(Path root,Path docker,String image,String network,AiJson json,SignedArtifactStore artifacts,DeploymentEvidenceVerifier evidence,DeploymentSecretSource secrets) {
        try {
            if(!BASELINE_IMAGE.equals(image) || !network.matches("[A-Za-z0-9][A-Za-z0-9_.-]{0,63}")) throw new IllegalArgumentException();
            this.root=root;directory(root);this.docker=docker.toRealPath();if(!Files.isRegularFile(this.docker) || !Files.isExecutable(this.docker)) throw new IllegalArgumentException();
            this.image=image;this.network=network;this.json=json;this.artifacts=artifacts;this.evidence=evidence;this.secrets=secrets;
            Path identity=root.resolve(".identity");publish(identity,UUID.randomUUID().toString().getBytes(java.nio.charset.StandardCharsets.US_ASCII),false);
            owner=read(identity).strip();if(!UUID.fromString(owner).toString().equals(owner)) throw new IllegalArgumentException();
        }catch(Exception failure){throw unavailable();}
    }
    public LoadedNode load(DeploymentLoadAuthority.Grant grant) {
        outsideTransaction();if(grant==null) throw AiJson.invalid();Path lock=root.resolve(grant.lease().environmentId()+".lock");
        var process=LOCKS.computeIfAbsent(lock,p->new ReentrantLock());process.lock();
        try {
            publish(lock,new byte[0],false);secure(lock);
            try(var channel=FileChannel.open(lock,WRITE,NOFOLLOW_LINKS);var ignored=channel.lock()) {
                var lease=grant.requireCurrent();fence(lease);grant.bindExecutor(owner);resolvePending(lease);
                var release=grant.release();var manifest=artifacts.read(new SignedArtifactStore.ArtifactRef(release.id(),release.manifestDigest())).manifest();
                if(!manifest.equals(release.manifest()) || !"FULL_PACKAGE_V1".equals(manifest.templateVersion())
                    || !"LITELLM_1_104_2_V1".equals(manifest.adapterVersion()) || !"INFERENCE_PROFILE_V1".equals(manifest.profileVersion())) throw conflict();
                Path node=root.resolve(grant.target().incarnation());directory(node);
                var registration=Map.of("releaseId",release.id(),"environmentId",lease.environmentId(),"stepId",lease.stepId(),"nodeId",grant.target().nodeId(),"incarnation",grant.target().incarnation(),"manifestDigest",release.manifestDigest(),"image",image);
                byte[] registrationBytes=canonical(registration);publish(node.resolve("registration.json"),registrationBytes,true);
                String master=master(node);var digests=evidence.routeDigests(manifest);
                publish(node.resolve("config.json"),canonical(configuration(manifest,digests)),true);
                secrets.consume(grant,material-> {
                    var env=new StringBuilder("LITELLM_LOCAL_MODEL_COST_MAP=True\nDW_MASTER_KEY=").append(master).append('\n');
                    for(var route:manifest.routes()) {
                        var fields=material.get(route.secretRef());if(fields==null || !fields.keySet().equals(Set.of("apiKey"))) throw unsupported();
                        char[] value=fields.get("apiKey");if(value.length==0 || new String(value).indexOf('\n')>=0 || new String(value).indexOf('\r')>=0) throw unsupported();
                        env.append(variable(route)).append('=').append(value).append('\n');
                    }
                    publish(node.resolve("secrets.env"),bytes(env.toString()),true);
                });
                String name="dw-load-"+owner.substring(0,8)+"-"+grant.target().incarnation();
                String present=command(List.of("container","ls","-a","--filter","name=^/"+name+"$","--format","{{.Names}}"),30).strip();
                if(present.isEmpty()) {
                    if(Files.exists(node.resolve("create.intent"),NOFOLLOW_LINKS)) throw unavailable();
                    lease=grant.requireCurrent();fence(lease);int deadline=deadline(lease);
                    publish(node.resolve("create.intent"),registrationBytes,true);
                    command(List.of("create","--name",name,"--label","daswork.executor="+owner,"--label","daswork.registration="+hash(registrationBytes),
                        "--network",network,"--cap-drop","ALL","--security-opt","no-new-privileges","--log-driver","none",
                        "--env-file",node.resolve("secrets.env").toString(),"--mount","type=bind,src="+node.resolve("config.json")+",dst=/app/config.yaml,readonly",
                        image,"--config","/app/config.yaml","--port","4000","--host","0.0.0.0"),deadline);
                }else if(!present.equals(name)) throw conflict();
                var labels=json.read(command(List.of("inspect","--format","{{json .Config.Labels}}",name),30),Map.class);
                if(!owner.equals(labels.get("daswork.executor")) || !hash(registrationBytes).equals(labels.get("daswork.registration"))) throw conflict();
                verifyContainer(name,node);
                String container=container(name);publish(node.resolve("create.confirmed"),bytes(container),true);
                if(command(List.of("inspect","--format","{{.State.Status}}",name),30).strip().equals("created")) {
                    if(Files.exists(node.resolve("start.intent"),NOFOLLOW_LINKS)) throw unavailable();
                    lease=grant.requireCurrent();fence(lease);int deadline=deadline(lease);publish(node.resolve("start.intent"),registrationBytes,true);
                    command(List.of("start",name),deadline);publish(node.resolve("start.confirmed"),bytes(container),true);
                }
                lease=grant.requireCurrent();fence(lease);boolean ready=probe(container,manifest,digests,deadline(lease));
                grant.requireCurrent();
                return new LoadedNode(grant.target().nodeId(),grant.target().incarnation(),container,release.manifestDigest(),ready?digests:Map.of(),ready);
            }
        }catch(EnterpriseException failure){throw failure;}catch(Exception failure){throw unavailable();}finally{process.unlock();}
    }
    /** Fresh read-only Docker observation of the fixed instance. This never creates, starts or resolves a pending command. */
    public LoadedNode inspect(DeploymentLoadAuthority.Grant grant) {
        outsideTransaction();if(grant==null) throw AiJson.invalid();Path lock=root.resolve(grant.lease().environmentId()+".lock");
        var process=LOCKS.computeIfAbsent(lock,p->new ReentrantLock());process.lock();
        try {
            publish(lock,new byte[0],false);secure(lock);
            try(var channel=FileChannel.open(lock,WRITE,NOFOLLOW_LINKS);var ignored=channel.lock()) {
                return inspectLocked(grant);
            }
        }catch(EnterpriseException failure){throw failure;}catch(Exception failure){throw unavailable();}finally{process.unlock();}
    }
    /** Conditional removal of an already stopped exact container; no force, stop, name-only removal or model API is used. */
    public DeletedNode delete(DeploymentDeletionAuthority.Grant grant) {
        outsideTransaction();if(grant==null)throw AiJson.invalid();Path lock=root.resolve(grant.lease().environmentId()+".lock");
        var process=LOCKS.computeIfAbsent(lock,p->new ReentrantLock());process.lock();boolean begun=false;
        try {
            publish(lock,new byte[0],false);secure(lock);
            try(var channel=FileChannel.open(lock,WRITE,NOFOLLOW_LINKS);var ignored=channel.lock()) {
                grant.requireExecutor(owner);var lease=grant.requireCurrent();fence(lease);resolvePending(lease);
                String incarnation=grant.permit().resource().incarnation();Path node=root.resolve(grant.proxy()?"proxy-"+incarnation:incarnation);directory(node);
                byte[] registration;
                if(grant.proxy()) {
                    byte[] script=proxyScript();registration=canonical(Map.of("profile",PROXY_PROFILE,"environmentId",lease.environmentId(),"incarnation",incarnation,"image",image,"scriptDigest",hash(script)));
                    if(!MessageDigest.isEqual(script,bytes(read(node.resolve("receiver.py")))))throw conflict();
                }else {
                    var release=grant.release();var target=grant.target();
                    registration=canonical(Map.of("releaseId",release.id(),"environmentId",lease.environmentId(),"stepId",release.stepId(),"nodeId",target.nodeId(),"incarnation",incarnation,"manifestDigest",release.manifestDigest(),"image",image));
                    if(!artifacts.read(new SignedArtifactStore.ArtifactRef(release.id(),release.manifestDigest())).manifest().equals(release.manifest()))throw conflict();
                }
                if(!MessageDigest.isEqual(registration,bytes(read(node.resolve("registration.json")))))throw conflict();
                String original=read(node.resolve("create.confirmed")).strip();if(!original.matches("[0-9a-f]{64}"))throw conflict();
                String name=(grant.proxy()?"dw-proxy-":"dw-load-")+owner.substring(0,8)+"-"+incarnation;
                String named=command(List.of("container","ls","-a","--no-trunc","--filter","name=^/"+name+"$","--format","{{.ID}}"),deadline(lease)).strip();
                if(!named.isEmpty() && !original.equals(named))throw conflict();
                Path intentFile=node.resolve("delete.intent.json"),absenceFile=node.resolve("delete.absent.json");
                boolean pending=Files.exists(intentFile,NOFOLLOW_LINKS);
                var intent=new DeleteIntent(grant.permit().id(),grant.permit().resource(),original,hash(registration),lease.id(),lease.fence());
                if(pending) {
                    var prior=json.read(read(intentFile),DeleteIntent.class);AiJson.uuid(prior.claimId());
                    if(!intent.cleanupId().equals(prior.cleanupId()) || !intent.resource().equals(prior.resource()) || !intent.containerId().equals(prior.containerId())
                        || !intent.registrationDigest().equals(prior.registrationDigest()) || prior.fence()<1 || prior.fence()>lease.fence())throw conflict();
                    intent=prior;
                }
                String present=command(List.of("container","ls","-a","--no-trunc","--filter","id="+original,"--format","{{.ID}}"),deadline(grant.requireCurrent())).strip();
                if(!present.isEmpty()) {
                    if(!original.equals(present) || !original.equals(named))throw conflict();
                    var labels=json.read(command(List.of("inspect","--format","{{json .Config.Labels}}",original),deadline(grant.requireCurrent())),Map.class);
                    if(!owner.equals(labels.get("daswork.executor")) || !hash(registration).equals(labels.get("daswork.registration")))throw conflict();
                    if(grant.proxy())verifyProxyContainer(original,node);else verifyContainer(original,node);
                    if(pending) {grant.begin();grant.unknown();return new DeletedNode(grant.permit().resource(),grant.permit().id(),original,"UNKNOWN");}
                    if(!Set.of("created","exited").contains(command(List.of("inspect","--format","{{.State.Status}}",original),deadline(grant.requireCurrent())).strip()))
                        throw new EnterpriseException("DEPLOYMENT_PROCESS_NOT_DRAINED",409,"具体进程尚未停止，删除不会强杀或中断在途请求");
                    grant.begin();begun=true;lease=grant.requireEffect();fence(lease);publish(intentFile,canonical(intent),true);
                    lease=grant.requireEffect();fence(lease);
                    command(List.of("rm",original),deadline(lease));
                }else {
                    if(grant.permit().state()!=ResourceReferenceService.CleanupState.CONFIRMED){grant.begin();begun=true;}
                    publish(intentFile,canonical(intent),true);
                }
                lease=grant.requireCurrent();fence(lease);
                if(!command(List.of("container","ls","-a","--no-trunc","--filter","id="+original,"--format","{{.ID}}"),deadline(lease)).strip().isEmpty())throw unavailable();
                // All create/start intents were resolved under the same mutex; a pending removal cannot recreate this ID.
                var result=new DeletedNode(grant.permit().resource(),grant.permit().id(),original,"CONFIRMED");publish(absenceFile,canonical(result),true);
                grant.requireCurrent();discardMaterial(node);grant.confirmed();return result;
            }
        }catch(EnterpriseException failure){if(begun)unknown(grant);throw failure;}catch(Exception failure){if(begun)unknown(grant);throw unavailable();}finally{process.unlock();}
    }
    private static void unknown(DeploymentDeletionAuthority.Grant grant) {
        try{grant.unknown();}catch(EnterpriseException stale){/* A lost lease keeps the irrevocable PG claim for the successor. */}
    }
    /** Keep immutable identity/evidence, but unlink consumed plaintext only after exact absence has been recorded. */
    private static void discardMaterial(Path node) throws IOException {
        for(String name:List.of("secrets.env","master.key")) {Path file=node.resolve(name);if(Files.exists(file,NOFOLLOW_LINKS)){secure(file);Files.delete(file);}}
        try(var directory=FileChannel.open(node,READ)){directory.force(true);}
    }
    private LoadedNode inspectLocked(DeploymentLoadAuthority.Grant grant) {
        try {
            var lease=grant.requireCurrent();fence(lease);var release=grant.release();var target=grant.target();
            var manifest=artifacts.read(new SignedArtifactStore.ArtifactRef(release.id(),release.manifestDigest())).manifest();
            if(!manifest.equals(release.manifest())) throw conflict();
            String name="dw-load-"+owner.substring(0,8)+"-"+target.incarnation();
            String present=command(List.of("container","ls","-a","--filter","name=^/"+name+"$","--format","{{.Names}}"),deadline(lease)).strip();
            if(present.isEmpty()) {
                grant.requireCurrent();return new LoadedNode(target.nodeId(),target.incarnation(),null,release.manifestDigest(),Map.of(),false);
            }
            if(!present.equals(name)) throw conflict();Path node=root.resolve(target.incarnation());directory(node);
            var registration=Map.of("releaseId",release.id(),"environmentId",lease.environmentId(),"stepId",lease.stepId(),"nodeId",target.nodeId(),"incarnation",target.incarnation(),"manifestDigest",release.manifestDigest(),"image",image);
            byte[] expected=canonical(registration);if(!MessageDigest.isEqual(expected,bytes(read(node.resolve("registration.json"))))) throw conflict();
            var labels=json.read(command(List.of("inspect","--format","{{json .Config.Labels}}",name),deadline(lease)),Map.class);
            if(!owner.equals(labels.get("daswork.executor")) || !hash(expected).equals(labels.get("daswork.registration"))) throw conflict();
            verifyContainer(name,node);String container=container(name);var digests=evidence.routeDigests(manifest);
            boolean ready=probe(container,manifest,digests,deadline(grant.requireCurrent()));grant.requireCurrent();
            return new LoadedNode(target.nodeId(),target.incarnation(),container,release.manifestDigest(),ready?digests:Map.of(),ready);
        }catch(EnterpriseException failure){throw failure;}catch(Exception failure){throw unavailable();}
    }
    /** Stage the actual complete receiving set. PG node facts and every actual owned container are rechecked before the atomic file effect. */
    public LoadedProxy receive(DeploymentProxyAuthority.Grant grant) {return receiving(grant,true);}
    /** Read-only actual proxy observation. Missing/exited never starts a container and never proves resource deletion. */
    public LoadedProxy inspectProxy(DeploymentProxyAuthority.Grant grant) {return receiving(grant,false);}
    private LoadedProxy receiving(DeploymentProxyAuthority.Grant grant,boolean apply) {
        outsideTransaction();if(grant==null)throw AiJson.invalid();Path lock=root.resolve(grant.lease().environmentId()+".lock");
        var process=LOCKS.computeIfAbsent(lock,p->new ReentrantLock());process.lock();
        try {
            publish(lock,new byte[0],false);secure(lock);
            try(var channel=FileChannel.open(lock,WRITE,NOFOLLOW_LINKS);var ignored=channel.lock()) {
                var lease=grant.requireCurrent();fence(lease);if(apply){grant.bindExecutor(owner);grant.requireTargetsReady();resolvePending(lease);}
                Path proxy=root.resolve("proxy-"+grant.incarnation());String name="dw-proxy-"+owner.substring(0,8)+"-"+grant.incarnation();
                var present=command(List.of("container","ls","-a","--filter","name=^/"+name+"$","--format","{{.Names}}"),deadline(lease)).strip();
                if(present.isEmpty() && !apply){grant.requireCurrent();return unreadyProxy(grant,null);}
                if(!present.isEmpty() && !present.equals(name))throw conflict();directory(proxy);
                byte[] script=proxyScript();var registration=Map.of("profile",PROXY_PROFILE,"environmentId",lease.environmentId(),"incarnation",grant.incarnation(),"image",image,"scriptDigest",hash(script));
                byte[] registered=canonical(registration);
                if(apply) {
                    publish(proxy.resolve("registration.json"),registered,true);publish(proxy.resolve("receiver.py"),script,true);
                    publish(proxy.resolve("secrets.env"),bytes("DW_PROXY_MASTER_KEY="+master(proxy)+"\n"),true);directory(proxy.resolve("live"));
                }else if(!MessageDigest.isEqual(registered,bytes(read(proxy.resolve("registration.json")))) || !MessageDigest.isEqual(script,bytes(read(proxy.resolve("receiver.py")))))throw conflict();
                if(!present.isEmpty()) {
                    var existing=json.read(command(List.of("inspect","--format","{{json .Config.Labels}}",name),deadline(grant.requireCurrent())),Map.class);
                    if(!owner.equals(existing.get("daswork.executor")) || !hash(registered).equals(existing.get("daswork.registration")))throw conflict();
                    verifyProxyContainer(name,proxy);
                }
                var receivers=receivingNodes(grant);
                if(apply) {
                    if(receivers==null)throw new EnterpriseException("SERVING_SET_NOT_READY",409,"完整固定节点的实际读回尚未全部通过");
                    lease=grant.requireCurrent();Instant expires=grant.requireTargetsReady();if(lease.until().isBefore(expires))expires=lease.until();
                    var payload=new LinkedHashMap<String,Object>();payload.put("schemaVersion",1);payload.put("profile",PROXY_PROFILE);payload.put("environmentId",lease.environmentId());
                    payload.put("proxyIncarnation",grant.incarnation());payload.put("releaseId",grant.release().id());payload.put("manifestDigest",grant.release().manifestDigest());
                    payload.put("fence",lease.fence());payload.put("epoch",grant.epoch());payload.put("expiresAt",expires.toString());payload.put("receivers",receivers);
                    var configuration=Map.of("payload",payload,"digest",hash(canonical(payload)));byte[] content=canonical(configuration);
                    publish(proxy.resolve("configuration-"+hash(content)+".json"),content,true);
                    // All mutations share the host environment mutex; a late daemon start reads this current atomic configuration.
                    lease=grant.requireCurrent();grant.requireTargetsReady();fence(lease);replace(proxy.resolve("live/receivers.json"),content);
                    if(present.isEmpty()) {
                        if(Files.exists(proxy.resolve("create.intent"),NOFOLLOW_LINKS))throw unavailable();
                        lease=grant.requireCurrent();grant.requireTargetsReady();fence(lease);publish(proxy.resolve("create.intent"),registered,true);
                        command(List.of("create","--name",name,"--label","daswork.executor="+owner,"--label","daswork.registration="+hash(registered),
                            "--network",network,"--cap-drop","ALL","--security-opt","no-new-privileges","--read-only","--pids-limit","128","--memory","128m","--log-driver","none",
                            "--env-file",proxy.resolve("secrets.env").toString(),"--mount","type=bind,src="+proxy.resolve("receiver.py")+",dst=/dw-proxy/receiver.py,readonly",
                            "--mount","type=bind,src="+proxy.resolve("live")+",dst=/dw-live,readonly","--entrypoint","python",image,"-u","/dw-proxy/receiver.py"),deadline(lease));
                    }
                }
                var labels=json.read(command(List.of("inspect","--format","{{json .Config.Labels}}",name),deadline(grant.requireCurrent())),Map.class);
                if(!owner.equals(labels.get("daswork.executor")) || !hash(registered).equals(labels.get("daswork.registration")))throw conflict();
                verifyProxyContainer(name,proxy);String container=container(name);
                if(apply) {
                    publish(proxy.resolve("create.confirmed"),bytes(container),true);
                    if(command(List.of("inspect","--format","{{.State.Status}}",name),30).strip().equals("created")) {
                        if(Files.exists(proxy.resolve("start.intent"),NOFOLLOW_LINKS))throw unavailable();
                        lease=grant.requireCurrent();grant.requireTargetsReady();fence(lease);publish(proxy.resolve("start.intent"),registered,true);
                        command(List.of("start",name),deadline(lease));publish(proxy.resolve("start.confirmed"),bytes(container),true);
                    }
                }
                var actual=probeProxy(grant,proxy,container,receivers,hash(script));grant.requireCurrent();return actual;
            }
        }catch(EnterpriseException failure){throw failure;}catch(Exception failure){throw unavailable();}finally{process.unlock();}
    }
    private List<Map<String,Object>> receivingNodes(DeploymentProxyAuthority.Grant grant) {
        var result=new ArrayList<Map<String,Object>>();
        for(var node:grant.nodes()) {
            var actual=inspectLocked(node);if(!actual.ready())return null;
            var networks=json.read(command(List.of("inspect","--format","{{json .NetworkSettings.Networks}}",actual.containerId()),deadline(grant.requireCurrent())),Map.class);
            if(networks.size()!=1 || !(networks.get(network) instanceof Map<?,?> detail) || !(detail.get("IPAddress") instanceof String address)
                || !address.matches("(?:[0-9]{1,3}\\.){3}[0-9]{1,3}"))throw conflict();
            result.add(Map.of("nodeId",actual.nodeId(),"incarnation",actual.incarnation(),"containerId",actual.containerId(),"address",address,"port",4000));
        }
        result.sort(Comparator.comparing(row->row.get("nodeId").toString()));return List.copyOf(result);
    }
    private LoadedProxy probeProxy(DeploymentProxyAuthority.Grant grant,Path proxy,String container,List<Map<String,Object>> receivers,String scriptDigest) {
        try {
            String script="""
                import json, os, urllib.request
                request=urllib.request.Request('http://127.0.0.1:4001/__dw/state', headers={'Authorization':'Bearer '+os.environ['DW_PROXY_MASTER_KEY']})
                with urllib.request.urlopen(request,timeout=2) as response:
                    raw=response.read(65537)
                if len(raw)>65536: raise ValueError('state limit')
                print(raw.decode())
                """;
            var state=json.read(command(List.of("exec",container,"python","-c",script),deadline(grant.requireCurrent())),Map.class);
            var expected=json.read(read(proxy.resolve("live/receivers.json")),Map.class);
            if(!PROXY_PROFILE.equals(state.get("profile")) || !scriptDigest.equals(state.get("scriptDigest")) || !Boolean.TRUE.equals(state.get("ready"))
                || !expected.equals(state.get("configuration")) || receivers==null || !(expected.get("payload") instanceof Map<?,?> payload)
                || !hash(canonical(payload)).equals(expected.get("digest")) || !grant.release().id().equals(payload.get("releaseId"))
                || !grant.incarnation().equals(payload.get("proxyIncarnation")) || !grant.release().manifestDigest().equals(payload.get("manifestDigest"))
                || !(payload.get("fence") instanceof Number currentFence) || currentFence.longValue()!=grant.lease().fence()
                || !(payload.get("epoch") instanceof Number epoch) || epoch.longValue()!=grant.epoch() || !receivers.equals(payload.get("receivers"))
                || !Instant.parse(payload.get("expiresAt").toString()).isAfter(Instant.now()) || Instant.parse(payload.get("expiresAt").toString()).isAfter(grant.requireCurrent().until()))return unreadyProxy(grant,container);
            return new LoadedProxy(grant.incarnation(),container,grant.release().manifestDigest(),grant.nodes().stream().map(node->node.target().identity()).sorted().toList(),expected.get("digest").toString(),Instant.parse(payload.get("expiresAt").toString()),true);
        }catch(Exception failure){return unreadyProxy(grant,container);}
    }
    private static LoadedProxy unreadyProxy(DeploymentProxyAuthority.Grant grant,String container){return new LoadedProxy(grant.incarnation(),container,grant.release().manifestDigest(),List.of(),null,null,false);}
    private static byte[] proxyScript() {
        try(var source=DockerPackageLoader.class.getResourceAsStream("/deployment/receiving-proxy-v1.py")){if(source==null)throw unavailable();return source.readAllBytes();}
        catch(Exception failure){throw unavailable();}
    }
    private void verifyProxyContainer(String name,Path proxy) {
        var fact=json.read(command(List.of("inspect","--format","{{json .}}",name),30),Map.class);
        if(!(fact.get("Config") instanceof Map<?,?> config) || !(fact.get("HostConfig") instanceof Map<?,?> host)
            || !image.equals(config.get("Image")) || !command(List.of("image","inspect","--format","{{.Id}}",image),30).strip().equals(fact.get("Image"))
            || !List.of("python").equals(config.get("Entrypoint")) || !List.of("-u","/dw-proxy/receiver.py").equals(config.get("Cmd"))
            || !network.equals(host.get("NetworkMode")) || !Boolean.TRUE.equals(host.get("ReadonlyRootfs")) || !(host.get("LogConfig") instanceof Map<?,?> logging) || !"none".equals(logging.get("Type"))
            || !List.of("ALL").equals(host.get("CapDrop")) || !List.of("no-new-privileges").equals(host.get("SecurityOpt"))
            || !(host.get("PidsLimit") instanceof Number pids) || pids.longValue()!=128 || !(host.get("Memory") instanceof Number memory) || memory.longValue()!=134217728
            || Boolean.TRUE.equals(host.get("Privileged")) || Boolean.TRUE.equals(host.get("PublishAllPorts"))
            || (host.get("PortBindings") instanceof Map<?,?> ports && !ports.isEmpty())
            || !(fact.get("NetworkSettings") instanceof Map<?,?> settings) || !(settings.get("Networks") instanceof Map<?,?> attached) || !attached.keySet().equals(Set.of(network)))throw conflict();
        if(!(config.get("Env") instanceof List<?> values))throw conflict();var actual=new TreeMap<String,String>();
        for(Object value:values) {String line=value.toString();int separator=line.indexOf('=');if(separator<1)throw conflict();String key=line.substring(0,separator);
            if(key.startsWith("DW_"))if(actual.put(key,line.substring(separator+1))!=null)throw conflict();}
        String expected=read(proxy.resolve("secrets.env")).strip();
        if(!MessageDigest.isEqual(bytes(json.write(Map.of("DW_PROXY_MASTER_KEY",expected.substring("DW_PROXY_MASTER_KEY=".length())))),bytes(json.write(actual))))throw conflict();
        if(!(fact.get("Mounts") instanceof List<?> mounts) || mounts.size()!=2)throw conflict();
        var required=new HashMap<>(Map.of("/dw-proxy/receiver.py",proxy.resolve("receiver.py").toString(),"/dw-live",proxy.resolve("live").toString()));
        for(Object value:mounts) {
            if(!(value instanceof Map<?,?> mount) || !"bind".equals(mount.get("Type")) || !Boolean.FALSE.equals(mount.get("RW")) || !Objects.equals(required.remove(mount.get("Destination")),mount.get("Source")))throw conflict();
        }
        if(!required.isEmpty() || !MessageDigest.isEqual(proxyScript(),bytes(read(proxy.resolve("receiver.py")))))throw conflict();
    }
    private static void outsideTransaction() {
        if(org.springframework.transaction.support.TransactionSynchronizationManager.isActualTransactionActive())
            throw new IllegalStateException("Docker execution and observation must run outside the authority transaction");
    }
    /** An unfinished accepted command is UNKNOWN, even if a first Docker query finds no container. It blocks new effects. */
    private void resolvePending(DeploymentLeaseService.Lease lease) throws IOException {
        try(var entries=Files.list(root)) {
            for(Path node:entries.toList()) {
                if(Files.isSymbolicLink(node)) throw unavailable();if(!Files.isDirectory(node,NOFOLLOW_LINKS) || !Files.exists(node.resolve("create.intent"),NOFOLLOW_LINKS)) continue;
                directory(node);var registration=json.read(read(node.resolve("registration.json")),Map.class);
                if(!lease.environmentId().equals(registration.get("environmentId"))) continue;
                byte[] expected=canonical(registration);if(!MessageDigest.isEqual(expected,bytes(read(node.resolve("create.intent"))))) throw conflict();
                boolean creating=!Files.exists(node.resolve("create.confirmed"),NOFOLLOW_LINKS);
                boolean starting=Files.exists(node.resolve("start.intent"),NOFOLLOW_LINKS) && !Files.exists(node.resolve("start.confirmed"),NOFOLLOW_LINKS);
                if(!creating && !starting) continue;
                boolean proxy=PROXY_PROFILE.equals(registration.get("profile"));String incarnation=Objects.toString(registration.get("incarnation"));
                if(!(proxy?"proxy-"+incarnation:incarnation).equals(node.getFileName().toString()) || !UUID.fromString(incarnation).toString().equals(incarnation)) throw conflict();
                String name=(proxy?"dw-proxy-":"dw-load-")+owner.substring(0,8)+"-"+incarnation;
                if(!name.equals(command(List.of("container","ls","-a","--filter","name=^/"+name+"$","--format","{{.Names}}"),30).strip())) throw unavailable();
                var labels=json.read(command(List.of("inspect","--format","{{json .Config.Labels}}",name),30),Map.class);
                if(!owner.equals(labels.get("daswork.executor")) || !hash(expected).equals(labels.get("daswork.registration"))) throw conflict();
                if(proxy)verifyProxyContainer(name,node);else verifyContainer(name,node);String container=container(name);publish(node.resolve("create.confirmed"),bytes(container),true);
                if(starting) {
                    if(!MessageDigest.isEqual(expected,bytes(read(node.resolve("start.intent"))))
                        || command(List.of("inspect","--format","{{.State.StartedAt}}",name),30).strip().startsWith("0001-")) throw unavailable();
                    publish(node.resolve("start.confirmed"),bytes(container),true);
                }
            }
        }
    }
    private String container(String name){String result=command(List.of("inspect","--format","{{.Id}}",name),30).strip();if(!result.matches("[0-9a-f]{64}")) throw conflict();return result;}
    /** Read the actual image, fixed command, credential bindings and read-only config mount; labels alone are insufficient. */
    private void verifyContainer(String name,Path node) {
        var fact=json.read(command(List.of("inspect","--format","{\"image\":{{json .Config.Image}},\"imageId\":{{json .Image}},\"command\":{{json .Config.Cmd}},\"environment\":{{json .Config.Env}},\"mounts\":{{json .Mounts}},\"network\":{{json .HostConfig.NetworkMode}},\"logDriver\":{{json .HostConfig.LogConfig.Type}}}",name),30),Map.class);
        if(!image.equals(fact.get("image")) || !command(List.of("image","inspect","--format","{{.Id}}",image),30).strip().equals(fact.get("imageId"))
            || !List.of("--config","/app/config.yaml","--port","4000","--host","0.0.0.0").equals(fact.get("command"))
            || !network.equals(fact.get("network")) || !"none".equals(fact.get("logDriver"))) throw conflict();
        var expected=new TreeMap<String,String>();for(String line:read(node.resolve("secrets.env")).lines().toList()) {
            int separator=line.indexOf('=');if(separator<1) throw conflict();expected.put(line.substring(0,separator),line.substring(separator+1));
        }
        if(!(fact.get("environment") instanceof List<?> values)) throw conflict();var actual=new TreeMap<String,String>();
        for(Object value:values) {
            if(!(value instanceof String line)) throw conflict();int separator=line.indexOf('=');if(separator<1) throw conflict();
            String key=line.substring(0,separator);if(key.startsWith("DW_") || key.equals("LITELLM_LOCAL_MODEL_COST_MAP")) {if(actual.put(key,line.substring(separator+1))!=null) throw conflict();}
        }
        if(!MessageDigest.isEqual(bytes(json.write(expected)),bytes(json.write(actual)))) throw conflict();
        if(!(fact.get("mounts") instanceof List<?> mounts) || mounts.size()!=1 || !(mounts.getFirst() instanceof Map<?,?> mount)
            || !"bind".equals(mount.get("Type")) || !node.resolve("config.json").toString().equals(mount.get("Source"))
            || !"/app/config.yaml".equals(mount.get("Destination")) || !Boolean.FALSE.equals(mount.get("RW"))) throw conflict();
    }
    private Map<String,Object> configuration(DeploymentManifest manifest,Map<String,String> digests) {
        var models=new ArrayList<Map<String,Object>>();
        for(var route:manifest.routes()) {
            if(!"OPENAI_CHAT_COMPLETIONS_V1".equals(route.protocolProfileId())) throw unsupported();
            var params=Map.of("model","openai/"+route.upstreamModel(),"api_base",route.endpoint(),"api_key","os.environ/"+variable(route),"max_tokens",route.maxOutputTokens());
            var info=Map.of("id",route.routeId(),"mode","chat","max_input_tokens",route.contextTokens()-route.maxOutputTokens(),"max_output_tokens",route.maxOutputTokens(),
                "disable_background_health_check",true,"daswork_route",json.map(route),"daswork_route_digest",digests.get(route.routeId()));
            models.add(Map.of("model_name",route.routeId(),"litellm_params",params,"model_info",info));
        }
        return Map.of("model_list",models,"litellm_settings",Map.of("telemetry",false,"num_retries",0,"request_timeout",60),
            "general_settings",Map.of("master_key","os.environ/DW_MASTER_KEY","background_health_checks",false));
    }
    private boolean probe(String container,DeploymentManifest manifest,Map<String,String> digests,int seconds) {
        try {
            // Local health/model-info calls only. Read the master key inside the container; neither argv nor probe output carries it.
            String script="""
                import json, os, urllib.request, importlib.metadata
                urllib.request.urlopen('http://127.0.0.1:4000/health/liveliness', timeout=2).close()
                request=urllib.request.Request('http://127.0.0.1:4000/v1/model/info', headers={'Authorization':'Bearer '+os.environ['DW_MASTER_KEY']})
                with urllib.request.urlopen(request, timeout=2) as response:
                    raw=response.read(4194305)
                if len(raw)>4194304: raise ValueError('probe limit')
                rows=json.loads(raw)['data']
                data=[{'model_name':row.get('model_name'), 'model_info':{k:row.get('model_info',{}).get(k) for k in ('id','daswork_route','daswork_route_digest')},
                       'litellm_params':{k:row.get('litellm_params',{}).get(k) for k in ('model','api_base','max_tokens')}} for row in rows]
                print(json.dumps({'version':importlib.metadata.version('litellm'),'data':data}))
                """;
            var result=json.read(command(List.of("exec",container,"python","-c",script),seconds),Map.class);
            if(!manifest.litellmVersion().equals(result.get("version"))) return false;Object data=result.get("data");
            if(!(data instanceof List<?> routes) || routes.size()!=manifest.routes().size()) return false;
            var expected=new HashMap<String,DeploymentManifest.Route>();manifest.routes().forEach(route->expected.put(route.routeId(),route));
            for(Object value:routes) {
                if(!(value instanceof Map<?,?> row) || !(row.get("model_info") instanceof Map<?,?> info) || !(row.get("litellm_params") instanceof Map<?,?> params)) return false;
                var route=expected.remove(row.get("model_name"));if(route==null || !route.routeId().equals(info.get("id")) || !(info.get("daswork_route") instanceof Map<?,?> loaded)
                    || !digests.get(route.routeId()).equals(evidence.contentDigest(loaded))
                    || !digests.get(route.routeId()).equals(info.get("daswork_route_digest")) || !("openai/"+route.upstreamModel()).equals(params.get("model")) || !route.endpoint().equals(params.get("api_base"))
                    || !(params.get("max_tokens") instanceof Number bound) || bound.longValue()!=route.maxOutputTokens()) return false;
            }
            return expected.isEmpty();
        }catch(Exception failure){return false;}
    }
    private void fence(DeploymentLeaseService.Lease lease) {
        Path path=root.resolve(lease.environmentId()+".fence");long old=Files.exists(path,NOFOLLOW_LINKS)?Long.parseLong(read(path).strip()):0;
        if(lease.fence()<old) throw DeploymentLeaseService.stale();
        if(lease.fence()>old) replace(path,bytes(Long.toString(lease.fence())));
    }
    private static int deadline(DeploymentLeaseService.Lease lease) {
        long seconds=Duration.between(Instant.now(),lease.until()).getSeconds()-2;if(seconds<1) throw DeploymentLeaseService.stale();return (int)Math.min(30,seconds);
    }
    private String command(List<String> arguments,int seconds) {
        try {
            var args=new ArrayList<String>();args.add(docker.toString());args.addAll(arguments);
            var child=new ProcessBuilder(args).redirectError(ProcessBuilder.Redirect.DISCARD).start();
            try(var pool=Executors.newSingleThreadExecutor()) {
                var output=pool.submit(()->child.getInputStream().readNBytes(65_537));
                if(!child.waitFor(seconds,TimeUnit.SECONDS)){child.destroyForcibly();throw unavailable();}
                byte[] value=output.get(2,TimeUnit.SECONDS);if(child.exitValue()!=0 || value.length>65_536) throw unavailable();return new String(value,java.nio.charset.StandardCharsets.UTF_8);
            }
        }catch(EnterpriseException failure){throw failure;}catch(Exception failure){throw unavailable();}
    }
    private String master(Path node) {
        Path path=node.resolve("master.key");if(!Files.exists(path,NOFOLLOW_LINKS)){byte[] key=new byte[32];new SecureRandom().nextBytes(key);publish(path,bytes("sk-"+HexFormat.of().formatHex(key)),false);Arrays.fill(key,(byte)0);}
        String value=read(path);if(!value.matches("sk-[0-9a-f]{64}")) throw conflict();return value;
    }
    private static String variable(DeploymentManifest.Route route){return "DW_SECRET_"+hash(bytes(route.secretRef()));}
    private byte[] canonical(Object value){return bytes(json.write(sort(json.map(value))));}
    private static Object sort(Object value) {
        if(value instanceof Map<?,?> map){var result=new TreeMap<String,Object>();map.forEach((key,item)->result.put(key.toString(),sort(item)));return result;}
        if(value instanceof List<?> list)return list.stream().map(DockerPackageLoader::sort).toList();return value;
    }
    private static String hash(byte[] value){try{return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(value));}catch(Exception failure){throw unavailable();}}
    private static byte[] bytes(String value){return value.getBytes(java.nio.charset.StandardCharsets.UTF_8);}
    private static void directory(Path path) throws IOException {
        if(!path.isAbsolute() || !path.normalize().equals(path) || path.toString().contains(",")) throw unavailable();
        for(Path current=path;current!=null;current=current.getParent()) if(Files.isSymbolicLink(current)) throw unavailable();
        if(!Files.exists(path,NOFOLLOW_LINKS)) Files.createDirectories(path,PosixFilePermissions.asFileAttribute(PosixFilePermissions.fromString("rwx------")));
        if(!path.toRealPath().equals(path) || !Files.isDirectory(path,NOFOLLOW_LINKS) || !Files.getPosixFilePermissions(path).equals(PosixFilePermissions.fromString("rwx------"))) throw unavailable();
        owner(path);
    }
    private static void secure(Path path) throws IOException {
        if(Files.isSymbolicLink(path) || !Files.isRegularFile(path,NOFOLLOW_LINKS) || !Files.getPosixFilePermissions(path).equals(PosixFilePermissions.fromString("rw-------"))
            || ((Number)Files.getAttribute(path,"unix:nlink",NOFOLLOW_LINKS)).longValue()!=1) throw unavailable();
        owner(path);
    }
    private static void owner(Path path) throws IOException {
        var expected=path.getFileSystem().getUserPrincipalLookupService().lookupPrincipalByName(System.getProperty("user.name"));
        if(!Files.getOwner(path,NOFOLLOW_LINKS).equals(expected)) throw unavailable();
    }
    private static String read(Path path) {
        try{secure(path);if(Files.size(path)>4_194_304) throw unavailable();return Files.readString(path);}catch(Exception failure){throw unavailable();}
    }
    private static void publish(Path path,byte[] content,boolean match) {
        Path temporary=null;
        try {
            if(Files.exists(path,NOFOLLOW_LINKS)){secure(path);if(match && !MessageDigest.isEqual(Files.readAllBytes(path),content)) throw conflict();return;}
            temporary=Files.createTempFile(path.getParent(),".load-",".tmp",PosixFilePermissions.asFileAttribute(PosixFilePermissions.fromString("rw-------")));
            try(var file=FileChannel.open(temporary,WRITE,NOFOLLOW_LINKS)) {
                var bytes=ByteBuffer.wrap(content);while(bytes.hasRemaining()) file.write(bytes);file.force(true);
            }
            try{Files.createLink(path,temporary);}catch(FileAlreadyExistsException race){secure(path);if(match && !MessageDigest.isEqual(Files.readAllBytes(path),content)) throw conflict();}
            Files.delete(temporary);temporary=null;
            try(var directory=FileChannel.open(path.getParent(),READ)){directory.force(true);}
        }catch(EnterpriseException failure){throw failure;}catch(Exception failure){throw unavailable();}finally{if(temporary!=null)try{Files.deleteIfExists(temporary);}catch(IOException ignored){}}
    }
    private static void replace(Path path,byte[] content) {
        Path temporary=null;
        try {
            if(Files.exists(path,NOFOLLOW_LINKS)) secure(path);temporary=Files.createTempFile(path.getParent(),".fence-",".tmp",PosixFilePermissions.asFileAttribute(PosixFilePermissions.fromString("rw-------")));
            try(var file=FileChannel.open(temporary,WRITE)){var bytes=ByteBuffer.wrap(content);while(bytes.hasRemaining())file.write(bytes);file.force(true);}
            Files.move(temporary,path,StandardCopyOption.ATOMIC_MOVE,StandardCopyOption.REPLACE_EXISTING);temporary=null;
            try(var directory=FileChannel.open(path.getParent(),READ)){directory.force(true);}
        }catch(Exception failure){throw unavailable();}finally{if(temporary!=null)try{Files.deleteIfExists(temporary);}catch(IOException ignored){}}
    }
    private static EnterpriseException unsupported(){return new EnterpriseException("DEPLOYMENT_ADAPTER_UNSUPPORTED",503,"固定加载适配器不支持此秘密字段或协议，需要核对 profile");}
    private static EnterpriseException conflict(){return new EnterpriseException("DEPLOYMENT_EXECUTOR_CONFLICT",409,"固定执行实例或制品内容冲突，需核对原资源");}
    private static EnterpriseException unavailable(){return new EnterpriseException("DEPLOYMENT_EXECUTOR_UNKNOWN",503,"受控执行端结果尚无法核实，保留资源并按原实例核对");}
}
