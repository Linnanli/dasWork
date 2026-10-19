package org.dromara.web.enterprise.deployment;

import jakarta.servlet.DispatcherType;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseStore;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationRunner;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.boot.jetty.servlet.JettyServletWebServerFactory;
import org.springframework.boot.web.server.WebServerFactoryCustomizer;
import org.springframework.boot.web.servlet.FilterRegistrationBean;
import org.springframework.context.annotation.*;
import org.springframework.core.Ordered;
import java.util.*;

/** Host-owned topology and certificate pins. Inputs are not Web configuration or credential volume material. */
@Configuration(proxyBeanMethods=false)
@ConditionalOnProperty(name={"enterprise.enabled","enterprise.ai.deployment.enabled"},havingValue="true")
public class DeploymentServiceConfiguration {
    @Bean DeploymentTlsTransport deploymentTlsTransport(@Value("${enterprise.ai.deployment.tls.host:127.0.0.1}") String host,
        @Value("${enterprise.ai.deployment.tls.port:-1}") int port,@Value("${enterprise.ai.deployment.tls.key-store:}") String keyStore,
        @Value("${enterprise.ai.deployment.tls.key-store-password:}") String keyPassword,@Value("${enterprise.ai.deployment.tls.trust-store:}") String trustStore,
        @Value("${enterprise.ai.deployment.tls.trust-store-password:}") String trustPassword) {
        return new DeploymentTlsTransport(host,port,keyStore,keyPassword,trustStore,trustPassword);
    }
    @Bean WebServerFactoryCustomizer<JettyServletWebServerFactory> deploymentConnector(DeploymentTlsTransport transport) {
        return factory->factory.addServerCustomizers(transport::install);
    }
    @Bean DeploymentServiceIdentity deploymentServiceIdentity(EnterpriseStore store) {return new DeploymentServiceIdentity(store);}
    @Bean DeploymentLoadAuthority deploymentLoadAuthority(EnterpriseStore store,org.dromara.web.enterprise.integration.AiJson json,
        DeploymentServiceIdentity identities,DeploymentLeaseService leases,DeploymentPackageService packages,org.dromara.web.enterprise.credential.CredentialMetadataRepository secrets,ResourceReferenceService resources) {
        return new DeploymentLoadAuthority(store,json,identities,leases,packages,secrets,resources);
    }
    @Bean DeploymentProxyAuthority deploymentProxyAuthority(EnterpriseStore store,org.dromara.web.enterprise.integration.AiJson json,
        DeploymentLoadAuthority nodes,ServingSetService serving,DeploymentEvidenceVerifier verifier,ResourceReferenceService resources) {
        return new DeploymentProxyAuthority(store,json,nodes,serving,verifier,resources);
    }
    @Bean DeploymentDeletionAuthority deploymentDeletionAuthority(EnterpriseStore store,DeploymentServiceIdentity identities,DeploymentLeaseService leases,
        ResourceReferenceService resources,DeploymentPackageService packages,ServingSetService serving) {
        return new DeploymentDeletionAuthority(store,identities,leases,resources,packages,serving);
    }
    @Bean DeploymentCoordinatorService deploymentCoordinatorService(EnterpriseStore store,org.dromara.web.enterprise.integration.AiJson json,
        DeploymentServiceIdentity identities,DeploymentLeaseService leases,DeploymentPackageService packages,ServingSetService serving,
        SignedArtifactStore artifacts,DeploymentEvidenceVerifier evidence) {return new DeploymentCoordinatorService(store,json,identities,leases,packages,serving,artifacts,evidence);}
    @Bean FilterRegistrationBean<DeploymentServiceFilter> deploymentServiceFilter(DeploymentTlsTransport transport,DeploymentServiceIdentity identities) {
        var result=new FilterRegistrationBean<>(new DeploymentServiceFilter(transport,identities));result.setName("deploymentServiceGate");result.addUrlPatterns("/*");
        result.setOrder(Ordered.HIGHEST_PRECEDENCE);result.setAsyncSupported(true);result.setDispatcherTypes(EnumSet.allOf(DispatcherType.class));return result;
    }
    @Bean ApplicationRunner deploymentIdentityProvisioning(EnterpriseStore store,DeploymentLeaseService leases,DeploymentServiceIdentity identities,
        @Value("${enterprise.ai.deployment.environments:}") String environments,@Value("${enterprise.ai.deployment.service-identities:}") String services) {
        return args-> {
            try {store.tx(()-> {
                // Match request lock order before taking environment locks during a rolling writer restart.
                var registrations=new ArrayList<DeploymentServiceIdentity.Registration>();
                for(String entry:services.split(",")) {String[] parts=entry.split(":",-1);if(parts.length!=4) throw new IllegalArgumentException();
                    registrations.add(new DeploymentServiceIdentity.Registration(parts[0],parts[1],parts[2],Set.of(parts[3].split("\\+",-1))));
                }
                for(var value:registrations.stream().sorted(Comparator.comparing(DeploymentServiceIdentity.Registration::id)).toList())
                    store.jdbc().queryForList("select id from enterprise_ai_deployment_service_identity where id=? for update",value.id());
                for(String entry:environments.split(",")) {String[] parts=entry.split(":",-1);if(parts.length!=5) throw new IllegalArgumentException();
                    leases.register(new DeploymentLeaseService.Environment(parts[0],DeploymentLeaseService.Purpose.valueOf(parts[1]),Integer.parseInt(parts[2]),Integer.parseInt(parts[4]),Integer.parseInt(parts[3])));
                }
                registrations.forEach(identities::register);return null;
            });}catch(Exception failure){throw new EnterpriseException("DEPLOYMENT_SERVICE_CONFIGURATION_UNAVAILABLE",503,"受控部署环境和服务身份配置尚不可用");}
        };
    }
}
