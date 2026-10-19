package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.integration.AiJson;
import java.nio.file.*;
import java.security.*;
import java.time.Instant;
import java.util.*;
import tools.jackson.databind.json.JsonMapper;

/** Explicit synthetic metadata and short-lived collector keys; never a production fleet, native worker or entitlement. */
final class NativeFleetFixture {
    static final AiJson JSON=new AiJson(JsonMapper.builder().build());
    final Path root;final KeyPair keys;final Map<String,Object> manifest;final Map<String,Object> trust;
    final String enterprise;final List<String> hosts;final Instant clock;
    NativeFleetFixture(Path root,String enterprise,Instant clock,int hostCount) throws Exception {
        this.root=root;this.enterprise=enterprise;this.clock=clock;Files.createDirectories(root);keys=KeyPairGenerator.getInstance("Ed25519").generateKeyPair();
        hosts=java.util.stream.IntStream.range(0,hostCount).mapToObj(i->UUID.randomUUID().toString()).toList();
        var rows=new ArrayList<Map<String,Object>>();
        for(int i=0;i<hostCount;i++)rows.add(Map.of("hostId",hosts.get(i),"dockerContext","fixture-"+i,"dockerEngineId","engine-"+i,"composeProject","fixture-litellm",
            "services",List.of(Map.of("serviceName","proxy","releaseId","fixture-release","imageDigest","sha256:"+"b".repeat(64),"expectedReplicas",1))));
        manifest=new LinkedHashMap<>(Map.of("schemaVersion",1,"enterpriseId",enterprise,"environment","isolated-fixture","revision","9007199254740993",
            "issuedAt",clock.minusSeconds(3600).toString(),"validUntil",clock.plusSeconds(3600).toString(),"nativeVersion",Map.of("core","1.106.0","enterprise","0.1.76","referenceCommit","246c0e126b6ef09654af058a9f0cb966ad78c18d"),"hosts",rows));
        var collectors=new ArrayList<Map<String,Object>>();
        // A second distinct collector key is generated when testing single-host aggregation.
        collectors.add(Map.of("id","fixture-collector","publicKey",Base64.getEncoder().encodeToString(keys.getPublic().getEncoded()),"hostIds",hosts));
        trust=new LinkedHashMap<>(Map.of("schemaVersion",1,"kind","DASWORK_LITELLM_FLEET_TRUST_V1","enterpriseId",enterprise,"environment","isolated-fixture",
            "fleetRevision","9007199254740993","fleetSha256",digest(manifest),"issuedAt",clock.minusSeconds(3600).toString(),"validUntil",clock.plusSeconds(3600).toString(),"collectors",collectors));
    }
    NativeFleetTrust load() throws Exception {
        Files.write(root.resolve("fleet.json"),bytes(manifest));Files.write(root.resolve("trust.json"),bytes(trust));
        return NativeFleetTrust.load(root.resolve("fleet.json").toString(),digest(manifest),root.resolve("trust.json").toString(),digest(trust),JSON);
    }
    Map<String,Object> snapshot(Instant finish,boolean single) {
        var rows=new ArrayList<Map<String,Object>>();
        int count=single?1:hosts.size();
        for(int i=0;i<count;i++) {
            var c=new LinkedHashMap<String,Object>();c.put("id",String.format("%064x",i+1));c.put("name","/fixture-proxy");c.put("imageId","sha256:"+"c".repeat(64));
            c.put("project","fixture-litellm");c.put("service","proxy");c.put("replica","1");c.put("oneoff","False");c.put("releaseId","fixture-release");
            c.put("enterpriseId",enterprise);c.put("environment","isolated-fixture");c.put("state","running");c.put("startedAt",clock.minusSeconds(3600).toString());
            c.put("restartCount",0);c.put("pid",100+i);c.put("health",null);c.put("repoDigests",List.of("sha256:"+"b".repeat(64)));
            var h=new LinkedHashMap<String,Object>();h.put("hostId",hosts.get(i));h.put("dockerContext","fixture-"+i);h.put("expectedEngineId","engine-"+i);h.put("observedEngineId","engine-"+i);
            h.put("project","fixture-litellm");h.put("startedAt",finish.minusMillis(50).toString());h.put("finishedAt",finish.toString());h.put("state","OBSERVED");
            h.put("listedContainerIds",List.of(c.get("id")));h.put("finalListedContainerIds",List.of(c.get("id")));h.put("containers",List.of(c));h.put("issues",List.of());rows.add(h);
        }
        var s=new LinkedHashMap<String,Object>();s.put("schemaVersion",1);s.put("kind",single?NativeFleetContracts.HOST:NativeFleetContracts.FULL);s.put("scope",single?"HOST_CONTAINER_METADATA_ONLY":"CONTAINER_METADATA_ONLY");
        s.put("captureId",UUID.randomUUID().toString());s.put("manifestSha256",digest(manifest));s.put("manifest",manifest);s.put("startedAt",finish.minusMillis(100).toString());s.put("finishedAt",finish.toString());
        s.put("hosts",rows);s.put("observationIssues",List.of());s.put("retirementConclusion","UNVERIFIED");var gaps=new ArrayList<>(NativeFleetContracts.GAPS);
        if(single) {
            gaps.add("ONLY_ONE_DECLARED_HOST_COLLECTED");var binding=Map.of("schemaVersion",1,"kind","DASWORK_LITELLM_COMPOSE_HOST_BINDING_V1","enterpriseId",enterprise,
                "environment","isolated-fixture","hostId",hosts.getFirst(),"fleetRevision",manifest.get("revision"),"fleetSha256",digest(manifest));
            s.put("hostBinding",binding);s.put("hostBindingSha256",digest(binding));
        }
        s.put("blockedReasons",gaps);return s;
    }
    String sign(byte[] raw) throws Exception {return sign("fixture-collector",raw,keys);}
    String signCensus(byte[] raw) throws Exception {
        var signer=Signature.getInstance("Ed25519");signer.initSign(keys.getPrivate());
        signer.update(NativeProcessCensus.signaturePayload("fixture-collector",NativeFleetCodec.hash(raw)));
        return Base64.getEncoder().encodeToString(signer.sign());
    }
    String signPidMap(byte[] raw) throws Exception {
        var signer=Signature.getInstance("Ed25519");signer.initSign(keys.getPrivate());
        signer.update(NativeHostPidMap.signaturePayload("fixture-collector",NativeFleetCodec.hash(raw)));
        return Base64.getEncoder().encodeToString(signer.sign());
    }
    Map<String,Object> pidMap(Map<String,Object> census,Instant finished) {
        @SuppressWarnings("unchecked") var source=(Map<String,Object>)((List<?>)census.get("containers")).getFirst();
        @SuppressWarnings("unchecked") var before=(Map<String,Object>)((List<?>)source.get("after")).getFirst();
        var process=new LinkedHashMap<String,Object>(before);
        process.put("namespacePid",1L);process.put("hostStartTicks",777L);
        var document=new LinkedHashMap<String,Object>();
        document.put("schemaVersion",1);document.put("kind",NativeHostPidMap.KIND);document.put("scope",NativeHostPidMap.SCOPE);
        document.put("captureId",UUID.randomUUID().toString());document.put("censusSha256",digest(census));
        document.put("censusCaptureId",census.get("captureId"));document.put("sourceSnapshotSha256",census.get("sourceSnapshotSha256"));
        document.put("manifestSha256",census.get("manifestSha256"));document.put("hostBindingSha256",census.get("hostBindingSha256"));
        document.put("hostId",census.get("hostId"));document.put("dockerEngineId",census.get("dockerEngineId"));
        document.put("startedAt",finished.minusMillis(50).toString());document.put("finishedAt",finished.toString());
        document.put("containers",List.of(Map.of("containerId",source.get("containerId"),"entryEngineHostPid",source.get("entryEngineHostPid"),
            "processes",List.of(process))));
        document.put("retirementConclusion","UNVERIFIED");document.put("blockedReasons",NativeHostPidMap.GAPS);
        return document;
    }
    Map<String,Object> census(Map<String,Object> source,Instant finished) {
        var original=container(source);long pid=((Number)original.get("pid")).longValue();
        var process=Map.of("engineHostPid",pid,"parentEngineHostPid",2L,"pidNamespaceInode",4026534049L);
        var census=new LinkedHashMap<String,Object>();census.put("schemaVersion",1);census.put("kind",NativeProcessCensus.KIND);
        census.put("scope",NativeProcessCensus.SCOPE);census.put("captureId",UUID.randomUUID().toString());
        census.put("manifestSha256",source.get("manifestSha256"));census.put("hostBindingSha256",source.get("hostBindingSha256"));
        census.put("sourceSnapshotSha256",digest(source));census.put("sourceCaptureId",source.get("captureId"));
        census.put("hostId",row(source).get("hostId"));census.put("dockerEngineId",row(source).get("observedEngineId"));
        census.put("startedAt",finished.minusMillis(50).toString());census.put("finishedAt",finished.toString());
        census.put("containers",List.of(Map.of("containerId",original.get("id"),"entryEngineHostPid",pid,
            "before",List.of(process),"after",List.of(process))));
        census.put("observationIssues",List.of());census.put("retirementConclusion","UNVERIFIED");
        census.put("blockedReasons",NativeProcessCensus.GAPS);return census;
    }
    static String sign(String collector,byte[] raw,KeyPair keys) throws Exception {
        var signer=Signature.getInstance("Ed25519");signer.initSign(keys.getPrivate());signer.update(NativeFleetCodec.signaturePayload(collector,NativeFleetCodec.hash(raw)));
        return Base64.getEncoder().encodeToString(signer.sign());
    }
    static byte[] bytes(Object value){return JSON.write(value).getBytes(java.nio.charset.StandardCharsets.UTF_8);}
    static String digest(Object value){return NativeFleetCodec.hash(bytes(value));}
    @SuppressWarnings("unchecked") static Map<String,Object> row(Map<String,Object> snapshot){return ((List<Map<String,Object>>)snapshot.get("hosts")).getFirst();}
    @SuppressWarnings("unchecked") static Map<String,Object> container(Map<String,Object> snapshot){return ((List<Map<String,Object>>)row(snapshot).get("containers")).getFirst();}
}
