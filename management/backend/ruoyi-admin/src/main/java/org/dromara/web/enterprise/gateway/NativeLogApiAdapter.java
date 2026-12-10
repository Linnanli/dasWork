package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseException;
import java.math.BigDecimal;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.time.*;
import java.time.format.DateTimeFormatter;
import java.util.*;
import static org.dromara.web.enterprise.gateway.NativeLogContracts.*;

/** Native v2 has no Organization filter. Complete bounded pages are scoped before business pagination;
 * no global count, owner, metadata or credential crosses this adapter. No persistent collection/cache. */
public final class NativeLogApiAdapter {
    private static final int PAGE_SIZE=20,MAX_ROWS=10000;
    private static final DateTimeFormatter UTC=DateTimeFormatter.ofPattern("uuuu-MM-dd HH:mm:ss").withZone(ZoneOffset.UTC);
    private record ObservedLog(Row row, boolean cny) { }
    public record Scope(String organization,String employee,String departmentTag,Set<String> modelRoutes,Map<String,String> departmentTeams) {
        public Scope {
            NativeV1Contracts.nativeId(organization);modelRoutes=Set.copyOf(modelRoutes);
            if(departmentTeams!=null)departmentTeams=Map.copyOf(departmentTeams);
        }
    }
    private final LiteLlmAdminAdapter transport;private final Clock clock;
    public NativeLogApiAdapter(LiteLlmAdminAdapter transport,Clock clock){this.transport=transport;this.clock=clock;}
    public View read(Scope scope,Query query){
        var found = collect(scope, query.start(), query.endExclusive(), query.status(), query.requestId()).stream()
            .map(ObservedLog::row)
            .sorted(Comparator.comparing((Row row)->Instant.parse(row.startedAt())).reversed().thenComparing(Row::nativeRequestId))
            .toList();
        var deployments=NativeLogDeploymentSummary.build(found);
        // A department grant or any drill-down filter limits the observed population.
        var organizationDays=scope.departmentTeams()==null && scope.employee()==null && scope.departmentTag()==null
            && scope.modelRoutes().isEmpty() && query.status()==null && query.requestId()==null
            ? NativeLogDeploymentSummary.organizationDays(found) : null;
        int from=Math.min(found.size(),(query.page()-1)*query.pageSize()),to=Math.min(found.size(),from+query.pageSize());
        return new View(VERSION,query,List.copyOf(found.subList(from,to)),found.size(),(found.size()+query.pageSize()-1)/query.pageSize(),
            "LITELLM_SPEND_LOGS_V2","Asia/Shanghai","UNCONFIRMED","UNVERIFIED",clock.instant().toString(),
            List.of("ABSENCE_IS_NOT_NONEXECUTION_OR_ZERO_COST_PROOF","PAGINATION_NOT_ATOMIC","CURRENCY_UNVERIFIED","TTFT_STREAMING_MODE_UNVERIFIED"),
            deployments,organizationDays);
    }

    /** Cross-check an existing native total against the recorded pricing of its contributing requests. */
    boolean verifiesCny(String organization, Instant start, Instant end, String spend, String nativeCalls) {
        if (spend == null || new BigDecimal(spend).signum() <= 0 || !DeepSeekFlashPricing.intersects(start, end)) return false;
        try {
            var rows = collect(new Scope(organization, null, null, Set.of(), null), start, end, null, null);
            if (!hasVerifiedSpend(rows) || nativeCalls != null && !nativeCalls.equals(Integer.toString(rows.size()))) return false;
            var total = rows.stream().map(log -> new BigDecimal(log.row().rawAmount())).reduce(BigDecimal.ZERO, BigDecimal::add);
            return total.compareTo(new BigDecimal(spend)) == 0;
        } catch (EnterpriseException unavailable) {
            return false;
        }
    }

    private static boolean hasVerifiedSpend(List<ObservedLog> rows) {
        return rows.stream().anyMatch(ObservedLog::cny)
            && rows.stream().allMatch(log -> log.row().rawAmount() != null
                && (log.cny() || new BigDecimal(log.row().rawAmount()).signum() == 0));
    }

