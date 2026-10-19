package org.dromara.web.enterprise.model;

import java.util.List;
import org.dromara.web.enterprise.integration.AiContracts.*;

/** A04 typed grant/default/control contracts. IDs, versions and epochs are decimal strings. */
public final class AiGrantContracts {
    private AiGrantContracts() { }
    public enum SubjectType { ENTERPRISE, DEPARTMENT, USER }
    public enum AllowMode { EXPLICIT, INHERIT }
    public record Subject(SubjectType type, String id) { }
    public record DenialReason(String code, String sourceType, String sourceId) { }
    public record Denied(String modelId, List<DenialReason> reasons) { }
    public record GrantView(SubjectType subjectType, String subjectId, AllowMode allowMode, List<String> allowModelIds,
        List<String> denyModelIds, String version, List<AncestorVersion> ancestors, List<String> effectiveModelIds,
        List<Denied> denied, String policyEpoch, String organizationVersion) { }
    public record GrantPreviewRequest(SubjectType subjectType, String subjectId, String expectedVersion, AllowMode allowMode,
        List<String> allowModelIds, List<String> denyModelIds) { }
    public record GrantPreview(String previewId, String expiresAt, ImpactAction action, String targetId, Versions versions,
        Counts counts, List<ImpactItem> samples, List<String> warnings, List<String> blockedReasons, GrantView before, GrantView after) { }
    public record SaveGrant(String commandId, String reason, String expectedVersion, String previewId, AllowMode allowMode,
        List<String> allowModelIds, List<String> denyModelIds) { }
    public record DefaultView(String modelId, String version, String policyEpoch, String asOf) { }
    public record SaveDefault(String commandId, String reason, String expectedVersion, String modelId, String previewId) { }
    public record Disable(String commandId, String reason, String expectedVersion, String previewId) { }
    public record ProviderDisabled(AiCatalogContracts.ProviderView provider, String policyEpoch, String cleanupOperationId) { }
    public record ModelDisabled(AiCatalogContracts.ModelView model, String policyEpoch, String cleanupOperationId) { }
}
