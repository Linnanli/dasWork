package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseException;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;
import java.nio.file.*;
import java.security.*;
import java.time.Instant;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.dromara.web.enterprise.gateway.NativeFleetFixture.*;

/** Actual Ed25519 and file/JSON validation; Docker/enterprise/native facts are deliberately synthetic. */
class NativeFleetTrustTest {
    @TempDir Path root;private NativeFleetFixture f;private NativeFleetTrust source;
    private final Instant now=Instant.parse("2026-10-18T00:00:00Z");
    @BeforeEach void setup() throws Exception {f=new NativeFleetFixture(root,UUID.randomUUID().toString(),now,1);source=f.load();}
    @Test void verifiedOriginPreservesFullAndHostMetadataScopeAndUnverifiedRetirement() throws Exception {
        for(boolean single:List.of(false,true)) {byte[] raw=bytes(f.snapshot(now.minusSeconds(1),single));var v=source.verify(f.enterprise,"fixture-collector",f.sign(raw),raw,now);
            assertArrayEquals(raw,v.raw());assertEquals("UNVERIFIED",v.snapshot().retirementConclusion());assertEquals("AVAILABLE",source.state(f.enterprise,now));}
    }
    @Test void localImageContentIdCanBePinnedWithoutInventingRegistryProvenance() throws Exception {
        @SuppressWarnings("unchecked") var hosts=(List<Map<String,Object>>)f.manifest.get("hosts");
        @SuppressWarnings("unchecked") var services=(List<Map<String,Object>>)hosts.getFirst().get("services");
        var service=new LinkedHashMap<>(services.getFirst());service.put("imageDigest","sha256:"+"c".repeat(64));
        var host=new LinkedHashMap<>(hosts.getFirst());host.put("services",List.of(service));f.manifest.put("hosts",List.of(host));
        f.trust.put("fleetSha256",digest(f.manifest));source=f.load();
        var snapshot=f.snapshot(now.minusSeconds(1),true);container(snapshot).put("repoDigests",List.of());
        byte[] raw=bytes(snapshot);assertEquals(List.of(),source.verify(f.enterprise,"fixture-collector",f.sign(raw),raw,now).snapshot().hosts().getFirst().containers().getFirst().repoDigests());
        container(snapshot).put("imageId","sha256:"+"d".repeat(64));byte[] changed=bytes(snapshot);
        assertThrows(EnterpriseException.class,()->source.verify(f.enterprise,"fixture-collector",f.sign(changed),changed,now));
    }
    @Test void wrongSourceKeyIdentityContentOrSignatureCannotBeAccepted() throws Exception {
        byte[] raw=bytes(f.snapshot(now.minusSeconds(1),false));String signature=f.sign(raw);
        assertThrows(EnterpriseException.class,()->source.verify(f.enterprise,"other",signature,raw,now));
        assertThrows(EnterpriseException.class,()->source.verify(f.enterprise,"fixture-collector",signature,Arrays.copyOf(raw,raw.length+1),now));
        var other=KeyPairGenerator.getInstance("Ed25519").generateKeyPair();String forged=sign("fixture-collector",raw,other);
        for(String bad:List.of(forged,"!",signature.substring(0,85),Base64.getEncoder().encodeToString(new byte[64])))
            assertThrows(EnterpriseException.class,()->source.verify(f.enterprise,"fixture-collector",bad,raw,now));
    }
    @Test void duplicateUnknownNullMissingAndCoercedFieldsStayRejectedEvenWithARealSignature() throws Exception {
        var base=f.snapshot(now.minusSeconds(1),false);String text=JSON.write(base);
        for(byte[] raw:List.of(text.replaceFirst("\\{","{\"schemaVersion\":1,").getBytes(),text.replace("\"schemaVersion\":1","\"schemaVersion\":\"1\"").getBytes(),
            text.replaceFirst("\\{","{\"secret\":\"must-not-be-stored\",").getBytes(),text.replace("\"health\":null,","").getBytes(),new byte[]{(byte)0xc3,(byte)0x28},new byte[NativeFleetCodec.MAX_SNAPSHOT+1]))
            assertThrows(EnterpriseException.class,()->source.verify(f.enterprise,"fixture-collector",f.sign(raw),raw,now));
    }
    @Test void incompleteSignedObservationIsRetainedButCannotPretendToBeClean() throws Exception {
        var s=f.snapshot(now.minusSeconds(1),false);row(s).put("state","UNAVAILABLE");row(s).put("observedEngineId",null);row(s).put("issues",List.of("DOCKER_READ_FAILED"));s.put("observationIssues",List.of("HOST_OBSERVATION_INCOMPLETE"));
        byte[] raw=bytes(s);assertEquals("UNAVAILABLE",source.verify(f.enterprise,"fixture-collector",f.sign(raw),raw,now).snapshot().hosts().getFirst().state());
    }
    @Test void cleanClaimRequiresOriginalEngineCompleteListExpectedSlotImageReleaseAndRunningState() throws Exception {
        for(var change:List.of(Map.entry("project","foreign-project"),Map.entry("service","unknown"),Map.entry("releaseId","other"),Map.entry("replica","2"),Map.entry("oneoff","True"),Map.entry("state","exited"),Map.entry("health","unhealthy"))) {
            var s=f.snapshot(now.minusSeconds(1),false);container(s).put(change.getKey(),change.getValue());byte[] raw=bytes(s);
            assertThrows(EnterpriseException.class,()->source.verify(f.enterprise,"fixture-collector",f.sign(raw),raw,now),change.getKey());
        }
        var s=f.snapshot(now.minusSeconds(1),false);row(s).put("observedEngineId","other");byte[] raw=bytes(s);
        assertThrows(EnterpriseException.class,()->source.verify(f.enterprise,"fixture-collector",f.sign(raw),raw,now));
    }
    @Test void sourceAndSnapshotTimeMustMatchPinnedScopeWithoutFutureClockAcceptance() throws Exception {
        byte[] future=bytes(f.snapshot(now.plusSeconds(1),false));assertThrows(EnterpriseException.class,()->source.verify(f.enterprise,"fixture-collector",f.sign(future),future,now));
        byte[] original=bytes(f.snapshot(now.minusSeconds(1),false));String sig=f.sign(original);
        assertThrows(EnterpriseException.class,()->source.verify(UUID.randomUUID().toString(),"fixture-collector",sig,original,now));
        assertEquals("EXPIRED",source.state(f.enterprise,now.plusSeconds(3600)));assertEquals("NOT_YET_VALID",source.state(f.enterprise,now.minusSeconds(3601)));
    }
    @Test void wholeManifestAndCollectorHostOwnershipCannotShrinkOrCrossEnterprise() throws Exception {
        var two=new NativeFleetFixture(root.resolve("two"),f.enterprise,now,2);var trust=two.load();byte[] raw=bytes(two.snapshot(now.minusSeconds(1),true));
        assertThrows(EnterpriseException.class,()->trust.verify(two.enterprise,"fixture-collector",two.sign(raw),raw,now));
        var s=f.snapshot(now.minusSeconds(1),true);s.put("hostBindingSha256","x");byte[] invalid=bytes(s);
        assertThrows(EnterpriseException.class,()->source.verify(f.enterprise,"fixture-collector",f.sign(invalid),invalid,now));
    }
    @Test void unconfiguredOrInvalidDeploymentFilesCannotEnrollATestKeyOrImplicitDefault() throws Exception {
        assertFalse(NativeFleetTrust.load("","","","",JSON).configured());
        assertThrows(IllegalStateException.class,()->NativeFleetTrust.load("","a".repeat(64),"","",JSON));
        assertThrows(IllegalStateException.class,()->NativeFleetTrust.load(root.resolve("fleet.json").toString(),"a".repeat(64),root.resolve("trust.json").toString(),digest(f.trust),JSON));
        Path link=root.resolve("linked.json");Files.createSymbolicLink(link,root.resolve("fleet.json"));
        assertThrows(IllegalStateException.class,()->NativeFleetTrust.load(link.toString(),digest(f.manifest),root.resolve("trust.json").toString(),digest(f.trust),JSON));
        f.trust.put("collectors",List.of());assertThrows(IllegalStateException.class,f::load);
    }
    @Test void pythonOperatorSignatureVerifiesInJavaAgainstTheExactOriginalBytes() throws Exception {
        byte[] raw=bytes(f.snapshot(now.minusSeconds(1),false));Files.write(root.resolve("snapshot.json"),raw);
        String pem="-----BEGIN PRIVATE KEY-----\n"+Base64.getMimeEncoder(64,new byte[]{10}).encodeToString(f.keys.getPrivate().getEncoded())+"\n-----END PRIVATE KEY-----\n";
        Path key=root.resolve("temporary-fixture-key.pem");Files.writeString(key,pem);Files.setPosixFilePermissions(key,java.nio.file.attribute.PosixFilePermissions.fromString("rw-------"));
        var command=List.of("python3",Path.of("../../scripts/litellm_fleet.py").toAbsolutePath().normalize().toString(),"sign","--snapshot",root.resolve("snapshot.json").toString(),"--sha256",NativeFleetCodec.hash(raw),"--collector-id","fixture-collector","--private-key",key.toString(),"--output",root.resolve("signature.json").toString());
        var process=new ProcessBuilder(command).redirectErrorStream(true).start();try {
            assertTrue(process.waitFor(20,java.util.concurrent.TimeUnit.SECONDS));assertEquals(0,process.exitValue(),new String(process.getInputStream().readAllBytes()));
            var envelope=JSON.read(Files.readString(root.resolve("signature.json")),Map.class);assertEquals(NativeFleetCodec.hash(raw),envelope.get("snapshotSha256"));
            assertEquals("fixture-collector",source.verify(f.enterprise,"fixture-collector",envelope.get("signature").toString(),raw,now).collectorId());
        }finally {process.destroyForcibly();Files.deleteIfExists(key);}
    }
}
