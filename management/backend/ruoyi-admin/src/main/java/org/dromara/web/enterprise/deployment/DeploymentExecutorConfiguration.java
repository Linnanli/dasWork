package org.dromara.web.enterprise.deployment;

import org.dromara.web.enterprise.credential.DeploymentSecretSource;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.*;
import java.nio.file.Path;

/** Optional single-host execution profile. Image digest, command, filesystem and network are deployment-owned configuration. */
@Configuration(proxyBeanMethods=false)
@ConditionalOnProperty(name={"enterprise.enabled","enterprise.ai.deployment.enabled","enterprise.ai.deployment.executor.enabled"},havingValue="true")
public class DeploymentExecutorConfiguration {
    @Bean DockerPackageLoader dockerPackageLoader(@Value("${enterprise.ai.deployment.executor.root:}") String root,
        @Value("${enterprise.ai.deployment.executor.docker:}") String docker,@Value("${enterprise.ai.deployment.executor.image:}") String image,
        @Value("${enterprise.ai.deployment.executor.network:}") String network,AiJson json,SignedArtifactStore artifacts,DeploymentEvidenceVerifier evidence,DeploymentSecretSource secrets) {
        return new DockerPackageLoader(Path.of(root),Path.of(docker),image,network,json,artifacts,evidence,secrets);
    }
    @Bean @ConditionalOnProperty(name="enterprise.ai.deployment.node-observer.enabled",havingValue="true")
    DeploymentNodeObserver deploymentNodeObserver(@Value("${enterprise.ai.deployment.node-observer.root:}") String root,
        @Value("${enterprise.ai.deployment.node-observer.key-id:}") String keyId,@Value("${enterprise.ai.deployment.node-observer.key-file:}") String keyFile,
        AiJson json,org.dromara.web.enterprise.EnterpriseStore store,ServingSetService serving,DeploymentEvidenceVerifier evidence,DockerPackageLoader loader) {
        return new DeploymentNodeObserver(Path.of(root),keyId,Path.of(keyFile),json,store,serving,evidence,loader);
    }
    @Bean @ConditionalOnProperty(name="enterprise.ai.deployment.proxy-observer.enabled",havingValue="true")
    DeploymentProxyObserver deploymentProxyObserver(@Value("${enterprise.ai.deployment.proxy-observer.root:}") String root,
        @Value("${enterprise.ai.deployment.proxy-observer.key-id:}") String keyId,@Value("${enterprise.ai.deployment.proxy-observer.key-file:}") String keyFile,
        AiJson json,org.dromara.web.enterprise.EnterpriseStore store,ServingSetService serving,DeploymentEvidenceVerifier evidence,DockerPackageLoader loader) {
        return new DeploymentProxyObserver(Path.of(root),keyId,Path.of(keyFile),json,store,serving,evidence,loader);
    }
}
