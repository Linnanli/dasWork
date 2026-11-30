package org.dromara.web.enterprise.gateway;

import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;
import org.springframework.boot.autoconfigure.condition.AnyNestedCondition;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Conditional;

/** Both native credentials and the historical transport use the same durable gateway identity. */
@Target(ElementType.TYPE)
@Retention(RetentionPolicy.RUNTIME)
@ConditionalOnProperty(name = "enterprise.enabled", havingValue = "true")
@Conditional(GatewayOwnershipEnabled.class)
public @interface ConditionalOnGatewayOwnership {
}

class GatewayOwnershipEnabled extends AnyNestedCondition {
    GatewayOwnershipEnabled() {
        super(ConfigurationPhase.REGISTER_BEAN);
    }

    @ConditionalOnProperty(name = "enterprise.ai.native-credential.enabled", havingValue = "true")
    static class NativeCredentials { }

    @ConditionalOnProperty(name = "enterprise.ai.gateway.enabled", havingValue = "true")
    static class HistoricalTransport { }
}
