package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseException;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import java.time.Instant;
import java.util.*;

/** Correlates one fresh, reached native process with a current signed host PID map.
 * This is a read-only diagnostic, not a serving-set census or retirement permission. */
@Service
@ConditionalOnProperty(name={"enterprise.enabled","enterprise.ai.native-management.enabled"},havingValue="true")
public final class NativeWorkerIdentityService {
    public record Match(String processId,String channelDigest,String hostId,String containerId,
        String mapCaptureId,String censusCaptureId,long engineHostPid,int namespacePid,
        long pidNamespaceInode,long hostStartTicks,Instant observedAt,String retirementConclusion) { }
    private final NativeHostPidMapService maps;
    private final NativeProcessApiAdapter api;

    public NativeWorkerIdentityService(NativeHostPidMapService maps,NativeProcessApiAdapter api) {
        this.maps=Objects.requireNonNull(maps);this.api=Objects.requireNonNull(api);
    }

    /** Recheck the entire declared host projection after the network challenge. */
    public Match inspectCurrent() {
        if(TransactionSynchronizationManager.isActualTransactionActive())
            throw new IllegalStateException("Native worker inspection cannot hold a business transaction");
        var before=maps.currentMaps();
        var live=api.inspect();
        var after=maps.currentMaps();
        if(!before.manifestSha256().equals(after.manifestSha256())
            || !before.trustSha256().equals(after.trustSha256())
            || !before.hosts().equals(after.hosts()))throw unavailable();
        return correlate(after,live,api.channelDigest());
    }

    static Match correlate(NativeHostPidMapService.CurrentMaps maps,NativeProcessApiAdapter.ProcessIdentity live,
                           String channelDigest) {
        if(maps==null || live==null || live.observation()==null || channelDigest==null
            || !"UNVERIFIED".equals(maps.retirementConclusion()))throw unavailable();
        var matches=new ArrayList<Match>();
        for(var host:maps.hosts())for(var container:host.containers())for(var process:container.processes()) {
            if(process.namespacePid()==live.namespacePid()
                && process.pidNamespaceInode()==live.pidNamespaceInode()
                && process.hostStartTicks()==live.hostStartTicks()) {
                matches.add(new Match(live.observation().processId(),channelDigest,host.hostId(),
                    container.containerId(),host.mapCaptureId(),host.censusCaptureId(),
                    process.engineHostPid(),live.namespacePid(),live.pidNamespaceInode(),
                    live.hostStartTicks(),live.observation().observedAt(),"UNVERIFIED"));
            }
        }
        if(matches.size()!=1)throw unavailable();
        return matches.getFirst();
    }

    private static EnterpriseException unavailable() {
        return new EnterpriseException("NATIVE_WORKER_IDENTITY_UNAVAILABLE",409,
            "当前原生进程与签名宿主 PID 对照无法唯一关联");
    }
}
