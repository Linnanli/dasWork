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

    private static void invalid(org.junit.jupiter.api.function.Executable action){
        assertEquals("Native worker channel configuration unavailable",
            assertThrows(IllegalStateException.class,action).getMessage());
    }
}
