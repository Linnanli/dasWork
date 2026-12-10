package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.integration.AiJson;

import java.nio.charset.StandardCharsets;
import java.time.*;
import java.util.*;

import static org.dromara.web.enterprise.gateway.NativeV1Contracts.nativeId;

/** Retired Team write and observation protocol for historical tests. */
public final class HistoricalNativeTeamPermissionAdapter {
    /** Management readback only; it is not evidence that every serving worker has invalidated its auth cache. */
    public record TeamModelAccessObservation(String teamId,String organizationId,List<String> routes,boolean blocked,Instant observedAt) { }
    /** Fresh native management read on one challenged process; not an authentication cache or fleet acknowledgement. */
    public record ProcessTeamModelAccessObservation(String processId,TeamModelAccessObservation observation) { }
    /** Snapshot of the native cache-first Team getter used by authentication on one challenged process. */
    public record ProcessTeamAuthenticationObservation(String processId,TeamModelAccessObservation observation) { }
    /** Original native handler response, not current Team readback or complete cache/fleet effectiveness. */
    public record TeamWriteReceipt(String state,Integer nativeStatus,Instant observedAt) {
        public boolean succeeded(){return "SUCCEEDED".equals(state)&&Integer.valueOf(200).equals(nativeStatus);}
    }
    private static final Map<String,String> TEAM_AUTH_SOURCES=Map.of(
        "litellm.proxy.auth.user_api_key_auth","8732740945bb66c5714a7e577f7d8f07a549045a2d45aeb2897bd44323763fd1",
        "litellm.proxy.auth.auth_checks","3f9642afda18c5f141a8c1fa2fdf87ccca34daaf4ffebaa7d209731a820ef2ff",
        "litellm.proxy.common_utils.user_api_key_cache","b40dc6b5fa8f4b9bf943f1d71e741ea39dd0746914ef84e6ace91ef24cc2e43b",
        "litellm.caching.dual_cache","e309b4ecb25eced502a205bbb8c499f2015a1e82191e115d7319bf2fdc990188");

    private final LiteLlmAdminAdapter transport;
    private final Clock clock;

    HistoricalNativeTeamPermissionAdapter(LiteLlmAdminAdapter transport, Clock clock) {
        this.transport = Objects.requireNonNull(transport);
        this.clock = Objects.requireNonNull(clock);
    }

    public String channelDigest() {
        return transport.channelDigest();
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
    private TeamModelAccessObservation teamModelAccess(Map<String,Object> root,String teamId,String organizationId,Instant at) {
        var routes = NativeV1AdminAdapter.teamModelRoutes(root, teamId, organizationId);
        boolean blocked = Boolean.TRUE.equals(map(root.get("team_info")).get("blocked"));
        return new TeamModelAccessObservation(teamId, organizationId, routes.stream().sorted().toList(), blocked, at);
    }

    private Object request(String method, String path, Map<String,?> body) {
        return request(method, path, body, null);
    }

    private Object request(String method, String path, Map<String,?> body, Duration timeout) {
        String payload = body == null ? null : NativeProtocolJson.write(body);
        LiteLlmAdminAdapter.Response response;
        try {
            response = timeout == null ? transport.exchange(method, path, payload) : transport.exchange(method, path, payload, timeout);
        } catch (EnterpriseException unavailable) {
            throw unknown();
        }
        try {
            if (response.status() != 200) throw unknown();
            return NativeProtocolJson.read(response.body());
        } catch (RuntimeException unavailable) {
            throw unknown();
        } finally {
            Arrays.fill(response.body(), (byte) 0);
        }
    }
    @SuppressWarnings("unchecked") private static Map<String,Object> map(Object value){if(value instanceof Map<?,?> row)return (Map<String,Object>)row;throw unknown();}
    private static String text(Object value){if(value instanceof String text && !text.isEmpty())return text;throw unknown();}
    private static long number(Object value){if(value instanceof Integer || value instanceof Long)return ((Number)value).longValue();throw unknown();}
    private static Instant instant(Object value){try{return OffsetDateTime.parse(text(value)).toInstant();}catch(RuntimeException invalid){throw unknown();}}
    private static EnterpriseException unknown(){return new EnterpriseException("NATIVE_RESULT_UNKNOWN",503,"原生结果尚未核验，不能重复发送写入");}
}
