package org.dromara.web.enterprise.integration;

import org.dromara.web.enterprise.gateway.NativeV1Contracts.ExecutionBackend;
import java.util.List;

/** A04 public contracts. Runtime identifiers and all versions remain JSON strings. */
public final class AiContracts {
    private AiContracts() { }
    public enum Kind { CREDENTIAL_REPLACE, CREDENTIAL_DELETE, MODEL_CHECK, MODEL_ACTIVATE, MODEL_REGISTER, BUDGET_ADJUST, REVISION_RETIRE, RESOURCE_CLEANUP }
    public enum State { ACCEPTED, RUNNING, UNKNOWN, RECOVERY_REQUIRED, SUCCEEDED, FAILED, CANCELLED }
    public enum Phase { STAGING_SECRET, VERIFYING_SECRET, COMMITTING, CLEANUP, CHECK_DEPLOYING, CHECK_READY, CHECKING,
        VALIDATING, BUILDING, STAGING, VERIFYING, DRAINING, WAITING_FOR_SECRET, APPLYING_NATIVE, VERIFYING_NATIVE }
    public enum CleanupState { NOT_REQUIRED, PENDING, RUNNING, CONFIRMED, UNKNOWN, FAILED }
    public enum RecoveryAction { RECONCILE, RETRY, CLEANUP }
    public enum WorkAction { EXECUTE, RECONCILE, RETRY, CLEANUP, CANCEL }
    public enum TargetType { PROVIDER, MODEL, ENTERPRISE, DEPARTMENT, USER }
    public enum ImpactAction { PROVIDER_CONFIG, CREDENTIAL_REPLACE, CREDENTIAL_DELETE, PROVIDER_ENABLE, PROVIDER_DISABLE,
        PROVIDER_DELETE, MODEL_CHECK, MODEL_ACTIVATE, MODEL_DISABLE, REVISION_RETIRE, DEFAULT_SET, GRANT_SET, BUDGET_ADJUST }
    public enum ImpactType { PROVIDER, MODEL, PERSON, TASK, DEFAULT, CREDENTIAL, REVISION, GRANT }
    public enum FieldAction { KEEP, REPLACE, DELETE }
    public record Page<T>(List<T> items, Long total, int page, int pageSize, String asOf) { }
    public record Accepted(String commandId, String operationId, Kind kind, String targetId, State state,
                           String acceptedAt, int pollAfterSeconds) { }
    public record RecoveryRequest(String commandId, String reason, String expectedVersion, RecoveryAction mode) { }
    public record CancelRequest(String commandId, String reason, String expectedVersion) { }
    public record OperationResult(String appliedVersion, String policyEpoch, String appliedAt) { }
    public record SafeError(String code, String message) { }
    public record OperationView(String id, Kind kind, String targetId, String version, State state, Phase phase,
        String desiredRevision, String previousRevision, String releaseId, OperationResult result, SafeError error,
        CleanupState cleanupState, String updatedAt, int retryAfterSeconds, List<String> allowedActions, ExecutionBackend executionBackend,String originCommandId) {
        public OperationView(String id,Kind kind,String targetId,String version,State state,Phase phase,String desiredRevision,
            String previousRevision,String releaseId,OperationResult result,SafeError error,CleanupState cleanupState,
            String updatedAt,int retryAfterSeconds,List<String> allowedActions,ExecutionBackend executionBackend){
            this(id,kind,targetId,version,state,phase,desiredRevision,previousRevision,releaseId,result,error,cleanupState,
                updatedAt,retryAfterSeconds,allowedActions,executionBackend,null);
        }
        public OperationView(String id,Kind kind,String targetId,String version,State state,Phase phase,String desiredRevision,
            String previousRevision,String releaseId,OperationResult result,SafeError error,CleanupState cleanupState,
            String updatedAt,int retryAfterSeconds,List<String> allowedActions) {
            this(id,kind,targetId,version,state,phase,desiredRevision,previousRevision,releaseId,result,error,cleanupState,
                updatedAt,retryAfterSeconds,allowedActions,ExecutionBackend.LEGACY_PACKAGE);
        }
    }
    public record FieldChange(String name, FieldAction action) { }
    /** A fixed union of non-secret action fields; each domain further validates its action's subset. */
    public record Proposed(String protocolProfileId, String endpoint, String credentialVersion, List<FieldChange> fields,
        List<String> fieldNames, String scope, String revision, String priceRevision, String checkId, String modelId,
        String subjectType, String subjectId, String allowMode, List<String> allowModelIds, List<String> denyModelIds,
        String suiteId, String suiteVersion, String diagnosticProfileId, Integer maxCalls, String expiresAt,
        Boolean allowDisabledProviderDiagnostic, String budgetAction, String budgetAmount) {
        public Proposed(String protocolProfileId,String endpoint,String credentialVersion,List<FieldChange> fields,List<String> fieldNames,
            String scope,String revision,String priceRevision,String checkId,String modelId,String subjectType,String subjectId,
            String allowMode,List<String> allowModelIds,List<String> denyModelIds,String suiteId,String suiteVersion,
            String diagnosticProfileId,Integer maxCalls,String expiresAt,Boolean allowDisabledProviderDiagnostic) {
            this(protocolProfileId,endpoint,credentialVersion,fields,fieldNames,scope,revision,priceRevision,checkId,modelId,
                subjectType,subjectId,allowMode,allowModelIds,denyModelIds,suiteId,suiteVersion,diagnosticProfileId,maxCalls,
                expiresAt,allowDisabledProviderDiagnostic,null,null);
        }
    }
    public record PreviewRequest(ImpactAction action, String targetId, String expectedVersion, Proposed proposed) { }
    public record AncestorVersion(String subjectType, String subjectId, String version) { }
    public record Versions(String model, String provider, String grant, String control, String organization,
                           List<AncestorVersion> ancestors) { }
    public record Counts(Long modelCount, Long affectedUserCount, Long lostUserCount, Long gainedUserCount,
                         Long defaultLostUserCount, Long runningTaskCount, Long unknownDependencyCount, String asOf) { }
    public record ImpactItem(ImpactType type, String id, String label, List<String> reasonCodes) { }
    public record ImpactPreview(String previewId, String expiresAt, ImpactAction action, String targetId,
        Versions versions, Counts counts, List<ImpactItem> samples, List<String> warnings, List<String> blockedReasons) { }
}
