package org.dromara.web.enterprise.gateway;

import java.util.List;

/** Current native observations only; no monetary aggregation or historical budget snapshot. */
public final class NativeBudgetContracts {
    private NativeBudgetContracts() { }
    public enum SubjectType { ENTERPRISE, DEPARTMENT, USER }
    public record Gap(String field,String reason) { }
    /** Unqualified native values stay separate from CNY amounts until cost identity is verified. */
    public record NativeValues(String maxBudget,String spend,String currency,String currencyEvidence,String spendStatus) { }
    public record Cycle(String timezone,String start,String end,String readiness) { }
    public record Sync(String writeState,String cacheState,String operationId,String observedAt,List<String> reasonCodes) { }
    public record Layer(SubjectType subjectType,String subjectId,String name,String relation,String visibility,
                        String bindingStatus,String organizationVersion,String limitMode,String maxBudget,String currency,
                        String nativeSpend,String spendSource,String spendObservedAt,String spendVisibility,
                        NativeValues nativeValues,String budgetDuration,String budgetResetAt,Cycle cycle,Sync sync,
                        String reservationAmount,String reservationStatus,String availableAmount,String source,
                        String evidenceStatus,String asOf,String watermark,boolean stale,List<Gap> missingFields,List<String> reasonCodes) { }
    public record Scope(SubjectType subjectType,String subjectId,String organizationVersion) { }
    public record Coverage(int applicableLayers,int visibleLayers,int observedLayers,String completeness) { }
    public record View(String contractVersion,String cycleMode,String snapshotId,Scope scope,String timezone,
                       List<Layer> layers,List<String> blockingSources,String blockingSourcesStatus,
                       String reservationAmount,String reservationStatus,String availableAmount,
                       String source,String evidenceStatus,String asOf,String watermark,boolean stale,
                       List<Gap> missingFields,List<String> reasonCodes,Coverage coverage) { }
}
