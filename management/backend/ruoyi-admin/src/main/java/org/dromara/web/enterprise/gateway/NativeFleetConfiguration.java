package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.integration.AiJson;
import org.dromara.web.enterprise.EnterpriseStore;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.*;

/** No test keys, paths or collector permissions are enabled by default. Changed pins require an explicit service restart. */
@Configuration(proxyBeanMethods=false) @ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public class NativeFleetConfiguration {
    @Bean NativeDirectIngressService nativeDirectIngress(EnterpriseStore store,NativeFleetTrust trust,NativeHostPidMapService maps,AiJson json,
        java.util.List<NativeWorkerChannelService> channels,
        @Value("${enterprise.ai.native-fleet.direct-route-path:}") String file,
        @Value("${enterprise.ai.native-fleet.direct-route-sha256:}") String pin,
        @Value("${enterprise.ai.native-credential.inference-base-url:}") String inference) {
        if(channels.size()>1)throw new IllegalStateException("Multiple worker topology authorities configured");
        return new NativeDirectIngressService(store,trust,maps,json,file,pin,inference,channels.isEmpty()?null:channels.getFirst());
    }
    @Bean NativeFleetTrust nativeFleetTrust(AiJson json,
        @Value("${enterprise.ai.native-fleet.manifest-path:}") String manifest,
        @Value("${enterprise.ai.native-fleet.manifest-sha256:}") String manifestDigest,
        @Value("${enterprise.ai.native-fleet.trust-path:}") String trust,
        @Value("${enterprise.ai.native-fleet.trust-sha256:}") String trustDigest) {
        return NativeFleetTrust.load(manifest,manifestDigest,trust,trustDigest,json);
    }
}
