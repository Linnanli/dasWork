package org.dromara.web.enterprise.gateway;

import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.List;

import org.dromara.web.enterprise.integration.AiJson;
import org.dromara.web.enterprise.command.CommandDigest;

/** Recorded native daily counters are separate from qualified business usage and Shanghai-day totals. */
public final class NativeUsageContracts {
    private NativeUsageContracts() { }
    public record Range(String startDate,String endDate) {
        public Range {
            try {
                LocalDate start=LocalDate.parse(startDate),end=LocalDate.parse(endDate);
                if(!start.toString().equals(startDate) || !end.toString().equals(endDate)
                    || end.isBefore(start) || ChronoUnit.DAYS.between(start,end)>30)throw AiJson.invalid();
            }catch(RuntimeException invalid){throw AiJson.invalid();}
        }
    }
    public record Scope(String subjectType,String subjectId,String organizationVersion) { }
    public record Gap(String field,String reason) { }
    public record Counters(String nativeCalls,String successfulCalls,String failedCalls,
                           String inputTokens,String outputTokens,String totalTokens,String rawSpend) { }
    public record Timing(String state,String sampleScope,String totalResponseTimeMs,String timedRequests,
                         String meanResponseTimeMs,String reasonCode) {
        public static final String SAMPLE_SCOPE="SUCCESSFUL_NON_INTERNAL_RECORDED_CALLS";
        public static Timing unknown(String reason){return new Timing("UNKNOWN",SAMPLE_SCOPE,null,null,null,reason);}
    }
    public record CacheTokens(String state,String readInputTokens,String creationInputTokens,String reasonCode) {
        public static CacheTokens unknown(){return new CacheTokens("UNKNOWN",null,null,"NATIVE_CACHE_TOKENS_UNAVAILABLE");}
    }
    public record Day(String nativeDate,Counters counters,Timing timing,CacheTokens cacheTokens) { }
    public record Group(String value,Counters totals,CacheTokens cacheTokens,List<Day> days) { }
    public record Grouping(String dimension,String state,List<Group> groups,String reasonCode) {
        public static Grouping unknown(String dimension){return new Grouping(dimension,"UNKNOWN",List.of(),"NATIVE_GROUPING_UNAVAILABLE");}
    }
    public record Reference(String state,String dayBoundary,String currencyEvidence,String usagePresence,
                            String callKindCoverage,Counters totals,List<Day> days,Timing timing,String observedAt,
                            CacheTokens cacheTokens,List<Grouping> groupings) { }
    public record Coverage(String completeness,String historicalDepartmentScope,String diagnosticIsolation,int observedDays) { }
    public record ExportSnapshot(String state,String expiresAt,CommandDigest.Stamp stamp,String reasonCode) { }
    public record View(String contractVersion,String snapshotId,Scope scope,Range range,String timezone,
                       String logicalUsageState,String nativeCnyCost,String shanghaiTrendState,
                       Reference nativeReference,String source,String evidenceStatus,String asOf,
                       String watermark,boolean stale,Coverage coverage,List<Gap> missingFields,List<String> reasonCodes,
                       ExportSnapshot exportSnapshot) {
        public View withExport(ExportSnapshot proof){return new View(contractVersion,snapshotId,scope,range,timezone,
            logicalUsageState,nativeCnyCost,shanghaiTrendState,nativeReference,source,evidenceStatus,asOf,
            watermark,stale,coverage,missingFields,reasonCodes,proof);}
    }
}