    private List<ObservedLog> collect(Scope scope, Instant fromTime, Instant toTime, String status, String requestId) {
        long deadline=System.nanoTime()+Duration.ofSeconds(10).toNanos();
        int total=-1,pages=1;var found=new ArrayList<ObservedLog>();var seen=new HashSet<String>();Instant previous=null;
        for(int page=1;page<=pages;page++){
            long remaining=deadline-System.nanoTime();if(remaining<=0)throw failure("NATIVE_LOG_DEADLINE");
            String path="/spend/logs/v2?start_date="+encode(UTC.format(fromTime))+"&end_date="+encode(UTC.format(toTime))
                +"&page="+page+"&page_size="+PAGE_SIZE+"&sort_by=startTime&sort_order=desc";
            if(scope.employee()!=null)path+="&user_id="+encode(scope.employee());
            if(scope.modelRoutes().size()==1)path+="&model_group="+encode(scope.modelRoutes().iterator().next());
            if(status!=null)path+="&status_filter="+encode(status);
            if(requestId!=null)path+="&request_id="+encode(requestId);
            var root=request(path,Duration.ofNanos(remaining));int currentTotal=integer(root.get("total")),currentPages=integer(root.get("total_pages"));
            if(Boolean.TRUE.equals(root.get("total_is_capped")) || currentTotal>MAX_ROWS)throw failure("NATIVE_LOG_CAPACITY");
            if(!Boolean.FALSE.equals(root.get("total_is_capped")) || integer(root.get("page"))!=page
                || integer(root.get("page_size"))!=PAGE_SIZE || currentPages!=(currentTotal+PAGE_SIZE-1)/PAGE_SIZE)throw unavailable();
            if(total>=0 && total!=currentTotal)throw failure("NATIVE_LOG_PAGINATION_CHANGED");
            total=currentTotal;pages=currentPages;
            if(!(root.get("data") instanceof List<?> rows) || rows.size()!=Math.min(PAGE_SIZE,total-(page-1)*PAGE_SIZE))throw unavailable();
            for(Object item:rows){
                var raw=map(item);String id=string(raw.get("request_id"));Instant start=instant(raw.get("startTime"));
                if(!seen.add(id) || previous!=null && start.isAfter(previous))throw failure("NATIVE_LOG_PAGINATION_CHANGED");
                previous=start;
                if(start.isBefore(fromTime) || start.isAfter(toTime))throw unavailable();
                // Historical organization is the row's own organization_id, never today's employee/Team membership.
                if(!scope.organization().equals(raw.get("organization_id")) || !start.isBefore(toTime))continue;
                // The recorded direct Team disambiguates ancestor Tags. Empty grants never mean enterprise-wide access.
                if(scope.departmentTeams()!=null){
                    Object team=raw.get("team_id");String tag=team instanceof String s?scope.departmentTeams().get(s):null;
                    if(tag==null || !tags(raw.get("request_tags")).contains(tag))continue;
                }
                if(scope.employee()!=null && !scope.employee().equals(raw.get("user")))throw unavailable();
                if(scope.departmentTag()!=null && !tags(raw.get("request_tags")).contains(scope.departmentTag()))continue;
                if(!scope.modelRoutes().isEmpty() && !scope.modelRoutes().contains(raw.get("model_group")))continue;
                String state=Set.of("success","failure").contains(Objects.toString(raw.get("status"),""))?raw.get("status").toString():"UNRECOGNIZED";
                if(status!=null && !status.equals(state))continue;
                String call=raw.get("litellm_call_id")==null?null:string(raw.get("litellm_call_id"));
                if(requestId!=null && !requestId.equals(id) && !requestId.equals(call))throw unavailable();
                if(!validRequestId(id) || call!=null && !publicId(call))throw unavailable();
                Instant end=nullableInstant(raw.get("endTime"));if(end!=null && end.isBefore(start))throw unavailable();
                String model=safeModel(raw.get("model_group"));
                var row = new Row(id,call,model,state,error(raw),start.toString(),end==null?null:end.toString(),
                    optionalNumber(raw.get("request_duration_ms"),true),optionalNumber(raw.get("prompt_tokens"),true),
                    optionalNumber(raw.get("completion_tokens"),true),optionalNumber(raw.get("total_tokens"),true),
                    optionalNumber(raw.get("spend"),false),"UNVERIFIED","STREAMING_MODE_UNVERIFIED",safeDeployment(raw.get("model_id")));
                found.add(new ObservedLog(row, DeepSeekFlashPricing.recordedRate(raw, start)));
            }
        }
        if(System.nanoTime()>deadline)throw failure("NATIVE_LOG_DEADLINE");
        return found;
    }
    private Map<String,Object> request(String path,Duration timeout){
        try{var reply=transport.exchange("GET",path,null,timeout);if(reply.status()!=200)throw unavailable();return map(NativeProtocolJson.read(reply.body()));}
        catch(EnterpriseException failure){throw unavailable();}
    }
    private static String error(Map<String,Object> row){
        // Native error text may include credentials, prompts or URLs. Only normalized public HTTP categories leave here.
        Object meta=row.get("metadata");if(!(meta instanceof Map<?,?> m) || !(m.get("error_information") instanceof Map<?,?> error))return null;
        String code=Objects.toString(error.get("error_code"),"");
        if(code.equals("429"))return "RATE_LIMIT";
        if(code.matches("4[0-9]{2}"))return "UPSTREAM_CLIENT_ERROR";
        if(code.matches("5[0-9]{2}"))return "UPSTREAM_SERVER_ERROR";
        return code.isEmpty()?null:"UNRECOGNIZED";
    }
    private static String safeModel(Object raw){if(!(raw instanceof String s) || s.isBlank())return null;
        return s.length()<=256 && s.matches("[A-Za-z0-9._:/-]+") && !s.toLowerCase(Locale.ROOT).contains("sk-")
            && !s.matches("(?i).*[0-9a-f]{64}.*")?s:null;}
    private static String safeDeployment(Object raw){return raw instanceof String s && publicId(s) && !s.matches("(?i).*[0-9a-f]{64}.*")?s:null;}
    private static String optionalNumber(Object raw,boolean integral){
        if(!(raw instanceof Number))return null;
        try{if(!integral)return NativeUsageAmount.read(raw).toPlainString();
            var n=new BigDecimal(raw.toString());if(n.signum()<0 || n.precision()>38 || Math.abs(n.scale())>18)return null;
            return integral?n.toBigIntegerExact().toString():n.toPlainString();}catch(ArithmeticException | NumberFormatException invalid){return null;}
    }
    private static int integer(Object raw){try{String n=optionalNumber(raw,true);if(n==null)throw unavailable();return new BigDecimal(n).intValueExact();}catch(ArithmeticException invalid){throw unavailable();}}
    private Set<String> tags(Object raw){if(raw==null)return Set.of();
        // Prisma raw JSONB columns may be JSON strings; v2 only explicitly hydrates metadata.
        if(raw instanceof String s){if(s.length()>16384)throw unavailable();raw=transport.decodeValue(s.getBytes(StandardCharsets.UTF_8));}
        if(!(raw instanceof List<?> list) || list.size()>256)throw unavailable();
        var result=new HashSet<String>();
        for(Object value:list){
            if(!(value instanceof String s))throw unavailable();
            // Native diagnostic headers use "Name: Value". A mapped department ID cannot contain a colon.
            if(s.contains(": "))continue;
            if(s.length()>512)throw unavailable();
            result.add(s);
        }
        return result;
    }
    private static Instant instant(Object raw){Instant t=nullableInstant(raw);if(t==null)throw unavailable();return t;}
    private static Instant nullableInstant(Object raw){if(raw==null)return null;if(!(raw instanceof String s))throw unavailable();
        try{return Instant.parse(s);}catch(RuntimeException ignored){try{return LocalDateTime.parse(s).toInstant(ZoneOffset.UTC);}catch(RuntimeException invalid){throw unavailable();}}}
    private static String string(Object raw){if(raw instanceof String s && !s.isEmpty() && s.length()<=512)return s;throw unavailable();}
    @SuppressWarnings("unchecked") private static Map<String,Object> map(Object value){if(value instanceof Map<?,?> row)return (Map<String,Object>)row;throw unavailable();}
    private static String encode(String value){return URLEncoder.encode(value,StandardCharsets.UTF_8);}
    private static EnterpriseException unavailable(){return failure("NATIVE_LOG_SOURCE_UNAVAILABLE");}
    private static EnterpriseException failure(String code){return new EnterpriseException(code,503,"原生日志暂时无法完整核验，请缩小范围或稍后重新查询");}
}
