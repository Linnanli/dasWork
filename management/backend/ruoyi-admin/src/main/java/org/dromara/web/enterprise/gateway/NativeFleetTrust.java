package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.integration.AiJson;
import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;
import java.nio.file.*;
import java.security.*;
import java.security.spec.X509EncodedKeySpec;
import java.time.Instant;
import java.util.*;
import static org.dromara.web.enterprise.gateway.NativeFleetContracts.*;
import static org.dromara.web.enterprise.gateway.NativeFleetCodec.*;

/** Deployment-owned exact-byte manifest and collector trust pins. No trust enrollment through a browser or snapshot. */
public final class NativeFleetTrust {
    private final Manifest manifest;private final TrustDocument trust;private final String manifestHash,trustHash;
    private final AiJson json;
    private NativeFleetTrust(Manifest manifest,TrustDocument trust,String manifestHash,String trustHash,AiJson json) {
        this.manifest=manifest;this.trust=trust;this.manifestHash=manifestHash;this.trustHash=trustHash;this.json=json;
    }
    /** Empty inputs mean NOT_CONFIGURED; supplied malformed, partial or unpinned configuration fails startup. */
    public static NativeFleetTrust load(String manifestFile,String manifestPin,String trustFile,String trustPin,AiJson json) {
        try {
            if(List.of(manifestFile,manifestPin,trustFile,trustPin).stream().allMatch(String::isEmpty))return new NativeFleetTrust(null,null,null,null,json);
            byte[] mb=pinned(manifestFile,manifestPin),tb=pinned(trustFile,trustPin);
            var m=NativeFleetCodec.manifest(read(mb,1_048_576,json,Manifest.class));var t=read(tb,1_048_576,json,TrustDocument.class);
            require(Objects.equals(t.schemaVersion(),1) && "DASWORK_LITELLM_FLEET_TRUST_V1".equals(t.kind())
                && m.enterpriseId().equals(t.enterpriseId()) && m.environment().equals(t.environment()) && m.revision().equals(t.fleetRevision()) && manifestPin.equals(t.fleetSha256()));
            require(!time(t.issuedAt()).isBefore(time(m.issuedAt())) && !time(t.validUntil()).isAfter(time(m.validUntil())) && time(t.issuedAt()).isBefore(time(t.validUntil())));
            list(t.collectors(),1,64);var collectors=new HashSet<String>();var keys=new HashSet<String>();var assigned=new HashSet<String>();
            var hosts=m.hosts().stream().map(Host::hostId).collect(java.util.stream.Collectors.toSet());
            for(var c:t.collectors()) {
                match(c.id(),"[A-Za-z0-9][A-Za-z0-9_.-]{0,63}");require(collectors.add(c.id()));byte[] der=base64(c.publicKey(),44);
                require(HexFormat.of().formatHex(Arrays.copyOf(der,12)).equals("302a300506032b6570032100") && keys.add(c.publicKey()));key(c);
                list(c.hostIds(),1,64);require(c.hostIds().size()==1 || new HashSet<>(c.hostIds()).equals(hosts));
                for(String host:c.hostIds()){uuid(host);require(hosts.contains(host) && assigned.add(host));}
            }
            require(assigned.equals(hosts));return new NativeFleetTrust(m,t,manifestPin,trustPin,json);
        }catch(Exception failure){throw new IllegalStateException("Native fleet deployment configuration unavailable");}
    }
    public boolean configured(){return manifest!=null;}
    Manifest manifest(){return manifest;}
    String manifestHash(){return manifestHash;}
    String trustHash(){return trustHash;}
    List<Collector> collectors(){return trust.collectors();}
    Snapshot snapshot(byte[] raw){return NativeFleetCodec.snapshot(raw,json,manifest,manifestHash);}
    String state(String enterprise,Instant now) {
        if(!configured())return "NOT_CONFIGURED";
        if(!manifest.enterpriseId().equals(enterprise))return "ENTERPRISE_MISMATCH";
        if(now.isBefore(time(trust.issuedAt())))return "NOT_YET_VALID";
        if(!now.isBefore(time(trust.validUntil())))return "EXPIRED";
        return "AVAILABLE";
    }
    record Verified(Snapshot snapshot,byte[] raw,String collectorId,String publicKey,String digest,byte[] signature) { }
    record VerifiedCensus(NativeProcessCensus.Document census,byte[] raw,String collectorId,String publicKey,String digest,byte[] signature) { }
    record VerifiedPidMap(NativeHostPidMap.Document pidMap,byte[] raw,String collectorId,String publicKey,String digest,byte[] signature) { }
    record VerifiedIngress(NativeDirectIngress.Document document,byte[] raw,String collectorId,String publicKey,String digest,byte[] signature) { }
    VerifiedIngress verifyIngress(String enterprise,String collectorId,String signature,byte[] raw,Instant now) {
        if(!"AVAILABLE".equals(state(enterprise,now)))throw unavailable();
        try {
            var c=trust.collectors().stream().filter(row->row.id().equals(collectorId)).findFirst().orElseThrow(AiJson::invalid);
            require(raw!=null && raw.length>0 && raw.length<=NativeDirectIngress.MAX_BYTES);
            byte[] sig=base64(signature,64);String digest=hash(raw);
            var verifier=Signature.getInstance("Ed25519");verifier.initVerify(key(c));
            verifier.update(NativeDirectIngress.signaturePayload(collectorId,digest));require(verifier.verify(sig));
            var d=NativeDirectIngress.parse(raw,json);
            require(manifestHash.equals(d.manifestSha256()) && manifest.enterpriseId().equals(d.enterpriseId())
                && manifest.environment().equals(d.environment()) && c.hostIds().equals(List.of(d.hostId()))
                && manifest.hosts().stream().anyMatch(h->h.hostId().equals(d.hostId()) && h.dockerEngineId().equals(d.dockerEngineId()))
                && !time(d.startedAt()).isBefore(time(trust.issuedAt())) && !time(d.finishedAt()).isAfter(now)
                && time(d.finishedAt()).isBefore(time(trust.validUntil())));
            return new VerifiedIngress(d,raw.clone(),collectorId,c.publicKey(),digest,sig);
        }catch(Exception failure){throw new EnterpriseException("NATIVE_DIRECT_INGRESS_SOURCE_UNTRUSTED",400,"直连入口观察的签名或部署范围无法核验");}
    }
    Verified verify(String enterprise,String collectorId,String signature,byte[] raw,Instant now) {
        if(!"AVAILABLE".equals(state(enterprise,now)))throw unavailable();
        try {
            var c=trust.collectors().stream().filter(row->row.id().equals(collectorId)).findFirst().orElseThrow(AiJson::invalid);
            require(raw!=null && raw.length>0 && raw.length<=MAX_SNAPSHOT);byte[] sig=base64(signature,64);String digest=hash(raw);
            var verifier=Signature.getInstance("Ed25519");verifier.initVerify(key(c));verifier.update(signaturePayload(collectorId,digest));require(verifier.verify(sig));
            var s=snapshot(raw);
            require(new HashSet<>(s.hosts().stream().map(HostObservation::hostId).toList()).equals(new HashSet<>(c.hostIds())));
            require(!time(s.startedAt()).isBefore(time(trust.issuedAt())) && !time(s.finishedAt()).isAfter(now)
                && time(s.finishedAt()).isBefore(time(trust.validUntil())));
            return new Verified(s,raw.clone(),collectorId,c.publicKey(),digest,sig);
        }catch(Exception failure){throw new EnterpriseException("NATIVE_FLEET_SOURCE_UNTRUSTED",400,"实例盘点来源、签名或固定范围无法核验");}
    }
    VerifiedCensus verifyCensus(String enterprise,String collectorId,String signature,byte[] raw,Instant now) {
        if(!"AVAILABLE".equals(state(enterprise,now)))throw unavailable();
        try {
            var c=trust.collectors().stream().filter(row->row.id().equals(collectorId)).findFirst().orElseThrow(AiJson::invalid);
            require(raw!=null && raw.length>0 && raw.length<=MAX_SNAPSHOT);
            byte[] sig=base64(signature,64);String digest=hash(raw);
            var verifier=Signature.getInstance("Ed25519");verifier.initVerify(key(c));
            verifier.update(NativeProcessCensus.signaturePayload(collectorId,digest));require(verifier.verify(sig));
            var document=NativeProcessCensus.parse(raw,json);
            require(manifestHash.equals(document.manifestSha256()) && c.hostIds().contains(document.hostId())
                && manifest.hosts().stream().anyMatch(h->h.hostId().equals(document.hostId()) && h.dockerEngineId().equals(document.dockerEngineId())));
            require(!time(document.startedAt()).isBefore(time(trust.issuedAt())) && !time(document.finishedAt()).isAfter(now)
                && time(document.finishedAt()).isBefore(time(trust.validUntil())));
            return new VerifiedCensus(document,raw.clone(),collectorId,c.publicKey(),digest,sig);
        }catch(Exception failure){throw new EnterpriseException("NATIVE_PROCESS_CENSUS_SOURCE_UNTRUSTED",400,"进程盘点来源、签名或固定范围无法核验");}
    }
    VerifiedPidMap verifyPidMap(String enterprise,String collectorId,String signature,byte[] raw,Instant now) {
        if(!"AVAILABLE".equals(state(enterprise,now)))throw unavailable();
        try {
            var c=trust.collectors().stream().filter(row->row.id().equals(collectorId)).findFirst().orElseThrow(AiJson::invalid);
            require(raw!=null && raw.length>0 && raw.length<=MAX_SNAPSHOT);
            byte[] sig=base64(signature,64);String digest=hash(raw);
            var document=NativeHostPidMap.parse(raw,json);
            var verifier=Signature.getInstance("Ed25519");verifier.initVerify(key(c));
            verifier.update(NativeHostPidMap.signaturePayload(collectorId,digest,document.schemaVersion()));require(verifier.verify(sig));
            require(manifestHash.equals(document.manifestSha256()) && c.hostIds().contains(document.hostId())
                && manifest.hosts().stream().anyMatch(h->h.hostId().equals(document.hostId()) && h.dockerEngineId().equals(document.dockerEngineId())));
            require(!time(document.startedAt()).isBefore(time(trust.issuedAt())) && !time(document.finishedAt()).isAfter(now)
                && time(document.finishedAt()).isBefore(time(trust.validUntil())));
            return new VerifiedPidMap(document,raw.clone(),collectorId,c.publicKey(),digest,sig);
        }catch(Exception failure){throw new EnterpriseException("NATIVE_PID_MAP_SOURCE_UNTRUSTED",400,"宿主 PID 对照来源、签名或固定范围无法核验");}
    }
    Instant usableUntil(Instant finished){return finished.plusSeconds(300).isBefore(time(trust.validUntil()))?finished.plusSeconds(300):time(trust.validUntil());}
    private static PublicKey key(Collector collector) throws Exception {return KeyFactory.getInstance("Ed25519").generatePublic(new X509EncodedKeySpec(base64(collector.publicKey(),44)));}
    static byte[] pinned(String file,String pin) throws Exception {
        match(pin,HEX);Path path=Path.of(file);require(path.isAbsolute() && Files.isRegularFile(path,LinkOption.NOFOLLOW_LINKS));
        try(var channel=Files.newByteChannel(path,Set.of(StandardOpenOption.READ,LinkOption.NOFOLLOW_LINKS));var out=new ByteArrayOutputStream()) {
            var buffer=ByteBuffer.allocate(8192);
            while(channel.read(buffer)>=0){require(out.size()+buffer.position()<=1_048_576);out.write(buffer.array(),0,buffer.position());buffer.clear();}
            byte[] raw=out.toByteArray();require(hash(raw).equals(pin));return raw;
        }
    }
    static EnterpriseException unavailable(){return new EnterpriseException("NATIVE_FLEET_SOURCE_UNAVAILABLE",503,"正式实例清单与采集来源尚未就绪");}
}
