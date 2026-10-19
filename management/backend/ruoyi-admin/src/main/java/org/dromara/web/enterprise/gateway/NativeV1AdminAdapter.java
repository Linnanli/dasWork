package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.integration.AiJson;
import java.math.BigDecimal;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.time.*;
import java.time.format.DateTimeFormatter;
import java.util.*;
import static org.dromara.web.enterprise.gateway.NativeV1Contracts.*;

/** Thin core 1.106.0 / enterprise 0.1.76 API adapter. No inference, native DB access or local money accounting. */
public final class NativeV1AdminAdapter {
    public record BudgetObservation(Subject subject,String nativeId,String budgetId,BigDecimal limit,Instant resetAt,String duration,
                                    BigDecimal spend,Presence spendPresence,Instant asOf) { }
    public record DiagnosticKeyObservation(LiteLlmAdminAdapter.NativeKey key,BigDecimal maxBudget,BigDecimal spend) { }
    /** Raw native spend is not a verified CNY amount or a Provider settlement. */
    public record DiagnosticSpendLog(String requestId,String litellmCallId,String keyFingerprint,
                                     String deploymentId,String route,BigDecimal rawSpend,
                                     String currencyEvidence,Instant startedAt,Instant endedAt,
                                     String status,Instant observedAt) { }
    private static final DateTimeFormatter SPEND_DATE=DateTimeFormatter.ofPattern("uuuu-MM-dd HH:mm:ss").withZone(ZoneOffset.UTC);
    private final LiteLlmAdminAdapter transport;private final Clock clock;
    public NativeV1AdminAdapter(LiteLlmAdminAdapter transport,AiJson json,Clock clock){this.transport=Objects.requireNonNull(transport);Objects.requireNonNull(json);this.clock=Objects.requireNonNull(clock);}

