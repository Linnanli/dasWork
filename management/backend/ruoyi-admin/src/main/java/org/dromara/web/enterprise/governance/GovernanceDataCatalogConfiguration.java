package org.dromara.web.enterprise.governance;

import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.*;

/** A server-owned, digest-pinned file is the D04 deployment input; no production example is enabled by default. */
@Configuration(proxyBeanMethods = false)
@ConditionalOnProperty(name = "enterprise.enabled", havingValue = "true")
public class GovernanceDataCatalogConfiguration {
    @Bean GovernanceDataCatalog governanceDataCatalog(AiJson json,
        @Value("${enterprise.ai.governance.d04-catalog-path:}") String path,
        @Value("${enterprise.ai.governance.d04-catalog-sha256:}") String digest) {
        return GovernanceDataCatalog.load(path, digest, json);
    }
    @Bean GovernancePublicationSource governanceClassificationSource(GovernanceDataCatalogService service) {
        return source(GovernancePublicationSource.Kind.CLASSIFICATIONS, service);
    }
    @Bean GovernancePublicationSource governanceDestinationSource(GovernanceDataCatalogService service) {
        return source(GovernancePublicationSource.Kind.DESTINATIONS, service);
    }
    private GovernancePublicationSource source(GovernancePublicationSource.Kind kind, GovernanceDataCatalogService service) {
        return new GovernancePublicationSource() {
            public Kind kind() { return kind; }
            public Assessment assess(GovernanceContracts.Draft draft) { return service.assess(kind, draft); }
        };
    }
}
