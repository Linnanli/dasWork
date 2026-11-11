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
    @Bean
    @ConditionalOnProperty("enterprise.ai.gateway.session-hook.interface-name")
    SessionHookTlsTransport sessionHookTlsTransport(@Value("${enterprise.ai.gateway.session-hook.interface-name}") String interfaceName,
        @Value("${enterprise.ai.gateway.session-hook.port:9444}") int port,
        @Value("${enterprise.ai.gateway.tls.key-store}") String keyStore,
        @Value("${enterprise.ai.gateway.tls.key-store-password}") String keyPassword) {
        return new SessionHookTlsTransport(interfaceName, port, keyStore, keyPassword);
    }
    @Bean WebServerFactoryCustomizer<JettyServletWebServerFactory> gatewayConnector(GatewayTlsTransport transport,
        ObjectProvider<SessionHookTlsTransport> hook) {
        return factory -> {
            factory.addServerCustomizers(transport::install);
            hook.ifAvailable(listener -> factory.addServerCustomizers(listener::install));
        };
    }
    @Bean GatewayServiceIdentity gatewayServiceIdentity(EnterpriseStore store){return new GatewayServiceIdentity(store);}
    @Bean NativeSessionAdmissionService nativeSessionAdmission(EnterpriseStore store,EnterpriseSessions sessions){
        return new NativeSessionAdmissionService(store,sessions);
    }
    @Bean
    NativeBusinessRequestAuthority nativeBusinessRequestAuthority(EnterpriseStore store,EnterpriseSessions sessions,ExecutionInstanceService instances,
        ExecutionAdmissionPolicy admission,DesktopModelCatalogService catalog,TaskExecutionLimitService limits,AiJson json){
        return new NativeBusinessRequestAuthority(store,sessions,instances,admission,catalog,limits,json);
    }
    @Bean GatewayRequestHoldStore gatewayRequestHoldStore(EnterpriseStore store,AiJson json,GatewayServiceIdentity identities,ObjectProvider<GatewayRequestHoldStore.Authority> authority){
        // Absence denies admission; multiple authorities are a configuration error, never arbitrarily selected.
        return new GatewayRequestHoldStore(store,json,identities,authority.getIfAvailable());
    }
    @Bean NativeRequestRegistrationStore nativeRequestRegistrationStore(EnterpriseStore store,AiJson json,GatewayServiceIdentity identities,
        EnterpriseSessions sessions,ExecutionInstanceService instances){return new NativeRequestRegistrationStore(store,json,identities,sessions,instances);}
    @Bean NativeRequestAdmissionStore nativeRequestAdmissionStore(EnterpriseStore store,AiJson json,GatewayServiceIdentity identities,
        NativeBusinessRequestAuthority authority){return new NativeRequestAdmissionStore(store,json,identities,authority);}
    @Bean FilterRegistrationBean<GatewayServiceFilter> gatewayServiceFilter(GatewayTlsTransport transport,GatewayServiceIdentity identities,
        ObjectProvider<SessionHookTlsTransport> hook){
        var result=new FilterRegistrationBean<>(new GatewayServiceFilter(transport,identities,hook.getIfAvailable()));result.setName("gatewayServiceGate");result.addUrlPatterns("/*");
        result.setOrder(Ordered.HIGHEST_PRECEDENCE);result.setAsyncSupported(true);result.setDispatcherTypes(EnumSet.allOf(DispatcherType.class));return result;
    }
    @Bean ApplicationRunner gatewayIdentityProvisioning(EnterpriseStore store,GatewayServiceIdentity identities,
        @Value("${enterprise.ai.gateway.service-identities:}") String services){
        return args->{try{store.tx(()-> {
            store.lockInstance();
            var registrations=new ArrayList<GatewayServiceIdentity.Registration>();
            for(String entry:services.split(",",-1)){String[] parts=entry.split(":",-1);if(parts.length!=3)throw new IllegalArgumentException();registrations.add(new GatewayServiceIdentity.Registration(parts[0],parts[1],parts[2]));}
            registrations.stream().sorted(Comparator.comparing(GatewayServiceIdentity.Registration::id)).forEach(identities::register);
            return null;
        });}catch(Exception failure){throw new EnterpriseException("GATEWAY_SERVICE_CONFIGURATION_UNAVAILABLE",503,"独立网关服务身份配置尚不可用");}};
    }
}
