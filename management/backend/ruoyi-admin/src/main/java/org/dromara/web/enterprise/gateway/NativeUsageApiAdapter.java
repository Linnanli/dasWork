package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.integration.AiJson;

import java.math.BigDecimal;
import java.math.BigInteger;
import java.math.RoundingMode;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.LocalDate;
import java.util.*;

import static org.dromara.web.enterprise.gateway.NativeUsageContracts.*;

/** One scoped aggregate GET, never per-key/top-N summation or a resettable budget counter. */
public final class NativeUsageApiAdapter {
    private final LiteLlmAdminAdapter transport;
    private final Clock clock;
    public NativeUsageApiAdapter(LiteLlmAdminAdapter transport,Clock clock){this.transport=transport;this.clock=clock;}

    public Reference observe(String organizationId,String diagnosticOrganizationId,Range range) {
        NativeV1Contracts.nativeId(organizationId);NativeV1Contracts.nativeId(diagnosticOrganizationId);
        if(organizationId.equals(diagnosticOrganizationId))throw AiJson.invalid();
        String path="/organization/daily/activity/aggregated?organization_ids="+query(organizationId)
            +"&exclude_organization_ids="+query(diagnosticOrganizationId)+"&start_date="+range.startDate()
            +"&end_date="+range.endDate()+"&api_key_limit=1";
        var response=transport.exchange("GET",path,null);
        if(response.status()!=200)throw unavailable();
        var root=transport.decode(response.body());var metadata=map(root.get("metadata"));
        if(!"1".equals(integer(metadata.get("page"))) || !"1".equals(integer(metadata.get("total_pages")))
            || !Boolean.FALSE.equals(metadata.get("has_more")) || !"1".equals(integer(metadata.get("api_key_limit"))))throw unavailable();
        if(!(root.get("results") instanceof List<?> rows) || rows.size()>31)throw unavailable();
        Counters totals=counters(metadata,"total_");Timing totalTiming=timing(metadata,"total_response_time_ms","total_timed_requests",totals);
        var days=new ArrayList<Day>();var seen=new HashSet<String>();
        for(Object item:rows){
            var row=map(item);String date=Objects.toString(row.get("date"),"");
            try{if(!LocalDate.parse(date).toString().equals(date))throw unavailable();}catch(RuntimeException invalid){throw unavailable();}
            if(date.compareTo(range.startDate())<0 || date.compareTo(range.endDate())>0 || !seen.add(date))throw unavailable();
            var entities=map(map(row.get("breakdown")).get("entities"));
            // The native resolver includes entity rollups. A foreign/missing entity discards the whole observation.
            if(!entities.keySet().equals(Set.of(organizationId)))throw unavailable();
            var metrics=map(row.get("metrics"));var counts=counters(metrics,"");
            days.add(new Day(date,counts,timing(metrics,"total_response_time_ms","timed_requests",counts)));
        }
        days.sort(Comparator.comparing(Day::nativeDate));
        // Totals cover every key in the native GROUPING SETS query; per-key lists are deliberately ignored.
        for(int i=0;i<6;i++){
            final int column=i;
            BigInteger sum=days.stream().map(d->new BigInteger(counts(d.counters()).get(column))).reduce(BigInteger.ZERO,BigInteger::add);
            if(!sum.toString().equals(counts(totals).get(i)))throw unavailable();
        }
        if(days.isEmpty() && new BigDecimal(totals.rawSpend()).signum()!=0)throw unavailable();
        // Timing is field-local: invalid/missing timing cannot turn otherwise scoped counters into zero or stale data.
        if(!timingMatches(totalTiming,days)){
            totalTiming=Timing.unknown("NATIVE_TIMING_TOTAL_DAY_CONFLICT");
            days.replaceAll(day->new Day(day.nativeDate(),day.counters(),Timing.unknown("NATIVE_TIMING_TOTAL_DAY_CONFLICT")));
        }
        return new Reference("OBSERVED","UNVERIFIED","UNVERIFIED","UNVERIFIED","ALL_NATIVE_RECORDED_KINDS",
            totals,List.copyOf(days),totalTiming,clock.instant().toString());
    }
    private static Timing timing(Map<String,Object> row,String durationName,String samplesName,Counters counts){
        try{
            String duration=integer(row.get(durationName)),samples=integer(row.get(samplesName));
            var n=new BigInteger(samples);var ms=new BigDecimal(duration);
            if(n.compareTo(new BigInteger(counts.successfulCalls()))>0 || n.signum()==0 && ms.signum()!=0)throw unavailable();
            if(n.signum()==0)return new Timing("NO_SAMPLES",Timing.SAMPLE_SCOPE,duration,samples,null,"NO_TIMED_SAMPLES");
            String mean=ms.divide(new BigDecimal(n),3,RoundingMode.HALF_UP).stripTrailingZeros().toPlainString();
            return new Timing("OBSERVED",Timing.SAMPLE_SCOPE,duration,samples,mean,null);
        }catch(RuntimeException invalid){return Timing.unknown("NATIVE_TIMING_UNAVAILABLE");}
    }
    private static boolean timingMatches(Timing total,List<Day> days){
        if("UNKNOWN".equals(total.state()) || days.stream().anyMatch(day->"UNKNOWN".equals(day.timing().state())))return false;
        var duration=BigInteger.ZERO;var samples=BigInteger.ZERO;
        for(var day:days){duration=duration.add(new BigInteger(day.timing().totalResponseTimeMs()));samples=samples.add(new BigInteger(day.timing().timedRequests()));}
        return duration.toString().equals(total.totalResponseTimeMs()) && samples.toString().equals(total.timedRequests());
    }
    private static Counters counters(Map<String,Object> row,String prefix){
        return new Counters(integer(row.get(prefix+"api_requests")),integer(row.get(prefix+"successful_requests")),
            integer(row.get(prefix+"failed_requests")),integer(row.get(prefix+"prompt_tokens")),
            integer(row.get(prefix+"completion_tokens")),integer(row.get("total_tokens")),decimal(row.get(prefix+"spend")));
    }
    private static List<String> counts(Counters value){return List.of(value.nativeCalls(),value.successfulCalls(),value.failedCalls(),value.inputTokens(),value.outputTokens(),value.totalTokens());}
    private static String integer(Object value){
        try{if(!(value instanceof Number))throw unavailable();var n=new BigDecimal(value.toString()).toBigIntegerExact();
            if(n.signum()<0 || n.toString().length()>38)throw unavailable();return n.toString();}catch(RuntimeException invalid){throw unavailable();}
    }
    private static String decimal(Object value){
        try{if(!(value instanceof Number))throw unavailable();var n=new BigDecimal(value.toString());
            if(n.signum()<0 || n.precision()>38 || Math.abs(n.scale())>18)throw unavailable();return n.toPlainString();}catch(RuntimeException invalid){throw unavailable();}
    }
    @SuppressWarnings("unchecked") private static Map<String,Object> map(Object value){if(value instanceof Map<?,?> row)return (Map<String,Object>)row;throw unavailable();}
    private static String query(String value){return URLEncoder.encode(value,StandardCharsets.UTF_8);}
    private static EnterpriseException unavailable(){return new EnterpriseException("NATIVE_USAGE_UNAVAILABLE",503,"原生统计暂时无法核验");}
}
