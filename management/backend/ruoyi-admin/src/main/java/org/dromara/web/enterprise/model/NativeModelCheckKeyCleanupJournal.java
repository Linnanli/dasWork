package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.EnterpriseActor;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.EnterpriseStore;
import org.dromara.web.enterprise.integration.AiJson;
import org.dromara.web.enterprise.integration.AiOperationHandler;
import org.dromara.web.enterprise.integration.AiOperationService;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.time.Instant;
import java.util.Objects;
import java.util.UUID;

/** Durable single-send deletion authority for the originally acknowledged diagnostic Key. */
@Component
@ConditionalOnProperty(name = "enterprise.enabled", havingValue = "true")
public final class NativeModelCheckKeyCleanupJournal {
    private final EnterpriseStore store;
    private final EnterpriseSessions sessions;

    public NativeModelCheckKeyCleanupJournal(EnterpriseStore store, EnterpriseSessions sessions) {
        this.store = store;
        this.sessions = sessions;
    }

    public Instant claimedAt(String rawOperationId) {
        String operationId = AiJson.uuid(rawOperationId).toString();
        var rows = store.jdbc().queryForList("""
            select claimed_at from enterprise_ai_native_model_check_key_cleanup_claim
            where operation_id=?::uuid
            """, operationId);
        return rows.isEmpty() ? null : EnterpriseStore.instant(rows.getFirst().get("claimed_at"));
    }

    /** Returns false for a previously consumed opportunity; callers must then use read-only reconciliation. */
    public boolean claim(EnterpriseActor actor, String sessionRef, String rawOperationId, String fingerprint) {
        if (TransactionSynchronizationManager.isActualTransactionActive())
            throw new IllegalStateException("诊断 Key 删除占用必须独立提交");
        Objects.requireNonNull(actor);
        AiJson.uuid(sessionRef);
        String operationId = AiJson.uuid(rawOperationId).toString();
        if (fingerprint == null || !fingerprint.matches("[0-9a-f]{64}")) throw AiJson.invalid();
        return store.tx(() -> {
            store.lockInstance();
            actor.requireAiAdmin();
            store.requireCurrentActor(actor);
            sessions.requireAiOriginCommit(actor.userId(), actor.authVersion(), sessionRef);
            if (store.jdbc().queryForList("select id from enterprise_ai_operation where id=?::uuid for update",
                operationId).size() != 1) throw notAllowed();
            if (!store.jdbc().queryForList("""
                select 1 from enterprise_ai_native_model_check_key_cleanup_claim where operation_id=?::uuid
                """, operationId).isEmpty()) return false;
            store.jdbc().update("""
                insert into enterprise_ai_native_model_check_key_cleanup_claim(
                    operation_id,delete_claim,expected_fingerprint,actor_id,actor_auth_version,actor_session_ref)
                values(?::uuid,?::uuid,?,?,?,?::uuid)
                """, operationId, UUID.randomUUID().toString(), fingerprint, actor.userId(),
                actor.authVersion(), sessionRef);
            return true;
        });
    }

    /** Closed checks retain bounded cleanup authority after the initiating session expires. */
    public boolean claim(AiOperationService.Work work, AiOperationHandler.LeaseControl lease, String fingerprint) {
        if (TransactionSynchronizationManager.isActualTransactionActive())
            throw new IllegalStateException("诊断 Key 删除占用必须独立提交");
        Objects.requireNonNull(work); Objects.requireNonNull(lease);
        String operationId = AiJson.uuid(work.operation().id()).toString();
        if (fingerprint == null || !fingerprint.matches("[0-9a-f]{64}")) throw AiJson.invalid();
        return store.tx(() -> {
            store.lockInstance();
            if (store.jdbc().queryForList("select id from enterprise_ai_operation where id=?::uuid for update",
                operationId).size() != 1) throw notAllowed();
            lease.requireCurrent();
            if (claimedAt(operationId) != null) return false;
            var original = work.operation();
            store.jdbc().update("""
                insert into enterprise_ai_native_model_check_key_cleanup_claim(
                    operation_id,delete_claim,expected_fingerprint,actor_id,actor_auth_version,actor_session_ref,
                    sender_event_id,sender_worker_id,sender_fence,sender_operation_version)
                values(?::uuid,?::uuid,?,?,?,?::uuid,?::uuid,?::uuid,?,?)
                """, operationId, UUID.randomUUID().toString(), fingerprint, original.actorId(),
                original.actorAuthVersion(), original.originSessionRef(), work.eventId(), work.workerId(),
                work.fence(), work.operationVersion());
            return true;
        });
    }

    private static EnterpriseException notAllowed() {
        return new EnterpriseException("NATIVE_DIAGNOSTIC_KEY_CLEANUP_NOT_ALLOWED", 409,
            "诊断 Key 的原始身份、关闭状态或管理员来源无法核对");
    }
}
