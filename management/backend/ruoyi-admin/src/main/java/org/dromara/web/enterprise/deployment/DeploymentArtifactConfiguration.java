package org.dromara.web.enterprise.deployment;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseStore;
import org.dromara.web.enterprise.credential.CredentialMetadataRepository;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import java.nio.file.Path;
import java.security.*;
import java.security.spec.*;
import java.util.*;

/** Dedicated deployment trust inputs. They are independent of Web sessions, command HMAC and secret-volume encryption. */
@Configuration(proxyBeanMethods=false)
@ConditionalOnProperty(name={"enterprise.enabled","enterprise.ai.deployment.enabled"},havingValue="true")
public class DeploymentArtifactConfiguration {
    @Bean SignedArtifactStore signedArtifactStore(AiJson json,
        @Value("${enterprise.ai.deployment.artifact-root:}") String root,
        @Value("${enterprise.ai.deployment.signing-key-id:}") String id,
        @Value("${enterprise.ai.deployment.signing-key:}") String signing,
        @Value("${enterprise.ai.deployment.verification-keys:}") String ring,
        @Value("${enterprise.ai.deployment.endpoint-origins:}") String origins) {
        try {
            var factory=KeyFactory.getInstance("Ed25519");var keys=new HashMap<String,PublicKey>();
            for(String entry:ring.split(",")) {String[] pair=entry.split(":",2);if(pair.length!=2 || keys.put(pair[0],factory.generatePublic(new X509EncodedKeySpec(Base64.getDecoder().decode(pair[1]))))!=null) throw new IllegalArgumentException();}
            var privateKey=factory.generatePrivate(new PKCS8EncodedKeySpec(Base64.getDecoder().decode(signing)));
            DeploymentLeaseService.identifier(id,"[A-Za-z0-9._-]{1,64}");
            PublicKey publicKey=keys.get(id);if(publicKey==null) throw new IllegalArgumentException();
            byte[] probe="DASWORK_ARTIFACT_CONFIGURATION_V1".getBytes(java.nio.charset.StandardCharsets.UTF_8);
            Signature signer=Signature.getInstance("Ed25519");signer.initSign(privateKey);signer.update(probe);byte[] stamp=signer.sign();
            Signature verifier=Signature.getInstance("Ed25519");verifier.initVerify(publicKey);verifier.update(probe);
            if(!verifier.verify(stamp)) throw new IllegalArgumentException();
            return new SignedArtifactStore(Path.of(root),json,id,privateKey,keys,origins(origins));
        }catch(Exception failure){throw new EnterpriseException("ARTIFACT_CONFIGURATION_UNAVAILABLE",503,"部署制品存储或独立签名配置尚不可用");}
    }
    @Bean DeploymentPackageService deploymentPackageService(EnterpriseStore store,AiJson json,DeploymentLeaseService leases,
        ResourceReferenceService resources,CredentialMetadataRepository secrets,SignedArtifactStore artifacts,
        @Value("${enterprise.ai.deployment.endpoint-origins:}") String origins) {
        return new DeploymentPackageService(store,json,leases,resources,secrets,artifacts,origins(origins));
    }
    @Bean DeploymentEvidenceVerifier deploymentEvidenceVerifier(AiJson json,
        @Value("${enterprise.ai.deployment.node-verification-keys:}") String nodes,
        @Value("${enterprise.ai.deployment.proxy-verification-keys:}") String proxies) {
        try{return new DeploymentEvidenceVerifier(json,evidenceKeys(nodes),evidenceKeys(proxies));}
        catch(Exception failure){throw new EnterpriseException("EVIDENCE_CONFIGURATION_UNAVAILABLE",503,"独立节点或代理证据信任配置尚不可用");}
    }
    @Bean ServingSetService servingSetService(EnterpriseStore store,AiJson json,DeploymentLeaseService leases,ResourceReferenceService resources,
        DeploymentPackageService packages,DeploymentEvidenceVerifier evidence) {
        return new ServingSetService(store,json,leases,resources,packages,evidence);
    }
    private static Map<String,PublicKey> evidenceKeys(String configured) throws GeneralSecurityException {
        var result=new HashMap<String,PublicKey>();var factory=KeyFactory.getInstance("Ed25519");
        for(String entry:configured.split(",")) {String[] pair=entry.split(":",2);
            if(pair.length!=2 || result.put(pair[0],factory.generatePublic(new X509EncodedKeySpec(Base64.getDecoder().decode(pair[1]))))!=null) throw new IllegalArgumentException();
        }return Map.copyOf(result);
    }
    private static Set<String> origins(String configured) {
        var values=new HashSet<String>();for(String origin:configured.split(",")) {
            var uri=java.net.URI.create(origin);
            if(!Set.of("http","https").contains(uri.getScheme()) || uri.getHost()==null || uri.getUserInfo()!=null || uri.getQuery()!=null || uri.getFragment()!=null
                || !origin.equals(uri.getScheme()+"://"+uri.getRawAuthority()) || !values.add(origin)) throw new IllegalArgumentException();
        }return Set.copyOf(values);
    }
}
