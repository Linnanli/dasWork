package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.integration.AiJson;
import java.time.*;
import java.util.List;
import java.util.Set;
import java.util.regex.Pattern;

/** Independent, readonly native logs. No task admission, Key, payload or raw native parameter contract. */
public final class NativeLogContracts {
    private NativeLogContracts() { }
    public static final String VERSION="LITELLM_NATIVE_LOGS_V1";
    private static final int REQUEST_ID_MAX_LENGTH=2048;
    private static final Pattern ENCODED_RESPONSE_ID=Pattern.compile("resp_(?:v2:gcm:)?([A-Za-z0-9_+/-]{24,}={0,2})");
    public record Query(String startDate,String endDate,String employeeId,String departmentId,String modelId,
                        String status,String requestId,int page,int pageSize) {
        public Query {
            new NativeUsageContracts.Range(startDate,endDate);
            for(String id:new String[]{employeeId,departmentId,modelId})if(id!=null){
                try{if(!id.matches("[1-9][0-9]{0,18}") || Long.parseLong(id)<1)throw AiJson.invalid();}
                catch(NumberFormatException invalid){throw AiJson.invalid();}
            }
            if(page<1 || page>10000 || pageSize<1 || pageSize>50)throw AiJson.invalid();
            if(status!=null && !Set.of("success","failure").contains(status))throw AiJson.invalid();
            if(requestId!=null && !validRequestId(requestId))throw AiJson.invalid();
        }
        public Instant start(){return LocalDate.parse(startDate).atStartOfDay(ZoneId.of("Asia/Shanghai")).toInstant();}
        public Instant endExclusive(){return LocalDate.parse(endDate).plusDays(1).atStartOfDay(ZoneId.of("Asia/Shanghai")).toInstant();}
    }
    public record Row(String nativeRequestId,String nativeCallId,String model,String status,String errorCategory,
                      String startedAt,String endedAt,String durationMs,String inputTokens,String outputTokens,
                      String totalTokens,String rawAmount,String currencyEvidence,String ttftState,String deploymentId) { }
    /** Counts describe recorded log rows, never complete requests or budget counters. Null sums retain missing evidence. */
    public record LogMetrics(String logRows,String successfulRows,String failedRows,String unrecognizedRows,
                             String inputTokens,String outputTokens,String totalTokens,String rawAmount) { }
    public record LogDay(String shanghaiDate,LogMetrics metrics) { }
    public record DeploymentGroup(String deploymentId,LogMetrics totals,List<LogDay> days) { }
    public record DeploymentReference(String state,String dateBasis,String unassignedRows,List<DeploymentGroup> groups,String reasonCode) { }
    public record View(String contractVersion,Query query,List<Row> rows,int total,int totalPages,String source,
                       String timezone,String completeness,String currencyEvidence,String observedAt,List<String> reasonCodes,
                       DeploymentReference deployments,List<LogDay> organizationDays) { }
    private static boolean shortNativeId(String text){return text!=null && text.matches("[A-Za-z0-9._:-]{1,256}");}

    static boolean publicId(String text){return shortNativeId(text)
        && !text.matches("(?i)[0-9a-f]{64}") && !text.toLowerCase(java.util.Locale.ROOT).contains("sk-")
        && !text.toLowerCase(java.util.Locale.ROOT).contains("bearer");}

    /** LiteLLM also uses padded Base64 routing IDs and sealed Responses IDs as spend log keys. */
    static boolean validRequestId(String text){
        return publicId(text) || encodedResponseId(text);
    }

    /** Diagnostics accept the original native ID syntax and the encoded Responses format. */
    public static boolean validDiagnosticRequestId(String text){
        return shortNativeId(text) || encodedResponseId(text);
    }

    private static boolean encodedResponseId(String text){
        if(text==null || text.length()>REQUEST_ID_MAX_LENGTH)return false;
        var encoded=ENCODED_RESPONSE_ID.matcher(text);
        return encoded.matches() && (encoded.end(1)-encoded.start(1))%4==0;
    }
}
