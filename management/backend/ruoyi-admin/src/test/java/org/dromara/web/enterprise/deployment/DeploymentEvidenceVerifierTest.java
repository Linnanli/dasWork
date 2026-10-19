package org.dromara.web.enterprise.deployment;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.integration.AiJson;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;
import java.security.*;
import java.util.*;
import static org.dromara.web.enterprise.deployment.DeploymentEvidenceVerifier.*;
import static org.junit.jupiter.api.Assertions.*;

class DeploymentEvidenceVerifierTest {
    private final AiJson json=new AiJson(JsonMapper.builder().build());
    private final KeyPair node=key(),proxy=key();
    private final DeploymentEvidenceVerifier verifier=new DeploymentEvidenceVerifier(json,Map.of("node",node.getPublic()),Map.of("proxy",proxy.getPublic()));
    private final Stamp stamp=new Stamp("00000000-0000-0000-0000-000000000001","00000000-0000-0000-0000-000000000002",
        "00000000-0000-0000-0000-000000000003","business","00000000-0000-0000-0000-000000000004","worker",1,1,"2026-10-12T00:00:00Z","2026-10-12T00:01:00Z");
    @Test void canonicalMapOrderingDoesNotChangeSignedContentAndEachSourceHasItsOwnTrust() {
        var routes=new LinkedHashMap<String,String>();routes.put("m-200-r-1","b".repeat(64));routes.put("m-100-r-1","a".repeat(64));
        var first=value(stamp,routes);routes=new LinkedHashMap<>();routes.put("m-100-r-1","a".repeat(64));routes.put("m-200-r-1","b".repeat(64));var second=value(stamp,routes);
        byte[] bytes=verifier.signingBytes("NODE","node",first);assertArrayEquals(bytes,verifier.signingBytes("NODE","node",second));
        String signature=sign(node,bytes);assertEquals(verifier.verify(new SignedNode("node",first,signature)).digest(),verifier.verify(new SignedNode("node",second,signature)).digest());
        assertUntrusted(()->verifier.verify(new SignedNode("proxy",first,sign(proxy,verifier.signingBytes("NODE","proxy",first)))));
        assertUntrusted(()->verifier.verify(new SignedNode("node",first,sign(node,verifier.signingBytes("PROXY","node",first)))));
    }
    @Test void proxyReceiversRequireSortedUniqueExactIdentitiesAndIndependentSignature() {
        var a=new NodeIdentity("a","00000000-0000-0000-0000-000000000005");var b=new NodeIdentity("b","00000000-0000-0000-0000-000000000006");
        var valid=new ProxyEvidence(stamp,"00000000-0000-0000-0000-000000000007","a".repeat(64),List.of(a,b),ObservedState.READY);
        assertNotNull(verifier.verify(new SignedProxy("proxy",valid,sign(proxy,verifier.signingBytes("PROXY","proxy",valid)))));
        var unordered=new ProxyEvidence(stamp,valid.proxyIncarnation(),valid.manifestDigest(),List.of(b,a),ObservedState.READY);
        assertInvalid(()->verifier.verify(new SignedProxy("proxy",unordered,"ignored")));
        var duplicate=new ProxyEvidence(stamp,valid.proxyIncarnation(),valid.manifestDigest(),List.of(a,a),ObservedState.READY);
        assertInvalid(()->verifier.verify(new SignedProxy("proxy",duplicate,"ignored")));
    }
    @Test void boundedCanonicalEvidenceRejectsOverlongWindowMalformedSignatureAndAmbiguousJson() {
        var overlong=new Stamp(stamp.eventId(),stamp.evidenceRef(),stamp.releaseId(),stamp.environmentId(),stamp.stepId(),stamp.workerId(),1,1,stamp.observedAt(),"2026-10-12T00:03:00Z");
        assertInvalid(()->verifier.verify(new SignedNode("node",value(overlong,Map.of()),"ignored")));
        var offset=new Stamp(stamp.eventId(),stamp.evidenceRef(),stamp.releaseId(),stamp.environmentId(),stamp.stepId(),stamp.workerId(),1,1,"2026-10-12T08:00:00+08:00",stamp.expiresAt());
        assertInvalid(()->verifier.verify(new SignedNode("node",value(offset,Map.of()),"ignored")));
        var valid=value(stamp,Map.of());assertUntrusted(()->verifier.verify(new SignedNode("node",valid,"invalid-signature")));
        String raw=json.write(valid);assertInvalid(()->json.read(raw.replace("\"fence\":1","\"fence\":1.5"),NodeEvidence.class));
        assertInvalid(()->json.read(raw.replace("\"fence\":1","\"fence\":1,\"fence\":1"),NodeEvidence.class));
        assertInvalid(()->json.read(raw.replace("\"fence\":1","\"fence\":\"1\""),NodeEvidence.class));
        assertInvalid(()->json.read(raw.substring(0,raw.length()-1)+",\"unexpected\":true}",NodeEvidence.class));
    }
    @Test void completeRouteDigestChangesWhenCredentialVersionOrAdapterInputChanges() {
        var first=manifest("1","https://provider.test/v1");var secretChanged=manifest("2","https://provider.test/v1");var endpointChanged=manifest("1","https://provider.test/v2");
        assertNotEquals(verifier.routeDigests(first),verifier.routeDigests(secretChanged));assertNotEquals(verifier.routeDigests(first),verifier.routeDigests(endpointChanged));
    }
    private DeploymentManifest manifest(String version,String endpoint) {
        var route=new DeploymentManifest.Route("m-100-r-1","100","1","20","1",version,"sv1.1.00000000-0000-0000-0000-000000000010","a".repeat(64),
            "OPENAI_CHAT_COMPLETIONS_V1","deepseek-flash",endpoint,8192,128,"deepseek-flash",List.of("TEXT"),List.of("STREAMING"));
        return new DeploymentManifest(1,stamp.releaseId(),"business",DeploymentLeaseService.Purpose.BUSINESS,"1",stamp.observedAt(),"1.104.2","FULL_PACKAGE_V1","LITELLM_1_104_2_V1","INFERENCE_PROFILE_V1",List.of(route));
    }
    private NodeEvidence value(Stamp stamp,Map<String,String> routes) {return new NodeEvidence(stamp,"a","00000000-0000-0000-0000-000000000005","a".repeat(64),routes,ObservedState.READY);}
    private static KeyPair key() {try{return KeyPairGenerator.getInstance("Ed25519").generateKeyPair();}catch(GeneralSecurityException failure){throw new IllegalStateException(failure);}}
    private static String sign(KeyPair key,byte[] input) {try{var signer=Signature.getInstance("Ed25519");signer.initSign(key.getPrivate());signer.update(input);return Base64.getEncoder().encodeToString(signer.sign());}catch(GeneralSecurityException failure){throw new IllegalStateException(failure);}}
    private static void assertUntrusted(org.junit.jupiter.api.function.Executable action) {assertEquals("DEPLOYMENT_EVIDENCE_UNTRUSTED",assertThrows(EnterpriseException.class,action).code());}
    private static void assertInvalid(org.junit.jupiter.api.function.Executable action) {assertEquals("VALIDATION_ERROR",assertThrows(EnterpriseException.class,action).code());}
}
