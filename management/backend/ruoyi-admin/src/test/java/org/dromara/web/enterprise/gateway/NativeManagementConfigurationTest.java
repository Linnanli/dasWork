package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseStore;
import org.dromara.web.enterprise.deployment.DeploymentTestTls;
import org.dromara.web.enterprise.integration.AiJson;
import org.dromara.web.enterprise.model.AiCatalogPolicy;
import org.junit.jupiter.api.*;
import org.springframework.beans.BeansException;
import org.springframework.context.annotation.AnnotationConfigApplicationContext;
import org.springframework.core.env.MapPropertySource;
import tools.jackson.databind.json.JsonMapper;
import java.nio.file.Files;
import java.security.cert.*;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

/** Assembly only: construction does not provision subjects, publish routes or issue an execution Key. */
class NativeManagementConfigurationTest {
    private static DeploymentTestTls tls;
    @BeforeAll static void certificates(){tls=new DeploymentTestTls();}
    @AfterAll static void closeCertificates() throws Exception {tls.close();}
    @Test void enabledCnyManagementInstallsSubjectsAndTrustedBindingWithoutDeliveryRuntime() throws Exception {
        var store=mock(EnterpriseStore.class);
        try(var context=context(true,"CNY",store)){
            context.refresh();
            assertEquals(1,context.getBeansOfType(NativeV1AdminAdapter.class).size());
            assertEquals(1,context.getBeansOfType(NativeSubjectService.class).size());
            assertEquals(1,context.getBeansOfType(NativeKeyBindingResolver.class).size());
            assertEquals(1,context.getBeansOfType(NativeDiagnosticSubjectPin.class).size());
            assertEquals(1,context.getBeansOfType(NativeDiagnosticSubjectResolver.class).size());
            assertFalse(context.getBean(NativeDiagnosticSubjectPin.class).configured());
            assertEquals(1,context.getBeansOfType(NativeModelApiAdapter.class).size());
            assertEquals(1,context.getBeansOfType(NativeCredentialApiAdapter.class).size());
            assertEquals(1,context.getBeansOfType(NativeProcessApiAdapter.class).size());
            assertEquals(1,context.getBeansOfType(NativeProcessQuiescenceRepository.class).size());
            assertEquals(1,context.getBeansOfType(NativeProcessQuiescenceService.class).size());
            assertTrue(context.getBeansOfType(NativeCredentialRuntime.class).isEmpty());
            verify(store,never()).jdbc();verify(store,never()).lockInstance();
        }
    }
    @Test void disabledManagementDoesNotRequireTlsOrCreateNativeServices() throws Exception {
        try(var context=context(false,null,mock(EnterpriseStore.class))){
            context.refresh();
            assertTrue(context.getBeansOfType(LiteLlmAdminAdapter.class).isEmpty());
            assertTrue(context.getBeansOfType(NativeSubjectService.class).isEmpty());
            assertTrue(context.getBeansOfType(NativeKeyBindingResolver.class).isEmpty());
            assertTrue(context.getBeansOfType(NativeDiagnosticSubjectResolver.class).isEmpty());
            assertTrue(context.getBeansOfType(NativeProcessQuiescenceService.class).isEmpty());
        }
    }
    @Test void missingOrNonCnySettlementRefusesSubjectAssembly() throws Exception {
        for(String currency:List.of("","USD"))try(var context=context(true,currency,mock(EnterpriseStore.class))){
            var error=assertThrows(BeansException.class,context::refresh);
            Throwable cause=error;while(cause.getCause()!=null)cause=cause.getCause();
            assertEquals("Native subjects require CNY settlement",cause.getMessage());
        }
    }
    private static AnnotationConfigApplicationContext context(boolean enabled,String currency,EnterpriseStore store) throws Exception {
        var context=new AnnotationConfigApplicationContext();var properties=new HashMap<String,Object>();
        properties.put("enterprise.enabled",true);properties.put("enterprise.ai.native-management.enabled",enabled);
        if(currency!=null)properties.put("enterprise.ai.settlement-currency",currency);
        if(enabled){
            properties.put("enterprise.ai.native-management.admin-origin","https://localhost:9");
            try(var input=Files.newInputStream(tls.root.resolve("server.crt"))){
                properties.put("enterprise.ai.native-management.admin-certificate-sha256",GatewayServiceIdentity.fingerprint((X509Certificate)CertificateFactory.getInstance("X.509").generateCertificate(input)));
            }
            properties.put("enterprise.ai.native-management.admin-trust-store",tls.trust.toString());
            properties.put("enterprise.ai.native-management.admin-trust-store-password",tls.password);
            properties.put("enterprise.ai.native-management.admin-master-key","sk-"+"m".repeat(32));
        }
        context.getEnvironment().getPropertySources().addFirst(new MapPropertySource("native-test",properties));
        context.registerBean(AiJson.class,()->new AiJson(JsonMapper.builder().addModule(new org.dromara.common.json.config.JacksonConfig().registerJavaTimeModule()).build()));
        context.getBeanFactory().registerSingleton("enterpriseStore",store);context.getBeanFactory().registerSingleton("catalogPolicy",mock(AiCatalogPolicy.class));
        context.registerBean(org.dromara.web.enterprise.model.NativeModelPermissionEffectivenessService.class,
            ()->mock(org.dromara.web.enterprise.model.NativeModelPermissionEffectivenessService.class));
        context.register(NativeManagementConfiguration.class);return context;
    }
}
