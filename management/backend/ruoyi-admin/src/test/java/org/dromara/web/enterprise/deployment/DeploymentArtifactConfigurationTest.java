package org.dromara.web.enterprise.deployment;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.integration.AiJson;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import tools.jackson.databind.json.JsonMapper;
import java.nio.file.Path;
import java.security.*;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;

/** Actual independent Ed25519 configuration probes; malformed or mismatched trust cannot enable a writer. */
class DeploymentArtifactConfigurationTest {
    private final DeploymentArtifactConfiguration config=new DeploymentArtifactConfiguration();
    private final AiJson json=new AiJson(JsonMapper.builder().build());
    @TempDir Path temporary;
    @Test void configuredIndependentKeyWritesAndVerifiesRealArtifact() throws Exception {
        KeyPair key=key();String privateKey=Base64.getEncoder().encodeToString(key.getPrivate().getEncoded()),ring=ring("release-key",key);
        var store=config.signedArtifactStore(json,temporary.toRealPath().resolve("artifacts").toString(),"release-key",privateKey,ring,"https://provider.test");
        var route=new DeploymentManifest.Route("m-100-r-1","100","1","20","1","1","sv1.1.00000000-0000-0000-0000-000000000001","a".repeat(64),
            "OPENAI_CHAT_COMPLETIONS_V1","deepseek-flash","https://provider.test/v1",8192,128,"deepseek-flash",List.of("TEXT"),List.of("STREAMING"));
        var manifest=new DeploymentManifest(1,UUID.randomUUID().toString(),"business",DeploymentLeaseService.Purpose.BUSINESS,"1","2026-10-12T00:00:00Z",
            "1.104.2","FULL_PACKAGE_V1","LITELLM_1_104_2_V1","INFERENCE_PROFILE_V1",List.of(route));
        var ref=store.put(manifest);assertEquals(manifest,store.read(ref).manifest());
    }
    @Test void missingIdentityWrongKeyOrUncontrolledOriginCannotEnableArtifactWriter() throws Exception {
        KeyPair first=key(),second=key();String privateKey=Base64.getEncoder().encodeToString(first.getPrivate().getEncoded()),root=temporary.toRealPath().resolve("artifacts").toString();
        assertUnavailable(()->config.signedArtifactStore(json,root,"missing",privateKey,ring("known",first),"https://provider.test"));
        assertUnavailable(()->config.signedArtifactStore(json,root,"known",privateKey,ring("known",second),"https://provider.test"));
        assertUnavailable(()->config.signedArtifactStore(json,root,"known",privateKey,ring("known",first),"https://provider.test/path"));
        assertUnavailable(()->config.signedArtifactStore(json,root,"known",privateKey,ring("known",first),"https://user:password@provider.test"));
        assertUnavailable(()->config.signedArtifactStore(json,root,"known",privateKey,ring("known",first)+","+ring("known",first),"https://provider.test"));
        assertUnavailable(()->config.signedArtifactStore(json,"relative-path","known",privateKey,ring("known",first),"https://provider.test"));
    }
    private static KeyPair key() throws GeneralSecurityException {return KeyPairGenerator.getInstance("Ed25519").generateKeyPair();}
    @Test void nodeAndProxyTrustConfigurationCannotBeMissingDuplicatedOrAnotherAlgorithm() throws Exception {
        KeyPair node=key(),proxy=key();assertNotNull(config.deploymentEvidenceVerifier(json,ring("node",node),ring("proxy",proxy)));
        for(String nodes:List.of("",ring("node",node)+","+ring("node",node),"node:not-a-key"))
            assertEquals("EVIDENCE_CONFIGURATION_UNAVAILABLE",assertThrows(EnterpriseException.class,()->config.deploymentEvidenceVerifier(json,nodes,ring("proxy",proxy))).code());
        assertEquals("EVIDENCE_CONFIGURATION_UNAVAILABLE",assertThrows(EnterpriseException.class,()->config.deploymentEvidenceVerifier(json,ring("node",node),"")).code());
        assertEquals("EVIDENCE_CONFIGURATION_UNAVAILABLE",assertThrows(EnterpriseException.class,()->config.deploymentEvidenceVerifier(json,ring("node",KeyPairGenerator.getInstance("RSA").generateKeyPair()),ring("proxy",proxy))).code());
    }
    private static String ring(String id,KeyPair key) {return id+":"+Base64.getEncoder().encodeToString(key.getPublic().getEncoded());}
    private static void assertUnavailable(org.junit.jupiter.api.function.Executable action) {var error=assertThrows(EnterpriseException.class,action);assertEquals("ARTIFACT_CONFIGURATION_UNAVAILABLE",error.code());assertFalse(error.getMessage().contains("password"));}
}
