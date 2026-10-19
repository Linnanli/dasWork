package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseStore;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.time.Instant;
import java.util.List;
import java.util.Objects;
import java.util.UUID;

/**
 * One-way accounting for native diagnostic model calls. This class is deliberately not a Spring
 * component or HTTP endpoint: the caller must provide an independent, current Main/Gateway
 * confirmation authority before a call can be recorded. A record never grants permission to send.
 */
public final class NativeModelCheckCallJournal {
    public record Request(String operationId, String caseId, String logicalRequestId,
                          String nativeThreadId, String nativeTurnId,
                          String authenticatedKeyFingerprint, String requestDigest) { }
    public record Entry(String id, Request request, int ordinal, Instant claimedAt) { }

    /** Runs in the claim transaction after the operation is locked, before the irreversible insert. */
    public interface Authority {
        void requireConfirmedCommit(Request request);
    }

    private final EnterpriseStore store;
    private final Authority authority;

    public NativeModelCheckCallJournal(EnterpriseStore store, Authority authority) {
        this.store = Objects.requireNonNull(store);
        this.authority = Objects.requireNonNull(authority);
    }

    /** Commits one slot before an external request; a lost reply cannot recreate that slot. */
    public Entry recordConfirmedCall(Request request) {
        if (TransactionSynchronizationManager.isActualTransactionActive())
            throw new IllegalStateException("诊断调用占用必须独立提交");
        validate(request);
        return store.tx(() -> {
            store.lockInstance();
            if (store.jdbc().queryForList("select id from enterprise_ai_operation where id=?::uuid for update",
                request.operationId()).size() != 1) throw unavailable();
            authority.requireConfirmedCommit(request);
            Integer prior = store.jdbc().queryForObject("""
                select count(*) from enterprise_ai_native_model_check_call_claim where operation_id=?::uuid
                """, Integer.class, request.operationId());
            int ordinal = Objects.requireNonNull(prior) + 1;
            String id = UUID.randomUUID().toString();
            store.jdbc().update("""
                insert into enterprise_ai_native_model_check_call_claim(id,operation_id,case_id,
                    logical_request_id,native_thread_id,native_turn_id,authenticated_key_fingerprint,
                    request_digest,ordinal)
                values(?::uuid,?::uuid,?,?::uuid,?,?,?,?,?)
                """, id, request.operationId(), request.caseId(), request.logicalRequestId(),
                request.nativeThreadId(), request.nativeTurnId(), request.authenticatedKeyFingerprint(),
                request.requestDigest(), ordinal);
            return entry(store.jdbc().queryForMap("""
                select * from enterprise_ai_native_model_check_call_claim where id=?::uuid
                """, id));
        });
    }

    /** Readback is evidence only, including after cancellation or an unknown upstream result. */
    public List<Entry> history(String operationId) {
        String operation = AiJson.uuid(operationId).toString();
        return store.jdbc().queryForList("""
            select * from enterprise_ai_native_model_check_call_claim
            where operation_id=?::uuid order by ordinal
            """, operation).stream().map(NativeModelCheckCallJournal::entry).toList();
    }

    private static Entry entry(java.util.Map<String, Object> row) {
        var request = new Request(row.get("operation_id").toString(), row.get("case_id").toString(),
            row.get("logical_request_id").toString(), row.get("native_thread_id").toString(),
            row.get("native_turn_id").toString(), row.get("authenticated_key_fingerprint").toString(),
            row.get("request_digest").toString());
        return new Entry(row.get("id").toString(), request,
            ((Number) row.get("ordinal")).intValue(), EnterpriseStore.instant(row.get("claimed_at")));
    }

    private static void validate(Request request) {
        if (request == null || !NativeModelDiagnosticSuite.isCallCase(request.caseId())
            || !nativeId(request.nativeThreadId()) || !nativeId(request.nativeTurnId())
            || !hash(request.authenticatedKeyFingerprint()) || !hash(request.requestDigest()))
            throw unavailable();
        AiJson.uuid(request.operationId());
        AiJson.uuid(request.logicalRequestId());
    }

    private static boolean nativeId(String value) {
        return value != null && value.matches("[A-Za-z0-9._:-]{1,128}");
    }

    private static boolean hash(String value) {
        return value != null && value.matches("[0-9a-f]{64}");
    }

    private static EnterpriseException unavailable() {
        return new EnterpriseException("NATIVE_DIAGNOSTIC_CALL_NOT_ALLOWED", 409,
            "诊断调用的原始身份或当前确认无法核对");
    }
}
