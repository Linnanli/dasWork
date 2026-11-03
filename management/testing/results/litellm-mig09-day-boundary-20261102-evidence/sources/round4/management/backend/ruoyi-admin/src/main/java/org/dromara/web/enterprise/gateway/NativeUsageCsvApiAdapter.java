package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.integration.AiJson;
import java.net.URLEncoder;
import java.nio.ByteBuffer;
import java.nio.charset.*;
import java.time.LocalDate;
import java.util.*;
import java.util.regex.Pattern;

/** Fixed 1.106.0 ExportRow contract. Validation never serializes, trims or rewrites native CSV bytes. */
public final class NativeUsageCsvApiAdapter {
    public static final String VERSION="LITELLM_NATIVE_USAGE_V2";
    public static final int MAX_BYTES=4*1024*1024,MAX_ROWS=10000;
    static final List<String> COLUMNS=List.of("date","entity_id","entity_alias","api_key","key_alias","user_id","user_email","model",
        "spend","flat_cost","prompt_tokens","completion_tokens","api_requests","successful_requests","failed_requests","cache_read_input_tokens","cache_creation_input_tokens");
    private static final Pattern SECRET=Pattern.compile("(?i)(?:sk-[a-z0-9_-]{8,}|bearer\\s+|(?<![a-f0-9])[a-f0-9]{64}(?![a-f0-9]))");
    private static final Pattern DECIMAL=Pattern.compile("-?(?:0|[1-9][0-9]*)(?:\\.[0-9]+)?(?:[eE][+-]?[0-9]+)?"),INTEGER=Pattern.compile("0|[1-9][0-9]*");
    public record Request(String contractVersion,String startDate,String endDate,String grouping) {
        public Request {
            if(!VERSION.equals(contractVersion) || grouping==null || !Set.of("daily","daily_with_models").contains(grouping))throw AiJson.invalid();
            new NativeUsageContracts.Range(startDate,endDate);
        }
        public String filename(){return "organization-usage-"+startDate+"-"+endDate+"-"+grouping+".csv";}
    }
    public record File(String filename,byte[] bytes,int rows) { }
    private final LiteLlmAdminAdapter transport;
    public NativeUsageCsvApiAdapter(LiteLlmAdminAdapter transport){this.transport=transport;}
    public File read(String organization,Request request){
        if(organization==null || organization.isBlank() || organization.length()>256)throw unavailable();
        String path="/organization/daily/activity/export?organization_ids="+URLEncoder.encode(organization,StandardCharsets.UTF_8)
            +"&start_date="+request.startDate()+"&end_date="+request.endDate()+"&export_type="+request.grouping()+"&format=csv";
        LiteLlmAdminAdapter.Response response;
        try{response=transport.exportCsv(path);}catch(EnterpriseException failure){
            if("NATIVE_USAGE_EXPORT_LIMIT".equals(failure.code()))throw failure;throw unavailable();
        }
        if(response.status()!=200)throw unavailable();
        return validate(response.body(),organization,request);
    }
    static File validate(byte[] bytes,String organization,Request request){
        if(bytes==null || bytes.length==0)throw unsafe();if(bytes.length>MAX_BYTES)throw limit();
        final String csv;
        try{csv=StandardCharsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT).onUnmappableCharacter(CodingErrorAction.REPORT)
            .decode(ByteBuffer.wrap(bytes)).toString();}catch(CharacterCodingException invalid){throw unsafe();}
        // The upstream csv.writer emits CRLF and doubles quotes. Parse one bounded record at a time, including quoted commas.
        var start=LocalDate.parse(request.startDate());var end=LocalDate.parse(request.endDate());
        var fields=new ArrayList<String>();var cell=new StringBuilder();boolean quoted=false,closed=false;int records=0;
        for(int i=0;i<csv.length();i++){
            char c=csv.charAt(i);
            if(quoted){
                if(c=='"'){if(i+1<csv.length() && csv.charAt(i+1)=='"'){cell.append('"');i++;}else{quoted=false;closed=true;}}
                else cell.append(c);
                continue;
            }
            if(c=='"'){if(closed || !cell.isEmpty())throw unsafe();quoted=true;continue;}
            if(c!=',' && c!='\r'){if(closed || c=='\n')throw unsafe();cell.append(c);continue;}
            fields.add(cell.toString());cell.setLength(0);closed=false;
            if(fields.size()>COLUMNS.size())throw unsafe();
            if(c=='\r'){
                if(++i>=csv.length() || csv.charAt(i)!='\n')throw unsafe();
                if(records==0){if(!fields.equals(COLUMNS))throw unsafe();}
                else{if(records>MAX_ROWS)throw limit();validateRow(fields,organization,request.grouping(),start,end);}
                records++;fields.clear();
            }
        }
        if(quoted || closed || !cell.isEmpty() || !fields.isEmpty() || records==0)throw unsafe();
        return new File(request.filename(),bytes,records-1);
    }
    private static void validateRow(List<String> row,String organization,String grouping,LocalDate start,LocalDate end){
        if(row.size()!=COLUMNS.size() || !organization.equals(row.get(1)))throw unsafe();
        try{var date=LocalDate.parse(row.getFirst());if(!date.toString().equals(row.getFirst())
            || date.isBefore(start) || date.isAfter(end))throw unsafe();}
        catch(RuntimeException invalid){throw unsafe();}
        // Native daily/model exports include these columns with empty values. Do not strip the columns or allow Key/user detail.
        for(int i=3;i<=6;i++)if(!row.get(i).isEmpty())throw unsafe();
        if("daily".equals(grouping) && !row.get(7).isEmpty())throw unsafe();
        safeText(row.get(2));safeText(row.get(7));
        for(int i=8;i<row.size();i++){
            String number=row.get(i);if(number.length()>100 || !(i<10?DECIMAL:INTEGER).matcher(number).matches())throw unsafe();
        }
    }
    private static void safeText(String value){
        if(value.chars().anyMatch(c->Character.isISOControl(c) || c==0xfeff) || SECRET.matcher(value).find())throw unsafe();
        String first=value.stripLeading();if(!first.isEmpty() && "=+-@".indexOf(first.charAt(0))>=0)throw unsafe();
    }
    private static EnterpriseException unsafe(){return new EnterpriseException("NATIVE_USAGE_EXPORT_UNSAFE",502,"原生 CSV 内容未通过安全核验，未下载文件");}
    private static EnterpriseException limit(){return new EnterpriseException("NATIVE_USAGE_EXPORT_LIMIT",413,"原生 CSV 超过 10000 行或 4 MiB，请缩小日期范围");}
    private static EnterpriseException unavailable(){return new EnterpriseException("NATIVE_USAGE_EXPORT_UNAVAILABLE",503,"原生 CSV 来源暂不可用，可重新导出");}
}
