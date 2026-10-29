package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/** Exact-byte deployment pin is independent of Web price submissions; replacement requires a service restart. */
@Configuration(proxyBeanMethods=false)
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public class NativeCnyPriceConfiguration {
    @Bean NativeCnyPriceSource nativeCnyPriceSource(AiJson json,
        @Value("${enterprise.ai.native-cny-price.source-path:}") String path,
        @Value("${enterprise.ai.native-cny-price.source-sha256:}") String digest) {
        return NativeCnyPriceSource.load(path,digest,json);
    }
}
