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
import java.time.ZoneOffset;
import java.util.*;

import static org.dromara.web.enterprise.gateway.NativeUsageContracts.*;

/** One scoped aggregate GET, never per-key/top-N summation or a resettable budget counter. */
public final class NativeUsageApiAdapter {
    private final LiteLlmAdminAdapter transport;
    private final Clock clock;
    private final NativeLogApiAdapter log;
    public NativeUsageApiAdapter(LiteLlmAdminAdapter transport,Clock clock){
        this.transport=transport;this.clock=clock;this.log=new NativeLogApiAdapter(transport, clock);
    }

    /** Reads the exact business organization; a null diagnostic ID leaves diagnostic exclusion unverified. */
    public Reference observe(String organizationId,String diagnosticOrganizationId,Range range) {
        NativeV1Contracts.nativeId(organizationId);
        String exclusion="";
        if(diagnosticOrganizationId!=null){
            NativeV1Contracts.nativeId(diagnosticOrganizationId);
            if(organizationId.equals(diagnosticOrganizationId))throw AiJson.invalid();
            exclusion="&exclude_organization_ids="+query(diagnosticOrganizationId);
        }
        String path="/organization/daily/activity/aggregated?organization_ids="+query(organizationId)
            +exclusion+"&start_date="+range.startDate()
            +"&end_date="+range.endDate()+"&api_key_limit=1";
        var response=transport.exchange("GET",path,null);
        if(response.status()!=200)throw unavailable();
        var root=map(NativeProtocolJson.read(response.body()));var metadata=map(root.get("metadata"));
        if(!"1".equals(integer(metadata.get("page"))) || !"1".equals(integer(metadata.get("total_pages")))
            || !Boolean.FALSE.equals(metadata.get("has_more")) || !"1".equals(integer(metadata.get("api_key_limit"))))throw unavailable();
        if(!(root.get("results") instanceof List<?> rows) || rows.size()>31)throw unavailable();
        Counters totals=counters(metadata,"total_");Timing totalTiming=timing(metadata,"total_response_time_ms","total_timed_requests",totals);
        var days=new ArrayList<Day>();var seen=new HashSet<String>();var breakdowns=new TreeMap<String,Map<String,Object>>();
        for(Object item:rows){
            var row=map(item);String date=Objects.toString(row.get("date"),"");
            try{if(!LocalDate.parse(date).toString().equals(date))throw unavailable();}catch(RuntimeException invalid){throw unavailable();}
            if(date.compareTo(range.startDate())<0 || date.compareTo(range.endDate())>0 || !seen.add(date))throw unavailable();
            var entities=map(map(row.get("breakdown")).get("entities"));
            // The native resolver includes entity rollups. A foreign/missing entity discards the whole observation.
            if(!entities.keySet().equals(Set.of(organizationId)))throw unavailable();
            var metrics=map(row.get("metrics"));var counts=counters(metrics,"");
            days.add(new Day(date,counts,timing(metrics,"total_response_time_ms","timed_requests",counts),cacheTokens(metrics,"")));
            breakdowns.put(date,map(row.get("breakdown")));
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
            days.replaceAll(day->new Day(day.nativeDate(),day.counters(),Timing.unknown("NATIVE_TIMING_TOTAL_DAY_CONFLICT"),day.cacheTokens()));
        }
        CacheTokens cache=cacheTokens(metadata,"total_");
        if(!cacheMatches(cache,days)){
            cache=CacheTokens.unknown();
            days.replaceAll(day->new Day(day.nativeDate(),day.counters(),day.timing(),CacheTokens.unknown()));
        }
        var groupings=List.of(grouping("MODEL","models",breakdowns,days),grouping("MODEL_GROUP","model_groups",breakdowns,days),
            grouping("PROVIDER","providers",breakdowns,days));
        var from = LocalDate.parse(range.startDate()).atStartOfDay(ZoneOffset.UTC).toInstant();
        var to = LocalDate.parse(range.endDate()).plusDays(1).atStartOfDay(ZoneOffset.UTC).toInstant();
        boolean cny = log.verifiesCny(organizationId, from, to, totals.rawSpend(), totals.nativeCalls());
        return new Reference("OBSERVED","UNVERIFIED",cny ? "CNY" : "UNVERIFIED","UNVERIFIED","ALL_NATIVE_RECORDED_KINDS",
            totals,List.copyOf(days),totalTiming,clock.instant().toString(),cache,groupings);
    }
    // Rollups cover every key even with api_key_limit=1. Never forward metadata or per-key breakdowns.
    private static Grouping grouping(String dimension,String field,Map<String,Map<String,Object>> breakdowns,List<Day> days){
        try{
            var groups=new TreeMap<String,List<Day>>();int entries=0;
            for(Day day:days){
                var rows=map(breakdowns.get(day.nativeDate()).get(field));var sum=new BigInteger[]{BigInteger.ZERO,BigInteger.ZERO,BigInteger.ZERO,BigInteger.ZERO,BigInteger.ZERO,BigInteger.ZERO};
                BigInteger cacheRead=BigInteger.ZERO,cacheCreated=BigInteger.ZERO;boolean cacheComplete=true;
                for(var entry:rows.entrySet()){
                    String name=entry.getKey();
                    if(name==null || name.length()>256 || !name.matches("[A-Za-z0-9._:/-]+") || name.toLowerCase(Locale.ROOT).contains("sk-")
                        || name.matches("(?i).*[0-9a-f]{64}.*") || ++entries>2000)throw unavailable();
                    var metrics=map(map(entry.getValue()).get("metrics"));var counts=counters(metrics,"");
                    var columns=counts(counts);for(int i=0;i<sum.length;i++)sum[i]=sum[i].add(new BigInteger(columns.get(i)));
                    CacheTokens cache=cacheTokens(metrics,"");
                    if("OBSERVED".equals(cache.state())){cacheRead=cacheRead.add(new BigInteger(cache.readInputTokens()));cacheCreated=cacheCreated.add(new BigInteger(cache.creationInputTokens()));}
                    else cacheComplete=false;
                    groups.computeIfAbsent(name,ignored->new ArrayList<>()).add(new Day(day.nativeDate(),counts,
                        timing(metrics,"total_response_time_ms","timed_requests",counts),cache));
                }
                // Missing model/group labels are omitted natively; do not invent an unassigned/zero bucket.
                for(int i=0;i<sum.length;i++)if(sum[i].compareTo(new BigInteger(counts(day.counters()).get(i)))>0)throw unavailable();
                if(cacheComplete && "OBSERVED".equals(day.cacheTokens().state()) && (cacheRead.compareTo(new BigInteger(day.cacheTokens().readInputTokens()))>0
                    || cacheCreated.compareTo(new BigInteger(day.cacheTokens().creationInputTokens()))>0))throw unavailable();
            }
            var result=new ArrayList<Group>();
            for(var entry:groups.entrySet()){
                var values=entry.getValue();var sum=new BigInteger[]{BigInteger.ZERO,BigInteger.ZERO,BigInteger.ZERO,BigInteger.ZERO,BigInteger.ZERO,BigInteger.ZERO};
                BigDecimal spend=BigDecimal.ZERO;
                for(Day day:values){for(int i=0;i<sum.length;i++)sum[i]=sum[i].add(new BigInteger(counts(day.counters()).get(i)));spend=spend.add(new BigDecimal(day.counters().rawSpend()));}
                var totals=new Counters(sum[0].toString(),sum[1].toString(),sum[2].toString(),sum[3].toString(),sum[4].toString(),sum[5].toString(),spend.toPlainString());
                result.add(new Group(entry.getKey(),totals,sumCache(values),List.copyOf(values)));
            }
            return new Grouping(dimension,"OBSERVED",List.copyOf(result),null);
        }catch(EnterpriseException | ClassCastException invalid){return Grouping.unknown(dimension);}
    }
    private static CacheTokens cacheTokens(Map<String,Object> row,String prefix){
        try{return new CacheTokens("OBSERVED",integer(row.get(prefix+"cache_read_input_tokens")),integer(row.get(prefix+"cache_creation_input_tokens")),null);}
        catch(EnterpriseException invalid){return CacheTokens.unknown();}
    }
    private static CacheTokens sumCache(List<Day> days){
        BigInteger read=BigInteger.ZERO,created=BigInteger.ZERO;
        for(Day day:days){
            if(!"OBSERVED".equals(day.cacheTokens().state()))return CacheTokens.unknown();
            read=read.add(new BigInteger(day.cacheTokens().readInputTokens()));created=created.add(new BigInteger(day.cacheTokens().creationInputTokens()));
        }
        return new CacheTokens("OBSERVED",read.toString(),created.toString(),null);
    }
    private static boolean cacheMatches(CacheTokens total,List<Day> days){return "OBSERVED".equals(total.state()) && total.equals(sumCache(days));}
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
        try{if(!(value instanceof Number))throw unavailable();var decimal=new BigDecimal(value.toString());
            if(decimal.scale() < -38 || decimal.scale()>324 || (long)decimal.precision()-decimal.scale()>38)throw unavailable();
            var n=decimal.toBigIntegerExact();
            if(n.signum()<0 || n.toString().length()>38)throw unavailable();return n.toString();}catch(RuntimeException invalid){throw unavailable();}
    }
    private static String decimal(Object value){
        try{return NativeUsageAmount.read(value).toPlainString();}catch(NumberFormatException invalid){throw unavailable();}
    }
    @SuppressWarnings("unchecked") private static Map<String,Object> map(Object value){if(value instanceof Map<?,?> row)return (Map<String,Object>)row;throw unavailable();}
    private static String query(String value){return URLEncoder.encode(value,StandardCharsets.UTF_8);}
    private static EnterpriseException unavailable(){return new EnterpriseException("NATIVE_USAGE_UNAVAILABLE",503,"原生统计暂时无法核验");}
}
