package org.dromara.web.enterprise.governance;

import java.util.List;
import org.dromara.web.enterprise.integration.AiContracts.Page;

/** Bounded load metadata from registered Main identities; never a process attestation or execution grant. */
public final class GovernanceLoadContracts {
    private GovernanceLoadContracts() { }
    public record Authority(String enterpriseId, String subjectId, String sessionRef, String authorizationVersion,
                            String policyEpoch, String controlVersion, String organizationVersion, String expiresAt) { }
    public record Target(String state, String policyId, String revision, String digest, String reason) { }
    public record Status(String state, Authority authority, List<Target> targets, List<String> blockedReasons) { }
    public record Report(Integer schemaVersion, String executionInstanceId, String sequence, Status status, String signature) { }
    public record Receipt(int schemaVersion, String executionInstanceId, String sequence, String reportHash,
                          String receivedAt, String source, boolean currentLoadedAtReceipt) { }
    public record CurrentTarget(String policyId, String revision, String digest, List<String> blockedReasons) { }
    public record ObservedInstance(String executionInstanceId, String subjectId, String registeredAt, String sourceExpiresAt,
                                   String sourceState, String alignment, Status reported, Receipt receipt,
                                   List<CurrentTarget> currentTargets, List<String> blockedReasons) { }
    public record Reports(String inventoryCoverage, Page<ObservedInstance> observedInstances) { }
}
