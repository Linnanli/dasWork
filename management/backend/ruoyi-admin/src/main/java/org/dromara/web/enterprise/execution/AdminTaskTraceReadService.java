package org.dromara.web.enterprise.execution;

import org.dromara.web.enterprise.EnterpriseActor;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseStore;
import org.dromara.web.enterprise.gateway.NativeV1Contracts;
import org.dromara.web.enterprise.integration.AiContracts;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;

import java.time.Instant;
import java.util.List;
import java.util.Map;

/** Existing trusted business records only. No content, native-log guess, inference, or control action. */
@Service
@ConditionalOnProperty(name = "enterprise.enabled", havingValue = "true")
public final class AdminTaskTraceReadService {
    public record Task(String contractVersion, NativeV1Contracts.ExecutionBackend executionBackend,
                       String taskId, String subjectType, String subjectId, String state, String version,
                       String createdAt, String currentGeneration, String currentThreadId,
                       String businessResultState, String nativeAssociationState, String source,
                       String evidenceStatus, String watermark, List<String> reasonCodes, String asOf) { }
    public record Generation(String taskId, String generation, String threadId, String turnId,
                             String modelId, String modelRevision, String policyEpoch, String state,
                             String createdAt, String clockState, String openedAt, String closedAt) { }
    public record Request(String requestId, String logicalRequestId, String taskId, String generation,
                          String businessCredentialId, String bindingId, String leaseId,
                          String threadId, String turnId, String state, String version,
                          String issuedAt, String confirmationExpiresAt, String confirmedAt, String sendClaimedAt,
                          String nativeAssociationState, String nativeRequestId, String nativeCallId,
                          String businessResultState) { }

    private static final String REQUEST_COLUMNS = """
        id,logical_request_id,task_id,generation,credential_id,binding_id,lease_id,native_thread_id,native_turn_id,
        state,version,issued_at,expires_at,confirmed_at,send_claimed_at
        """;
    private final EnterpriseStore store;
    public AdminTaskTraceReadService(EnterpriseStore store) { this.store = store; }

    public Task task(EnterpriseActor actor, String rawTaskId) {
        actor.requireAiAdmin(); String id = AiJson.uuid(rawTaskId).toString();
        return store.tx(() -> {
            authorize(actor); var row = requireTask(id);
            var pointers = store.jdbc().queryForList("select generation,native_thread_id from enterprise_ai_task_execution_pointer where task_id=?::uuid", id);
            var pointer = pointers.isEmpty() ? Map.<String,Object>of() : pointers.getFirst();
            return new Task(NativeV1Contracts.VERSION, NativeV1Contracts.ExecutionBackend.LITELLM_DB_API,
                id, text(row,"subject_type"), text(row,"subject_id"), text(row,"state"), text(row,"version"),
                time(row.get("created_at")), nullableText(pointer.get("generation")), nullableText(pointer.get("native_thread_id")),
                "NOT_INTEGRATED", "UNLINKED", "TRUSTED_BUSINESS_PG", "PARTIAL", null,
                List.of("NATIVE_LOG_ASSOCIATION_NOT_INTEGRATED", "BUSINESS_RESULT_NOT_INTEGRATED",
                    "TOOL_TIMELINE_NOT_INTEGRATED", "SOURCE_WATERMARK_UNAVAILABLE"), Instant.now().toString());
        });
    }

