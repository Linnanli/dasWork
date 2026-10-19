package org.dromara.web.enterprise.gateway;

import java.util.List;

/** Container metadata only. A verified collector signature never grants model execution or retirement. */
public final class NativeFleetContracts {
    private NativeFleetContracts() { }
    public static final String VERSION="LITELLM_NATIVE_V1", SIGNATURE="DASWORK_LITELLM_FLEET_SIGNATURE_V1";
    public static final String FULL="DASWORK_LITELLM_COMPOSE_SNAPSHOT_V1", HOST="DASWORK_LITELLM_COMPOSE_HOST_SNAPSHOT_V1";
    public static final List<String> GAPS=List.of("FLEET_COMPLETENESS_NOT_ATTESTED","COLLECTOR_PROVENANCE_NOT_CONNECTED",
        "NATIVE_PROCESS_SET_NOT_CONNECTED","DOCKER_EVENT_HISTORY_NOT_CONNECTED","PROVIDER_AND_FEES_NOT_RECONCILED");
    public record NativeVersion(String core,String enterprise,String referenceCommit) { }
    public record Service(String serviceName,String releaseId,String imageDigest,Integer expectedReplicas) { }
    public record Host(String hostId,String dockerContext,String dockerEngineId,String composeProject,List<Service> services) { }
    public record Manifest(Integer schemaVersion,String enterpriseId,String environment,String revision,String issuedAt,String validUntil,
                           NativeVersion nativeVersion,List<Host> hosts) { }
    public record Collector(String id,String publicKey,List<String> hostIds) { }
    public record TrustDocument(Integer schemaVersion,String kind,String enterpriseId,String environment,String fleetRevision,String fleetSha256,
                                String issuedAt,String validUntil,List<Collector> collectors) { }
    public record HostBinding(Integer schemaVersion,String kind,String enterpriseId,String environment,String hostId,String fleetRevision,String fleetSha256) { }
    public record Container(String id,String name,String imageId,String project,String service,String replica,String oneoff,String releaseId,
                            String enterpriseId,String environment,String state,String startedAt,Long restartCount,Long pid,String health,List<String> repoDigests) { }
    public record HostObservation(String hostId,String dockerContext,String expectedEngineId,String observedEngineId,String project,
                                  String startedAt,String finishedAt,String state,List<String> listedContainerIds,List<String> finalListedContainerIds,
                                  List<Container> containers,List<String> issues) { }
    public record Snapshot(Integer schemaVersion,String kind,String scope,String captureId,String manifestSha256,Manifest manifest,
                           String startedAt,String finishedAt,List<HostObservation> hosts,List<String> observationIssues,String retirementConclusion,
                           List<String> blockedReasons,HostBinding hostBinding,String hostBindingSha256) { }
    public record Receipt(String captureId,String collectorId,String manifestRevision,String manifestSha256,String trustSha256,String snapshotSha256,
                          String scope,String startedAt,String finishedAt,String recordedAt,String usableUntil,List<String> hostIds,
                          String sourceAuthentication,String retirementConclusion) { }
    public record Current(String state,String manifestRevision,String manifestSha256,String trustSha256,List<Receipt> observations,
                          List<String> missingHostIds,List<String> blockedReasons,String retirementConclusion) { }
}
