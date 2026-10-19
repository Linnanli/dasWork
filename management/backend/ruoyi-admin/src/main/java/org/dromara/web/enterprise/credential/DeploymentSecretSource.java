package org.dromara.web.enterprise.credential;

import org.dromara.web.enterprise.deployment.DeploymentLoadAuthority;
import java.util.Map;

/** Dedicated host-loader capability; ordinary metadata reads and D03 never expose material. */
public interface DeploymentSecretSource {
    @FunctionalInterface interface Consumer {void accept(Map<String,Map<String,char[]>> fixedSecrets);}
    /** Current authenticated fixed-release grant is rechecked; temporary copies are wiped after the bounded callback. */
    void consume(DeploymentLoadAuthority.Grant grant,Consumer consumer);
}
