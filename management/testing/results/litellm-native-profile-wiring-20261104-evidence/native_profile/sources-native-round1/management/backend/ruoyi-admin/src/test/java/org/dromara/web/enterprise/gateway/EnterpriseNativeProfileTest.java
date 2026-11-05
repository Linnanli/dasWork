package org.dromara.web.enterprise.gateway;

import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.ConfigDataApplicationContextInitializer;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.springframework.core.env.Environment;
import org.springframework.core.env.StandardEnvironment;

import static org.junit.jupiter.api.Assertions.*;

/** Resolves the actual optional deployment profile through Spring ConfigData; no native requests or writes. */
class EnterpriseNativeProfileTest {
    private ApplicationContextRunner runner(String profiles) {
        return new ApplicationContextRunner()
            .withPropertyValues("spring.profiles.active=" + profiles)
            .withInitializer(context -> {
                // Operator credentials and local JVM flags must not supply supposedly missing test inputs.
                context.getEnvironment().getPropertySources().remove(StandardEnvironment.SYSTEM_ENVIRONMENT_PROPERTY_SOURCE_NAME);
                context.getEnvironment().getPropertySources().remove(StandardEnvironment.SYSTEM_PROPERTIES_PROPERTY_SOURCE_NAME);
            })
            .withInitializer(new ConfigDataApplicationContextInitializer());
    }

    @Test void ordinaryEnterpriseProfileDoesNotEnableNativeDeployment() {
        runner("management,enterprise").run(context -> {
            assertNull(context.getStartupFailure());
            var env=context.getEnvironment();
            assertFalse(env.getProperty("enterprise.ai.native-management.enabled",Boolean.class,false));
            assertFalse(env.getProperty("enterprise.ai.native-credential.enabled",Boolean.class,false));
            assertFalse(env.getProperty("enterprise.ai.gateway.enabled",Boolean.class,false));
        });
    }

    @Test void nativeProfileUsesOneAdminChannelAndCurrentSessionContract() {
        configured().run(context -> {
            assertNull(context.getStartupFailure());
            Environment env=context.getEnvironment();
            for(String channel:new String[]{"native-management","native-credential"}) {
                String prefix="enterprise.ai."+channel+".";
                assertTrue(env.getRequiredProperty(prefix+"enabled",Boolean.class));
                assertEquals("https://native.example:4000",env.getRequiredProperty(prefix+"admin-origin"));
                assertEquals("a".repeat(64),env.getRequiredProperty(prefix+"admin-certificate-sha256"));
                assertEquals("/run/daswork-native/admin-trust.p12",env.getRequiredProperty(prefix+"admin-trust-store"));
                assertEquals("test-admin-trust",env.getRequiredProperty(prefix+"admin-trust-store-password"));
                assertEquals("sk-test-only",env.getRequiredProperty(prefix+"admin-master-key"));
            }
            assertEquals("LITELLM_SESSION_ADMISSION_V1",env.getRequiredProperty("enterprise.ai.native-credential.request-admission-profile"));
            assertEquals("worker",env.getRequiredProperty("enterprise.ai.native-credential.gateway-service-id"));
            assertEquals("https://192.0.2.1:4000/v1",env.getRequiredProperty("enterprise.ai.native-credential.inference-base-url"));
            assertEquals("redis://delivery-redis:6379",env.getRequiredProperty("enterprise.ai.native-credential.delivery.redis-address"));
            assertEquals(1,env.getRequiredProperty("enterprise.ai.native-credential.delivery.redis-database",Integer.class));
            assertEquals("test-delivery",env.getRequiredProperty("enterprise.ai.native-credential.delivery.redis-password"));
            assertEquals("test-existing-delivery-key",env.getRequiredProperty("enterprise.ai.native-credential.delivery.encryption-key"));
            assertEquals(86400,env.getRequiredProperty("enterprise.desktop-session-duration-seconds",Integer.class));
            assertTrue(env.getRequiredProperty("enterprise.ai.gateway.enabled",Boolean.class));
            assertEquals(9443,env.getRequiredProperty("enterprise.ai.gateway.tls.port",Integer.class));
            assertEquals("/run/daswork-native/control-server.p12",env.getRequiredProperty("enterprise.ai.gateway.tls.key-store"));
            assertEquals("test-control-key",env.getRequiredProperty("enterprise.ai.gateway.tls.key-store-password"));
            assertEquals("/run/daswork-native/control-trust.p12",env.getRequiredProperty("enterprise.ai.gateway.tls.trust-store"));
            assertEquals("test-control-trust",env.getRequiredProperty("enterprise.ai.gateway.tls.trust-store-password"));
            assertEquals("worker:gateway:"+"b".repeat(64),env.getRequiredProperty("enterprise.ai.gateway.service-identities"));
            for(String name:new String[]{"manifest","trust","direct-route"}) {
                String prefix="enterprise.ai.native-fleet."+name;
                assertEquals("/run/daswork-native/"+(name.equals("direct-route")?name:"fleet-"+name)+".json",env.getRequiredProperty(prefix+"-path"));
                assertEquals("c".repeat(64),env.getRequiredProperty(prefix+"-sha256"));
            }
            assertEquals("/run/daswork-native/worker-channels.json",env.getRequiredProperty("enterprise.ai.native-management.worker-channels-path"));
            assertEquals("c".repeat(64),env.getRequiredProperty("enterprise.ai.native-management.worker-channels-sha256"));
        });
    }

