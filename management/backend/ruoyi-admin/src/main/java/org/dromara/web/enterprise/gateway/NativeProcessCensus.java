package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.integration.AiJson;
import java.time.Instant;
import java.util.*;
import static org.dromara.web.enterprise.gateway.NativeFleetCodec.*;
import static org.dromara.web.enterprise.gateway.NativeFleetContracts.*;

/** Signed host process samples. PIDs are evidence metadata, never a complete worker set or retirement authority. */
public final class NativeProcessCensus {
    public static final String KIND="DASWORK_LITELLM_COMPOSE_HOST_PROCESS_CENSUS_V1";
    public static final String SIGNATURE="DASWORK_LITELLM_PROCESS_CENSUS_SIGNATURE_V1";
    public static final String SCOPE="HOST_PROCESS_METADATA_ONLY";
    public static final List<String> GAPS=List.of("FLEET_COMPLETENESS_NOT_ATTESTED","COLLECTOR_PROVENANCE_NOT_CONNECTED",
        "NATIVE_WORKER_CHANNELS_NOT_CONNECTED","PROCESS_HISTORY_NOT_CONNECTED","PROVIDER_AND_FEES_NOT_RECONCILED");
    private static final Set<String> ISSUES=Set.of("PROCESS_SET_CHANGED_DURING_CENSUS","CONTAINER_SET_CHANGED_DURING_CENSUS",
        "CONTAINER_METADATA_CHANGED_DURING_CENSUS","DOCKER_ENGINE_ID_CHANGED_DURING_CENSUS","FLEET_INPUT_EXPIRED_DURING_CENSUS");
    private NativeProcessCensus() { }
    public record Process(Long engineHostPid,Long parentEngineHostPid,Long pidNamespaceInode) { }
    public record ContainerProcess(String containerId,Long entryEngineHostPid,List<Process> before,List<Process> after) { }
    public record Document(Integer schemaVersion,String kind,String scope,String captureId,String manifestSha256,
        String hostBindingSha256,String sourceSnapshotSha256,String sourceCaptureId,String hostId,String dockerEngineId,
        String startedAt,String finishedAt,List<ContainerProcess> containers,List<String> observationIssues,
        String retirementConclusion,List<String> blockedReasons) { }
    public record Receipt(String captureId,String sourceCaptureId,String collectorId,String manifestSha256,String trustSha256,
        String censusSha256,String hostId,String startedAt,String finishedAt,String recordedAt,String usableUntil,
        boolean observationComplete,String sourceAuthentication,String retirementConclusion) { }
    static Document parse(byte[] raw,AiJson json) {
        var d=read(raw,MAX_SNAPSHOT,json,Document.class);
        require(Objects.equals(d.schemaVersion(),1) && KIND.equals(d.kind()) && SCOPE.equals(d.scope()));
        exact(read(raw,MAX_SNAPSHOT,json,Map.class),Set.of("schemaVersion","kind","scope","captureId","manifestSha256",
            "hostBindingSha256","sourceSnapshotSha256","sourceCaptureId","hostId","dockerEngineId","startedAt",
            "finishedAt","containers","observationIssues","retirementConclusion","blockedReasons"));
        uuid(d.captureId());uuid(d.sourceCaptureId());uuid(d.hostId());
        match(d.manifestSha256(),HEX);match(d.hostBindingSha256(),HEX);match(d.sourceSnapshotSha256(),HEX);
        match(d.dockerEngineId(),REF);require(!time(d.finishedAt()).isBefore(time(d.startedAt())));
        require("UNVERIFIED".equals(d.retirementConclusion()) && GAPS.equals(d.blockedReasons()));
        list(d.observationIssues(),0,ISSUES.size());
        require(d.observationIssues().equals(d.observationIssues().stream().distinct().sorted().toList())
            && ISSUES.containsAll(d.observationIssues()));
        list(d.containers(),1,512);var ids=new ArrayList<String>();int before=0,after=0;boolean changed=false;
        for(var c:d.containers()) {
            require(c!=null);match(c.containerId(),HEX);ids.add(c.containerId());
            positive(c.entryEngineHostPid());
            before+=sample(c.before());after+=sample(c.after());
            require(c.before().stream().anyMatch(p->p.engineHostPid().equals(c.entryEngineHostPid())));
            changed|=!c.before().equals(c.after());
        }
        require(ids.equals(ids.stream().distinct().sorted().toList()) && before<=16_384 && after<=16_384
            && changed==d.observationIssues().contains("PROCESS_SET_CHANGED_DURING_CENSUS"));
        return d;
    }
    private static int sample(List<Process> values) {
        list(values,1,4096);var pids=new ArrayList<Long>();
        for(var p:values) {
            require(p!=null);positive(p.engineHostPid());range(p.parentEngineHostPid(),0,Integer.MAX_VALUE);
            range(p.pidNamespaceInode(),1,Long.MAX_VALUE);pids.add(p.engineHostPid());
        }
        require(pids.equals(pids.stream().distinct().sorted().toList()));return values.size();
    }
    private static void positive(Long value){range(value,1,Integer.MAX_VALUE);}
    private static void range(Long value,long low,long high){require(value!=null && value>=low && value<=high);}
    private static void exact(Map<?,?> value,Set<String> keys){require(value.keySet().equals(keys));}
    static void linked(Document d,Snapshot source,String sourceDigest) {
        require(HOST.equals(source.kind()) && sourceDigest.equals(d.sourceSnapshotSha256())
            && source.captureId().equals(d.sourceCaptureId()) && source.manifestSha256().equals(d.manifestSha256())
            && source.hostBindingSha256().equals(d.hostBindingSha256())
            && source.hostBinding()!=null && source.hostBinding().hostId().equals(d.hostId())
            && source.hosts().size()==1);
        var h=source.hosts().getFirst();
        require("OBSERVED".equals(h.state()) && h.issues().isEmpty() && source.observationIssues().isEmpty()
            && d.hostId().equals(h.hostId()) && d.dockerEngineId().equals(h.observedEngineId())
            && h.containers().size()==d.containers().size());
        var byId=new HashMap<String,Container>();
        for(var c:h.containers())require(byId.put(c.id(),c)==null);
        for(var c:d.containers()) {
            var original=byId.get(c.containerId());
            require(original!=null && original.pid().equals(c.entryEngineHostPid()) && original.pid()>0);
        }
        Instant sourceFinish=time(source.finishedAt()), start=time(d.startedAt()), finish=time(d.finishedAt());
        require(!start.isBefore(sourceFinish) && !finish.isAfter(sourceFinish.plusSeconds(300)));
    }
    static byte[] signaturePayload(String collector,String digest) {
        match(collector,"[A-Za-z0-9][A-Za-z0-9_.-]{0,63}");match(digest,HEX);
        return (SIGNATURE+"\n"+collector+"\n"+digest+"\n").getBytes(java.nio.charset.StandardCharsets.US_ASCII);
    }
}
