package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.integration.AiJson;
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
    public record ChannelSpec(String hostId,String containerId,String origin,String certificateSha256) { }
    public record Document(Integer schemaVersion,String kind,String manifestSha256,List<ChannelSpec> channels) { }
    public interface Probe {
        NativeProcessApiAdapter.ProcessIdentity inspect(Duration timeout);
        NativeProcessApiAdapter.ProcessIdentity inspect(String expectedProcessId,Duration timeout);
        default NativeProcessApiAdapter.ModelInspection inspectModel(String expectedProcessId,String deploymentId,Duration timeout) {
            throw new IllegalStateException("Process-local model inspection unavailable");
        }
        String channelDigest();
        void close();
    }
    public record Channel(ChannelSpec specification,Probe probe) { }
    public record Observed(String manifestSha256,String trustSha256,Instant checkedAt,
        List<NativeWorkerIdentityService.Match> workers,String retirementConclusion) { }
    /** Router identity for every declared channel; the independent full-fleet gate remains unresolved. */
    public record ModelObserved(Observed channels,List<NativeProcessApiAdapter.ModelAdoption> adoptions) { }
    private record ModelExpectation(String deploymentId,String modelId,String modelRevision,String priceRevision,String effectiveCostDigest) { }
    private final Supplier<NativeHostPidMapService.CurrentMaps> maps;
    private final Document document;
    private final List<Channel> channels;

    public NativeWorkerChannelService(Supplier<NativeHostPidMapService.CurrentMaps> maps,Document document,List<Channel> channels) {
        this.maps=Objects.requireNonNull(maps);this.document=document;this.channels=List.copyOf(channels);
        if(document!=null && !document.channels().equals(this.channels.stream().map(Channel::specification).toList()))
            throw new IllegalArgumentException("Worker channel configuration mismatch");
    }

    static Document parse(byte[] raw,AiJson json,String expectedManifestSha256,Set<String> expectedHostIds) {
        try {
            require(expectedManifestSha256!=null && expectedHostIds!=null);
            var document=read(raw,1_048_576,json,Document.class);
            var object=read(raw,1_048_576,json,Map.class);
            require(object.keySet().equals(Set.of("schemaVersion","kind","manifestSha256","channels"))
                && Objects.equals(document.schemaVersion(),1) && KIND.equals(document.kind())
                && expectedManifestSha256.equals(document.manifestSha256())
                && object.get("channels") instanceof List<?>);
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
        return observe(limit,new ModelExpectation(deploymentId,modelId,modelRevision,priceRevision,effectiveCostDigest));
    }

    private ModelObserved observe(Duration limit,ModelExpectation model) {
        if(limit==null || limit.isZero() || limit.isNegative() || limit.compareTo(Duration.ofSeconds(15))>0)
            throw new IllegalArgumentException("Native worker observation deadline out of range");
        if(TransactionSynchronizationManager.isActualTransactionActive())
            throw new IllegalStateException("Native worker observation cannot hold a business transaction");
        if(document==null)throw new EnterpriseException("NATIVE_WORKER_CHANNELS_NOT_CONFIGURED",503,
            "逐进程管理通道尚未配置");
        long deadline=System.nanoTime()+limit.toNanos();
        try {
            within(deadline);
            var before=maps.get();
            within(deadline);
            require(document.manifestSha256().equals(before.manifestSha256())
                && "UNVERIFIED".equals(before.retirementConclusion()));
            var expected=new HashMap<String,NativeHostPidMap.Process>();
            for(var host:before.hosts())for(var container:host.containers()) {
                require(container.processes().size()==1);
                var process=container.processes().getFirst();
                require(process.engineHostPid().equals(container.entryEngineHostPid()) && process.namespacePid()==1L);
                require(expected.put(host.hostId()+":"+container.containerId(),process)==null);
            }
            require(expected.size()==channels.size());
            var results=new ArrayList<NativeWorkerIdentityService.Match>();
            var adoptions=new ArrayList<NativeProcessApiAdapter.ModelAdoption>();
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
                    var inspected=probe.inspectModel(second.observation().processId(),model.deploymentId(),remaining(deadline));within(deadline);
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
                && before.trustSha256().equals(after.trustSha256())
                && before.hosts().equals(after.hosts()));
            return new ModelObserved(new Observed(after.manifestSha256(),after.trustSha256(),after.checkedAt(),
                List.copyOf(results),"UNVERIFIED"),List.copyOf(adoptions));
        }catch(Exception failure){throw new EnterpriseException("NATIVE_WORKER_CHANNELS_UNAVAILABLE",409,
            "声明的全部原生进程通道无法核清");}
    }

    private static void within(long deadline) {
        if(System.nanoTime()-deadline>=0)throw new IllegalStateException("Native worker observation timed out");
    }
    private static Duration remaining(long deadline) {
        long nanos=deadline-System.nanoTime();
        if(nanos<=0)throw new IllegalStateException("Native worker observation timed out");
        return Duration.ofNanos(Math.min(nanos,Duration.ofSeconds(10).toNanos()));
    }

    static Probe probe(NativeProcessApiAdapter api,LiteLlmAdminAdapter transport) {
        return new Probe() {
            public NativeProcessApiAdapter.ProcessIdentity inspect(Duration timeout){return api.inspectWithin(timeout);}
            public NativeProcessApiAdapter.ProcessIdentity inspect(String process,Duration timeout){return api.inspectWithin(process,timeout);}
            public NativeProcessApiAdapter.ModelInspection inspectModel(String process,String deployment,Duration timeout){
                return api.inspectModelWithin(process,deployment,timeout);
            }
            public String channelDigest(){return api.channelDigest();}
            public void close(){transport.close();}
        };
    }
    @Override public void close(){for(var channel:channels)channel.probe().close();}
}