    @Test void nativeProfileDoesNotInventMissingSecretsOrPins() {
        runner("management,enterprise,enterprise-native").run(context -> {
            for(String name:new String[]{"enterprise.ai.native-management.admin-master-key",
                "enterprise.ai.gateway.service-identities","enterprise.ai.native-credential.gateway-service-id",
                "enterprise.ai.native-fleet.manifest-sha256"}) {
                assertThrows(IllegalArgumentException.class,()->context.getEnvironment().getRequiredProperty(name));
            }
        });
    }

    @Test void configuredDurationUsesTheExistingServerSetting() {
        configured().withPropertyValues("ENTERPRISE_DESKTOP_SESSION_DURATION_SECONDS=3600").run(context ->
            assertEquals(3600,context.getEnvironment().getRequiredProperty("enterprise.desktop-session-duration-seconds",Integer.class)));
    }

    @Test void registeredIdentitiesDoNotSupplyMissingGatewaySelection() {
        runner("management,enterprise,enterprise-native")
            .withPropertyValues("ENTERPRISE_NATIVE_SERVICE_IDENTITIES=worker:gateway:"+"b".repeat(64))
            .run(context -> assertThrows(IllegalArgumentException.class, () ->
                context.getEnvironment().getRequiredProperty("enterprise.ai.native-credential.gateway-service-id")));
    }

    @Test void gatewaySelectionCanExplicitlyChooseANonFirstRegisteredIdentity() {
        configured().withPropertyValues("ENTERPRISE_NATIVE_SERVICE_IDENTITIES=other:other-gateway:"+"d".repeat(64)
            +",worker:gateway:"+"b".repeat(64)).run(context -> {
                assertNull(context.getStartupFailure());
                assertTrue(context.getEnvironment().getRequiredProperty("enterprise.ai.gateway.service-identities").startsWith("other:"));
                assertEquals("worker",context.getEnvironment().getRequiredProperty("enterprise.ai.native-credential.gateway-service-id"));
            });
    }

    private ApplicationContextRunner configured() {
        return runner("management,enterprise,enterprise-native").withPropertyValues(
            "ENTERPRISE_NATIVE_ADMIN_ORIGIN=https://native.example:4000",
            "ENTERPRISE_NATIVE_ADMIN_CERTIFICATE_SHA256="+"a".repeat(64),
            "ENTERPRISE_NATIVE_ADMIN_TRUST_STORE_PASSWORD=test-admin-trust",
            "ENTERPRISE_NATIVE_ADMIN_MASTER_KEY=sk-test-only",
            "ENTERPRISE_NATIVE_INFERENCE_BASE_URL=https://192.0.2.1:4000/v1",
            "ENTERPRISE_NATIVE_CONTROL_KEY_STORE_PASSWORD=test-control-key",
            "ENTERPRISE_NATIVE_CONTROL_TRUST_STORE_PASSWORD=test-control-trust",
            "ENTERPRISE_NATIVE_SERVICE_IDENTITIES=worker:gateway:"+"b".repeat(64),
            "ENTERPRISE_NATIVE_GATEWAY_SERVICE_ID=worker",
            "ENTERPRISE_NATIVE_FLEET_MANIFEST_SHA256="+"c".repeat(64),
            "ENTERPRISE_NATIVE_FLEET_TRUST_SHA256="+"c".repeat(64),
            "ENTERPRISE_NATIVE_DIRECT_ROUTE_SHA256="+"c".repeat(64),
            "ENTERPRISE_NATIVE_WORKER_CHANNELS_SHA256="+"c".repeat(64),
            "ENTERPRISE_DELIVERY_REDIS_PASSWORD=test-delivery",
            "ENTERPRISE_DELIVERY_KEY=test-existing-delivery-key");
    }
}
