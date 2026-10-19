package org.dromara.web.enterprise.gateway;

import jakarta.servlet.DispatcherType;
import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.execution.*;
import org.dromara.web.enterprise.model.DesktopModelCatalogService;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.boot.ApplicationRunner;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.boot.jetty.servlet.JettyServletWebServerFactory;
import org.springframework.boot.web.server.WebServerFactoryCustomizer;
import org.springframework.boot.web.servlet.FilterRegistrationBean;
import org.springframework.context.annotation.*;
import org.springframework.core.Ordered;
import java.util.*;

/** Trusted host-only configuration; enables durable service access, never model admission or Provider dispatch. */
@Configuration(proxyBeanMethods=false)
@ConditionalOnProperty(name={"enterprise.enabled","enterprise.ai.gateway.enabled"},havingValue="true")
public class GatewayServiceConfiguration {
    @Bean GatewayTlsTransport gatewayTlsTransport(@Value("${enterprise.ai.gateway.tls.host:127.0.0.1}") String host,
        @Value("${enterprise.ai.gateway.tls.port:-1}") int port,@Value("${enterprise.ai.gateway.tls.key-store:}") String keyStore,
        @Value("${enterprise.ai.gateway.tls.key-store-password:}") String keyPassword,@Value("${enterprise.ai.gateway.tls.trust-store:}") String trustStore,
        @Value("${enterprise.ai.gateway.tls.trust-store-password:}") String trustPassword){return new GatewayTlsTransport(host,port,keyStore,keyPassword,trustStore,trustPassword);}
    @Bean WebServerFactoryCustomizer<JettyServletWebServerFactory> gatewayConnector(GatewayTlsTransport transport){return factory->factory.addServerCustomizers(transport::install);}
    @Bean GatewayServiceIdentity gatewayServiceIdentity(EnterpriseStore store){return new GatewayServiceIdentity(store);}
    @Bean
    @ConditionalOnProperty(name="enterprise.ai.execution.admission-profile",havingValue="TRUSTED_MAIN_V1",matchIfMissing=true)
    NativeBusinessRequestAuthority nativeBusinessRequestAuthority(EnterpriseStore store,EnterpriseSessions sessions,ExecutionInstanceService instances,
        ExecutionAdmissionPolicy admission,DesktopModelCatalogService catalog,TaskExecutionLimitService limits,NativeTurnActivationService activation,AiJson json){
        return new NativeBusinessRequestAuthority(store,sessions,instances,admission,catalog,limits,activation,json);
    }
    @Bean GatewayRequestHoldStore gatewayRequestHoldStore(EnterpriseStore store,AiJson json,GatewayServiceIdentity identities,ObjectProvider<GatewayRequestHoldStore.Authority> authority){
        // Absence denies admission; multiple authorities are a configuration error, never arbitrarily selected.
        return new GatewayRequestHoldStore(store,json,identities,authority.getIfAvailable());
    }
    @Bean GatewayAccountingService gatewayAccountingService(EnterpriseStore store,AiJson json,@Value("${enterprise.ai.settlement-currency:}") String currency,
        @Value("${enterprise.ai.gateway.accounting-timezone:}") String timezone,@Value("${enterprise.ai.gateway.acceptance.required:false}") boolean acceptanceRequired){return new GatewayAccountingService(store,json,currency,timezone,acceptanceRequired);}
    @Bean GatewayAcceptanceEnvelope gatewayAcceptanceEnvelope(EnterpriseStore store,@Value("${enterprise.ai.settlement-currency:}") String currency){return new GatewayAcceptanceEnvelope(store,currency);}
    @Bean GatewayPricedAccountingService gatewayPricedAccountingService(EnterpriseStore store,AiJson json,GatewayAccountingService accounting,@Value("${enterprise.ai.settlement-currency:}") String currency){return new GatewayPricedAccountingService(store,json,accounting,currency);}
    @Bean GatewayExchangeService gatewayExchangeService(EnterpriseStore store,GatewayServiceIdentity identities,GatewayAccountingService accounting,GatewayPricedAccountingService priced){return new GatewayExchangeService(store,identities,accounting,priced);}
    @Bean FilterRegistrationBean<GatewayServiceFilter> gatewayServiceFilter(GatewayTlsTransport transport,GatewayServiceIdentity identities){
        var result=new FilterRegistrationBean<>(new GatewayServiceFilter(transport,identities));result.setName("gatewayServiceGate");result.addUrlPatterns("/*");
        result.setOrder(Ordered.HIGHEST_PRECEDENCE);result.setAsyncSupported(true);result.setDispatcherTypes(EnumSet.allOf(DispatcherType.class));return result;
    }
    @Bean ApplicationRunner gatewayIdentityProvisioning(EnterpriseStore store,GatewayServiceIdentity identities,GatewayAcceptanceEnvelope acceptance,
        @Value("${enterprise.ai.gateway.service-identities:}") String services,@Value("${enterprise.ai.gateway.acceptance.required:false}") boolean acceptanceRequired,
        @Value("${enterprise.ai.gateway.acceptance.id:}") String envelopeId,@Value("${enterprise.ai.gateway.acceptance.authorization-scope:}") String scope,
        @Value("${enterprise.ai.gateway.acceptance.limit:}") String limit){
        return args->{try{store.tx(()-> {
            store.lockInstance();
            var registrations=new ArrayList<GatewayServiceIdentity.Registration>();
            for(String entry:services.split(",",-1)){String[] parts=entry.split(":",-1);if(parts.length!=3)throw new IllegalArgumentException();registrations.add(new GatewayServiceIdentity.Registration(parts[0],parts[1],parts[2]));}
            registrations.stream().sorted(Comparator.comparing(GatewayServiceIdentity.Registration::id)).forEach(identities::register);
            if(acceptanceRequired)acceptance.configure(envelopeId,scope,limit,registrations.stream().map(GatewayServiceIdentity.Registration::gatewayId).toList());
            else if(!envelopeId.isEmpty() || !scope.isEmpty() || !limit.isEmpty())throw new IllegalArgumentException();return null;
        });}catch(Exception failure){throw new EnterpriseException("GATEWAY_SERVICE_CONFIGURATION_UNAVAILABLE",503,"独立网关服务身份配置尚不可用");}};
    }
}
