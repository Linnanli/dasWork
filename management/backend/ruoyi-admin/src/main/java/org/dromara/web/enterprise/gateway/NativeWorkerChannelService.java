package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.integration.AiJson;
import org.dromara.web.enterprise.credential.NativeCredentialIntentRepository;
import org.dromara.web.enterprise.credential.NativeSecretContentHmac;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import java.net.URI;
import java.time.Duration;
import java.time.Instant;
import java.util.*;
import java.util.function.Supplier;
import static org.dromara.web.enterprise.gateway.NativeFleetCodec.*;

/** Deployment-pinned per-container management channels and read-only worker observation.
 * A complete declared channel set is still not independent host attestation or retirement authority. */
public final class NativeWorkerChannelService implements AutoCloseable {
    public static final String KIND="DASWORK_LITELLM_WORKER_CHANNELS_V1";
    public static final String KIND_V2="DASWORK_LITELLM_WORKER_CHANNELS_V2";
    public static final String PRISMA_PROFILE="UVICORN_ONE_WORKER_PRISMA_V1";
    public record ProcessProfile(String kind,String imageId,String entryExecutableSha256,String helperExecutableSha256) { }
    public record ChannelSpec(String hostId,String containerId,String origin,String certificateSha256) { }
    public record Document(Integer schemaVersion,String kind,String manifestSha256,List<ChannelSpec> channels,
        @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL) ProcessProfile processProfile) {
        public Document(Integer schemaVersion,String kind,String manifestSha256,List<ChannelSpec> channels){this(schemaVersion,kind,manifestSha256,channels,null);}
    }
    public interface Probe {
        NativeProcessApiAdapter.ProcessIdentity inspect(Duration timeout);
        NativeProcessApiAdapter.ProcessIdentity inspect(String expectedProcessId,Duration timeout);
        default NativeProcessApiAdapter.ModelInspection inspectModel(String expectedProcessId,String deploymentId,Duration timeout) {
            throw new IllegalStateException("Process-local model inspection unavailable");
        }
        default NativeProcessApiAdapter.CredentialInspection inspectCredential(String expectedProcessId,String deploymentId,
            NativeSecretContentHmac.Intent intent,String keyId,Duration timeout) {
            throw new IllegalStateException("Process-local credential inspection unavailable");
        }
        default NativeProcessApiAdapter.CostInspection inspectCost(String expectedProcessId,String deploymentId,Duration timeout) {
            throw new IllegalStateException("Process-local cost inspection unavailable");
        }
        default NativeV1AdminAdapter.ProcessTeamAuthenticationObservation inspectTeamAuthentication(String expectedProcessId,
            String teamId,String organizationId,Duration timeout) {
            throw new IllegalStateException("Process-local native Team authentication inspection unavailable");
        }
        String channelDigest();
        void close();
    }
    public record Channel(ChannelSpec specification,Probe probe) { }
    public record Observed(String manifestSha256,String trustSha256,Instant checkedAt,
        List<NativeWorkerIdentityService.Match> workers,String retirementConclusion) { }
    /** All declared workers' native Team authentication objects; actual serving-set evidence remains separate. */
    public record TeamObserved(Observed channels,List<NativeV1AdminAdapter.ProcessTeamAuthenticationObservation> teams) {
        public TeamObserved {teams=List.copyOf(teams);}
    }
    public record BoundTeam<T>(TeamObserved observed,T binding) { }
    private record Inspections(ModelObserved model,List<NativeV1AdminAdapter.ProcessTeamAuthenticationObservation> teams) { }
    /** Router identity for every declared channel; the independent full-fleet gate remains unresolved. */
    public record ModelObserved(Observed channels,List<NativeProcessApiAdapter.ModelAdoption> adoptions,
        List<NativeProcessApiAdapter.PriceRetention> priceRetentions) {
        public ModelObserved {adoptions=List.copyOf(adoptions);priceRetentions=List.copyOf(priceRetentions);}
        public ModelObserved(Observed channels,List<NativeProcessApiAdapter.ModelAdoption> adoptions){this(channels,adoptions,List.of());}
        public boolean retainedPrices(){return channels!=null && channels.workers()!=null && !adoptions.isEmpty()
            && channels.workers().size()==adoptions.size() && adoptions.size()==priceRetentions.size()
            && priceRetentions.stream().allMatch(NativeProcessApiAdapter.PriceRetention.expected()::equals);}
    }
    /** Immutable configured pricing authority; not currency provenance, fee settlement or fleet completeness. */
    public record CostExpectation(String effectiveCostDigest,Map<String,Object> pricing) {
        public CostExpectation {
            if(effectiveCostDigest==null || !effectiveCostDigest.matches("[0-9a-f]{64}"))throw AiJson.invalid();
            pricing=NativeCostSchema.normalize(pricing);
            if(pricing.isEmpty())throw AiJson.invalid();
        }
    }
    private record ModelExpectation(String deploymentId,String modelId,String modelRevision,String priceRevision,String effectiveCostDigest,
        NativeCredentialIntentRepository.Plan credential,CostExpectation cost) { }
    private final Supplier<NativeHostPidMapService.CurrentMaps> maps;
    private final Document document;
    private final List<Channel> channels;

    public NativeWorkerChannelService(Supplier<NativeHostPidMapService.CurrentMaps> maps,Document document,List<Channel> channels) {
        this.maps=Objects.requireNonNull(maps);this.document=document;this.channels=List.copyOf(channels);
        if(document!=null && !document.channels().equals(this.channels.stream().map(Channel::specification).toList()))
            throw new IllegalArgumentException("Worker channel configuration mismatch");
    }

    static Document parse(byte[] raw,AiJson json,String expectedManifestSha256,Set<String> expectedHostIds) {
        return parse(raw,json,expectedManifestSha256,expectedHostIds,Set.of());
    }
    static Document parse(byte[] raw,AiJson json,String expectedManifestSha256,Set<String> expectedHostIds,Set<String> expectedImages) {
        try {
            require(expectedManifestSha256!=null && expectedHostIds!=null);
            var document=read(raw,1_048_576,json,Document.class);
            var object=read(raw,1_048_576,json,Map.class);
            boolean profiled=Objects.equals(document.schemaVersion(),2) && KIND_V2.equals(document.kind());
            var fields=new HashSet<>(Set.of("schemaVersion","kind","manifestSha256","channels"));
            if(profiled)fields.add("processProfile");
            require(object.keySet().equals(fields)
                && (profiled || Objects.equals(document.schemaVersion(),1) && KIND.equals(document.kind()) && document.processProfile()==null)
                && expectedManifestSha256.equals(document.manifestSha256())
                && object.get("channels") instanceof List<?>);
            if(profiled) {
                require(object.get("processProfile") instanceof Map<?,?> row
                    && row.keySet().equals(Set.of("kind","imageId","entryExecutableSha256","helperExecutableSha256")));
                profile(document.processProfile());
                require(expectedImages.equals(Set.of(document.processProfile().imageId())));
            }
            list(document.channels(),1,4096);
            var rawChannels=(List<?>)object.get("channels");
            require(rawChannels.size()==document.channels().size());
            var identities=new HashSet<String>();var origins=new HashSet<String>();
            var ordered=new ArrayList<String>();
            for(int i=0;i<document.channels().size();i++) {
                require(rawChannels.get(i) instanceof Map<?,?> row
                    && row.keySet().equals(Set.of("hostId","containerId","origin","certificateSha256")));
                var c=document.channels().get(i);uuid(c.hostId());require(expectedHostIds.contains(c.hostId()));
                match(c.containerId(),HEX);match(c.certificateSha256(),HEX);
                URI uri=URI.create(c.origin());
                require("https".equals(uri.getScheme()) && uri.getHost()!=null && uri.getPort()>0
                    && uri.getRawUserInfo()==null && uri.getRawQuery()==null && uri.getRawFragment()==null
                    && Set.of("","/").contains(uri.getRawPath()));
                String key=c.hostId()+":"+c.containerId();
                require(identities.add(key) && origins.add(uri.toString()));
                ordered.add(key);
            }
            require(ordered.equals(ordered.stream().sorted().toList()));
            return document;
        }catch(Exception failure){throw new IllegalStateException("Native worker channel configuration unavailable");}
    }

    /** Challenge every declared channel twice, then recheck the whole signed PID-map projection. */
    public Observed observeDeclared() {
        return observeDeclaredWithin(Duration.ofSeconds(15));
    }

    /** A synchronous caller may impose a shorter deadline; any incomplete set fails closed. */
    public Observed observeDeclaredWithin(Duration limit) {
        return observe(limit,null).channels();
    }

    /** Require the selected DB Router row in every declared, host-correlated process. */
    public ModelObserved observeDeclaredModelWithin(String deploymentId,String modelId,String modelRevision,
        String priceRevision,String effectiveCostDigest,Duration limit) {
        AiJson.uuid(deploymentId);
        for(String value:List.of(modelId,modelRevision,priceRevision))
            if(value==null || !value.matches("[1-9][0-9]*"))throw new IllegalArgumentException("Invalid model reference");
        if(effectiveCostDigest==null || !effectiveCostDigest.matches("[0-9a-f]{64}"))
            throw new IllegalArgumentException("Invalid effective cost digest");
        return observe(limit,new ModelExpectation(deploymentId,modelId,modelRevision,priceRevision,effectiveCostDigest,null,null));
    }

    /** All declared process channels must resolve the original credential content; serving-set completeness remains separate. */
    public ModelObserved observeDeclaredCredentialWithin(String deploymentId,String modelId,String modelRevision,
        String priceRevision,String effectiveCostDigest,NativeCredentialIntentRepository.Plan credential,Duration limit) {
        AiJson.uuid(deploymentId);
        for(String value:List.of(modelId,modelRevision,priceRevision))AiJson.version(value,false);
        if(credential==null || !"SEND_CLAIMED".equals(credential.sendState()) || credential.writeAckAt()==null
            || effectiveCostDigest==null || !effectiveCostDigest.matches("[0-9a-f]{64}"))throw AiJson.invalid();
        return observe(limit,new ModelExpectation(deploymentId,modelId,modelRevision,priceRevision,effectiveCostDigest,credential,null));
    }

    /** Compare every declared process's loaded prices and optional original credential with the immutable configuration. */
    public ModelObserved observeDeclaredConfigurationWithin(String deploymentId,String modelId,String modelRevision,
        String priceRevision,String effectiveCostDigest,NativeCredentialIntentRepository.Plan credential,CostExpectation cost,Duration limit) {
        AiJson.uuid(deploymentId);
        for(String value:List.of(modelId,modelRevision,priceRevision))AiJson.version(value,false);
        if(cost==null || !cost.effectiveCostDigest().equals(effectiveCostDigest)
            || credential!=null && (!"SEND_CLAIMED".equals(credential.sendState()) || credential.writeAckAt()==null))throw AiJson.invalid();
        return observe(limit,new ModelExpectation(deploymentId,modelId,modelRevision,priceRevision,effectiveCostDigest,credential,cost));
    }

    public TeamObserved observeDeclaredTeamWithin(NativeModelAccessContract.TeamScope team,Duration limit) {
        Objects.requireNonNull(team);
        var result=observeAll(limit,null,team);
        return new TeamObserved(result.model().channels(),result.teams());
    }

    /** Bind the complete observation before returning; one source-only refresh shares the original deadline. */
    public <T> BoundTeam<T> observeDeclaredTeamWithin(NativeModelAccessContract.TeamScope team,Duration limit,
        java.util.function.Function<TeamObserved,T> bind) {
        Objects.requireNonNull(team);Objects.requireNonNull(bind);
        var binding=new java.util.concurrent.atomic.AtomicReference<T>();
        var result=observeAll(limit,null,team,inspections->binding.set(bind.apply(
            new TeamObserved(inspections.model().channels(),inspections.teams()))));
        return new BoundTeam<>(new TeamObserved(result.model().channels(),result.teams()),binding.get());
    }

    private ModelObserved observe(Duration limit,ModelExpectation model) {return observeAll(limit,model,null).model();}

    private Inspections observeAll(Duration limit,ModelExpectation model,NativeModelAccessContract.TeamScope team) {
        return observeAll(limit,model,team,null);
    }
    private Inspections observeAll(Duration limit,ModelExpectation model,NativeModelAccessContract.TeamScope team,
        java.util.function.Consumer<Inspections> bind) {
        if(limit==null || limit.isZero() || limit.isNegative() || limit.compareTo(Duration.ofSeconds(15))>0)
            throw new IllegalArgumentException("Native worker observation deadline out of range");
        if(TransactionSynchronizationManager.isActualTransactionActive())
            throw new IllegalStateException("Native worker observation cannot hold a business transaction");
        if(document==null)throw new EnterpriseException("NATIVE_WORKER_CHANNELS_NOT_CONFIGURED",503,
            "逐进程管理通道尚未配置");
        long deadline=System.nanoTime()+limit.toNanos();
        try {
            for(int attempt=0;;attempt++) {
                within(deadline);
                var before=maps.get();
                within(deadline);
                require(document.manifestSha256().equals(before.manifestSha256())
                    && "UNVERIFIED".equals(before.retirementConclusion()));
                var expected=expectedProcesses(before);
                var results=new ArrayList<NativeWorkerIdentityService.Match>();
                var adoptions=new ArrayList<NativeProcessApiAdapter.ModelAdoption>();
                var retentions=new ArrayList<NativeProcessApiAdapter.PriceRetention>();
                var teams=new ArrayList<NativeV1AdminAdapter.ProcessTeamAuthenticationObservation>();
                var processIds=new HashSet<String>();var digests=new HashSet<String>();
                for(var channel:channels) {
                    within(deadline);
                    var spec=channel.specification();String key=spec.hostId()+":"+spec.containerId();
                    require(expected.containsKey(key));
                    var probe=channel.probe();String digest=probe.channelDigest();require(digests.add(digest));
                    var first=probe.inspect(remaining(deadline));within(deadline);
                    var second=probe.inspect(first.observation().processId(),remaining(deadline));within(deadline);
                    require(first.namespacePid()==second.namespacePid()
                        && first.pidNamespaceInode()==second.pidNamespaceInode()
                        && first.hostStartTicks()==second.hostStartTicks()
                        && first.observation().processId().equals(second.observation().processId()));
                    if(model!=null) {
                        NativeProcessApiAdapter.ModelInspection inspected;
                        NativeProcessApiAdapter.PriceRetention retention=null;
                        if(model.credential()==null && model.cost()!=null) {
                            var cost=probe.inspectCost(second.observation().processId(),model.deploymentId(),remaining(deadline));
                            requireCost(model,cost);inspected=cost.model();retention=cost.priceRetention();
                        } else if(model.credential()==null)inspected=probe.inspectModel(second.observation().processId(),model.deploymentId(),remaining(deadline));
                        else {
                            var plan=model.credential();
                            var credential=probe.inspectCredential(second.observation().processId(),model.deploymentId(),
                                plan.content(),plan.stamp().keyId(),remaining(deadline));
                            require(credential!=null && plan.stamp().equals(credential.proof()));
                            inspected=credential.model();
                            if(model.cost()!=null) {
                                var cost=probe.inspectCost(second.observation().processId(),model.deploymentId(),remaining(deadline));
                                requireCost(model,cost);
                                retention=cost.priceRetention();
                                require(cost.model().adoption()!=null && cost.model().adoption().equals(inspected.adoption())
                                    && sameAcceptingProcess(cost.model().process(),second));
                            }
                        }
                        within(deadline);require(inspected!=null);
                        var process=inspected.process();var adopted=inspected.adoption();
                        require(process!=null && adopted!=null
                            && process.namespacePid()==second.namespacePid()
                            && process.pidNamespaceInode()==second.pidNamespaceInode()
                            && process.hostStartTicks()==second.hostStartTicks()
                            && process.observation().processId().equals(second.observation().processId())
                            && "ACCEPTING".equals(process.observation().state())
                            && model.deploymentId().equals(adopted.deploymentId())
                            && ("dw-model-"+model.modelId()+"-r"+model.modelRevision()+"-p"+model.priceRevision()).equals(adopted.route())
                            && "LITELLM_NATIVE_V1".equals(adopted.contractVersion())
                            && model.modelId().equals(adopted.modelId())
                            && model.modelRevision().equals(adopted.modelRevision())
                            && model.priceRevision().equals(adopted.priceRevision())
                            && model.effectiveCostDigest().equals(adopted.effectiveCostDigest()));
                        adoptions.add(adopted);
                        if(retention!=null)retentions.add(retention);
                    }
                    if(team!=null) {
                        var inspected=probe.inspectTeamAuthentication(second.observation().processId(),team.teamId(),team.organizationId(),remaining(deadline));
                        within(deadline);require(inspected!=null && inspected.observation()!=null
                            && second.observation().processId().equals(inspected.processId()));
                        var actual=inspected.observation();
                        require(team.teamId().equals(actual.teamId()) && team.organizationId().equals(actual.organizationId())
                            && team.blocked()==actual.blocked() && (team.blocked() || team.routes().equals(actual.routes())));
                        var finalProcess=probe.inspect(second.observation().processId(),remaining(deadline));
                        within(deadline);require(sameAcceptingProcess(finalProcess,second));
                        teams.add(inspected);
                    }
                    var match=NativeWorkerIdentityService.correlate(before,second,digest);
                    require(spec.hostId().equals(match.hostId()) && spec.containerId().equals(match.containerId())
                        && processIds.add(match.processId()));
                    results.add(match);
                }
                within(deadline);
                var after=maps.get();
                within(deadline);
                require(before.manifestSha256().equals(after.manifestSha256())
                    && before.trustSha256().equals(after.trustSha256()));
                if(!before.hosts().equals(after.hosts())) {
                    // A collector refresh is not a new process. Discard every network result and
                    // reobserve once under the original deadline; never join authentication from two captures.
                    require(team!=null && attempt==0 && samePublishedProcesses(before,after));
                    requireCurrentTopology(after);
                    continue;
                }
                var inspected=new Inspections(new ModelObserved(new Observed(after.manifestSha256(),after.trustSha256(),after.checkedAt(),
                    List.copyOf(results),"UNVERIFIED"),List.copyOf(adoptions),List.copyOf(retentions)),List.copyOf(teams));
                if(bind!=null) {
                    try {bind.accept(inspected);within(deadline);}
                    catch(RuntimeException bindingFailure) {
                        if(team==null || attempt!=0)throw bindingFailure;
                        var latest=maps.get();within(deadline);
                        if(after.hosts().equals(latest.hosts()) || !samePublishedProcesses(after,latest))throw bindingFailure;
                        requireCurrentTopology(latest);
                        continue;
                    }
                }
                return inspected;
            }
        }catch(Exception failure){throw new EnterpriseException("NATIVE_WORKER_CHANNELS_UNAVAILABLE",409,
            "声明的全部原生进程通道无法核清");}
    }

    private static boolean samePublishedProcesses(NativeHostPidMapService.CurrentMaps before,NativeHostPidMapService.CurrentMaps after) {
        if(before.hosts().size()!=after.hosts().size())return false;
        for(int i=0;i<before.hosts().size();i++) {
            var a=before.hosts().get(i);var b=after.hosts().get(i);
            if(!a.hostId().equals(b.hostId()) || !a.collectorId().equals(b.collectorId()) || !a.containers().equals(b.containers()))return false;
        }
        return true;
    }

    private static void within(long deadline) {
        if(System.nanoTime()-deadline>=0)throw new IllegalStateException("Native worker observation timed out");
    }
    /** Pure signed-source validation, also used when rechecking a historical ingress under the business lock. */
    public void requireCurrentTopology(NativeHostPidMapService.CurrentMaps current) {expectedProcesses(current);}

    private Map<String,NativeHostPidMap.Process> expectedProcesses(NativeHostPidMapService.CurrentMaps current) {
        require(document!=null && current!=null && document.manifestSha256().equals(current.manifestSha256())
            && "UNVERIFIED".equals(current.retirementConclusion()));
        var profile=document.processProfile();
        if(profile!=null)profile(profile);
        var expected=new HashMap<String,NativeHostPidMap.Process>();
        for(var host:current.hosts())for(var container:host.containers()) {
            var entries=container.processes().stream().filter(p->p.engineHostPid().equals(container.entryEngineHostPid())).toList();
            require(entries.size()==1);var entry=entries.getFirst();require(entry.namespacePid()==1L);
            if(profile==null)require(container.processes().size()==1);
            else {
                require(Objects.equals(document.schemaVersion(),2) && KIND_V2.equals(document.kind())
                    && container.processes().size()==2 && "python3.13".equals(entry.executableName())
                    && profile.entryExecutableSha256().equals(entry.executableSha256()));
                var helpers=container.processes().stream().filter(p->!p.engineHostPid().equals(container.entryEngineHostPid())).toList();
                require(helpers.size()==1);var helper=helpers.getFirst();
                require(helper.parentEngineHostPid().equals(entry.engineHostPid()) && helper.namespacePid()>1L
                    && helper.pidNamespaceInode().equals(entry.pidNamespaceInode()) && helper.hostStartTicks()>=entry.hostStartTicks()
                    && "query-engine-debian-openssl-3.0.x".equals(helper.executableName())
                    && profile.helperExecutableSha256().equals(helper.executableSha256()));
            }
            require(expected.put(host.hostId()+":"+container.containerId(),entry)==null);
        }
        var configured=channels.stream().map(c->c.specification().hostId()+":"+c.specification().containerId()).toList();
        require(configured.size()==expected.size() && new HashSet<>(configured).equals(expected.keySet()));
        return expected;
    }
    private static void profile(ProcessProfile profile) {
        require(profile!=null && PRISMA_PROFILE.equals(profile.kind()));
        match(profile.imageId(),"sha256:"+HEX);match(profile.entryExecutableSha256(),HEX);match(profile.helperExecutableSha256(),HEX);
        require(!profile.entryExecutableSha256().equals(profile.helperExecutableSha256()));
    }
    private static void requireCost(ModelExpectation expected,NativeProcessApiAdapter.CostInspection actual) {
        require(actual!=null && actual.model()!=null && actual.catalog()!=null && "CNY".equals(actual.declaredCurrency())
            && NativeCostSchema.CATALOG_VERSION.equals(actual.catalog().revision())
            && expected.cost().pricing().equals(actual.pricing()));
    }
    private static boolean sameAcceptingProcess(NativeProcessApiAdapter.ProcessIdentity actual,NativeProcessApiAdapter.ProcessIdentity expected) {
        return actual!=null && actual.namespacePid()==expected.namespacePid() && actual.pidNamespaceInode()==expected.pidNamespaceInode()
            && actual.hostStartTicks()==expected.hostStartTicks() && actual.observation().processId().equals(expected.observation().processId())
            && "ACCEPTING".equals(actual.observation().state());
    }
    private static Duration remaining(long deadline) {
        long nanos=deadline-System.nanoTime();
        if(nanos<=0)throw new IllegalStateException("Native worker observation timed out");
        return Duration.ofNanos(Math.min(nanos,Duration.ofSeconds(10).toNanos()));
    }

    static Probe probe(NativeProcessApiAdapter api,LiteLlmAdminAdapter transport) {
        return probe(api,transport,null);
    }
    static Probe probe(NativeProcessApiAdapter api,LiteLlmAdminAdapter transport,NativeV1AdminAdapter permissions) {
        return new Probe() {
            public NativeProcessApiAdapter.ProcessIdentity inspect(Duration timeout){return api.inspectWithin(timeout);}
            public NativeProcessApiAdapter.ProcessIdentity inspect(String process,Duration timeout){return api.inspectWithin(process,timeout);}
            public NativeProcessApiAdapter.ModelInspection inspectModel(String process,String deployment,Duration timeout){
                return api.inspectModelWithin(process,deployment,timeout);
            }
            public NativeProcessApiAdapter.CredentialInspection inspectCredential(String process,String deployment,
                NativeSecretContentHmac.Intent intent,String keyId,Duration timeout){
                return api.inspectCredentialWithin(process,deployment,intent,keyId,timeout);
            }
            public NativeProcessApiAdapter.CostInspection inspectCost(String process,String deployment,Duration timeout){
                return api.inspectCostWithin(process,deployment,timeout);
            }
            public NativeV1AdminAdapter.ProcessTeamAuthenticationObservation inspectTeamAuthentication(String process,String team,String organization,Duration timeout){
                if(permissions==null)throw new IllegalStateException("Native Team authentication inspection unavailable");
                return permissions.observeProcessTeamAuthentication(process,team,organization,timeout);
            }
            public String channelDigest(){return api.channelDigest();}
            public void close(){transport.close();}
        };
    }
    @Override public void close(){for(var channel:channels)channel.probe().close();}
}
