package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseStore;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.EnterpriseOrganizationService;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.integration.AiJson;
import org.redisson.Redisson;
import org.redisson.api.RedissonClient;
import org.redisson.client.codec.StringCodec;
import org.redisson.config.Config;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.beans.factory.ObjectProvider;
import java.time.Clock;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import javax.net.ssl.*;
import java.net.URI;
import java.nio.file.*;
import java.security.KeyStore;
import java.util.*;
import java.util.concurrent.TimeUnit;

/** Optional real Key-management readiness. Owns its isolated temporary Redis without changing the application's session Redis bean. */
@Configuration(proxyBeanMethods=false)
@ConditionalOnProperty(name={"enterprise.enabled","enterprise.ai.native-credential.enabled"},havingValue="true")
public class NativeCredentialConfiguration {
    private final boolean sessionKeySyncEnabled;

    public NativeCredentialConfiguration(org.springframework.core.env.Environment environment) {
        // Older explicit configurations selected the session Key lifecycle with the Desktop bootstrap profile.
        this.sessionKeySyncEnabled = environment.getProperty("enterprise.ai.native-credential.session-key-sync-enabled",
            Boolean.class, org.dromara.web.enterprise.execution.NativeThreadBootstrapService.SESSION_ADMISSION.equals(
                environment.getProperty("enterprise.ai.native-credential.request-admission-profile")));
    }
    @Bean(destroyMethod="close") ConfiguredRuntime nativeCredentialRuntime(EnterpriseStore store,AiJson json,GatewayCredentialOwnership ownership,
        @Value("${enterprise.ai.native-credential.admin-origin:}") String origin,
        @Value("${enterprise.ai.native-credential.admin-certificate-sha256:}") String pin,
        @Value("${enterprise.ai.native-credential.admin-trust-store:}") String trust,
        @Value("${enterprise.ai.native-credential.admin-trust-store-password:}") String trustPassword,
        @Value("${enterprise.ai.native-credential.admin-master-key:}") String master,
        @Value("${enterprise.ai.native-credential.delivery.redis-address:}") String address,
        @Value("${enterprise.ai.native-credential.delivery.redis-password:}") String password,
        @Value("${enterprise.ai.native-credential.delivery.redis-database:-1}") int database,
        @Value("${enterprise.ai.native-credential.delivery.encryption-key:}") String encryption) {
        char[] masterChars=master.toCharArray(),trustChars=trustPassword.toCharArray();byte[] key=null;RedissonClient redis=null;LiteLlmAdminAdapter adapter=null;
        try{
            var location=URI.create(address);
            if(!Set.of("redis","rediss").contains(location.getScheme())||location.getHost()==null||location.getPort()<1||location.getRawUserInfo()!=null
                ||location.getRawQuery()!=null||location.getRawFragment()!=null||!Set.of("","/").contains(location.getRawPath())||password.isEmpty()||database<0||database>15||trust.isEmpty())throw AiJson.invalid();
            key=Base64.getDecoder().decode(encryption);if(key.length!=32||!Base64.getEncoder().encodeToString(key).equals(encryption))throw AiJson.invalid();
            var keys=KeyStore.getInstance("PKCS12");try(var input=Files.newInputStream(Path.of(trust))){keys.load(input,trustChars);}
            var managers=TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm());managers.init(keys);var tls=SSLContext.getInstance("TLS");tls.init(null,managers.getTrustManagers(),null);
            adapter=new LiteLlmAdminAdapter(URI.create(origin),tls,pin,masterChars,json);
            var config=new Config();config.setCodec(StringCodec.INSTANCE);config.useSingleServer().setAddress(address).setPassword(password).setDatabase(database)
                .setConnectionMinimumIdleSize(1).setConnectionPoolSize(4).setRetryAttempts(0).setTimeout(2000).setConnectTimeout(2000);
            redis=Redisson.create(config);var copies=new GatewayCredentialDeliveryStore(redis,key);
            var nativeApi=new NativeV1AdminAdapter(adapter,json,Clock.systemUTC());
            return new ConfiguredRuntime(new GatewayCredentialService(store,nativeApi,copies,ownership),adapter,redis,new NativeDiagnosticKeyDeliveryStore(redis,key),nativeApi,copies);
        }catch(Exception failure){if(adapter!=null)adapter.close();if(redis!=null)redis.shutdown(0,2,TimeUnit.SECONDS);throw new IllegalStateException("Native credential runtime configuration or isolated delivery unavailable");}
        finally{Arrays.fill(masterChars,'\0');Arrays.fill(trustChars,'\0');if(key!=null)Arrays.fill(key,(byte)0);}
    }
    @Bean NativeDiagnosticKeyDeliveryStore nativeDiagnosticKeyDelivery(ConfiguredRuntime runtime) {
        return runtime.diagnosticDelivery;
    }
    @Bean
    @ConditionalOnProperty(name="enterprise.ai.native-management.enabled",havingValue="true")
    NativeSessionKeyRepository nativeSessionKeyRepository(EnterpriseStore store,org.dromara.web.enterprise.EnterpriseSessions sessions,AiJson json){
        return new NativeSessionKeyRepository(store,sessions,json);
    }
    @Bean
    @ConditionalOnProperty(name="enterprise.ai.native-management.enabled",havingValue="true")
    NativeSessionAccessRepository nativeSessionAccessRepository(EnterpriseStore store,AiJson json,NativeSessionKeyRepository keys,
        NativeKeyBindingResolver bindings,org.dromara.web.enterprise.model.NativeModelPermissionRepository permissions){
        return new NativeSessionAccessRepository(store,json,keys,bindings,permissions);
    }
    @Bean
    @ConditionalOnProperty(name="enterprise.ai.native-management.enabled",havingValue="true")
    NativeSessionAccessService nativeSessionAccessService(ConfiguredRuntime runtime,NativeSessionAccessRepository journal){
        return new NativeSessionAccessService(journal,runtime.sessionApi,sessionKeySyncEnabled);
    }
    @Bean
    @ConditionalOnProperty(name="enterprise.ai.native-management.enabled",havingValue="true")
    NativeSessionKeyCleanupRepository nativeSessionKeyCleanupRepository(EnterpriseStore store,NativeSessionKeyRepository keys){
        return new NativeSessionKeyCleanupRepository(store,keys);
    }
    @Bean
    @ConditionalOnProperty(name="enterprise.ai.native-management.enabled",havingValue="true")
    NativeSessionKeyCleanupService nativeSessionKeyCleanupService(ConfiguredRuntime runtime,NativeSessionKeyCleanupRepository cleanup,
        NativeSessionKeyRepository keys){
        return new NativeSessionKeyCleanupService(cleanup,keys,runtime.sessionApi,runtime.delivery,sessionKeySyncEnabled);
    }
    @Bean
    @ConditionalOnProperty(name="enterprise.ai.native-management.enabled",havingValue="true")
    NativeSessionKeyService nativeSessionKeys(EnterpriseStore store,ConfiguredRuntime runtime,NativeKeyBindingResolver bindings,NativeSessionKeyRepository repository,
        org.dromara.web.enterprise.model.DesktopModelCatalogService catalog,NativeSessionAccessService access) {
        return new NativeSessionKeyService(repository,runtime.sessionApi,runtime.delivery,
            (origin,duration)->{
                var binding=bindings.observeCurrentInTransaction(origin.userId());
                var projection=catalog.currentScopeCommit(origin);
                if(binding.organizationVersion()!=Long.parseLong(projection.source().organizationVersion())
                    || binding.policyEpoch()!=Long.parseLong(projection.source().policyEpoch()))
                    throw new EnterpriseException("NATIVE_KEY_BINDING_UNAVAILABLE",409,"会话模型投影与预算归属版本不一致");
                return new NativeSessionKeyContract.Specification(origin.reference(),duration,binding,projection.routes(),ManagedMcpRepository.grants(store,origin.userId()));
            },access,Clock.systemUTC());
    }
    @Bean
    @ConditionalOnProperty(name="enterprise.ai.native-management.enabled",havingValue="true")
    org.dromara.web.enterprise.integration.GatewayWriteRecovery gatewayWriteRecovery(EnterpriseStore store, EnterpriseSessions sessions,
        @org.springframework.context.annotation.Lazy org.dromara.web.enterprise.integration.AiOperationService operations,
        @org.springframework.context.annotation.Lazy EnterpriseOrganizationService organization,
        @org.springframework.context.annotation.Lazy org.dromara.web.enterprise.model.ModelGrantService grants,
        NativeSessionAccessService access, AiJson json) {
        return new org.dromara.web.enterprise.integration.GatewayWriteRecovery(store, sessions, operations, organization, grants, access, json);
    }

    public static final class ConfiguredRuntime implements NativeCredentialRuntime,AutoCloseable {
        private final GatewayCredentialService service;private final LiteLlmAdminAdapter adapter;private final RedissonClient redis;private final NativeDiagnosticKeyDeliveryStore diagnosticDelivery;
        private final NativeV1AdminAdapter sessionApi;private final GatewayCredentialDeliveryStore delivery;private volatile boolean closed;
        private ConfiguredRuntime(GatewayCredentialService service,LiteLlmAdminAdapter adapter,RedissonClient redis,NativeDiagnosticKeyDeliveryStore diagnosticDelivery,NativeV1AdminAdapter sessionApi,GatewayCredentialDeliveryStore delivery){this.service=service;this.adapter=adapter;this.redis=redis;this.diagnosticDelivery=diagnosticDelivery;this.sessionApi=sessionApi;this.delivery=delivery;}
        @Override public GatewayCredentialService coordinator(){if(closed)throw new EnterpriseException("NATIVE_CREDENTIAL_RUNTIME_UNAVAILABLE",503,"凭据运行配置已关闭");return service;}
        LiteLlmAdminAdapter mcpTransport(){return adapter;}
        @Override public void close(){closed=true;adapter.close();redis.shutdown(0,2,TimeUnit.SECONDS);}
    }
}
