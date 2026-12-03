package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.gateway.NativeV1Contracts;
import org.dromara.web.enterprise.gateway.NativeV1Contracts.ExecutionBackend;
import org.dromara.web.enterprise.integration.AiJson;
import java.util.List;
import java.util.Map;

/** Business catalog inputs and receipts. A replacement secret is an input to the native request only. */
public final class NativeModelCatalogContracts {
    private NativeModelCatalogContracts() { }
    public record CreateRevision(String contractVersion,ExecutionBackend executionBackend,String commandId,String reason,String expectedVersion,
        String baseRevision,String providerId,String providerConfigVersion,String credentialVersion,String upstreamModel,String upstreamVersionOrAlias,
        List<String> inputTypes,Long contextTokens,Long maxOutputTokens,List<String> requiredCapabilities) { }
    /** Current binding resolves the provider's native identifier on the server; no old credential operation is accepted. */
    public record SaveMapping(String contractVersion,ExecutionBackend executionBackend,String commandId,String reason,String expectedVersion,
        String baseRevision,String providerId,String providerConfigVersion,String upstreamModel,String upstreamVersionOrAlias,
        List<String> inputTypes,Long contextTokens,Long maxOutputTokens,List<String> requiredCapabilities,
        @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL) String providerType,
        @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL) String credentialName) {
        public SaveMapping(String contractVersion,ExecutionBackend executionBackend,String commandId,String reason,String expectedVersion,
            String baseRevision,String providerId,String providerConfigVersion,String upstreamModel,String upstreamVersionOrAlias,
            List<String> inputTypes,Long contextTokens,Long maxOutputTokens,List<String> requiredCapabilities) {
            this(contractVersion,executionBackend,commandId,reason,expectedVersion,baseRevision,providerId,providerConfigVersion,
                upstreamModel,upstreamVersionOrAlias,inputTypes,contextTokens,maxOutputTokens,requiredCapabilities,null,null);
        }
    }
    public record RevisionView(String contractVersion,ExecutionBackend executionBackend,String modelId,String revision,String providerId,
        String providerConfigVersion,String credentialVersion,String upstreamModel,String upstreamVersionOrAlias,List<String> inputTypes,
        Long contextTokens,Long maxOutputTokens,List<String> requiredCapabilities,String configDigest,List<String> missingFields,String retiredAt,
        String credentialSourceState,
        @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL) String nativeCredentialName,
        @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL) String providerType) {
        public RevisionView(String contractVersion,ExecutionBackend executionBackend,String modelId,String revision,String providerId,
            String providerConfigVersion,String credentialVersion,String upstreamModel,String upstreamVersionOrAlias,List<String> inputTypes,
            Long contextTokens,Long maxOutputTokens,List<String> requiredCapabilities,String configDigest,List<String> missingFields,String retiredAt,
            String credentialSourceState){
            this(contractVersion,executionBackend,modelId,revision,providerId,providerConfigVersion,credentialVersion,upstreamModel,upstreamVersionOrAlias,
                inputTypes,contextTokens,maxOutputTokens,requiredCapabilities,configDigest,missingFields,retiredAt,credentialSourceState,null,null);
        }
    }
    public record CurrentMapping(String contractVersion,ExecutionBackend executionBackend,String modelId,String modelVersion,RevisionView mapping) { }
    public record MappingFields(String providerId,String providerConfigVersion,String upstreamModel,String upstreamVersionOrAlias,
        List<String> inputTypes,Long contextTokens,Long maxOutputTokens,List<String> requiredCapabilities,
        @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL) String providerType,
        @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL) String credentialName) {
        public MappingFields(String providerId,String providerConfigVersion,String upstreamModel,String upstreamVersionOrAlias,
            List<String> inputTypes,Long contextTokens,Long maxOutputTokens,List<String> requiredCapabilities) {
            this(providerId,providerConfigVersion,upstreamModel,upstreamVersionOrAlias,inputTypes,contextTokens,maxOutputTokens,requiredCapabilities,null,null);
        }
    }
    public record SaveConfiguration(String contractVersion,ExecutionBackend executionBackend,String commandId,String reason,
        String expectedVersion,String mappingRevision,org.dromara.web.enterprise.gateway.NativeModelPricing.Edit pricing,String priceSource,
        MappingFields mapping,
        @com.fasterxml.jackson.annotation.JsonProperty(access=com.fasterxml.jackson.annotation.JsonProperty.Access.WRITE_ONLY) char[] apiKey) {
        public SaveConfiguration(String contractVersion,ExecutionBackend executionBackend,String commandId,String reason,String expectedVersion,
            String mappingRevision,org.dromara.web.enterprise.gateway.NativeModelPricing.Edit pricing,String priceSource){
            this(contractVersion,executionBackend,commandId,reason,expectedVersion,mappingRevision,pricing,priceSource,null,null);
        }
        public SaveConfiguration(String contractVersion,ExecutionBackend executionBackend,String commandId,String reason,String expectedVersion,
            String mappingRevision,org.dromara.web.enterprise.gateway.NativeModelPricing.Edit pricing,String priceSource,MappingFields mapping) {
            this(contractVersion,executionBackend,commandId,reason,expectedVersion,mappingRevision,pricing,priceSource,mapping,null);
        }
    }
    /** Local save result and the acknowledged explicit price overrides. */
    public record ConfigurationView(String contractVersion,ExecutionBackend executionBackend,String modelId,String modelVersion,
        String commandId,String mappingRevision,String state,boolean current,String acknowledgedAt,
        Map<String,Object> overrides,String priceSource,String errorCode,
        @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL) String deploymentId) {
        public ConfigurationView(String contractVersion,ExecutionBackend executionBackend,String modelId,String modelVersion,
            String commandId,String mappingRevision,String state,boolean current,String acknowledgedAt,
            Map<String,Object> overrides,String priceSource,String errorCode) {
            this(contractVersion,executionBackend,modelId,modelVersion,commandId,mappingRevision,state,current,acknowledgedAt,overrides,priceSource,errorCode,null);
        }
    }
    public record RevisionResult(String contractVersion,ExecutionBackend executionBackend,String modelVersion,RevisionView revision) { }
    /** Input amount is already CNY per token; a source index points into sourceRefs. Zero needs a recorded explanation. */
    public record CostField(String name,String unit,String amount,Integer sourceIndex,String zeroPriceReason) { }
    public record CostFieldView(String name,String unit,String amount,String sourceId,String zeroPriceReason) { }
    /** ISO weekdays 1–7 use the pricing block's timezone (absent means UTC); hours remain UTC. */
    public record OffPeakWindow(List<String> hoursUtc,List<Integer> weekdays) { }
    public record OffPeakPricing(List<CostField> fields,List<OffPeakWindow> windows,Integer sourceIndex,
        @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL) String weekdayTimezone,
        @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL) List<String> offPeakDates) {
        public OffPeakPricing(List<CostField> fields,List<OffPeakWindow> windows,Integer sourceIndex){this(fields,windows,sourceIndex,null);}
        public OffPeakPricing(List<CostField> fields,List<OffPeakWindow> windows,Integer sourceIndex,String weekdayTimezone){this(fields,windows,sourceIndex,weekdayTimezone,null);}
    }
    public record OffPeakPricingView(List<CostFieldView> fields,List<OffPeakWindow> windows,String sourceId,
        @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL) String weekdayTimezone,
        @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL) List<String> offPeakDates) {
        public OffPeakPricingView(List<CostFieldView> fields,List<OffPeakWindow> windows,String sourceId){this(fields,windows,sourceId,null);}
        public OffPeakPricingView(List<CostFieldView> fields,List<OffPeakWindow> windows,String sourceId,String weekdayTimezone){this(fields,windows,sourceId,weekdayTimezone,null);}
    }
    public record CreatePrice(String contractVersion,ExecutionBackend executionBackend,String commandId,String reason,String expectedVersion,
        String modelRevision,String currency,String costCatalogId,String costCatalogVersion,String costCatalogDigest,
        List<CostField> fields,List<AiCatalogContracts.SourceInput> sourceRefs,String effectiveAt,
        @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL) OffPeakPricing offPeakPricing) {
        public CreatePrice(String contractVersion,ExecutionBackend executionBackend,String commandId,String reason,String expectedVersion,
            String modelRevision,String currency,String costCatalogId,String costCatalogVersion,String costCatalogDigest,
            List<CostField> fields,List<AiCatalogContracts.SourceInput> sourceRefs,String effectiveAt){
            this(contractVersion,executionBackend,commandId,reason,expectedVersion,modelRevision,currency,costCatalogId,costCatalogVersion,costCatalogDigest,fields,sourceRefs,effectiveAt,null);
        }
    }
    /** Native values are sampled, immutable and unqualified; decimal leaves in pricing are strings. */
    public record NativeCostObservationView(String schemaVersion,String scope,String catalogId,String catalogVersion,String catalogSha256,
        String catalogLoadedAt,Map<String,Object> pricing,String pricingDigest,boolean catalogDeclarationMatches,boolean declaredRatesMatch,
        List<String> undeclaredFields,String currencyEvidence,String freezeState,String observedAt,String recordedAt) { }
    public record PriceView(String contractVersion,ExecutionBackend executionBackend,String id,String modelId,String revision,String modelRevision,
        String currency,String costCatalogId,String costCatalogVersion,String costCatalogDigest,String costCatalogState,String effectiveCostDigest,
        List<CostFieldView> fields,List<AiCatalogContracts.SourceView> sourceRefs,String effectiveAt,String evidenceStatus,List<String> missingFields,NativeCostObservationView nativeCostObservation,
        @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL) OffPeakPricingView offPeakPricing) {
        public PriceView(String contractVersion,ExecutionBackend executionBackend,String id,String modelId,String revision,String modelRevision,
            String currency,String costCatalogId,String costCatalogVersion,String costCatalogDigest,String costCatalogState,String effectiveCostDigest,
            List<CostFieldView> fields,List<AiCatalogContracts.SourceView> sourceRefs,String effectiveAt,String evidenceStatus,List<String> missingFields,NativeCostObservationView nativeCostObservation){
            this(contractVersion,executionBackend,id,modelId,revision,modelRevision,currency,costCatalogId,costCatalogVersion,costCatalogDigest,costCatalogState,effectiveCostDigest,fields,sourceRefs,effectiveAt,evidenceStatus,missingFields,nativeCostObservation,null);
        }
    }
    /** Independent diagnostic subject and business budget path, without claiming native budget enforcement. */
    public record DiagnosticSubjectProjection(String state,String maxCheckBudgetCny,
        String sourceSha256,String budgetPathSha256) { }
    public record DiagnosticPreflight(String contractVersion,ExecutionBackend executionBackend,String modelId,String modelRevision,
        String priceRevision,String configDigest,String effectiveCostDigest,String checkedAt,
        DiagnosticSubjectProjection diagnosticSubject,String state,List<String> blockedReasons) { }
    public static void requireVersion(String version,ExecutionBackend backend){
        if(!NativeV1Contracts.VERSION.equals(version) || backend!=ExecutionBackend.LITELLM_DB_API)throw AiJson.invalid();
    }
    public static EnterpriseException gap(){return new EnterpriseException("REQUIREMENT_GAP",409,"当前原生成本字段尚不支持此费项，不能省略或改用旧计价合同");}
}
