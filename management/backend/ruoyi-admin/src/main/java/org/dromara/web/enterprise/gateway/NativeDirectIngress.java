package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.integration.AiJson;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.*;
import static org.dromara.web.enterprise.gateway.NativeFleetCodec.*;

/** Operator-observed published Docker endpoint; worker adoption and business qualification are separate. */
public final class NativeDirectIngress {
    public static final String KIND="DASWORK_LITELLM_DIRECT_INGRESS_V1";
    public static final String ROUTE="DASWORK_LITELLM_DIRECT_ROUTE_V1";
    public static final String PROFILE="DOCKER_PUBLISHED_SINGLE_WORKER_V1";
    public static final String SIGNATURE="DASWORK_LITELLM_DIRECT_INGRESS_SIGNATURE_V1";
    public static final int MAX_BYTES=65_536;
    private NativeDirectIngress() { }

    public record Route(Integer schemaVersion,String kind,String profile,String enterpriseId,String environment,
        String manifestSha256,String hostId,String origin) { }
    public record Document(Integer schemaVersion,String kind,String profile,String captureId,String enterpriseId,String environment,
        String manifestSha256,String routeSha256,String sourceCaptureId,String sourceSnapshotSha256,String hostId,
        String dockerEngineId,String origin,String containerId,String imageId,Long entryEngineHostPid,
        String containerStartedAt,Long restartCount,String commandSha256,String startedAt,String finishedAt) { }
    public record Receipt(String captureId,String sourceCaptureId,String collectorId,String ingressSha256,
        String routeSha256,String startedAt,String finishedAt,String recordedAt,String usableUntil,String sourceAuthentication) { }

    static Route route(byte[] raw,AiJson json,NativeFleetTrust trust,String inference) {
        var r=read(raw,MAX_BYTES,json,Route.class);
        require(read(raw,MAX_BYTES,json,Map.class).keySet().equals(Set.of("schemaVersion","kind","profile","enterpriseId",
            "environment","manifestSha256","hostId","origin")));
        require(trust.configured() && Objects.equals(r.schemaVersion(),1) && ROUTE.equals(r.kind()) && PROFILE.equals(r.profile())
            && r.enterpriseId().equals(trust.manifest().enterpriseId()) && r.environment().equals(trust.manifest().environment())
            && r.manifestSha256().equals(trust.manifestHash()) && trust.manifest().hosts().size()==1);
        var host=trust.manifest().hosts().getFirst();
        require(host.hostId().equals(r.hostId()) && host.services().size()==1 && host.services().getFirst().expectedReplicas()==1);
        endpoint(r.origin());
        var target=URI.create(inference);
        require("https".equals(target.getScheme()) && target.getRawUserInfo()==null && target.getRawQuery()==null && target.getRawFragment()==null
            && Set.of("","/v1","/v1/").contains(target.getRawPath())
            && ("https://"+target.getRawAuthority()).equals(r.origin()));
        return r;
    }

    static Document parse(byte[] raw,AiJson json) {
        var d=read(raw,MAX_BYTES,json,Document.class);
        require(read(raw,MAX_BYTES,json,Map.class).keySet().equals(Set.of("schemaVersion","kind","profile","captureId",
            "enterpriseId","environment","manifestSha256","routeSha256","sourceCaptureId","sourceSnapshotSha256","hostId",
            "dockerEngineId","origin","containerId","imageId","entryEngineHostPid","containerStartedAt","restartCount",
            "commandSha256","startedAt","finishedAt")));
        require(Objects.equals(d.schemaVersion(),1) && KIND.equals(d.kind()) && PROFILE.equals(d.profile()));
        for(String id:List.of(d.captureId(),d.enterpriseId(),d.sourceCaptureId(),d.hostId()))uuid(id);
        for(String digest:List.of(d.manifestSha256(),d.routeSha256(),d.sourceSnapshotSha256(),d.containerId(),d.commandSha256()))match(digest,HEX);
        match(d.imageId(),"sha256:"+HEX);match(d.environment(),REF);match(d.dockerEngineId(),REF);
        require(d.entryEngineHostPid()!=null && d.entryEngineHostPid()>=1 && d.entryEngineHostPid()<=Integer.MAX_VALUE
            && d.restartCount()!=null && d.restartCount()>=0 && d.restartCount()<=9_007_199_254_740_991L);
        endpoint(d.origin());
        require(!time(d.containerStartedAt()).isAfter(time(d.startedAt())) && !time(d.finishedAt()).isBefore(time(d.startedAt()))
            && time(d.finishedAt()).isBefore(time(d.startedAt()).plusSeconds(60)));
        return d;
    }

    static void linked(Document d,NativeFleetContracts.Snapshot snapshot,String snapshotDigest) {
        require(NativeFleetContracts.HOST.equals(snapshot.kind()) && snapshot.captureId().equals(d.sourceCaptureId())
            && snapshotDigest.equals(d.sourceSnapshotSha256()) && snapshot.manifestSha256().equals(d.manifestSha256())
            && snapshot.observationIssues().isEmpty() && snapshot.hosts().size()==1);
        var host=snapshot.hosts().getFirst();
        require(host.hostId().equals(d.hostId()) && host.observedEngineId().equals(d.dockerEngineId())
            && "OBSERVED".equals(host.state()) && host.issues().isEmpty() && host.containers().size()==1);
        var c=host.containers().getFirst();
        require(c.id().equals(d.containerId()) && c.imageId().equals(d.imageId()) && c.pid().equals(d.entryEngineHostPid())
            && c.startedAt().equals(d.containerStartedAt()) && c.restartCount().equals(d.restartCount())
            && !time(d.startedAt()).isBefore(time(snapshot.finishedAt()))
            && time(d.finishedAt()).isBefore(time(snapshot.finishedAt()).plusSeconds(300)));
    }

    static void endpoint(String origin) {
        var uri=URI.create(origin);
        require("https".equals(uri.getScheme()) && uri.getRawUserInfo()==null && uri.getRawQuery()==null && uri.getRawFragment()==null
            && "".equals(uri.getRawPath()) && uri.getPort()>0 && uri.getPort()<=65535);
        String host=uri.getHost();require(host!=null && host.matches("(?:[0-9]{1,3}\\.){3}[0-9]{1,3}"));
        var parts=host.split("\\.");
        for(String part:parts)require(Integer.parseInt(part)<=255 && Integer.toString(Integer.parseInt(part)).equals(part));
        require(!"0.0.0.0".equals(host) && Integer.parseInt(parts[0])<224
            && origin.equals("https://"+host+":"+uri.getPort()));
    }
    static byte[] signaturePayload(String collector,String digest) {
        match(collector,"[A-Za-z0-9][A-Za-z0-9_.-]{0,63}");match(digest,HEX);
        return (SIGNATURE+"\n"+collector+"\n"+digest+"\n").getBytes(StandardCharsets.US_ASCII);
    }
}
