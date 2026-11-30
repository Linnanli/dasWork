package org.dromara.web.enterprise.gateway;

import java.util.ArrayList;
import java.util.Comparator;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseStore;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationRunner;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

@Configuration(proxyBeanMethods = false)
@ConditionalOnGatewayOwnership
public class GatewayIdentityConfiguration {
    @Bean GatewayServiceIdentity gatewayServiceIdentity(EnterpriseStore store) {
        return new GatewayServiceIdentity(store);
    }

    @Bean ApplicationRunner gatewayIdentityProvisioning(EnterpriseStore store, GatewayServiceIdentity identities,
            @Value("${enterprise.ai.gateway.service-identities:}") String services) {
        return args -> {
            try {
                store.tx(() -> {
                    store.lockInstance();
                    var registrations = new ArrayList<GatewayServiceIdentity.Registration>();
                    for (String entry : services.split(",", -1)) {
                        String[] parts = entry.split(":", -1);
                        if (parts.length != 3) throw new IllegalArgumentException();
                        registrations.add(new GatewayServiceIdentity.Registration(parts[0], parts[1], parts[2]));
                    }
                    registrations.stream().sorted(Comparator.comparing(GatewayServiceIdentity.Registration::id))
                        .forEach(identities::register);
                    return null;
                });
            } catch (Exception failure) {
                throw new EnterpriseException("GATEWAY_SERVICE_CONFIGURATION_UNAVAILABLE", 503, "独立网关服务身份配置尚不可用");
            }
        };
    }
}