    public AiContracts.Page<Generation> generations(EnterpriseActor actor, String rawTaskId, int page, int pageSize) {
        actor.requireAiAdmin(); String id = AiJson.uuid(rawTaskId).toString(); AiJson.page(page,pageSize);
        return store.tx(() -> {
            authorize(actor); requireTask(id);
            Long total = store.jdbc().queryForObject("select count(*) from enterprise_ai_generation where task_id=?::uuid",Long.class,id);
            var rows = store.jdbc().queryForList("""
                select g.task_id,g.generation,g.thread_id,g.native_turn_id,g.model_id,g.model_revision,g.policy_epoch,
                    g.state,g.created_at,c.state as clock_state,c.opened_at,c.closed_at
                from enterprise_ai_generation g left join enterprise_ai_task_generation_clock c
                    on c.task_id=g.task_id and c.generation=g.generation
                where g.task_id=?::uuid order by g.generation desc limit ? offset ?
                """,id,pageSize,(page-1)*pageSize);
            return new AiContracts.Page<>(rows.stream().map(row -> new Generation(id,text(row,"generation"),
                nullableText(row.get("thread_id")),nullableText(row.get("native_turn_id")),text(row,"model_id"),
                text(row,"model_revision"),text(row,"policy_epoch"),text(row,"state"),time(row.get("created_at")),
                nullableText(row.get("clock_state")),time(row.get("opened_at")),time(row.get("closed_at")))).toList(),
                total,page,pageSize,Instant.now().toString());
        });
    }

    public AiContracts.Page<Request> requests(EnterpriseActor actor, String rawTaskId, String rawGeneration, int page, int pageSize) {
        actor.requireAiAdmin(); String id = AiJson.uuid(rawTaskId).toString();
        Long generation = rawGeneration == null ? null : AiJson.version(rawGeneration,false); AiJson.page(page,pageSize);
        return store.tx(() -> {
            authorize(actor); requireTask(id);
            String filter = " where task_id=?::uuid and (?::bigint is null or generation=?::bigint)";
            Long total = store.jdbc().queryForObject("select count(*) from enterprise_ai_native_request_hold"+filter,Long.class,id,generation,generation);
            var rows = store.jdbc().queryForList("select "+REQUEST_COLUMNS+" from enterprise_ai_native_request_hold"+filter
                +" order by issued_at desc,id desc limit ? offset ?",id,generation,generation,pageSize,(page-1)*pageSize);
            return new AiContracts.Page<>(rows.stream().map(AdminTaskTraceReadService::request).toList(),total,page,pageSize,Instant.now().toString());
        });
    }

    /** requestId is the persisted admission hold ID, never an untrusted logical/native call ID. */
    public Request request(EnterpriseActor actor, String rawRequestId) {
        actor.requireAiAdmin(); String id = AiJson.uuid(rawRequestId).toString();
        return store.tx(() -> {
            authorize(actor);
            var rows = store.jdbc().queryForList("select "+REQUEST_COLUMNS+" from enterprise_ai_native_request_hold where id=?::uuid",id);
            if(rows.size()!=1)throw missing(); requireTask(text(rows.getFirst(),"task_id"));
            return request(rows.getFirst());
        });
    }
    private static Request request(Map<String,Object> row) {
        return new Request(text(row,"id"),text(row,"logical_request_id"),text(row,"task_id"),text(row,"generation"),
            text(row,"credential_id"),text(row,"binding_id"),text(row,"lease_id"),text(row,"native_thread_id"),
            text(row,"native_turn_id"),text(row,"state"),text(row,"version"),time(row.get("issued_at")),
            time(row.get("expires_at")),time(row.get("confirmed_at")),time(row.get("send_claimed_at")),
            "UNLINKED",null,null,"NOT_INTEGRATED");
    }
    private Map<String,Object> requireTask(String id) {
        var rows = store.jdbc().queryForList("select id,subject_type,subject_id,state,version,created_at from enterprise_ai_task where id=?::uuid and instance_id=1",id);
        if(rows.size()!=1)throw missing(); return rows.getFirst();
    }
    private void authorize(EnterpriseActor actor) { actor.requireAiAdmin(); store.lockInstance(); store.requireCurrentActor(actor); }
    private static String text(Map<String,Object> row,String key) { return row.get(key).toString(); }
    private static String nullableText(Object value) { return value==null?null:value.toString(); }
    private static String time(Object value) { return value==null?null:EnterpriseStore.instant(value).toString(); }
    private static EnterpriseException missing() { return new EnterpriseException("NOT_FOUND",404,"任务或请求不可见"); }
}
