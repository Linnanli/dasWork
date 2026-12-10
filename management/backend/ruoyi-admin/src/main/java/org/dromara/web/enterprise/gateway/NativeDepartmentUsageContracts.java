package org.dromara.web.enterprise.gateway;

import java.util.List;

/** Separate from the signed enterprise export V1; these are recorded Tag statistics, never budget balances. */
public final class NativeDepartmentUsageContracts {
    private NativeDepartmentUsageContracts() { }
    public static final String VERSION="LITELLM_NATIVE_DEPARTMENT_USAGE_V1";
    public record Counters(String nativeCalls,String successfulCalls,String failedCalls,String inputTokens,
                           String outputTokens,String totalTokens,String cacheReadInputTokens,
                           String cacheCreationInputTokens,String rawSpend) { }
    public record Day(String nativeDate,Counters counters) { }
    public record Observation(Counters totals,List<Day> days,int pages,String observedAt) { }
    public record Scope(String departmentId,String organizationVersion) { }
    public record View(String contractVersion,String snapshotId,Scope scope,NativeUsageContracts.Range range,
                       String state,Observation nativeReference,String source,String dayBoundary,
                       String currencyEvidence,String usagePresence,String completeness,String paginationConsistency,
                       String historicalScope,String diagnosticIsolation,String asOf,List<String> reasonCodes) { }
}
