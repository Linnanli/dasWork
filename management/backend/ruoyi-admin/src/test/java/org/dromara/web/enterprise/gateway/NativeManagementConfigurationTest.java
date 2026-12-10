package org.dromara.web.enterprise.gateway;

import com.sun.net.httpserver.*;
import org.dromara.web.enterprise.EnterpriseStore;
import org.dromara.web.enterprise.deployment.DeploymentTestTls;
import org.dromara.web.enterprise.integration.AiJson;
import org.dromara.web.enterprise.model.AiCatalogPolicy;
import org.junit.jupiter.api.*;
import org.springframework.beans.BeansException;
import org.springframework.context.annotation.AnnotationConfigApplicationContext;
import org.springframework.core.env.MapPropertySource;
import tools.jackson.databind.json.JsonMapper;
import javax.net.ssl.*;
import java.net.InetSocketAddress;
import java.nio.file.Files;
import java.security.KeyStore;
import java.security.cert.*;
import java.util.*;
import java.util.concurrent.atomic.AtomicInteger;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

/** Native management assembly without startup calls to the configured HTTPS channel. */
class NativeManagementConfigurationTest {
    private static final String MASTER="sk-"+"m".repeat(32);
    private static DeploymentTestTls tls;
    private final AtomicInteger requests=new AtomicInteger();
    private HttpsServer server;
    @BeforeAll static void certificates(){tls=new DeploymentTestTls();}
    @AfterAll static void closeCertificates() throws Exception {tls.close();}
    @AfterEach void stopServer(){if(server!=null)server.stop(0);}
    @Test void enabledCnyManagementInstallsSubjectsAndTrustedBindingWithoutDeliveryRuntime() throws Exception {
        start();
        var store=mock(EnterpriseStore.class);
        try(var context=context(true,"CNY",store)){
            context.refresh();
            assertEquals(1,context.getBeansOfType(NativeV1AdminAdapter.class).size());
            assertEquals(1,context.getBeansOfType(NativeSubjectService.class).size());
            assertEquals(1,context.getBeansOfType(NativeKeyBindingResolver.class).size());
            assertTrue(context.getBeansOfType(org.dromara.web.enterprise.model.NativeModelPermissionEffectivenessService.class).isEmpty());
            assertEquals(1,context.getBeansOfType(NativeDiagnosticSubjectPin.class).size());
            assertEquals(1,context.getBeansOfType(NativeDiagnosticSubjectResolver.class).size());
            assertFalse(context.getBean(NativeDiagnosticSubjectPin.class).configured());
            assertEquals(1,context.getBeansOfType(NativeModelApiAdapter.class).size());
            var models=context.getBean(NativeModelApiAdapter.class);
            assertEquals(false,models.pricingSchema().get("offPeakDatesSupported"));
            assertEquals(0,requests.get());
            assertEquals(1,context.getBeansOfType(NativeCredentialApiAdapter.class).size());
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
        }
    }
    @Test void missingOrNonCnySettlementRefusesSubjectAssembly() throws Exception {
        for(String currency:List.of("","USD"))try(var context=context(true,currency,mock(EnterpriseStore.class))){
            var error=assertThrows(BeansException.class,context::refresh);
            Throwable cause=error;while(cause.getCause()!=null)cause=cause.getCause();
            assertEquals("Native subjects require CNY settlement",cause.getMessage());
        }
    }
    private void start() throws Exception {
        var keys=KeyStore.getInstance("PKCS12");
        try(var input=Files.newInputStream(tls.server)){keys.load(input,tls.password.toCharArray());}
        var managers=KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm());
        managers.init(keys,tls.password.toCharArray());
        var ssl=SSLContext.getInstance("TLS");ssl.init(managers.getKeyManagers(),null,null);
        server=HttpsServer.create(new InetSocketAddress("localhost",0),0);
        server.setHttpsConfigurator(new HttpsConfigurator(ssl));
        server.createContext("/",exchange->{
            try(exchange){
                requests.incrementAndGet();
                exchange.sendResponseHeaders(404,-1);
            }
        });
        server.start();
    }
    private AnnotationConfigApplicationContext context(boolean enabled,String currency,EnterpriseStore store) throws Exception {
        var context=new AnnotationConfigApplicationContext();var properties=new HashMap<String,Object>();
        properties.put("enterprise.enabled",true);properties.put("enterprise.ai.native-management.enabled",enabled);
        if(currency!=null)properties.put("enterprise.ai.settlement-currency",currency);
        if(enabled){
            properties.put("enterprise.ai.native-management.admin-origin","https://localhost:"+(server==null?9:server.getAddress().getPort()));
            try(var input=Files.newInputStream(tls.root.resolve("server.crt"))){
                properties.put("enterprise.ai.native-management.admin-certificate-sha256",GatewayServiceIdentity.fingerprint((X509Certificate)CertificateFactory.getInstance("X.509").generateCertificate(input)));
            }
            properties.put("enterprise.ai.native-management.admin-trust-store",tls.trust.toString());
            properties.put("enterprise.ai.native-management.admin-trust-store-password",tls.password);
            properties.put("enterprise.ai.native-management.admin-master-key",MASTER);
        }
        context.getEnvironment().getPropertySources().addFirst(new MapPropertySource("native-test",properties));
        context.registerBean(AiJson.class,()->new AiJson(JsonMapper.builder().addModule(new org.dromara.common.json.config.JacksonConfig().registerJavaTimeModule()).build()));
        context.getBeanFactory().registerSingleton("enterpriseStore",store);context.getBeanFactory().registerSingleton("catalogPolicy",mock(AiCatalogPolicy.class));
        context.register(NativeManagementConfiguration.class);return context;
    }
}
