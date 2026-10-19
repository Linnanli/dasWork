package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseException;
import org.junit.jupiter.api.Test;
import java.time.Instant;
import java.util.List;
import static org.junit.jupiter.api.Assertions.*;

class NativeWorkerIdentityServiceTest {
    private static final Instant NOW=Instant.parse("2026-10-18T00:00:00Z");
    private static final String PROCESS="04185964-b94a-43d4-b4cf-bf21f8cb37e1";

    @Test void matchesOnlyOneLiveProcessWithPidNamespaceAndStartTicks() {
        var live=live(7,4026534049L,26158961L);
        var match=NativeWorkerIdentityService.correlate(maps(),live,"channel-digest");
        assertEquals(PROCESS,match.processId());
        assertEquals("host-a",match.hostId());
        assertEquals("container-a",match.containerId());
        assertEquals(45456L,match.engineHostPid());
        assertEquals("map-a",match.mapCaptureId());
        assertEquals("channel-digest",match.channelDigest());
        assertEquals("UNVERIFIED",match.retirementConclusion());
    }

    @Test void mismatchedAndDuplicateProcessFactsStayUnavailable() {
        for(var live:List.of(live(8,4026534049L,26158961L),live(7,4026534050L,26158961L),
            live(7,4026534049L,26158962L)))unknown(()->NativeWorkerIdentityService.correlate(maps(),live,"channel"));
        var original=maps();var duplicate=new NativeHostPidMapService.CurrentMaps(original.manifestSha256(),
            original.trustSha256(),NOW,List.of(original.hosts().getFirst(),original.hosts().getFirst()),"UNVERIFIED");
        unknown(()->NativeWorkerIdentityService.correlate(duplicate,live(7,4026534049L,26158961L),"channel"));
    }

    private static NativeHostPidMapService.CurrentMaps maps() {
        var first=new NativeHostPidMap.Process(45456L,1L,4026534049L,7L,26158961L);
        var second=new NativeHostPidMap.Process(45457L,1L,4026534049L,8L,26158962L);
        var container=new NativeHostPidMap.Container("container-a",45456L,List.of(first,second));
        var host=new NativeHostPidMapService.HostMap("host-a","collector-a","map-a","census-a",List.of(container));
        return new NativeHostPidMapService.CurrentMaps("manifest","trust",NOW,List.of(host),"UNVERIFIED");
    }

    private static NativeProcessApiAdapter.ProcessIdentity live(int pid,long inode,long ticks) {
        var observation=new NativeProcessApiAdapter.Observation(PROCESS,"ACCEPTING",null,0,0,false,NOW);
        return new NativeProcessApiAdapter.ProcessIdentity(observation,pid,inode,ticks);
    }

    private static void unknown(org.junit.jupiter.api.function.Executable action) {
        var failure=assertThrows(EnterpriseException.class,action);
        assertEquals("NATIVE_WORKER_IDENTITY_UNAVAILABLE",failure.code());
    }
}
