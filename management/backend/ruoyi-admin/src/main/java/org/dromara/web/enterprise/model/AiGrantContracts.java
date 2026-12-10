package org.dromara.web.enterprise.model;

import java.util.List;

/** A04 typed grant/default/control contracts. IDs, versions and epochs are decimal strings. */
public final class AiGrantContracts {
    private AiGrantContracts() { }
    public enum SubjectType { ENTERPRISE, DEPARTMENT, USER }
    public enum AllowMode { EXPLICIT, INHERIT }
    public record Subject(SubjectType type, String id) { }
    public record DenialReason(String code, String sourceType, String sourceId) { }
    public record Denied(String modelId, List<DenialReason> reasons) { }
    public record DefaultView(String modelId, String version, String policyEpoch, String asOf) { }
    public record SaveDefault(String commandId, String reason, String expectedVersion, String modelId, String previewId) { }
}
