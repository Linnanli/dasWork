package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseStore;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.*;
import javax.net.ssl.*;
import java.net.URI;
import java.nio.file.*;
import java.security.KeyStore;
import java.time.Clock;
import java.util.Arrays;

/** Separate optional management API channel; Provider credentials do not require the execution-Key delivery Redis. */
@Configuration(proxyBeanMethods=false)
@ConditionalOnProperty(name={"enterprise.enabled","enterprise.ai.native-management.enabled"},havingValue="true")
public class NativeManagementConfiguration {
    @Bean(destroyMethod="close") LiteLlmAdminAdapter nativeManagementTransport(AiJson json,
        @Value("${enterprise.ai.native-management.admin-origin:}") String origin,
        @Value("${enterprise.ai.native-management.admin-certificate-sha256:}") String pin,
        @Value("${enterprise.ai.native-management.admin-trust-store:}") String trust,
        @Value("${enterprise.ai.native-management.admin-trust-store-password:}") String trustPassword,
        @Value("${enterprise.ai.native-management.admin-master-key:}") String master) {
        char[] masterChars=master.toCharArray(),trustChars=trustPassword.toCharArray();
        try {
            if(trust.isBlank())throw AiJson.invalid();
            var keys=KeyStore.getInstance("PKCS12");try(var input=Files.newInputStream(Path.of(trust))){keys.load(input,trustChars);}
            var managers=TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm());managers.init(keys);
            var tls=SSLContext.getInstance("TLS");tls.init(null,managers.getTrustManagers(),null);
            return new LiteLlmAdminAdapter(URI.create(origin),tls,pin,masterChars,json);
        } catch(Exception failure){throw new IllegalStateException("Native management TLS configuration unavailable");}
        finally{Arrays.fill(masterChars,'\0');Arrays.fill(trustChars,'\0');}
    }
    @Bean NativeV1AdminAdapter nativeSubjectAdminApi(LiteLlmAdminAdapter nativeManagementTransport,AiJson json){
        return new NativeV1AdminAdapter(nativeManagementTransport,json,Clock.systemUTC());
    }
    @Bean NativeUsageApiAdapter nativeUsageApi(LiteLlmAdminAdapter nativeManagementTransport){
        return new NativeUsageApiAdapter(nativeManagementTransport,Clock.systemUTC());
    }
    @Bean NativeDepartmentUsageApiAdapter nativeDepartmentUsageApi(LiteLlmAdminAdapter nativeManagementTransport){
        return new NativeDepartmentUsageApiAdapter(nativeManagementTransport,Clock.systemUTC());
    }
    @Bean NativeUsageCsvApiAdapter nativeUsageCsvApi(LiteLlmAdminAdapter nativeManagementTransport){
        return new NativeUsageCsvApiAdapter(nativeManagementTransport);
    }
    @Bean NativeLogApiAdapter nativeLogApi(LiteLlmAdminAdapter nativeManagementTransport){
        return new NativeLogApiAdapter(nativeManagementTransport,Clock.systemUTC());
    }
    @Bean NativeSubjectService nativeSubjects(EnterpriseStore store,AiJson json,NativeV1AdminAdapter nativeSubjectAdminApi,
        @Value("${enterprise.ai.settlement-currency:}") String currency){
        if(!"CNY".equals(currency))throw new IllegalStateException("Native subjects require CNY settlement");
        return new NativeSubjectService(store,json,nativeSubjectAdminApi);
    }
    @Bean NativeKeyBindingResolver nativeKeyBindingResolver(EnterpriseStore store,NativeSubjectService nativeSubjects,
        org.dromara.web.enterprise.model.NativeModelPermissionEffectivenessService permissions){
        return new NativeKeyBindingResolver(store,nativeSubjects,permissions);
    }
    @Bean NativeDiagnosticSubjectPin nativeDiagnosticSubjectPin(AiJson json,
        @Value("${enterprise.ai.native-diagnostic-subject.path:}") String path,
        @Value("${enterprise.ai.native-diagnostic-subject.sha256:}") String sha256) {
        return NativeDiagnosticSubjectPin.load(path,sha256,json);
    }
    @Bean NativeDiagnosticSubjectResolver nativeDiagnosticSubjectResolver(EnterpriseStore store,NativeSubjectService nativeSubjects,
        NativeV1AdminAdapter nativeSubjectAdminApi,NativeDiagnosticSubjectPin nativeDiagnosticSubjectPin) {
        return new NativeDiagnosticSubjectResolver(store,nativeSubjects,nativeSubjectAdminApi,nativeDiagnosticSubjectPin);
    }
    @Bean NativeModelApiAdapter nativeModelApi(LiteLlmAdminAdapter nativeManagementTransport,AiJson json,org.dromara.web.enterprise.model.AiCatalogPolicy policy){
        return new NativeModelApiAdapter(nativeManagementTransport,json,policy,Clock.systemUTC());
    }
    @Bean NativeModelHealthApiAdapter nativeModelHealthApi(LiteLlmAdminAdapter nativeManagementTransport,NativeModelApiAdapter nativeModelApi){
        return new NativeModelHealthApiAdapter(nativeManagementTransport,nativeModelApi,Clock.systemUTC());
    }
    @Bean NativeProcessApiAdapter nativeProcessApi(LiteLlmAdminAdapter nativeManagementTransport){
        return new NativeProcessApiAdapter(nativeManagementTransport);
    }
    @Bean NativeManagedConfigurationService nativeManagedConfiguration(EnterpriseStore store,NativeV1AdminAdapter nativeSubjectAdminApi,
        NativeProcessApiAdapter nativeProcessApi){
        return new NativeManagedConfigurationService(store,nativeSubjectAdminApi,nativeProcessApi);
    }
    @Bean NativeProcessQuiescenceRepository nativeProcessQuiescenceRepository(EnterpriseStore store){
        return new NativeProcessQuiescenceRepository(store);
    }
    @Bean NativeProcessQuiescenceService nativeProcessQuiescence(NativeProcessQuiescenceRepository journal,NativeProcessApiAdapter nativeProcessApi){
        return new NativeProcessQuiescenceService(journal,nativeProcessApi);
    }
    @Bean NativeCredentialApiAdapter nativeProviderCredentialApi(LiteLlmAdminAdapter nativeManagementTransport,AiJson json){
        return new NativeCredentialApiAdapter(nativeManagementTransport,json,Clock.systemUTC());
    }
}
