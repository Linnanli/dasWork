package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.gateway.NativeV1Contracts;
import org.dromara.web.enterprise.gateway.NativeV1Contracts.ExecutionBackend;
import org.dromara.web.enterprise.integration.AiJson;
import java.util.List;
import java.util.Map;

/** Native public catalog inputs contain business references and declared evidence, never native names or raw credentials. */
public final class NativeModelCatalogContracts {
    private NativeModelCatalogContracts() { }
    public record CreateRevision(String contractVersion,ExecutionBackend executionBackend,String commandId,String reason,String expectedVersion,
        String baseRevision,String providerId,String providerConfigVersion,String credentialVersion,String upstreamModel,String upstreamVersionOrAlias,
        List<String> inputTypes,Long contextTokens,Long maxOutputTokens,List<String> requiredCapabilities) { }
    public record RevisionView(String contractVersion,ExecutionBackend executionBackend,String modelId,String revision,String providerId,
        String providerConfigVersion,String credentialVersion,String upstreamModel,String upstreamVersionOrAlias,List<String> inputTypes,
        Long contextTokens,Long maxOutputTokens,List<String> requiredCapabilities,String configDigest,List<String> missingFields,String retiredAt,
        String credentialSourceState) { }
    public record RevisionResult(String contractVersion,ExecutionBackend executionBackend,String modelVersion,RevisionView revision) { }
    /** Input amount is already CNY per token; a source index points into sourceRefs. Zero needs a recorded explanation. */
    public record CostField(String name,String unit,String amount,Integer sourceIndex,String zeroPriceReason) { }
    public record CostFieldView(String name,String unit,String amount,String sourceId,String zeroPriceReason) { }
    public record CreatePrice(String contractVersion,ExecutionBackend executionBackend,String commandId,String reason,String expectedVersion,
        String modelRevision,String currency,String costCatalogId,String costCatalogVersion,String costCatalogDigest,
        List<CostField> fields,List<AiCatalogContracts.SourceInput> sourceRefs,String effectiveAt) { }
    /** Native values are sampled, immutable and unqualified; decimal leaves in pricing are strings. */
    public record NativeCostObservationView(String schemaVersion,String scope,String catalogId,String catalogVersion,String catalogSha256,
        String catalogLoadedAt,Map<String,Object> pricing,String pricingDigest,boolean catalogDeclarationMatches,boolean declaredRatesMatch,
        List<String> undeclaredFields,String currencyEvidence,String freezeState,String observedAt,String recordedAt) { }
    public record PriceView(String contractVersion,ExecutionBackend executionBackend,String id,String modelId,String revision,String modelRevision,
        String currency,String costCatalogId,String costCatalogVersion,String costCatalogDigest,String costCatalogState,String effectiveCostDigest,
        List<CostFieldView> fields,List<AiCatalogContracts.SourceView> sourceRefs,String effectiveAt,String evidenceStatus,List<String> missingFields,NativeCostObservationView nativeCostObservation) { }
    /** Source identities for the exact declared process observation; no complete-fleet conclusion. */
    public record WorkerProjection(String state,int declaredContainerProcesses,String checkedAt,
        String manifestSha256,String trustSha256,List<String> mapCaptureIds,List<String> censusCaptureIds) { }
    /** Independent diagnostic subject and business budget path, without claiming native budget enforcement. */
    public record DiagnosticSubjectProjection(String state,String maxCheckBudgetCny,
        String sourceSha256,String budgetPathSha256) { }
    public record DiagnosticPreflight(String contractVersion,ExecutionBackend executionBackend,String modelId,String modelRevision,
        String priceRevision,String configDigest,String effectiveCostDigest,String checkedAt,WorkerProjection workerProjection,
        DiagnosticSubjectProjection diagnosticSubject,String state,List<String> blockedReasons) { }
    public static void requireVersion(String version,ExecutionBackend backend){
        if(!NativeV1Contracts.VERSION.equals(version) || backend!=ExecutionBackend.LITELLM_DB_API)throw AiJson.invalid();
    }
    public static EnterpriseException gap(){return new EnterpriseException("REQUIREMENT_GAP",409,"当前原生成本字段尚不支持此费项，不能省略或改用旧计价合同");}
}
