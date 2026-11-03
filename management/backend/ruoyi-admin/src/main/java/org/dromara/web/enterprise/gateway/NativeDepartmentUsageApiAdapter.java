package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseException;
import java.math.BigDecimal;
import java.math.BigInteger;
import java.time.*;
import java.util.*;
import static org.dromara.web.enterprise.gateway.NativeDepartmentUsageContracts.*;

/** Pages raw native rows for exactly one trusted Tag. Page totals and same-day fragments are additive. */
public final class NativeDepartmentUsageApiAdapter {
    // Native replies repeat per-key breakdowns; 100 fixture rows exceeded the existing 256 KiB transport limit.
    private static final int PAGE_SIZE=50,MAX_PAGES=100;
    private static final List<String> FIELDS=List.of("api_requests","successful_requests","failed_requests",
        "prompt_tokens","completion_tokens","total_tokens","cache_read_input_tokens","cache_creation_input_tokens","spend");
    private final LiteLlmAdminAdapter transport;
    private final Clock clock;
    public NativeDepartmentUsageApiAdapter(LiteLlmAdminAdapter transport,Clock clock){this.transport=transport;this.clock=clock;}

    public Observation observe(String tag,NativeUsageContracts.Range range){
        NativeV1Contracts.nativeId(tag);
        long deadline=System.nanoTime()+Duration.ofSeconds(10).toNanos();int totalPages=-1,readPages=0;
        var totals=zero();var days=new TreeMap<String,List<BigDecimal>>();
        do {
            int page=++readPages;long remaining=deadline-System.nanoTime();
            if(remaining<=0)throw failure("NATIVE_USAGE_DEADLINE");
            String path="/tag/daily/activity?tags="+tag+"&start_date="+range.startDate()+"&end_date="+range.endDate()
                +"&page="+page+"&page_size="+PAGE_SIZE;
            var response=transport.exchange("GET",path,null,Duration.ofNanos(Math.min(remaining,Duration.ofSeconds(10).toNanos())));
            if(response.status()!=200)throw unavailable();
            var root=map(NativeProtocolJson.read(response.body()));var meta=map(root.get("metadata"));
            int pages=pageNumber(meta.get("total_pages"));
            if(number(meta.get("page")).compareTo(BigDecimal.valueOf(page))!=0 || pages<0
                || !Objects.equals(meta.get("has_more"),page<pages) || page>Math.max(1,pages))throw unavailable();
            if(pages>MAX_PAGES)throw failure("NATIVE_USAGE_PAGE_LIMIT");
            if(totalPages>=0 && totalPages!=pages)throw failure("NATIVE_USAGE_PAGINATION_CHANGED");
            totalPages=pages;
            if(!(root.get("results") instanceof List<?> rows) || rows.size()>PAGE_SIZE || pages==0 && !rows.isEmpty()
                || pages>0 && rows.isEmpty())throw unavailable();
            var pageTotals=values(meta,"total_");var pageSum=zero();var seen=new HashSet<String>();
            for(Object item:rows){
                var row=map(item);String date=Objects.toString(row.get("date"),"");
                try{if(!LocalDate.parse(date).toString().equals(date))throw unavailable();}catch(RuntimeException invalid){throw unavailable();}
                if(date.compareTo(range.startDate())<0 || date.compareTo(range.endDate())>0 || !seen.add(date))throw unavailable();
                if(!map(map(row.get("breakdown")).get("entities")).keySet().equals(Set.of(tag)))throw unavailable();
                var metrics=values(map(row.get("metrics")),"");add(pageSum,metrics);add(days.computeIfAbsent(date,ignored->zero()),metrics);
            }
            // Native spend is floating-point aggregated; only exact integer columns have a strict sum invariant.
            for(int i=0;i<8;i++)if(pageSum.get(i).compareTo(pageTotals.get(i))!=0)throw unavailable();
            if(rows.isEmpty() && pageTotals.get(8).signum()!=0)throw unavailable();
            add(totals,pageTotals);
        }while(readPages<totalPages);
        return new Observation(counters(totals),days.entrySet().stream().map(e->new Day(e.getKey(),counters(e.getValue()))).toList(),readPages,clock.instant().toString());
    }
    private static List<BigDecimal> values(Map<String,Object> row,String prefix){
        var values=new ArrayList<BigDecimal>();
        for(int i=0;i<FIELDS.size();i++){
            String field=FIELDS.get(i);var raw=row.get(field.equals("total_tokens")?field:prefix+field);
            BigDecimal value;
            try{value=i<8?number(raw):NativeUsageAmount.read(raw);}catch(NumberFormatException invalid){throw unavailable();}
            if(i<8)try{value.toBigIntegerExact();}catch(ArithmeticException invalid){throw unavailable();}
            values.add(value);
        }
        return values;
    }
    private static BigDecimal number(Object raw){
        try{if(!(raw instanceof Number))throw unavailable();var value=new BigDecimal(raw.toString());
            if(value.signum()<0 || value.precision()>38 || Math.abs(value.scale())>18)throw unavailable();return value.stripTrailingZeros();
        }catch(NumberFormatException invalid){throw unavailable();}
    }
    private static int pageNumber(Object raw){try{return number(raw).intValueExact();}catch(ArithmeticException invalid){throw unavailable();}}
    private static List<BigDecimal> zero(){return new ArrayList<>(Collections.nCopies(FIELDS.size(),BigDecimal.ZERO));}
    private static void add(List<BigDecimal> to,List<BigDecimal> from){for(int i=0;i<to.size();i++){
        var value=to.get(i).add(from.get(i));if(i<8?(value.precision()>38 || value.precision()-value.scale()>38):!NativeUsageAmount.boundedSum(value))throw unavailable();to.set(i,value);}}
    private static Counters counters(List<BigDecimal> v){
        var ints=v.subList(0,8).stream().map(BigDecimal::toBigIntegerExact).map(BigInteger::toString).toList();
        return new Counters(ints.get(0),ints.get(1),ints.get(2),ints.get(3),ints.get(4),ints.get(5),ints.get(6),ints.get(7),v.get(8).toPlainString());
    }
    @SuppressWarnings("unchecked") private static Map<String,Object> map(Object value){if(value instanceof Map<?,?> row)return (Map<String,Object>)row;throw unavailable();}
    private static EnterpriseException unavailable(){return failure("NATIVE_USAGE_UNAVAILABLE");}
    private static EnterpriseException failure(String code){return new EnterpriseException(code,503,"原生部门统计暂时无法核验");}
}
