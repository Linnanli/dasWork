package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.integration.AiJson;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.*;
import static org.dromara.web.enterprise.gateway.NativeFleetCodec.*;

/** Signed Linux host-local PID translation; process membership and retirement remain unverified. */
public final class NativeHostPidMap {
    public static final String KIND="DASWORK_LITELLM_HOST_LOCAL_PID_MAP_V1";
    public static final String KIND_V2="DASWORK_LITELLM_HOST_LOCAL_PID_MAP_V2";
    public static final String SIGNATURE="DASWORK_LITELLM_HOST_LOCAL_PID_MAP_SIGNATURE_V1";
    public static final String SIGNATURE_V2="DASWORK_LITELLM_HOST_LOCAL_PID_MAP_SIGNATURE_V2";
    public static final String SCOPE="HOST_LOCAL_PROCFS_METADATA_ONLY";
    public static final List<String> GAPS=List.of("FLEET_COMPLETENESS_NOT_ATTESTED","NATIVE_WORKER_CHANNELS_NOT_CONNECTED",
        "PROCESS_HISTORY_NOT_CONNECTED","PROVIDER_AND_FEES_NOT_RECONCILED","HOST_LOCAL_PROCFS_NOT_INDEPENDENTLY_ATTESTED");
    private NativeHostPidMap() { }
    public record Process(Long engineHostPid,Long parentEngineHostPid,Long pidNamespaceInode,Long namespacePid,Long hostStartTicks,
        @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL) String executableName,
        @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL) String executableSha256) {
        public Process(Long pid,Long parent,Long inode,Long namespace,Long ticks){this(pid,parent,inode,namespace,ticks,null,null);}
    }
    public record Container(String containerId,Long entryEngineHostPid,List<Process> processes) { }
    public record Document(Integer schemaVersion,String kind,String scope,String captureId,String censusSha256,
        String censusCaptureId,String sourceSnapshotSha256,String manifestSha256,String hostBindingSha256,
        String hostId,String dockerEngineId,String startedAt,String finishedAt,List<Container> containers,
        String retirementConclusion,List<String> blockedReasons) { }
    public record Receipt(String captureId,String censusCaptureId,String collectorId,String manifestSha256,
        String trustSha256,String pidMapSha256,String hostId,String startedAt,String finishedAt,
        String recordedAt,String usableUntil,String sourceAuthentication,String retirementConclusion) { }

    static Document parse(byte[] raw,AiJson json) {
        var d=read(raw,MAX_SNAPSHOT,json,Document.class);
        require(d!=null && (Objects.equals(d.schemaVersion(),1) && KIND.equals(d.kind())
            || Objects.equals(d.schemaVersion(),2) && KIND_V2.equals(d.kind())) && SCOPE.equals(d.scope()));
        boolean binaries=Objects.equals(d.schemaVersion(),2);
        var object=read(raw,MAX_SNAPSHOT,json,Map.class);
        require(object.keySet().equals(Set.of("schemaVersion","kind","scope","captureId","censusSha256",
            "censusCaptureId","sourceSnapshotSha256","manifestSha256","hostBindingSha256","hostId",
            "dockerEngineId","startedAt","finishedAt","containers","retirementConclusion","blockedReasons")));
        uuid(d.captureId());uuid(d.censusCaptureId());uuid(d.hostId());
        for(String digest:List.of(d.censusSha256(),d.sourceSnapshotSha256(),d.manifestSha256(),d.hostBindingSha256()))match(digest,HEX);
        match(d.dockerEngineId(),REF);
        require(!time(d.finishedAt()).isBefore(time(d.startedAt())) && "UNVERIFIED".equals(d.retirementConclusion())
            && GAPS.equals(d.blockedReasons()));
        list(d.containers(),1,512);
        require(object.get("containers") instanceof List<?>);
        var rawRows=(List<?>)object.get("containers");
        require(rawRows.size()==d.containers().size());
        var ids=new ArrayList<String>();var hostPids=new HashSet<Long>();var nativePids=new HashSet<String>();int count=0;
        for(int i=0;i<d.containers().size();i++) {
            var c=d.containers().get(i);require(rawRows.get(i) instanceof Map<?,?>);
            var rawContainer=(Map<?,?>)rawRows.get(i);
            require(rawContainer.keySet().equals(Set.of("containerId","entryEngineHostPid","processes"))
                && rawContainer.get("processes") instanceof List<?>);
            match(c.containerId(),HEX);range(c.entryEngineHostPid(),1,Integer.MAX_VALUE);ids.add(c.containerId());
            list(c.processes(),1,4096);var rawProcesses=(List<?>)rawContainer.get("processes");
            require(rawProcesses.size()==c.processes().size());
            var ordered=new ArrayList<Long>();
            for(int j=0;j<c.processes().size();j++) {
                var fields=new HashSet<>(Set.of("engineHostPid","parentEngineHostPid","pidNamespaceInode","namespacePid","hostStartTicks"));
                if(binaries)fields.addAll(Set.of("executableName","executableSha256"));
                require(rawProcesses.get(j) instanceof Map<?,?> row && row.keySet().equals(fields));
                var p=c.processes().get(j);
                if(binaries){match(p.executableName(),"[A-Za-z0-9_.-]{1,128}");match(p.executableSha256(),HEX);}
                range(p.engineHostPid(),1,Integer.MAX_VALUE);range(p.parentEngineHostPid(),0,Integer.MAX_VALUE);
                range(p.pidNamespaceInode(),1,Long.MAX_VALUE);range(p.namespacePid(),1,Integer.MAX_VALUE);
                range(p.hostStartTicks(),1,Long.MAX_VALUE);
                require(hostPids.add(p.engineHostPid())
                    && nativePids.add(p.pidNamespaceInode()+":"+p.namespacePid()));
                ordered.add(p.engineHostPid());count++;
            }
            require(ordered.equals(ordered.stream().distinct().sorted().toList())
                && ordered.contains(c.entryEngineHostPid()));
        }
        require(ids.equals(ids.stream().distinct().sorted().toList()) && count<=16_384);
        return d;
    }
    static void linked(Document d,NativeProcessCensus.Document source,String sourceDigest) {
        require(source.captureId().equals(d.censusCaptureId()) && sourceDigest.equals(d.censusSha256())
            && source.sourceSnapshotSha256().equals(d.sourceSnapshotSha256())
            && source.manifestSha256().equals(d.manifestSha256())
            && source.hostBindingSha256().equals(d.hostBindingSha256())
            && source.hostId().equals(d.hostId()) && source.dockerEngineId().equals(d.dockerEngineId())
            && source.observationIssues().isEmpty() && source.containers().size()==d.containers().size());
        var byId=new HashMap<String,NativeProcessCensus.ContainerProcess>();
        for(var c:source.containers())require(c.before().equals(c.after()) && byId.put(c.containerId(),c)==null);
        for(var c:d.containers()) {
            var original=byId.get(c.containerId());
            require(original!=null && original.entryEngineHostPid().equals(c.entryEngineHostPid())
                && original.after().size()==c.processes().size());
            for(int i=0;i<c.processes().size();i++) {
                var before=original.after().get(i);var mapped=c.processes().get(i);
                require(before.engineHostPid().equals(mapped.engineHostPid())
                    && before.parentEngineHostPid().equals(mapped.parentEngineHostPid())
                    && before.pidNamespaceInode().equals(mapped.pidNamespaceInode()));
                if(mapped.engineHostPid().equals(c.entryEngineHostPid()))require(mapped.namespacePid()==1L);
            }
        }
        Instant sourceFinish=time(source.finishedAt()),start=time(d.startedAt()),finish=time(d.finishedAt());
        require(!start.isBefore(sourceFinish) && !finish.isAfter(sourceFinish.plusSeconds(300)));
    }
    static byte[] signaturePayload(String collector,String digest) {
        return signaturePayload(collector,digest,1);
    }
    static byte[] signaturePayload(String collector,String digest,int version) {
        match(collector,"[A-Za-z0-9][A-Za-z0-9_.-]{0,63}");match(digest,HEX);
        require(version==1 || version==2);
        return ((version==1?SIGNATURE:SIGNATURE_V2)+"\n"+collector+"\n"+digest+"\n").getBytes(StandardCharsets.US_ASCII);
    }
    private static void range(Long value,long low,long high){require(value!=null && value>=low && value<=high);}
}
