package org.dromara.web.enterprise.deployment;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.integration.AiJson;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import tools.jackson.databind.json.JsonMapper;
import java.nio.file.*;
import java.nio.file.attribute.PosixFilePermissions;
import java.security.*;
import java.util.*;
import java.util.concurrent.*;
import static org.junit.jupiter.api.Assertions.*;

/** Actual durable files, Ed25519 trust rotation and concurrent immutable publication, with synthetic references only. */
class SignedArtifactStoreTest {
    private final AiJson json=new AiJson(JsonMapper.builder().build());
    private final KeyPair old=key(),current=key();
    @TempDir Path temporary;

    @Test void restartReadsOriginalSignatureAndReferenceWithoutCredentialValues() throws Exception {
        Path root=temporary.toRealPath().resolve("artifacts"); var writer=store(root,"old",old.getPrivate(),Map.of("old",old.getPublic()));
        var manifest=manifest(UUID.randomUUID().toString(),"1",List.of(route("m-100-r-1"))); var ref=writer.put(manifest);
        var restarted=store(root,null,null,Map.of("old",old.getPublic())); var read=restarted.read(ref);
        assertEquals(manifest,read.manifest());assertEquals("old",read.keyId());assertEquals("Ed25519",read.algorithm());
        assertTrue(ref.value().startsWith("artifact:v1:"));assertFalse(ref.value().contains(root.toString()));
        assertEquals(PosixFilePermissions.fromString("rwx------"),Files.getPosixFilePermissions(root));
        assertEquals(PosixFilePermissions.fromString("rw-------"),Files.getPosixFilePermissions(file(root,ref)));
        String bytes=Files.readString(file(root,ref));assertFalse(bytes.contains("apiKey"));assertTrue(bytes.contains("secretRef"));
    }
    @Test void sameReleaseIgnoresRouteOrderButCannotReplaceAnyChangedContent() throws Exception {
        Path root=temporary.toRealPath().resolve("artifacts"); var writer=store(root,"old",old.getPrivate(),Map.of("old",old.getPublic()));
        String release=UUID.randomUUID().toString(); var first=manifest(release,"1",List.of(route("b"),route("a"))); var ref=writer.put(first);
        assertEquals(ref,writer.put(manifest(release,"1",List.of(route("a"),route("b")))));
        assertCode("ARTIFACT_CONTENT_CONFLICT",()->writer.put(manifest(release,"2",first.routes())));
        assertEquals(first,writer.read(ref).manifest());
    }
    @Test void keyRotationRetainsOriginalStampAndRequiresHistoricalVerificationKey() throws Exception {
        Path root=temporary.toRealPath().resolve("artifacts"); var first=store(root,"old",old.getPrivate(),Map.of("old",old.getPublic()));
        var manifest=manifest(UUID.randomUUID().toString(),"1",List.of(route("a"))); var ref=first.put(manifest);
        var rotated=store(root,"new",current.getPrivate(),Map.of("old",old.getPublic(),"new",current.getPublic()));
        assertEquals(ref,rotated.put(manifest));assertEquals("old",rotated.read(ref).keyId());
        var newRef=rotated.put(manifest(UUID.randomUUID().toString(),"1",List.of(route("a"))));assertEquals("new",rotated.read(newRef).keyId());
        var missing=store(root,"new",current.getPrivate(),Map.of("new",current.getPublic()));assertCode("ARTIFACT_KEY_UNAVAILABLE",()->missing.read(ref));
    }
    @Test void tamperingDigestPayloadKeyIdentityAndSignatureIsRejected() throws Exception {
        Path root=temporary.toRealPath().resolve("artifacts"); var writer=store(root,"old",old.getPrivate(),Map.of("old",old.getPublic(),"alias",old.getPublic()));
        var ref=writer.put(manifest(UUID.randomUUID().toString(),"1",List.of(route("a")))); Path path=file(root,ref); String original=Files.readString(path);
        Files.writeString(path,original.replace("\"catalogVersion\":\"1\"","\"catalogVersion\":\"2\""));assertCode("ARTIFACT_INTEGRITY_FAILED",()->writer.read(ref));
        Files.writeString(path,original.replace("\"keyId\":\"old\"","\"keyId\":\"alias\""));assertCode("ARTIFACT_INTEGRITY_FAILED",()->writer.read(ref));
        Files.writeString(path,original);assertCode("ARTIFACT_INTEGRITY_FAILED",()->writer.read(new SignedArtifactStore.ArtifactRef(ref.releaseId(),"f".repeat(64))));
        var document=json.read(original,SignedArtifactStore.SignedManifest.class);
        Files.writeString(path,json.write(new SignedArtifactStore.SignedManifest("Ed25519",document.keyId(),document.digest(),document.manifest(),Base64.getEncoder().encodeToString(new byte[64]))));
        assertCode("ARTIFACT_INTEGRITY_FAILED",()->writer.read(ref));
    }
    @Test void wrongVersionOriginsArbitraryParametersAndLatestSecretAreNotAccepted() throws Exception {
        Path root=temporary.toRealPath().resolve("artifacts"); var writer=store(root,"old",old.getPrivate(),Map.of("old",old.getPublic()));
        var manifest=manifest(UUID.randomUUID().toString(),"1",List.of(route("a")));
        var newer=new DeploymentManifest(1,manifest.releaseId(),manifest.environmentId(),manifest.purpose(),"1",manifest.createdAt(),"1.106.0","t1","a1","p1",manifest.routes());
        assertCode("VALIDATION_ERROR",()->writer.put(newer));
        var r=route("a");var latest=new DeploymentManifest.Route(r.routeId(),r.modelId(),r.revision(),r.providerId(),r.providerConfigVersion(),r.credentialVersion(),"latest",r.inferenceConfigDigest(),r.protocolProfileId(),r.upstreamModel(),r.endpoint(),r.contextTokens(),r.maxOutputTokens(),r.upstreamVersionOrAlias(),r.inputTypes(),r.requiredCapabilities());
        assertCode("VALIDATION_ERROR",()->writer.put(manifest(manifest.releaseId(),"1",List.of(latest))));
        var differentOrigin=store(root,"old",old.getPrivate(),Map.of("old",old.getPublic()),Set.of("https://different.example"));
        assertCode("VALIDATION_ERROR",()->differentOrigin.put(manifest));
        assertCode("VALIDATION_ERROR",()->json.read(json.write(manifest).replace("\"schemaVersion\":1","\"schemaVersion\":1,\"yaml\":\"arbitrary\""),DeploymentManifest.class));
    }
    @Test void twoWritersPublishOneDurableArtifactAndCannotOverwriteDifferentContent() throws Exception {
        Path root=temporary.toRealPath().resolve("artifacts"); var first=store(root,"old",old.getPrivate(),Map.of("old",old.getPublic()));
        var second=store(root,"old",old.getPrivate(),Map.of("old",old.getPublic())); var manifest=manifest(UUID.randomUUID().toString(),"1",List.of(route("a")));
        try(var executor=Executors.newFixedThreadPool(2)) {
            var a=executor.submit(()->first.put(manifest));var b=executor.submit(()->second.put(manifest));assertEquals(a.get(10,TimeUnit.SECONDS),b.get(10,TimeUnit.SECONDS));
        }
        try(var files=Files.list(root)){assertEquals(1,files.filter(p->p.toString().endsWith(".manifest.json")).count());}
    }
    @Test void symbolicLinksPermissiveFilesAndMismatchedSigningKeyFailClosed() throws Exception {
        Path real=temporary.toRealPath(),root=real.resolve("artifacts");var writer=store(root,"old",old.getPrivate(),Map.of("old",old.getPublic()));
        var ref=writer.put(manifest(UUID.randomUUID().toString(),"1",List.of(route("a"))));
        Files.setPosixFilePermissions(file(root,ref),PosixFilePermissions.fromString("rw-r--r--"));assertCode("ARTIFACT_INTEGRITY_FAILED",()->writer.read(ref));
        Files.setPosixFilePermissions(file(root,ref),PosixFilePermissions.fromString("rw-------"));
        Path link=real.resolve("linked");Files.createSymbolicLink(link,root);var linked=store(link,"old",old.getPrivate(),Map.of("old",old.getPublic()));
        assertCode("ARTIFACT_STORE_UNAVAILABLE",()->linked.read(ref));
        var mismatched=store(root,"new",current.getPrivate(),Map.of("new",old.getPublic()));
        assertCode("ARTIFACT_INTEGRITY_FAILED",()->mismatched.put(manifest(UUID.randomUUID().toString(),"1",List.of(route("a")))));
    }
    private SignedArtifactStore store(Path root,String id,PrivateKey signer,Map<String,PublicKey> keys){return store(root,id,signer,keys,Set.of("https://provider.test"));}
    private SignedArtifactStore store(Path root,String id,PrivateKey signer,Map<String,PublicKey> keys,Set<String> origins){return new SignedArtifactStore(root,json,id,signer,keys,origins);}
    private static Path file(Path root,SignedArtifactStore.ArtifactRef ref){return root.resolve(ref.releaseId()+".manifest.json");}
    private static DeploymentManifest manifest(String release,String catalog,List<DeploymentManifest.Route> routes){return new DeploymentManifest(1,release,"isolated",DeploymentLeaseService.Purpose.DIAGNOSTIC,catalog,"2026-10-12T00:00:00Z","1.104.2","t1","a1","p1",routes);}
    private static DeploymentManifest.Route route(String id){return new DeploymentManifest.Route(id,"100","1","20","1","1","sv1.1.00000000-0000-0000-0000-000000000001","a".repeat(64),"OPENAI_CHAT_COMPLETIONS_V1","openai/deepseek-flash","https://provider.test/v1",8192,512,"deepseek-flash",List.of("TEXT"),List.of("STREAMING","TOOLS"));}
    private static KeyPair key(){try{return KeyPairGenerator.getInstance("Ed25519").generateKeyPair();}catch(GeneralSecurityException failure){throw new IllegalStateException(failure);}}
    private static void assertCode(String code,org.junit.jupiter.api.function.Executable action){assertEquals(code,assertThrows(EnterpriseException.class,action).code());}
}
