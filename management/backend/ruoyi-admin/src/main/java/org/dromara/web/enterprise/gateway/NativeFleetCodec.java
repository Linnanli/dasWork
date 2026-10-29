package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.integration.AiJson;
import java.nio.ByteBuffer;
import java.nio.charset.*;
import java.security.*;
import java.time.Instant;
import java.util.*;
import static org.dromara.web.enterprise.gateway.NativeFleetContracts.*;

/** Strict existing Compose collector format. Preserve incomplete/foreign observations instead of filtering them out. */
final class NativeFleetCodec {
    static final int MAX_SNAPSHOT=16_777_216;
    static final String HEX="[a-f0-9]{64}", REF="[A-Za-z0-9][A-Za-z0-9._:-]{0,127}";
    private NativeFleetCodec() { }
    static <T> T read(byte[] bytes,int maximum,AiJson json,Class<T> type) {
        try {
            require(bytes!=null && bytes.length>0 && bytes.length<=maximum);
            String text=StandardCharsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT).onUnmappableCharacter(CodingErrorAction.REPORT)
                .decode(ByteBuffer.wrap(bytes)).toString();
            return json.read(text,type);
        }catch(Exception failure){throw AiJson.invalid();}
    }
    static Manifest manifest(Manifest m) {
        require(m!=null && Objects.equals(m.schemaVersion(),1));uuid(m.enterpriseId());match(m.environment(),REF);AiJson.version(m.revision(),false);
        require(time(m.issuedAt()).isBefore(time(m.validUntil())));
        require(new NativeVersion("1.106.0","0.1.76","246c0e126b6ef09654af058a9f0cb966ad78c18d").equals(m.nativeVersion()));
        list(m.hosts(),1,64);var ids=new HashSet<String>();var contexts=new HashSet<String>();var engines=new HashSet<String>();int total=0;
        for(var h:m.hosts()) {
            require(h!=null);uuid(h.hostId());require(ids.add(h.hostId()));match(h.dockerContext(),"[A-Za-z0-9][A-Za-z0-9_.-]{0,63}");
            match(h.dockerEngineId(),REF);require(contexts.add(h.dockerContext()) && engines.add(h.dockerEngineId()));match(h.composeProject(),"[a-z0-9][a-z0-9_-]{0,62}");
            list(h.services(),1,16);var names=new HashSet<String>();int count=0;
            for(var s:h.services()) {require(s!=null);match(s.serviceName(),"[A-Za-z0-9][A-Za-z0-9_.-]{0,62}");require(names.add(s.serviceName()));
                match(s.releaseId(),REF);match(s.imageDigest(),"sha256:"+HEX);require(s.expectedReplicas()!=null && s.expectedReplicas()>=1 && s.expectedReplicas()<=128);count+=s.expectedReplicas();}
            require(count<=512);total+=count;
        }
        require(total<=4096);return m;
    }
    static Snapshot snapshot(byte[] raw,AiJson json,Manifest expected,String manifestDigest) {
        var s=read(raw,MAX_SNAPSHOT,json,Snapshot.class);require(Objects.equals(s.schemaVersion(),1));uuid(s.captureId());
        boolean single=HOST.equals(s.kind());require(single || FULL.equals(s.kind()));
        exactSnapshotKeys(read(raw,MAX_SNAPSHOT,json,Map.class),single);
        require(Objects.equals(s.scope(),single?"HOST_CONTAINER_METADATA_ONLY":"CONTAINER_METADATA_ONLY"));
        require(expected.equals(manifest(s.manifest())) && manifestDigest.equals(s.manifestSha256()) && "UNVERIFIED".equals(s.retirementConclusion()));
        var gaps=new ArrayList<>(GAPS);if(single)gaps.add("ONLY_ONE_DECLARED_HOST_COLLECTED");require(gaps.equals(s.blockedReasons()));
        var start=time(s.startedAt());var finish=time(s.finishedAt());require(!finish.isBefore(start));
        List<Host> hosts=expected.hosts();
        if(single) {
            var b=s.hostBinding();require(b!=null && Objects.equals(b.schemaVersion(),1) && "DASWORK_LITELLM_COMPOSE_HOST_BINDING_V1".equals(b.kind())
                && expected.enterpriseId().equals(b.enterpriseId()) && expected.environment().equals(b.environment()) && expected.revision().equals(b.fleetRevision())
                && manifestDigest.equals(b.fleetSha256()));match(s.hostBindingSha256(),HEX);
            hosts=hosts.stream().filter(h->h.hostId().equals(b.hostId())).toList();require(hosts.size()==1);
        }else require(s.hostBinding()==null && s.hostBindingSha256()==null);
        list(s.hosts(),hosts.size(),hosts.size());codes(s.observationIssues(),16);
        for(int i=0;i<hosts.size();i++) {
            var h=s.hosts().get(i);var e=hosts.get(i);require(h!=null && e.hostId().equals(h.hostId()) && e.dockerContext().equals(h.dockerContext())
                && e.dockerEngineId().equals(h.expectedEngineId()) && e.composeProject().equals(h.project()));
            if(h.observedEngineId()!=null)match(h.observedEngineId(),REF);
            require(h.state()!=null && Set.of("OBSERVED","INCOMPLETE","UNAVAILABLE").contains(h.state()));
            var hs=time(h.startedAt());var hf=time(h.finishedAt());require(!hs.isBefore(start) && !hf.isAfter(finish) && !hf.isBefore(hs));
            sorted(h.listedContainerIds(),2048,HEX);sorted(h.finalListedContainerIds(),2048,HEX);list(h.containers(),0,2048);codes(h.issues(),32);
            var seen=new HashSet<String>();
            for(var c:h.containers()) {container(c);require(seen.add(c.id()) && h.listedContainerIds().contains(c.id()));}
            // A signed collector may report failure. Contradictory claims cannot become a clean observation.
            if("OBSERVED".equals(h.state()))require(e.dockerEngineId().equals(h.observedEngineId()) && h.issues().isEmpty()
                && h.listedContainerIds().equals(h.finalListedContainerIds()) && seen.equals(new HashSet<>(h.listedContainerIds())));
            if("OBSERVED".equals(h.state()))clean(h,e,expected);
        }
        return s;
    }
    private static void clean(HostObservation h,Host e,Manifest manifest) {
        var slots=new HashSet<String>();
        for(var c:h.containers()) {
            var service=e.services().stream().filter(s->s.serviceName().equals(c.service())).findFirst().orElseThrow(AiJson::invalid);
            require(e.composeProject().equals(c.project()) && manifest.enterpriseId().equals(c.enterpriseId()) && manifest.environment().equals(c.environment())
                && service.releaseId().equals(c.releaseId()) && (service.imageDigest().equals(c.imageId()) || c.repoDigests().contains(service.imageDigest())) && "False".equals(c.oneoff())
                && "running".equals(c.state()) && (c.health()==null || "healthy".equals(c.health())));
            match(c.replica(),"[1-9][0-9]{0,2}");require(Integer.parseInt(c.replica())<=service.expectedReplicas() && slots.add(c.service()+":"+c.replica()));
        }
        require(h.containers().size()==e.services().stream().mapToInt(Service::expectedReplicas).sum());
    }
    private static void exactSnapshotKeys(Map<?,?> raw,boolean single) {
        var keys=new HashSet<>(List.of("schemaVersion","kind","scope","captureId","manifestSha256","manifest","startedAt","finishedAt","hosts","observationIssues","retirementConclusion","blockedReasons"));
        if(single)keys.addAll(List.of("hostBinding","hostBindingSha256"));require(raw.keySet().equals(keys));
        require(raw.get("hosts") instanceof List<?>);
        for(Object row:(List<?>)raw.get("hosts")) {
            require(row instanceof Map<?,?>);var h=(Map<?,?>)row;
            require(h.keySet().equals(Set.of("hostId","dockerContext","expectedEngineId","observedEngineId","project","startedAt","finishedAt","state","listedContainerIds","finalListedContainerIds","containers","issues")));
            require(h.get("containers") instanceof List<?>);
            for(Object container:(List<?>)h.get("containers"))require(container instanceof Map<?,?> c && c.keySet().equals(Set.of("id","name","imageId","project","service","replica","oneoff","releaseId","enterpriseId","environment","state","startedAt","restartCount","pid","health","repoDigests")));
        }
    }
    private static void container(Container c) {
        require(c!=null);match(c.id(),HEX);match(c.imageId(),"sha256:"+HEX);match(c.name(),"/[A-Za-z0-9][A-Za-z0-9_.-]{0,255}");
        for(String value:Arrays.asList(c.project(),c.service(),c.replica(),c.oneoff(),c.releaseId(),c.enterpriseId(),c.environment()))
            require(value!=null && value.length()<=128 && value.codePoints().noneMatch(Character::isISOControl));
        require(c.state()!=null && Set.of("created","running","paused","restarting","removing","exited","dead").contains(c.state()));time(c.startedAt());
        require(c.restartCount()!=null && c.restartCount()>=0 && c.restartCount()<=9_007_199_254_740_991L && c.pid()!=null && c.pid()>=0 && c.pid()<=Integer.MAX_VALUE);
        require(c.health()==null || Set.of("starting","healthy","unhealthy").contains(c.health()));sorted(c.repoDigests(),256,"sha256:"+HEX);
    }
    static byte[] signaturePayload(String collector,String digest) {
        match(collector,"[A-Za-z0-9][A-Za-z0-9_.-]{0,63}");match(digest,HEX);
        return (SIGNATURE+"\n"+collector+"\n"+digest+"\n").getBytes(StandardCharsets.US_ASCII);
    }
    static String hash(byte[] raw) {try{return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(raw));}catch(Exception impossible){throw new IllegalStateException();}}
    static byte[] base64(String value,int length) {try{require(value!=null);byte[] bytes=Base64.getDecoder().decode(value);require(bytes.length==length && Base64.getEncoder().encodeToString(bytes).equals(value));return bytes;}catch(Exception failure){throw AiJson.invalid();}}
    static Instant time(String value) {try{match(value,"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(?:\\.[0-9]{1,9})?Z");return Instant.parse(value);}catch(Exception failure){throw AiJson.invalid();}}
    static void uuid(String value) {require(value!=null && AiJson.uuid(value).toString().equals(value));}
    static void match(String value,String pattern) {require(value!=null && value.matches(pattern));}
    static void require(boolean yes) {if(!yes)throw AiJson.invalid();}
    static void list(List<?> value,int min,int max) {require(value!=null && value.size()>=min && value.size()<=max && value.stream().noneMatch(Objects::isNull));}
    private static void codes(List<String> values,int max) {list(values,0,max);for(String value:values)match(value,"[A-Z][A-Z0-9_]{0,95}");require(new HashSet<>(values).size()==values.size());}
    private static void sorted(List<String> values,int max,String pattern) {list(values,0,max);for(String value:values)match(value,pattern);require(values.equals(values.stream().distinct().sorted().toList()));}
}
