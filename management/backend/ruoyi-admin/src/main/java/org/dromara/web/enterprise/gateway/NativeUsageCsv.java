package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.integration.AiJson;
import java.nio.charset.StandardCharsets;
import java.util.*;
import static org.dromara.web.enterprise.gateway.NativeUsageContracts.*;

/** A lossless reference export: unknowns remain empty and every row carries its evidence limitations. */
public final class NativeUsageCsv {
    public static final int MAX_ROWS=10_000,MAX_BYTES=4*1024*1024;
    private NativeUsageCsv(){ }
    public record File(byte[] bytes,int rows) { }
    public static File render(View view,AiJson json){
        var ref=view.nativeReference();var days=ref.days();requireRows(1+days.size());
        StringBuilder out=new StringBuilder("\ufeff");
        append(out,List.of("snapshot_id","row_kind","native_date_label","range_start","range_end","target_timezone",
            "scope_type","scope_id","organization_version","native_calls","native_success","native_failure","input_tokens",
            "output_tokens","total_tokens","raw_spend","currency_evidence","usage_presence","day_boundary","call_kind_coverage",
            "logical_usage_state","cny_cost","shanghai_trend_state","source","evidence_status","as_of","native_observed_at",
            "watermark","completeness","diagnostic_isolation","missing_fields","reason_codes","timing_state","timing_sample_scope",
            "total_response_time_ms","timed_samples","mean_response_time_ms","timing_mean_rounding","timing_reason"));
        row(out,view,"TOTAL","",ref.totals(),ref.timing(),json);
        for(var day:days)row(out,view,"DAY",day.nativeDate(),day.counters(),day.timing(),json);
        byte[] bytes=out.toString().getBytes(StandardCharsets.UTF_8);
        if(bytes.length>MAX_BYTES)throw limit();return new File(bytes,1+days.size());
    }
    public static void requireRows(int rows){if(rows<1 || rows>MAX_ROWS)throw limit();}
    private static void row(StringBuilder out,View v,String kind,String date,Counters c,Timing timing,AiJson json){
        var r=v.nativeReference();var values=new ArrayList<String>(List.of(v.snapshotId(),kind,date,v.range().startDate(),v.range().endDate(),
            v.timezone(),v.scope().subjectType(),v.scope().subjectId(),v.scope().organizationVersion()));
        values.addAll(c==null?Collections.nCopies(7,""):List.of(c.nativeCalls(),c.successfulCalls(),c.failedCalls(),c.inputTokens(),c.outputTokens(),c.totalTokens(),c.rawSpend()));
        values.addAll(List.of(r.currencyEvidence(),r.usagePresence(),r.dayBoundary(),r.callKindCoverage(),v.logicalUsageState(),
            Objects.toString(v.nativeCnyCost(),""),v.shanghaiTrendState(),v.source(),v.evidenceStatus(),v.asOf(),Objects.toString(r.observedAt(),""),
            Objects.toString(v.watermark(),""),v.coverage().completeness(),v.coverage().diagnosticIsolation(),json.write(v.missingFields()),json.write(v.reasonCodes())));
        values.addAll(List.of(timing.state(),timing.sampleScope(),Objects.toString(timing.totalResponseTimeMs(),""),
            Objects.toString(timing.timedRequests(),""),Objects.toString(timing.meanResponseTimeMs(),""),"HALF_UP_3_DECIMAL_PLACES",Objects.toString(timing.reasonCode(),"")));
        append(out,values);
    }
    private static void append(StringBuilder out,List<String> fields){out.append(String.join(",",fields.stream().map(NativeUsageCsv::cell).toList())).append("\r\n");}
    /** Quoting alone does not prevent spreadsheet formulas, including leading whitespace/control variants. */
    static String cell(String value){
        int start=0;while(start<value.length() && (Character.isWhitespace(value.charAt(start)) || Character.isISOControl(value.charAt(start)) || value.charAt(start)=='\ufeff'))start++;
        if(!value.isEmpty() && Character.isISOControl(value.charAt(0))
            || start<value.length() && "=+-@".indexOf(value.charAt(start))>=0)value="'"+value;
        return "\""+value.replace("\"","\"\"")+"\"";
    }
    private static EnterpriseException limit(){return new EnterpriseException("USAGE_EXPORT_LIMIT",422,"导出超过10000行或文件大小限制，请缩小范围");}
}
