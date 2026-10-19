package org.dromara.web.enterprise.model;

import java.util.List;

/** A04 catalog DTOs. Draft snapshots contain only explicitly allowed non-secret fields. */
public final class AiCatalogContracts {
    private AiCatalogContracts() { }
    public enum ProviderState { DRAFT, ENABLED, DISABLED, ARCHIVED }
    public enum Applicability { APPLICABLE, NOT_APPLICABLE }
    public record CredentialSummary(boolean configured, String maskedLabel, String updatedAt, String credentialVersion, List<String> fieldNames) { }
    public record ModelCounts(long total, long enabled) { }
    public record ProviderView(String id, String name, String description, String protocolProfileId, String providerConfigVersion,
        String endpoint, CredentialSummary credentialSummary, ProviderState state, String version, ModelCounts modelCounts, String updatedAt) { }
    public record ProviderConfigView(String providerId, String revision, String protocolProfileId, String endpoint, String createdAt) { }
    public record CreateProvider(String commandId, String reason, String name, String description, String protocolProfileId, String endpoint) { }
    public record UpdateProvider(String commandId, String reason, String expectedVersion, String name, String description,
        String protocolProfileId, String endpoint, String previewId) { }
    public record DeleteProvider(String commandId, String reason, String expectedVersion, String previewId) { }
    public record CreateModel(String commandId, String reason, String alias, String displayName, String description) { }
    public record UpdateModel(String commandId, String reason, String expectedVersion, String displayName, String description) { }
    public record CreateRevision(String commandId, String reason, String expectedVersion, String baseRevision, String providerId,
        String providerConfigVersion, String credentialVersion, String upstreamModel, String upstreamVersionOrAlias,
        List<String> inputTypes, Long contextTokens, Long maxOutputTokens, List<String> requiredCapabilities) { }
    public record RevisionView(String modelId, String revision, String providerId, String providerConfigVersion, String credentialVersion,
        String upstreamModel, String upstreamVersionOrAlias, List<String> inputTypes, Long contextTokens, Long maxOutputTokens,
        List<String> requiredCapabilities, String configDigest, List<String> missingFields, String retiredAt) { }
    public record Active(String revision, String priceRevision, String releaseId) { }
    public record Candidate(String revision, String checkId, String checkStatus) { }
    public record Configuration(String businessState, String candidateState, String syncState, String operationId, List<String> blockedReasons) { }
    public record Availability(String state, String observedAt, boolean stale, List<String> reasonCodes) { }
    public record Authorization(String subjectType, String subjectId, String state, String policyEpoch, List<String> reasons, String asOf) { }
    public record ModelView(String id, String alias, String displayName, String description, boolean enabled, String version,
        boolean isDefault, Active active, Candidate candidate, Configuration configuration, Availability availability,
        Authorization authorization, String updatedAt) { }
    public record RevisionResult(ModelView model, RevisionView revision) { }
    public record RetireRevision(String commandId, String reason, String expectedVersion, String previewId) { }
    public record PriceItem(String code, Applicability applicability, String unit, Long unitSize, String unitPrice, String notApplicableReason) { }
    /** A new source is title/text/url/time; an existing source is sourceId alone. */
    public record SourceInput(String sourceId, String title, String text, String sourceUrl, String capturedAt) { }
    public record SourceView(String sourceId, String title, String text, String sourceUrl, String capturedAt, String digest) { }
    public record CreatePrice(String commandId, String reason, String expectedVersion, String modelRevision, String currency,
        List<PriceItem> items, List<SourceInput> sourceRefs, String effectiveAt, String upperBoundProfileId,
        String upperBoundProfileVersion, String roundingProfile) { }
    public record PriceView(String id, String revision, String modelRevision, String currency, List<PriceItem> items,
        List<SourceView> sourceRefs, String effectiveAt, String upperBoundProfileId, String upperBoundProfileVersion,
        String roundingProfile, List<String> missingFields) { }
    public record PriceResult(ModelView model, PriceView price) { }
    public record CredentialField(String name, boolean required) { }
    public record ProtocolProfile(String id, String version, String label, String supportState, List<CredentialField> credentialFields,
        List<String> inputTypes, List<String> capabilities, long maxContextTokens, long maxOutputTokens) { }
    public record PricingProfile(String id, String version, List<String> itemCodes, String unit, long unitSize,
        String quantityProfile, String roundingProfile, String supportState) { }
    public record Limits(int providerName, int description, int endpoint, int alias, int displayName, int upstreamIdentifier,
        int sourceText, int maxPriceItems, int maxSources, List<Integer> pageSizes) { }
    public record Readiness(String state, boolean configurationReady, boolean credentialReady, boolean checkReady,
        boolean activationReady, List<String> blockedReasons) { }
    public record Capabilities(List<ProtocolProfile> protocolProfiles, List<CredentialField> credentialFields,
        List<String> modelCapabilities, List<PricingProfile> pricingProfiles, List<String> checkSuites, Limits limits, Readiness readiness,
        org.dromara.web.enterprise.credential.NativeProviderCredentialCapabilities.View nativeCredentials) {
        public Capabilities(List<ProtocolProfile> protocolProfiles,List<CredentialField> credentialFields,List<String> modelCapabilities,
            List<PricingProfile> pricingProfiles,List<String> checkSuites,Limits limits,Readiness readiness){
            this(protocolProfiles,credentialFields,modelCapabilities,pricingProfiles,checkSuites,limits,readiness,null);
        }
    }
    public record Coordinator(String state, String observedAt, boolean stale) { }
    public record IntegrationStatus(String state, List<String> qualificationGates, Coordinator coordinator,
        List<String> servingSet, long unresolvedOperations, String asOf) { }
}
