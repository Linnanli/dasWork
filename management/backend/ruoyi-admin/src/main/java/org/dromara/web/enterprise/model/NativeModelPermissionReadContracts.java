package org.dromara.web.enterprise.model;

import java.time.Instant;
import java.util.List;
import static org.dromara.web.enterprise.model.AiGrantContracts.*;

/** Administrator-only, read-only synchronization facts; no native identifier, Key or execution authority. */
public final class NativeModelPermissionReadContracts {
    private NativeModelPermissionReadContracts() { }
    public static final String SCHEMA="NATIVE_PERMISSION_SYNC_V1";
    public record Versions(String controlVersion,String policyEpoch,String organizationVersion) { }
    /** CURRENT means matching source versions, not current qualification or native effectiveness. */
    public record Projection(String sourceState,String batchId,Versions versions,String digest,Instant calculatedAt,
                             Integer subjectModelCount,Long subjectCount) { }
    /** Enterprise-wide department plans in the displayed batch; counters overlap for write/read dimensions. */
    public record Teams(long total,long unplanned,long notStarted,long waitingForOriginalAck,long writeUnknown,
                        long acknowledged,long observedOnly,long readMatched,long readMismatch,long readUnknown,
                        long readUnobserved,long previousUnresolvedWrites,Instant lastCheckedAt) { }
    /** All retained permission revocations, including earlier batches; unsent termination is not a native deletion. */
    public record Keys(long total,long pending,long terminatedBeforeSend,long deletionConfirmed,long other) { }
    public record View(String contractVersion,String schemaVersion,SubjectType subjectType,String subjectId,Versions source,
                       Projection projection,Teams enterpriseTeams,Keys enterpriseKeys,String fleetState,
                       Versions confirmedVersions,String confirmedDigest,String qualificationState,List<String> blockedReasons,Instant asOf) { }
}