    /** Caller commits a single-send intent first. Response loss is UNKNOWN; never retry this create. */
    public void createBudget(String id,BigDecimal limit,Subject subject){
        createBudget(id,limit,subject,clock.instant());
    }
    public void createBudget(String id,BigDecimal limit,Subject subject,Instant intentTime){
        var body=budgetInitialization(id,limit,subject,intentTime);if(!nextReset(intentTime).isAfter(clock.instant()))throw unknown();
        request("POST","/budget/new",body);verifyBudget(id,limit,nextReset(intentTime));
    }
    public void verifyBudget(String id,BigDecimal limit,Instant reset){nativeId(id);verifyCycle(budget(id),limit,reset);if(!reset.isAfter(clock.instant()))throw unknown();}
    public void createOrganization(String organizationId,String budgetId){
        nativeId(organizationId);nativeId(budgetId);
        request("POST","/organization/new",Map.of("organization_id",organizationId,"organization_alias",organizationId,"budget_id",budgetId));
        if(!budgetId.equals(observeBudget(Subject.ORGANIZATION,organizationId).budgetId()))throw unknown();
    }
    /** Check before claiming Tag creation: the pinned endpoint requires an initialized Router, even for a tag without models. */
    public void requireDepartmentManagementReady(){
        try {if(!(map(request("GET","/model/info",null)).get("data") instanceof List<?>))throw unknown();}
        catch(EnterpriseException unavailable){throw new EnterpriseException("NATIVE_MANAGEMENT_NOT_READY",503,"原生部门管理前置条件尚未核验");}
    }
    public void createDepartment(String tag,String budgetId){
        nativeId(tag);nativeId(budgetId);request("POST","/tag/new",Map.of("name",tag,"budget_id",budgetId));
        if(!budgetId.equals(observeBudget(Subject.DEPARTMENT,tag).budgetId()))throw unknown();
    }
    public void createUser(String userId){
        nativeId(userId);var body=new LinkedHashMap<String,Object>();body.put("user_id",userId);body.put("max_budget",null);body.put("budget_duration","1mo");
        body.put("auto_create_key",false);body.put("send_invite_email",false);body.put("user_role","internal_user");request("POST","/user/new",body);
        var observed=observeBudget(Subject.USER,userId);if(observed.limit()!=null || !"1mo".equals(observed.duration()) || !observed.resetAt().equals(nextReset(clock.instant())))throw unknown();
    }
    public void createTeam(String teamId,String organizationId){
        nativeId(teamId);nativeId(organizationId);request("POST","/team/new",Map.of("team_id",teamId,"team_alias",teamId,"organization_id",organizationId));
        verifyTeam(teamId,organizationId);
    }
    public void verifyTeam(String teamId,String organizationId){
        nativeId(teamId);nativeId(organizationId);var row=map(map(request("GET","/team/info?team_id="+teamId,null)).get("team_info"));
        if(!teamId.equals(row.get("team_id")) || !organizationId.equals(row.get("organization_id")) || row.get("max_budget")!=null)throw unknown();
    }
    /** A deployment-provisioned diagnostic user must remain separate from ordinary users and carry no user-wide cap. */
    public void verifyDiagnosticUser(String userId,String organizationId,String teamId) {
        nativeId(userId);nativeId(organizationId);nativeId(teamId);
        var row=map(map(request("GET","/user/info?user_id="+userId,null)).get("user_info"));
        if(!userId.equals(row.get("user_id")) || !organizationId.equals(row.get("organization_id"))
            || !teamId.equals(row.get("team_id")) || !"internal_user".equals(row.get("user_role"))
            || row.get("max_budget")!=null)throw unknown();
        Object teams=row.get("teams");
        if(teams!=null && !List.of(teamId).equals(teams))throw unknown();
    }
    /** Entity-specific endpoints retain native cache invalidation. Readback is local evidence, never a worker-wide ACK. */
    public BudgetObservation adjustBudget(String id,BudgetChange change){
        var before=observeBudget(change.subject(),id);
        sendBudgetAdjustment(id,change,before.resetAt());
        var after=observeBudget(change.subject(),id);
        if(!Objects.equals(before.budgetId(),after.budgetId()) || !before.resetAt().equals(after.resetAt()) || !before.duration().equals(after.duration())
            || !sameAmount(change.amount(),after.limit()) || before.spend()!=null && (after.spend()==null || after.spend().compareTo(before.spend())<0))throw unknown();
        return after;
    }
    /** Caller has already durably claimed this exact write; this method performs one entity update and no read or retry. */
    public void sendBudgetAdjustment(String id,BudgetChange change,Instant expectedReset){
        if(change==null || expectedReset==null || !expectedReset.isAfter(clock.instant()))throw unknown();
        String path=switch(change.subject()){case ORGANIZATION->"/organization/update";case DEPARTMENT->"/tag/update";case USER->"/user/update";};
        request(change.subject()==Subject.ORGANIZATION?"PATCH":"POST",path,budgetAdjustment(id,change));
    }
    public BudgetObservation observeBudget(Subject subject,String id){
        nativeId(id);if(subject==null)throw AiJson.invalid();Map<String,Object> entity,cycle;String budgetId;
        switch(subject){
            case ORGANIZATION -> {
                entity=map(request("GET","/organization/info?organization_id="+id,null));if(!id.equals(entity.get("organization_id")))throw unknown();
                budgetId=text(entity.get("budget_id"));var nested=map(entity.get("litellm_budget_table"));if(!budgetId.equals(nested.get("budget_id")))throw unknown();
                // Organization response filters server-managed reset fields; /budget/info retains the full linked row.
                cycle=budget(budgetId);if(!sameAmount(decimal(nested.get("max_budget")),decimal(cycle.get("max_budget")))
                    || !Objects.equals(nested.get("budget_duration"),cycle.get("budget_duration")))throw unknown();
            }
            case DEPARTMENT -> {
                var root=map(request("POST","/tag/info",Map.of("names",List.of(id))));if(root.size()!=1)throw unknown();entity=map(root.get(id));
                if(!id.equals(entity.get("name")))throw unknown();cycle=map(entity.get("litellm_budget_table"));budgetId=text(cycle.get("budget_id"));
            }
            case USER -> {entity=map(map(request("GET","/user/info?user_id="+id,null)).get("user_info"));if(!id.equals(entity.get("user_id")))throw unknown();cycle=entity;budgetId=null;}
            default -> throw AiJson.invalid();
        }
        var spend=subject==Subject.DEPARTMENT?null:decimal(entity.get("spend"));
        return new BudgetObservation(subject,id,budgetId,decimal(cycle.get("max_budget")),instant(cycle.get("budget_reset_at")),text(cycle.get("budget_duration")),
            spend,spend==null?Presence.SOURCE_UNAVAILABLE:Presence.KNOWN,clock.instant());
    }
    private Map<String,Object> budget(String id){
        var result=request("POST","/budget/info",Map.of("budgets",List.of(id)));
        if(!(result instanceof List<?> rows) || rows.size()!=1)throw unknown();var row=map(rows.getFirst());if(!id.equals(row.get("budget_id")))throw unknown();return row;
    }
    private static void verifyCycle(Map<String,Object> row,BigDecimal limit,Instant reset){
        if(!sameAmount(limit,decimal(row.get("max_budget"))) || !"1mo".equals(row.get("budget_duration")) || !reset.equals(instant(row.get("budget_reset_at"))))throw unknown();
    }
    public void generate(KeySpecification spec,LiteLlmAdminAdapter.KeyConsumer consumer){
        if(spec==null || consumer==null)throw AiJson.invalid();
        var response=exchange("POST","/key/generate",NativeProtocolJson.write(spec.generateBody()));char[] material=null;
        try {
            if(response.status()!=200)throw unknown();var body=map(decode(response.body()));String key=text(body.get("key"));
            if(!key.matches("sk-[A-Za-z0-9_-]{16,256}"))throw unknown();material=key.toCharArray();
            String fingerprint=org.dromara.web.enterprise.integration.AiContentHash.sha256(key.getBytes(StandardCharsets.UTF_8));var found=lookup(spec).orElseThrow(NativeV1AdminAdapter::unknown);
            if(!fingerprint.equals(found.fingerprint()) || !found.expiresAt().isAfter(clock.instant()))throw unknown();consumer.accept(found,material);
        }finally{if(material!=null)Arrays.fill(material,'\0');Arrays.fill(response.body(),(byte)0);}
    }
    /** Fixed-source /key/list uses UserAPIKeyAuth.org_id; generation accepts organization_id. */
    public Optional<LiteLlmAdminAdapter.NativeKey> lookup(KeySpecification spec){
        if(spec==null)throw AiJson.invalid();var root=map(request("GET","/key/list?key_alias="+spec.alias()+"&substring_matching=false&return_full_object=true&page=1&size=2",null));
        if(!(root.get("keys") instanceof List<?> keys) || number(root.get("total_count"))!=keys.size() || keys.size()>1 || number(root.get("current_page"))!=1)throw unknown();
        if(keys.isEmpty())return Optional.empty();var row=map(keys.getFirst());String fingerprint=text(row.get("token"));var binding=spec.binding();
        if(!fingerprint.matches("[0-9a-f]{64}") || !spec.alias().equals(row.get("key_alias")) || !List.of(spec.route()).equals(row.get("models"))
            || !sameSet(spec.endpoints(),row.get("allowed_routes")) || !binding.userId().equals(row.get("user_id")) || !binding.teamId().equals(row.get("team_id"))
            || !binding.organizationId().equals(row.get("org_id")) || row.get("organization_id")!=null || row.get("project_id")!=null || Boolean.TRUE.equals(row.get("blocked")) || Boolean.TRUE.equals(row.get("auto_rotate"))
            || !empty(row.get("aliases")) || !empty(row.get("config")) || !empty(row.get("permissions")) || !empty(row.get("router_settings")))throw unknown();
        var metadata=map(row.get("metadata"));var expected=spec.metadata();if(!metadata.keySet().equals(expected.keySet()))throw unknown();
        for(var entry:expected.entrySet()){
            Object actual=metadata.get(entry.getKey());if(entry.getValue() instanceof Number value){if(number(actual)!=value.longValue())throw unknown();}
            else if(!entry.getValue().equals(actual))throw unknown();
        }
        Instant expires=instant(row.get("expires"));if(expires.isAfter(clock.instant().plusSeconds(310)))throw unknown();
        return Optional.of(new LiteLlmAdminAdapter.NativeKey(fingerprint,spec.alias(),expires));
    }
    public boolean delete(KeySpecification spec,String fingerprint){
        if(fingerprint==null || !fingerprint.matches("[0-9a-f]{64}"))throw AiJson.invalid();
        var old=lookup(spec);if(old.isEmpty())return true;if(!fingerprint.equals(old.get().fingerprint()))throw unknown();
        var row=map(request("POST","/key/delete",Map.of("keys",List.of(fingerprint))));if(!List.of(fingerprint).equals(row.get("deleted_keys")))throw unknown();return lookup(spec).isEmpty();
    }
    /** The caller must durably claim the single issuance before calling this method. No response-loss retry is safe. */
    public void generateDiagnostic(NativeDiagnosticKeyContract.Specification spec,LiteLlmAdminAdapter.KeyConsumer consumer){
        if(spec==null || consumer==null)throw AiJson.invalid();
        if(spec.protocol()!=LiteLlmAdminAdapter.Protocol.RESPONSES)
            throw new EnterpriseException("NATIVE_DIAGNOSTIC_PROTOCOL_UNSUPPORTED",409,"新诊断 Key 只允许 Responses 路由");
        var body=spec.generateBody(clock.instant());
        var response=exchange("POST","/key/generate",NativeProtocolJson.write(body));char[] material=null;
        try {
            if(response.status()!=200)throw unknown();String key=text(map(decode(response.body())).get("key"));
            if(!key.matches("sk-[A-Za-z0-9_-]{16,256}"))throw unknown();material=key.toCharArray();
            String fingerprint=org.dromara.web.enterprise.integration.AiContentHash.sha256(key.getBytes(StandardCharsets.UTF_8));
            var observed=observeDiagnostic(spec).orElseThrow(NativeV1AdminAdapter::unknown);
            if(!fingerprint.equals(observed.key().fingerprint()) || !observed.key().expiresAt().isAfter(clock.instant()))throw unknown();
            consumer.accept(observed.key(),material);
        }finally{if(material!=null)Arrays.fill(material,'\0');Arrays.fill(response.body(),(byte)0);}
    }
    /** Exact alias, independent purpose, organization ancestry, native lifetime cap and spend readback. */
    public Optional<DiagnosticKeyObservation> observeDiagnostic(NativeDiagnosticKeyContract.Specification spec){
        if(spec==null)throw AiJson.invalid();
        var root=map(request("GET","/key/list?key_alias="+spec.alias()+"&substring_matching=false&return_full_object=true&page=1&size=2",null));
        if(!(root.get("keys") instanceof List<?> keys) || number(root.get("total_count"))!=keys.size() || keys.size()>1 || number(root.get("current_page"))!=1)throw unknown();
        if(keys.isEmpty())return Optional.empty();var row=map(keys.getFirst());var subject=spec.diagnosticSubject();
        String fingerprint=text(row.get("token"));
        if(!fingerprint.matches("[0-9a-f]{64}") || !spec.alias().equals(row.get("key_alias")) || !List.of(spec.route()).equals(row.get("models"))
            || !sameSet(spec.endpoints(),row.get("allowed_routes")) || !subject.userId().equals(row.get("user_id"))
            || !subject.teamId().equals(row.get("team_id")) || !subject.organizationId().equals(row.get("org_id"))
            || row.get("organization_id")!=null || row.get("project_id")!=null || row.get("budget_id")!=null || row.get("budget_duration")!=null
            || Boolean.TRUE.equals(row.get("blocked")) || Boolean.TRUE.equals(row.get("auto_rotate"))
            || !empty(row.get("aliases")) || !empty(row.get("config")) || !empty(row.get("permissions")) || !empty(row.get("router_settings")))throw unknown();
        var metadata=map(row.get("metadata"));var expected=spec.metadata();if(!metadata.keySet().equals(expected.keySet()))throw unknown();
        for(var entry:expected.entrySet()){
            Object actual=metadata.get(entry.getKey());if(entry.getValue() instanceof Number value){if(number(actual)!=value.longValue())throw unknown();}
            else if(!entry.getValue().equals(actual))throw unknown();
        }
        BigDecimal budget=decimal(row.get("max_budget")),spend=decimal(row.get("spend"));
        if(budget==null || budget.compareTo(spec.maxBudget())!=0 || spend==null || spend.signum()<0)throw unknown();
        Instant expires=instant(row.get("expires"));if(expires.isAfter(spec.expiresAt()))throw unknown();
        return Optional.of(new DiagnosticKeyObservation(new LiteLlmAdminAdapter.NativeKey(fingerprint,spec.alias(),expires),budget,spend));
    }
    /** Delete only the verified diagnostic Key; a missing or ambiguous native result remains pending cleanup. */
    public boolean deleteDiagnostic(NativeDiagnosticKeyContract.Specification spec,String fingerprint){
        if(fingerprint==null || !fingerprint.matches("[0-9a-f]{64}"))throw AiJson.invalid();
        var old=observeDiagnostic(spec);if(old.isEmpty())return true;if(!fingerprint.equals(old.get().key().fingerprint()))throw unknown();
        var row=map(request("POST","/key/delete",Map.of("keys",List.of(fingerprint))));
        if(!List.of(fingerprint).equals(row.get("deleted_keys")))throw unknown();return observeDiagnostic(spec).isEmpty();
    }
    /** Read one fixed-source /spend/logs/v2 row by independently bound Key, deployment, route and native request ID. */
    public Optional<DiagnosticSpendLog> observeDiagnosticSpendLog(NativeDiagnosticKeyContract.Specification spec,
            String fingerprint,String deploymentId,String nativeRequestId){
        return observeDiagnosticSpendLog(spec,fingerprint,deploymentId,nativeRequestId,false);
    }
    /**
     * The caller must already have an independently confirmed native call claim. The managed
     * Responses wrapper replaces client x-litellm-call-id with that claim's logicalRequestId.
     * This readback does not itself establish claim ownership, completion or settlement.
     */
    public Optional<DiagnosticSpendLog> observeDiagnosticSpendByPolicyCallId(NativeDiagnosticKeyContract.Specification spec,
            String fingerprint,String deploymentId,String policyCallId){
        if(policyCallId==null || !AiJson.uuid(policyCallId).toString().equals(policyCallId)
            || spec==null || spec.protocol()!=LiteLlmAdminAdapter.Protocol.RESPONSES)throw AiJson.invalid();
        return observeDiagnosticSpendLog(spec,fingerprint,deploymentId,policyCallId,true);
    }
    private Optional<DiagnosticSpendLog> observeDiagnosticSpendLog(NativeDiagnosticKeyContract.Specification spec,
            String fingerprint,String deploymentId,String lookupId,boolean policyCallId){
        if(spec==null || fingerprint==null || !fingerprint.matches("[0-9a-f]{64}")
            || deploymentId==null || !deploymentId.matches("[0-9a-fA-F-]{36}")
            || lookupId==null || !lookupId.matches("[A-Za-z0-9._:-]{1,256}"))throw AiJson.invalid();
        AiJson.uuid(deploymentId);
        String path="/spend/logs/v2?start_date="+query(SPEND_DATE.format(spec.expiresAt().minusSeconds(300)))
            +"&end_date="+query(SPEND_DATE.format(spec.expiresAt().plusSeconds(1)))
            +"&api_key="+fingerprint+"&request_id="+query(lookupId)
            +"&model_id="+query(deploymentId)+"&model_group="+query(spec.route())+"&page=1&page_size=2";
        var root=map(request("GET",path,null));
        if(!(root.get("data") instanceof List<?> rows) || number(root.get("total"))!=rows.size()
            || rows.size()>1 || number(root.get("page"))!=1 || number(root.get("page_size"))!=2
            || number(root.get("total_pages"))!=(rows.isEmpty()?0:1)
            || !Boolean.FALSE.equals(root.get("total_is_capped")))throw unknown();
        if(rows.isEmpty())return Optional.empty();
        var row=map(rows.getFirst());
        if(!(row.get("request_id") instanceof String requestId)
            || !requestId.matches("[A-Za-z0-9._:-]{1,256}"))throw unknown();
        String litellmCallId=row.get("litellm_call_id")==null?null:text(row.get("litellm_call_id"));
        if(!(policyCallId ? lookupId.equals(litellmCallId) : lookupId.equals(requestId))
            || !fingerprint.equals(row.get("api_key")) || !deploymentId.equals(row.get("model_id"))
            || !spec.route().equals(row.get("model_group"))
            || row.get("user")!=null && !spec.diagnosticSubject().userId().equals(row.get("user"))
            || row.get("team_id")!=null && !spec.diagnosticSubject().teamId().equals(row.get("team_id"))
            || row.get("organization_id")!=null && !spec.diagnosticSubject().organizationId().equals(row.get("organization_id")))throw unknown();
        BigDecimal spend=decimal(row.get("spend"));
        Instant start=spendInstant(row.get("startTime")),end=spendInstant(row.get("endTime"));
        if(spend==null || spend.signum()<0 || start.isBefore(spec.expiresAt().minusSeconds(300))
            || start.isAfter(spec.expiresAt().plusSeconds(1)) || end.isBefore(start))throw unknown();
        String status=row.get("status")==null?null:text(row.get("status"));
        return Optional.of(new DiagnosticSpendLog(requestId,litellmCallId,fingerprint,deploymentId,
            spec.route(),spend,"UNVERIFIED",start,end,status,clock.instant()));
    }
    private static String query(String value){return URLEncoder.encode(value,StandardCharsets.UTF_8);}
    /** The pinned PostgreSQL spend-log timestamp is timezone-free and the query interprets it as UTC. */
    private static Instant spendInstant(Object value){
        String source=text(value);
        try{return OffsetDateTime.parse(source).toInstant();}
        catch(RuntimeException noOffset){try{return LocalDateTime.parse(source).toInstant(ZoneOffset.UTC);}
            catch(RuntimeException malformed){throw unknown();}}
    }
    private LiteLlmAdminAdapter.Response exchange(String method,String path,String body){
        try{return transport.exchange(method,path,body);}catch(EnterpriseException unavailable){throw unknown();}
    }
    private Object request(String method,String path,Map<String,?> body){
        var response=exchange(method,path,body==null?null:NativeProtocolJson.write(body));
        try {if(response.status()!=200)throw unknown();return decode(response.body());}
        catch(RuntimeException unavailable){throw unknown();}finally{Arrays.fill(response.body(),(byte)0);}
    }
    private static Object decode(byte[] body){
        try{return NativeProtocolJson.read(body);}catch(RuntimeException unavailable){throw unknown();}
    }
    @SuppressWarnings("unchecked") private static Map<String,Object> map(Object value){if(value instanceof Map<?,?> row)return (Map<String,Object>)row;throw unknown();}
    private static String text(Object value){if(value instanceof String text && !text.isEmpty())return text;throw unknown();}
    private static long number(Object value){if(value instanceof Integer || value instanceof Long)return ((Number)value).longValue();throw unknown();}
    private static BigDecimal decimal(Object value){if(value==null)return null;if(!(value instanceof Number))throw unknown();try{return new BigDecimal(value.toString());}catch(NumberFormatException failure){throw unknown();}}
    private static Instant instant(Object value){try{return OffsetDateTime.parse(text(value)).toInstant();}catch(RuntimeException invalid){throw unknown();}}
    private static boolean sameAmount(BigDecimal a,BigDecimal b){return a==null?b==null:b!=null && a.compareTo(b)==0;}
    private static boolean sameSet(List<String> expected,Object actual){return actual instanceof List<?> rows && expected.size()==rows.size() && new HashSet<>(expected).equals(new HashSet<>(rows));}
    private static boolean empty(Object value){return value==null || value instanceof Map<?,?> row && row.isEmpty();}
    private static EnterpriseException unknown(){return new EnterpriseException("NATIVE_RESULT_UNKNOWN",503,"原生结果尚未核验，不能重复发送写入");}
}
