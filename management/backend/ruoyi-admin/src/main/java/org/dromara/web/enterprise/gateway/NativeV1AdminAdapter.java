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
    /** Management readback only; it is not evidence that every serving worker has invalidated its auth cache. */
    public record TeamModelAccessObservation(String teamId,String organizationId,List<String> routes,boolean blocked,Instant observedAt) { }
    /** Fresh native management read on one challenged process; not an authentication cache or fleet acknowledgement. */
    public record ProcessTeamModelAccessObservation(String processId,TeamModelAccessObservation observation) { }
    /** Snapshot of the native cache-first Team getter used by authentication on one challenged process. */
    public record ProcessTeamAuthenticationObservation(String processId,TeamModelAccessObservation observation) { }
    public record KeyModelAccessObservation(LiteLlmAdminAdapter.NativeKey key,boolean blocked,Instant observedAt) { }
    /** Original native handler response, not current Team readback or complete cache/fleet effectiveness. */
    public record TeamWriteReceipt(String state,Integer nativeStatus,Instant observedAt) {
        public boolean succeeded(){return "SUCCEEDED".equals(state)&&Integer.valueOf(200).equals(nativeStatus);}
    }
    /** Raw native spend is not a verified CNY amount or a Provider settlement. */
    public record SpendLog(String requestId,String litellmCallId,String keyFingerprint,
                                     String deploymentId,String route,BigDecimal rawSpend,
                                     String currencyEvidence,Instant startedAt,Instant endedAt,
                                     String status,Instant observedAt,Long requestDurationMs) { }
    private static final DateTimeFormatter SPEND_DATE=DateTimeFormatter.ofPattern("uuuu-MM-dd HH:mm:ss").withZone(ZoneOffset.UTC);
    private static final Map<String,String> TEAM_AUTH_SOURCES=Map.of(
        "litellm.proxy.auth.user_api_key_auth","8732740945bb66c5714a7e577f7d8f07a549045a2d45aeb2897bd44323763fd1",
        "litellm.proxy.auth.auth_checks","3f9642afda18c5f141a8c1fa2fdf87ccca34daaf4ffebaa7d209731a820ef2ff",
        "litellm.proxy.common_utils.user_api_key_cache","b40dc6b5fa8f4b9bf943f1d71e741ea39dd0746914ef84e6ace91ef24cc2e43b",
        "litellm.caching.dual_cache","e309b4ecb25eced502a205bbb8c499f2015a1e82191e115d7319bf2fdc990188");
    private final LiteLlmAdminAdapter transport;private final Clock clock;
    public NativeV1AdminAdapter(LiteLlmAdminAdapter transport,AiJson json,Clock clock){this.transport=Objects.requireNonNull(transport);Objects.requireNonNull(json);this.clock=Objects.requireNonNull(clock);}
    /** Non-secret identity of the configured native management channel, without a network request. */
    public String channelDigest(){return transport.channelDigest();}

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
    /** Caller durably owns this update first. Lost responses remain unknown and are not retried here. */
    public TeamModelAccessObservation updateTeamModelAccess(NativeModelAccessContract.TeamScope scope){
        if(scope==null)throw AiJson.invalid();observeTeamModelAccess(scope.teamId(),scope.organizationId());
        sendTeamModelAccess(scope);
        var observed=observeTeamModelAccess(scope.teamId(),scope.organizationId());
        if(observed.blocked()!=scope.blocked() || !scope.blocked()&&!observed.routes().equals(scope.routes()))throw unknown();
        return observed;
    }
    /** Exactly one POST after a durable claim. Return means write ACK only; readback and fleet adoption are separate. */
    public void sendTeamModelAccess(NativeModelAccessContract.TeamScope scope){
        if(scope==null)throw AiJson.invalid();request("POST","/team/update",scope.updateBody());
    }
    /** Probe the reviewed recovery capability before permanently claiming a write; no legacy POST fallback. */
    public String teamPermissionWriterProcess(){
        String challenge=UUID.randomUUID().toString();
        var row=map(request("POST","/daswork/native-team-permission:ready",Map.of("schemaVersion",1,"requestId",challenge)));
        if(!row.keySet().equals(Set.of("schemaVersion","profile","requestId","processId","state","observedAt"))
            || !Integer.valueOf(1).equals(row.get("schemaVersion")) || !"DASWORK_NATIVE_TEAM_WRITE_V1".equals(row.get("profile"))
            || !challenge.equals(row.get("requestId")) || !"READY".equals(row.get("state")))throw unknown();
        freshTeamReceipt(row.get("observedAt"));return AiJson.uuid(text(row.get("processId"))).toString();
    }
    /** One private POST dispatches the native handler once; the process retains its original result for queries. */
    public void sendTrackedTeamModelAccess(String process,String intent,String token,NativeModelAccessContract.TeamScope scope){
        if(!trackedTeamWrite(":write",process,intent,token,scope).succeeded())throw unknown();
    }
    /** A query can recover the original response only on its original process; it never retries a native update. */
    public TeamWriteReceipt observeTrackedTeamModelAccess(String process,String intent,String token,NativeModelAccessContract.TeamScope scope){
        return trackedTeamWrite(":observe",process,intent,token,scope);
    }
    private TeamWriteReceipt trackedTeamWrite(String action,String process,String intent,String token,NativeModelAccessContract.TeamScope scope){
        process=AiJson.uuid(process).toString();intent=AiJson.uuid(intent).toString();token=AiJson.uuid(token).toString();if(scope==null)throw AiJson.invalid();
        var target=new TreeMap<String,Object>();target.put("teamId",scope.teamId());target.put("organizationId",scope.organizationId());target.put("routes",scope.routes());
        String digest=org.dromara.web.enterprise.integration.AiContentHash.sha256(NativeProtocolJson.write(target).getBytes(StandardCharsets.UTF_8));
        String challenge=UUID.randomUUID().toString();
        var row=map(request("POST","/daswork/native-team-permission"+action,Map.of("schemaVersion",1,"requestId",challenge,
            "expectedProcessId",process,"intentId",intent,"sendToken",token,"scope",target)));
        if(!row.keySet().equals(Set.of("schemaVersion","profile","requestId","processId","intentId","sendToken","scopeDigest","state","nativeStatus","observedAt"))
            || !Integer.valueOf(1).equals(row.get("schemaVersion")) || !"DASWORK_NATIVE_TEAM_WRITE_V1".equals(row.get("profile"))
            || !challenge.equals(row.get("requestId")) || !process.equals(row.get("processId")) || !intent.equals(row.get("intentId"))
            || !token.equals(row.get("sendToken")) || !digest.equals(row.get("scopeDigest")))throw unknown();
        String state=text(row.get("state"));if(!Set.of("NOT_FOUND","RUNNING","SUCCEEDED","UNKNOWN").contains(state))throw unknown();
        Integer status=row.get("nativeStatus")==null?null:Math.toIntExact(number(row.get("nativeStatus")));
        if(status!=null&&(status<100||status>599) || "SUCCEEDED".equals(state)&&!Integer.valueOf(200).equals(status)
            || Set.of("NOT_FOUND","RUNNING").contains(state)&&status!=null)throw unknown();
        return new TeamWriteReceipt(state,status,freshTeamReceipt(row.get("observedAt")));
    }
    private Instant freshTeamReceipt(Object value){
        Instant at=instant(value);if(at.isBefore(clock.instant().minusSeconds(30)) || at.isAfter(clock.instant().plusSeconds(5)))throw unknown();return at;
    }
    /** Reject foreign ownership, duplicate budgets, aliases and access groups that can broaden the projection. */
    public TeamModelAccessObservation observeTeamModelAccess(String teamId,String organizationId){
        nativeId(teamId);nativeId(organizationId);
        return teamModelAccess(map(request("GET","/team/info?team_id="+teamId,null)),teamId,organizationId,clock.instant());
    }
    /** A restarted or different worker must reject the original expected process; no unbound GET fallback. */
    public ProcessTeamModelAccessObservation observeProcessTeamModelAccess(String process,String teamId,String organizationId){
        process=AiJson.uuid(process).toString();nativeId(teamId);nativeId(organizationId);String challenge=UUID.randomUUID().toString();
        var row=map(request("POST","/daswork/native-team-permission:read",Map.of("schemaVersion",1,"requestId",challenge,
            "expectedProcessId",process,"teamId",teamId,"organizationId",organizationId)));
        if(!row.keySet().equals(Set.of("schemaVersion","profile","requestId","processId","teamInfo","teamModelAliases","observedAt"))
            || !Integer.valueOf(1).equals(row.get("schemaVersion")) || !"DASWORK_NATIVE_TEAM_READ_V1".equals(row.get("profile"))
            || !challenge.equals(row.get("requestId")) || !process.equals(row.get("processId")))throw unknown();
        Instant at=freshTeamReceipt(row.get("observedAt"));var root=new HashMap<String,Object>();
        root.put("team_info",row.get("teamInfo"));root.put("team_model_aliases",row.get("teamModelAliases"));
        return new ProcessTeamModelAccessObservation(process,teamModelAccess(root,teamId,organizationId,at));
    }
    /** Does not force a cache refresh or rerun full authentication/budget hooks; no management-read fallback. */
    public ProcessTeamAuthenticationObservation observeProcessTeamAuthentication(String process,String teamId,String organizationId,Duration timeout){
        process=AiJson.uuid(process).toString();nativeId(teamId);nativeId(organizationId);
        if(timeout==null || timeout.isZero() || timeout.isNegative() || timeout.compareTo(Duration.ofSeconds(10))>0)throw AiJson.invalid();
        String challenge=UUID.randomUUID().toString();
        var row=map(request("POST","/daswork/native-team-permission:auth-object",Map.of("schemaVersion",1,"requestId",challenge,
            "expectedProcessId",process,"teamId",teamId,"organizationId",organizationId),timeout));
        if(!row.keySet().equals(Set.of("schemaVersion","profile","requestId","processId","teamInfo","teamModelAliases","nativeSources","observedAt"))
            || !Integer.valueOf(1).equals(row.get("schemaVersion")) || !"DASWORK_NATIVE_TEAM_AUTH_OBJECT_V1".equals(row.get("profile"))
            || !challenge.equals(row.get("requestId")) || !process.equals(row.get("processId"))
            || !TEAM_AUTH_SOURCES.equals(row.get("nativeSources")))throw unknown();
        Instant at=freshTeamReceipt(row.get("observedAt"));var root=new HashMap<String,Object>();
        root.put("team_info",row.get("teamInfo"));root.put("team_model_aliases",row.get("teamModelAliases"));
        return new ProcessTeamAuthenticationObservation(process,teamModelAccess(root,teamId,organizationId,at));
    }
    private TeamModelAccessObservation teamModelAccess(Map<String,Object> root,String teamId,String organizationId,Instant at){
        var row=map(root.get("team_info"));
        if(!teamId.equals(row.get("team_id")) || !organizationId.equals(row.get("organization_id")) || row.get("max_budget")!=null
            || row.get("model_id")!=null || !emptyList(row.get("access_group_ids")) || !empty(row.get("model_aliases"))
            || !empty(root.get("team_model_aliases")) || row.get("blocked")!=null&&!(row.get("blocked") instanceof Boolean)
            || !(row.get("models") instanceof List<?> routes))throw unknown();
        List<String> checked=new ArrayList<>();
        for(Object route:routes){if(!(route instanceof String value))throw unknown();
            try{NativeModelAccessContract.route(value);}catch(EnterpriseException invalid){throw unknown();}checked.add(value);}
        if(new HashSet<>(checked).size()!=checked.size())throw unknown();
        return new TeamModelAccessObservation(teamId,organizationId,checked.stream().sorted().toList(),Boolean.TRUE.equals(row.get("blocked")),at);
    }
    /** A deployment-provisioned diagnostic user must remain separate from ordinary users and carry no user-wide cap. */
    public void verifyDiagnosticUser(String userId,String organizationId,String teamId) {
        nativeId(userId);nativeId(organizationId);nativeId(teamId);
        var row=map(map(request("GET","/user/info?user_id="+userId,null)).get("user_info"));
        if(!userId.equals(row.get("user_id")) || !"internal_user".equals(row.get("user_role"))
            || row.get("max_budget")!=null || !List.of(teamId).equals(row.get("teams"))
            || row.get("organization_id")!=null && !organizationId.equals(row.get("organization_id"))
            || row.get("team_id")!=null && !teamId.equals(row.get("team_id")))throw unknown();
        // Pinned /user/new writes organization membership, not the nullable legacy organization_id column.
        var organization=map(request("GET","/organization/info?organization_id="+organizationId,null));
        if(!organizationId.equals(organization.get("organization_id"))
            || !(organization.get("members") instanceof List<?> members))throw unknown();
        var matching=members.stream().map(NativeV1AdminAdapter::map).filter(member->userId.equals(member.get("user_id"))).toList();
        if(matching.size()!=1 || !organizationId.equals(matching.getFirst().get("organization_id"))
            || !"internal_user".equals(matching.getFirst().get("user_role")))throw unknown();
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
    /** One native create attempt. The caller must persist issuance ownership before sending it. */
    public void generateSession(NativeSessionKeyContract.Specification spec,LiteLlmAdminAdapter.KeyConsumer consumer){
        if(spec==null || consumer==null)throw AiJson.invalid();
        var response=exchange("POST","/key/generate",NativeProtocolJson.write(spec.generateBody()));char[] material=null;
        try {
            if(response.status()!=200)throw unknown();var body=map(decode(response.body()));String key=text(body.get("key"));
            if(!key.matches("sk-[A-Za-z0-9_-]{16,256}"))throw unknown();material=key.toCharArray();
            String fingerprint=org.dromara.web.enterprise.integration.AiContentHash.sha256(key.getBytes(StandardCharsets.UTF_8));
            var found=lookupSession(spec).orElseThrow(NativeV1AdminAdapter::unknown);
            if(!fingerprint.equals(found.fingerprint()) || !found.expiresAt().isAfter(clock.instant()))throw unknown();
            consumer.accept(found,material);
        }finally{if(material!=null)Arrays.fill(material,'\0');Arrays.fill(response.body(),(byte)0);}
    }
    /** Read-only recovery uses the original alias and returns the native expiry, including for blocked/expired keys. */
    public Optional<LiteLlmAdminAdapter.NativeKey> lookupSession(NativeSessionKeyContract.Specification spec){
        return readSessionAccess(spec).map(observation->{if(!observation.matches(spec))throw unknown();return observation.key();});
    }
    /** Native management facts, still independent from serving-worker authentication cache adoption. */
    public record SessionAccessObservation(LiteLlmAdminAdapter.NativeKey key,KeyBinding binding,List<String> routes,boolean blocked,Instant observedAt){
        public SessionAccessObservation {routes=List.copyOf(routes);}
        public boolean matches(NativeSessionKeyContract.Specification spec){
            return binding.equals(spec.binding())&&routes.equals(spec.routes())&&blocked==spec.blocked();
        }
    }
    public Optional<SessionAccessObservation> observeSessionAccess(NativeSessionKeyContract.AccessUpdate update){
        if(update==null)throw AiJson.invalid();var found=readSessionAccess(update.original());
        if(found.isPresent()&&!update.key().equals(found.get().key()))throw unknown();return found;
    }
    /** Exact original identity/expiry, allowing already-committed authorization changes. Never recreates a Key. */
    public boolean deleteSession(NativeSessionKeyContract.Specification original,LiteLlmAdminAdapter.NativeKey key){
        if(original==null||key==null||!original.alias().equals(key.alias())||key.fingerprint()==null
            ||!key.fingerprint().matches("[0-9a-f]{64}")||key.expiresAt()==null)throw AiJson.invalid();
        var found=readSessionAccess(original);if(found.isEmpty())return true;
        if(!key.equals(found.get().key()))throw unknown();
        var result=map(request("POST","/key/delete",Map.of("keys",List.of(key.fingerprint()))));
        if(!List.of(key.fingerprint()).equals(result.get("deleted_keys")))throw unknown();
        return readSessionAccess(original).isEmpty();
    }
    private Optional<SessionAccessObservation> readSessionAccess(NativeSessionKeyContract.Specification spec){
        if(spec==null)throw AiJson.invalid();
        var root=map(request("GET","/key/list?key_alias="+spec.alias()+"&substring_matching=false&return_full_object=true&page=1&size=2",null));
        if(!(root.get("keys") instanceof List<?> keys) || number(root.get("total_count"))!=keys.size() || keys.size()>1 || number(root.get("current_page"))!=1)throw unknown();
        if(keys.isEmpty())return Optional.empty();
        var row=map(keys.getFirst());String fingerprint=text(row.get("token"));
        if(!fingerprint.matches("[0-9a-f]{64}") || !spec.alias().equals(row.get("key_alias"))
            || !sameSet(spec.endpoints(),row.get("allowed_routes")) || !spec.binding().userId().equals(row.get("user_id"))
            || row.get("organization_id")!=null || row.get("project_id")!=null
            || !(row.get("blocked") instanceof Boolean blocked) || Boolean.TRUE.equals(row.get("auto_rotate"))
            || row.get("max_budget")!=null || row.get("budget_duration")!=null
            || !emptyList(row.get("access_group_ids")) || !empty(row.get("aliases")) || !empty(row.get("config"))
            || !empty(row.get("permissions")) || !empty(row.get("router_settings")))throw unknown();
        var metadata=map(row.get("metadata"));var expected=spec.metadata();if(!metadata.keySet().equals(expected.keySet()))throw unknown();
        if(!NativeSessionKeyContract.VERSION.equals(metadata.get("dw_contract")) || !spec.sessionRef().equals(metadata.get("dw_session_ref"))
            || !(metadata.get("tags") instanceof List<?> tags) || !(row.get("models") instanceof List<?> models))throw unknown();
        var binding=new KeyBinding(text(row.get("org_id")),text(row.get("user_id")),text(row.get("team_id")),
            tags.stream().map(NativeV1AdminAdapter::text).toList(),number(metadata.get("dw_organization_version")),number(metadata.get("dw_policy_epoch")));
        var routes=models.stream().map(NativeV1AdminAdapter::text).toList();routes.forEach(NativeModelAccessContract::route);
        if(routes.size()!=new HashSet<>(routes).size())throw unknown();
        return Optional.of(new SessionAccessObservation(new LiteLlmAdminAdapter.NativeKey(fingerprint,spec.alias(),instant(row.get("expires"))),
            binding,routes.stream().sorted().toList(),blocked,clock.instant()));
    }
    /** Caller must own the current durable authorization write and serialize it with security revocation.
     * One dispatch only: a lost reply is UNKNOWN. This method never creates, replaces, renews or retries a Key.
     */
    public void sendSessionAccessUpdate(NativeSessionKeyContract.AccessUpdate update){
        if(update==null)throw AiJson.invalid();request("POST","/key/update",update.updateBody());
    }
    /** Readback of the exact target and original identity/expiry, not fleet authentication-cache acceptance.
     * An absent Key remains absent; this query never resends the update or generates a replacement.
     */
    public Optional<LiteLlmAdminAdapter.NativeKey> observeSessionAccessUpdate(NativeSessionKeyContract.AccessUpdate update){
        if(update==null)throw AiJson.invalid();var found=lookupSession(update.target());
        if(found.isPresent()&&!update.key().equals(found.get()))throw unknown();return found;
    }
    /** A complete 4xx ends the original handler, but can leave partial changes; UNKNOWN never permits a resend. */
    public record SessionAccessWriteReceipt(String state,Integer nativeStatus,Instant observedAt){
        public boolean succeeded(){return "SUCCEEDED".equals(state);}
        public boolean rejected(){return "REJECTED".equals(state);}
    }
    public String sessionAccessWriterProcess(){
        String challenge=UUID.randomUUID().toString();
        var row=map(request("POST","/daswork/native-session-key-permission:ready",Map.of("schemaVersion",1,"requestId",challenge)));
        if(!row.keySet().equals(Set.of("schemaVersion","profile","requestId","processId","state","observedAt"))
            || !Integer.valueOf(1).equals(row.get("schemaVersion")) || !"DASWORK_NATIVE_SESSION_KEY_WRITE_V1".equals(row.get("profile"))
            || !challenge.equals(row.get("requestId")) || !"READY".equals(row.get("state")))throw unknown();
        freshTeamReceipt(row.get("observedAt"));return AiJson.uuid(text(row.get("processId"))).toString();
    }
    public SessionAccessWriteReceipt sendTrackedSessionAccessUpdate(String process,String intent,String token,NativeSessionKeyContract.AccessUpdate update){
        return trackedSessionAccessUpdate(":write",process,intent,token,update);
    }
    public SessionAccessWriteReceipt observeTrackedSessionAccessUpdate(String process,String intent,String token,NativeSessionKeyContract.AccessUpdate update){
        return trackedSessionAccessUpdate(":observe",process,intent,token,update);
    }
    private SessionAccessWriteReceipt trackedSessionAccessUpdate(String action,String process,String intent,String token,NativeSessionKeyContract.AccessUpdate update){
        AiJson.uuid(process);AiJson.uuid(intent);AiJson.uuid(token);if(update==null)throw AiJson.invalid();
        var target=new TreeMap<String,Object>(update.updateBody());target.put("metadata",new TreeMap<>(update.target().metadata()));
        String digest=org.dromara.web.enterprise.integration.AiContentHash.sha256(NativeProtocolJson.write(target).getBytes(StandardCharsets.UTF_8));
        String challenge=UUID.randomUUID().toString();
        var row=map(request("POST","/daswork/native-session-key-permission"+action,Map.of("schemaVersion",1,"requestId",challenge,
            "expectedProcessId",process,"intentId",intent,"sendToken",token,"scope",target)));
        if(!row.keySet().equals(Set.of("schemaVersion","profile","requestId","processId","intentId","sendToken","scopeDigest","state","nativeStatus","observedAt"))
            || !Integer.valueOf(1).equals(row.get("schemaVersion")) || !"DASWORK_NATIVE_SESSION_KEY_WRITE_V1".equals(row.get("profile"))
            || !challenge.equals(row.get("requestId")) || !process.equals(row.get("processId")) || !intent.equals(row.get("intentId"))
            || !token.equals(row.get("sendToken")) || !digest.equals(row.get("scopeDigest")))throw unknown();
        String state=text(row.get("state"));Integer status=row.get("nativeStatus")==null?null:Math.toIntExact(number(row.get("nativeStatus")));
        if(!Set.of("NOT_FOUND","RUNNING","SUCCEEDED","REJECTED","UNKNOWN").contains(state)
            || status!=null&&(status<100||status>599) || "SUCCEEDED".equals(state)&&!Integer.valueOf(200).equals(status)
            || "REJECTED".equals(state)&&!Set.of(400,401,403,404,422,429).contains(status==null?0:status)
            || Set.of("NOT_FOUND","RUNNING").contains(state)&&status!=null)throw unknown();
        return new SessionAccessWriteReceipt(state,status,freshTeamReceipt(row.get("observedAt")));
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
        return observeKeyModelAccess(spec).map(observed->{if(observed.blocked())throw unknown();return observed.key();});
    }
    /** Read a blocked or active key without weakening the existing issue/delivery lookup. */
    public Optional<KeyModelAccessObservation> observeKeyModelAccess(KeySpecification spec){
        if(spec==null)throw AiJson.invalid();var root=map(request("GET","/key/list?key_alias="+spec.alias()+"&substring_matching=false&return_full_object=true&page=1&size=2",null));
        if(!(root.get("keys") instanceof List<?> keys) || number(root.get("total_count"))!=keys.size() || keys.size()>1 || number(root.get("current_page"))!=1)throw unknown();
        if(keys.isEmpty())return Optional.empty();var row=map(keys.getFirst());String fingerprint=text(row.get("token"));var binding=spec.binding();
        if(!fingerprint.matches("[0-9a-f]{64}") || !spec.alias().equals(row.get("key_alias")) || !List.of(spec.route()).equals(row.get("models"))
            || !sameSet(spec.endpoints(),row.get("allowed_routes")) || !binding.userId().equals(row.get("user_id")) || !binding.teamId().equals(row.get("team_id"))
            || !binding.organizationId().equals(row.get("org_id")) || row.get("organization_id")!=null || row.get("project_id")!=null
            || row.get("blocked")!=null&&!(row.get("blocked") instanceof Boolean) || Boolean.TRUE.equals(row.get("auto_rotate"))
            || !emptyList(row.get("access_group_ids")) || !empty(row.get("aliases")) || !empty(row.get("config"))
            || !empty(row.get("permissions")) || !empty(row.get("router_settings")))throw unknown();
        var metadata=map(row.get("metadata"));var expected=spec.metadata();if(!metadata.keySet().equals(expected.keySet()))throw unknown();
        for(var entry:expected.entrySet()){
            Object actual=metadata.get(entry.getKey());if(entry.getValue() instanceof Number value){if(number(actual)!=value.longValue())throw unknown();}
            else if(!entry.getValue().equals(actual))throw unknown();
        }
        Instant expires=instant(row.get("expires"));if(expires.isAfter(clock.instant().plusSeconds(310)))throw unknown();
        return Optional.of(new KeyModelAccessObservation(new LiteLlmAdminAdapter.NativeKey(fingerprint,spec.alias(),expires),Boolean.TRUE.equals(row.get("blocked")),clock.instant()));
    }
    /** Caller durably owns this exact write first; readback does not imply multi-worker revocation has completed. */
    public KeyModelAccessObservation blockKeyModelAccess(KeySpecification spec,String fingerprint){
        NativeModelAccessContract.fingerprint(fingerprint);
        var before=observeKeyModelAccess(spec).orElseThrow(NativeV1AdminAdapter::unknown);
        if(!fingerprint.equals(before.key().fingerprint()))throw unknown();
        if(before.blocked())return before;
        request("POST","/key/block",Map.of("key",fingerprint));
        var after=observeKeyModelAccess(spec).orElseThrow(NativeV1AdminAdapter::unknown);
        if(!fingerprint.equals(after.key().fingerprint()) || !after.blocked() || !before.key().expiresAt().equals(after.key().expiresAt()))throw unknown();
        return after;
    }
    public boolean delete(KeySpecification spec,String fingerprint){
        if(fingerprint==null || !fingerprint.matches("[0-9a-f]{64}"))throw AiJson.invalid();
        var old=observeKeyModelAccess(spec);if(old.isEmpty())return true;if(!fingerprint.equals(old.get().key().fingerprint()))throw unknown();
        var row=map(request("POST","/key/delete",Map.of("keys",List.of(fingerprint))));if(!List.of(fingerprint).equals(row.get("deleted_keys")))throw unknown();return observeKeyModelAccess(spec).isEmpty();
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
    public Optional<SpendLog> observeDiagnosticSpendLog(NativeDiagnosticKeyContract.Specification spec,
            String fingerprint,String deploymentId,String nativeRequestId){
        return observeDiagnosticSpendLog(spec,fingerprint,deploymentId,nativeRequestId,false);
    }
    /**
     * The caller must already have an independently confirmed native call claim. The managed
     * Responses wrapper replaces client x-litellm-call-id with that claim's logicalRequestId.
     * This readback does not itself establish claim ownership, completion or settlement.
     */
    public Optional<SpendLog> observeDiagnosticSpendByPolicyCallId(NativeDiagnosticKeyContract.Specification spec,
            String fingerprint,String deploymentId,String policyCallId){
        if(policyCallId==null || !AiJson.uuid(policyCallId).toString().equals(policyCallId)
            || spec==null || spec.protocol()!=LiteLlmAdminAdapter.Protocol.RESPONSES)throw AiJson.invalid();
        return observeDiagnosticSpendLog(spec,fingerprint,deploymentId,policyCallId,true);
    }
    /** Caller supplies the original execution Key snapshot and independently committed send claim, never client-selected filters. */
    public Optional<SpendLog> observeExecutionSpendByPolicyCallId(KeySpecification spec,Instant nativeExpiresAt,
            String fingerprint,String deploymentId,String policyCallId){
        if(spec==null || spec.protocol()!=LiteLlmAdminAdapter.Protocol.RESPONSES || nativeExpiresAt==null
            || policyCallId==null || !AiJson.uuid(policyCallId).toString().equals(policyCallId))throw AiJson.invalid();
        return observeSpendLog(spec.route(),spec.binding(),nativeExpiresAt,fingerprint,deploymentId,policyCallId,true);
    }
    private Optional<SpendLog> observeDiagnosticSpendLog(NativeDiagnosticKeyContract.Specification spec,
            String fingerprint,String deploymentId,String lookupId,boolean policyCallId){
        if(spec==null)throw AiJson.invalid();
        return observeSpendLog(spec.route(),spec.diagnosticSubject(),spec.expiresAt(),fingerprint,deploymentId,lookupId,policyCallId);
    }
    private Optional<SpendLog> observeSpendLog(String route,KeyBinding binding,Instant expiresAt,
            String fingerprint,String deploymentId,String lookupId,boolean policyCallId){
        if(fingerprint==null || !fingerprint.matches("[0-9a-f]{64}")
            || deploymentId==null || !deploymentId.matches("[0-9a-fA-F-]{36}")
            || lookupId==null || !lookupId.matches("[A-Za-z0-9._:-]{1,256}"))throw AiJson.invalid();
        AiJson.uuid(deploymentId);
        String path="/spend/logs/v2?start_date="+query(SPEND_DATE.format(expiresAt.minusSeconds(300)))
            +"&end_date="+query(SPEND_DATE.format(expiresAt.plusSeconds(1)))
            +"&api_key="+fingerprint+"&request_id="+query(lookupId)
            +"&model_id="+query(deploymentId)+"&model_group="+query(route)+"&page=1&page_size=2";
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
            || !route.equals(row.get("model_group"))
            || row.get("user")!=null && !binding.userId().equals(row.get("user"))
            || row.get("team_id")!=null && !binding.teamId().equals(row.get("team_id"))
            || row.get("organization_id")!=null && !binding.organizationId().equals(row.get("organization_id")))throw unknown();
        BigDecimal spend=decimal(row.get("spend"));
        Instant start=spendInstant(row.get("startTime")),end=spendInstant(row.get("endTime"));
        if(spend==null || spend.signum()<0 || start.isBefore(expiresAt.minusSeconds(300))
            || start.isAfter(expiresAt.plusSeconds(1)) || end.isBefore(start))throw unknown();
        String status=row.get("status")==null?null:text(row.get("status"));
        return Optional.of(new SpendLog(requestId,litellmCallId,fingerprint,deploymentId,
            route,spend,"UNVERIFIED",start,end,status,clock.instant(),requestDurationMs(row.get("request_duration_ms"))));
    }
    /** Optional native Int field; malformed timing must not erase a separately verified log or amount. */
    private static Long requestDurationMs(Object value){
        if(!(value instanceof Number))return null;
        try{var duration=new BigDecimal(value.toString());
            return duration.signum()<0 || duration.compareTo(BigDecimal.valueOf(Integer.MAX_VALUE))>0?null:duration.longValueExact();
        }catch(ArithmeticException | NumberFormatException malformed){return null;}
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
        return result(response);
    }
    private Object request(String method,String path,Map<String,?> body,Duration timeout){
        LiteLlmAdminAdapter.Response response;
        try{response=transport.exchange(method,path,body==null?null:NativeProtocolJson.write(body),timeout);}
        catch(EnterpriseException unavailable){throw unknown();}
        return result(response);
    }
    private Object result(LiteLlmAdminAdapter.Response response){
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
    private static boolean emptyList(Object value){return value==null || value instanceof List<?> rows && rows.isEmpty();}
    private static EnterpriseException unknown(){return new EnterpriseException("NATIVE_RESULT_UNKNOWN",503,"原生结果尚未核验，不能重复发送写入");}
}
