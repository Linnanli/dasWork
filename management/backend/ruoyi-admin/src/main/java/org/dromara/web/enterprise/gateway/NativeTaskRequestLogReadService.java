package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseActor;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.EnterpriseStore;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;

/** Explicit read of one original admission's native log. No inference, fee ledger, or persisted association. */
@Service
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class NativeTaskRequestLogReadService {
    public record Timing(String state,String milliseconds,String source,String reasonCode) { }
    public record Observation(String state,String nativeRequestId,String nativeCallId,String rawAmount,
                              String currencyEvidence,String nativeStatus,String startedAt,String endedAt,
                              String observedAt,String source,Timing duration,Timing timeToFirstToken) { }
    public record View(String contractVersion,NativeV1Contracts.ExecutionBackend executionBackend,
                       String requestId,String taskId,String generation,String businessCredentialId,
                       String requestVersion,String credentialVersion,String businessResultState,
                       Observation nativeObservation,List<String> reasonCodes,String asOf) { }
    private record Original(String requestId,String taskId,String generation,String credentialId,
                            String requestVersion,String credentialVersion) { }
    private final EnterpriseStore store;
    private final EnterpriseSessions sessions;
    private final ObjectProvider<NativeCredentialRuntime> runtimes;
    public NativeTaskRequestLogReadService(EnterpriseStore store,EnterpriseSessions sessions,ObjectProvider<NativeCredentialRuntime> runtimes) {
        this.store=store;this.sessions=sessions;this.runtimes=runtimes;
    }

    /** Native I/O occurs outside PG, using the private original credential runtime rather than a global management adapter. */
    public View read(EnterpriseActor actor,String rawRequestId) {
        actor.requireAiAdmin();String id=AiJson.uuid(rawRequestId).toString();
        var original=store.tx(()->{authorize(actor);return original(id);});
        String origin=sessions.aiOriginReference();
        GatewayCredentialService.RequestLogObservation reading=null;
        try {var runtime=runtimes.getIfAvailable();if(runtime!=null)reading=runtime.coordinator().observeOriginalRequestLog(id);}
        catch(RuntimeException unavailable){/* No raw error or stale native values are disclosed. */}
        var observed=reading;
        return store.tx(()->{
            if(!actor.equals(sessions.requireAiAdmin()) || !actor.equals(sessions.requireAiOrigin(actor.userId(),actor.authVersion(),origin)))
                throw new EnterpriseException("FORBIDDEN",403,"查回期间管理员会话已变更");
            authorize(actor);var current=original(id);
            if(!original.equals(current) || observed!=null && (!id.equals(observed.requestId())
                || !current.credentialId().equals(observed.credentialId())
                || !current.requestVersion().equals(Long.toString(observed.requestVersion()))
                || !current.credentialVersion().equals(Long.toString(observed.credentialVersion()))))
                throw new EnterpriseException("VERSION_CONFLICT",409,"原请求或凭据已变化，请重新读取");
            var reasons=new ArrayList<>(List.of("BUSINESS_RESULT_NOT_INTEGRATED","CURRENCY_NOT_VERIFIED"));
            Observation value;
            if(observed==null){
                value=empty("UNKNOWN",null);reasons.add("NATIVE_LOG_SOURCE_UNAVAILABLE");
            }else if(observed.log()==null){
                value=empty(observed.state(),observed.observedAt());
                reasons.add("MISSING".equals(observed.state())?"ABSENCE_IS_NOT_NONEXECUTION_OR_ZERO_COST_PROOF":"NO_COMMITTED_SEND_CLAIM");
            }else{
                var log=observed.log();
                String status=Set.of("success","failure").contains(log.status()==null?"":log.status())?log.status():"UNRECOGNIZED";
                value=new Observation("PRESENT",log.requestId(),log.litellmCallId(),log.rawSpend().toPlainString(),"UNVERIFIED",status,
                    log.startedAt().toString(),log.endedAt().toString(),log.observedAt().toString(),"LITELLM_SPEND_LOGS_V2",
                    log.requestDurationMs()==null?unknownTiming("NATIVE_DURATION_UNAVAILABLE_OR_INVALID"):
                        new Timing("OBSERVED",log.requestDurationMs().toString(),"LITELLM_SPEND_LOGS_V2_REQUEST_DURATION_MS",null),
                    unknownTiming("STREAMING_MODE_NOT_VERIFIED"));
            }
            return new View(NativeV1Contracts.VERSION,NativeV1Contracts.ExecutionBackend.LITELLM_DB_API,
                current.requestId(),current.taskId(),current.generation(),current.credentialId(),current.requestVersion(),
                current.credentialVersion(),"NOT_INTEGRATED",value,List.copyOf(reasons),Instant.now().toString());
        });
    }
    private void authorize(EnterpriseActor actor){actor.requireAiAdmin();store.lockInstance();store.requireCurrentActor(actor);}
    private Original original(String id){
        var rows=store.jdbc().queryForList("""
            select h.id,h.task_id,h.generation,h.credential_id,h.version as request_version,c.version as credential_version
            from enterprise_ai_native_request_hold h join enterprise_ai_native_credential c on c.id=h.credential_id
            join enterprise_ai_task t on t.id=h.task_id and t.instance_id=1 where h.id=?::uuid
            """,id);
        if(rows.size()!=1)throw new EnterpriseException("NOT_FOUND",404,"原准入请求不存在");
        var row=rows.getFirst();return new Original(row.get("id").toString(),row.get("task_id").toString(),row.get("generation").toString(),
            row.get("credential_id").toString(),row.get("request_version").toString(),row.get("credential_version").toString());
    }
    private static Observation empty(String state,String observedAt){
        return new Observation(state,null,null,null,null,null,null,null,observedAt,observedAt==null?null:"LITELLM_SPEND_LOGS_V2",
            unknownTiming("NATIVE_LOG_NOT_PRESENT"),unknownTiming("NATIVE_LOG_NOT_PRESENT"));
    }
    private static Timing unknownTiming(String reason){return new Timing("UNKNOWN",null,null,reason);}
}
