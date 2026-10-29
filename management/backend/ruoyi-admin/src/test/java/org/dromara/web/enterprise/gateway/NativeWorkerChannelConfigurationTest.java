package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.deployment.DeploymentTestTls;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import java.nio.file.*;
import java.time.Instant;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class NativeWorkerChannelConfigurationTest {
    @TempDir Path root;
    private final NativeWorkerChannelConfiguration configuration=new NativeWorkerChannelConfiguration();

    @Test void emptyConfigurationKeepsReadOnlyChannelInventoryUnavailable() throws Exception {
        var maps=mock(NativeHostPidMapService.class);
        try(var service=configuration.nativeWorkerChannels(maps,NativeFleetTrust.load("","","","",NativeFleetFixture.JSON),
            NativeFleetFixture.JSON,"","","","","")){
            assertEquals("NATIVE_WORKER_CHANNELS_NOT_CONFIGURED",
                assertThrows(EnterpriseException.class,service::observeDeclared).code());
            verifyNoInteractions(maps);
        }
    }

    @Test void pinnedFileBuildsChannelsAndRejectsChangedOrLinkedInputs() throws Exception {
        var fixture=new NativeFleetFixture(root.resolve("fleet"),UUID.randomUUID().toString(),Instant.now(),1);
        var trust=fixture.load();var maps=mock(NativeHostPidMapService.class);
        try(var tls=new DeploymentTestTls()){
            var document=new NativeWorkerChannelService.Document(1,NativeWorkerChannelService.KIND,trust.manifestHash(),
                List.of(new NativeWorkerChannelService.ChannelSpec(fixture.hosts.getFirst(),String.format("%064x",1),
                    "https://127.0.0.1:14431","c".repeat(64))));
            var raw=NativeFleetFixture.bytes(document);var file=root.resolve("worker-channels.json");
            Files.write(file,raw);String pin=NativeFleetCodec.hash(raw);
            try(var service=configuration.nativeWorkerChannels(maps,trust,NativeFleetFixture.JSON,file.toString(),pin,
                tls.trust.toString(),tls.password,"sk-"+"m".repeat(32))){
                assertNotNull(service);
            }
            invalid(()->configuration.nativeWorkerChannels(maps,trust,NativeFleetFixture.JSON,file.toString(),"d".repeat(64),
                tls.trust.toString(),tls.password,"sk-"+"m".repeat(32)));
            invalid(()->configuration.nativeWorkerChannels(maps,trust,NativeFleetFixture.JSON,"relative.json",pin,
                tls.trust.toString(),tls.password,"sk-"+"m".repeat(32)));
            var link=root.resolve("linked.json");Files.createSymbolicLink(link,file);
            invalid(()->configuration.nativeWorkerChannels(maps,trust,NativeFleetFixture.JSON,link.toString(),pin,
                tls.trust.toString(),tls.password,"sk-"+"m".repeat(32)));
            verifyNoInteractions(maps);
        }
    }

    @Test void springConnectsPinnedV2WorkerAuthorityToHistoricalIngress() throws Exception {
        var fixture=new NativeFleetFixture(root.resolve("fleet"),UUID.randomUUID().toString(),Instant.now(),1);
        var trust=fixture.load();
        try(var tls=new DeploymentTestTls()) {
            var document=new NativeWorkerChannelService.Document(2,NativeWorkerChannelService.KIND_V2,trust.manifestHash(),
                List.of(new NativeWorkerChannelService.ChannelSpec(fixture.hosts.getFirst(),String.format("%064x",1),
                    "https://127.0.0.1:14431","c".repeat(64))),
                new NativeWorkerChannelService.ProcessProfile(NativeWorkerChannelService.PRISMA_PROFILE,
                    "sha256:"+"b".repeat(64),"a".repeat(64),"d".repeat(64)));
            byte[] raw=NativeFleetFixture.bytes(document);Path file=root.resolve("profile-channels.json");Files.write(file,raw);
            new org.springframework.boot.test.context.runner.ApplicationContextRunner()
                .withUserConfiguration(NativeFleetConfiguration.class,NativeWorkerChannelConfiguration.class)
                .withBean(org.dromara.web.enterprise.EnterpriseStore.class,()->mock(org.dromara.web.enterprise.EnterpriseStore.class))
                .withBean(org.dromara.web.enterprise.EnterpriseOrganizationChangeListener.class,
                    ()->mock(org.dromara.web.enterprise.EnterpriseOrganizationChangeListener.class))
                .withBean(org.springframework.cache.CacheManager.class,org.springframework.cache.support.NoOpCacheManager::new)
                .withBean(NativeHostPidMapService.class,()->mock(NativeHostPidMapService.class))
                .withBean(org.dromara.web.enterprise.integration.AiJson.class,()->NativeFleetFixture.JSON)
                .withPropertyValues("enterprise.enabled=true","enterprise.ai.native-management.enabled=true",
                    "enterprise.ai.native-fleet.manifest-path="+fixture.root.resolve("fleet.json"),
                    "enterprise.ai.native-fleet.manifest-sha256="+trust.manifestHash(),
                    "enterprise.ai.native-fleet.trust-path="+fixture.root.resolve("trust.json"),
                    "enterprise.ai.native-fleet.trust-sha256="+trust.trustHash(),
                    "enterprise.ai.native-management.worker-channels-path="+file,
                    "enterprise.ai.native-management.worker-channels-sha256="+NativeFleetCodec.hash(raw),
                    "enterprise.ai.native-management.admin-trust-store="+tls.trust,
                    "enterprise.ai.native-management.admin-trust-store-password="+tls.password,
                    "enterprise.ai.native-management.admin-master-key=sk-"+"m".repeat(32))
                .run(context->{
                    assertNull(context.getStartupFailure());
                    var ingress=context.getBean(NativeDirectIngressService.class);
                    assertSame(context.getBean(NativeWorkerChannelService.class),
                        org.springframework.test.util.ReflectionTestUtils.getField(ingress,"channels"));
                });
        }
    }

    private static void invalid(org.junit.jupiter.api.function.Executable action){
        assertEquals("Native worker channel configuration unavailable",
            assertThrows(IllegalStateException.class,action).getMessage());
    }
}
