package org.dromara.web.enterprise.governance;

import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.*;

/** Operator-owned D06 ranges and original measurement bytes, both pinned at startup. */
@Configuration(proxyBeanMethods = false)
@ConditionalOnProperty(name = "enterprise.enabled", havingValue = "true")
public class GovernanceExecutionLimitsConfiguration {
    @Bean GovernanceExecutionLimits governanceExecutionLimits(AiJson json,
        @Value("${enterprise.ai.governance.d06-limits-path:}") String path,
        @Value("${enterprise.ai.governance.d06-limits-sha256:}") String digest,
        @Value("${enterprise.ai.governance.d06-evidence-path:}") String evidencePath,
        @Value("${enterprise.ai.governance.d06-evidence-sha256:}") String evidenceDigest) {
        return GovernanceExecutionLimits.load(path, digest, evidencePath, evidenceDigest, json);
    }
    @Bean GovernancePublicationSource governanceExecutionLimitsSource(GovernanceExecutionLimitsService service) {
        return new GovernancePublicationSource() {
            public Kind kind() { return Kind.EXECUTION_LIMITS; }
            public Assessment assess(GovernanceContracts.Draft draft) { return service.assess(draft); }
        };
    }
}
