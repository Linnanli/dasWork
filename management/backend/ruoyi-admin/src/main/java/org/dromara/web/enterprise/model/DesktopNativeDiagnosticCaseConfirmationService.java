package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.EnterpriseActor;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.EnterpriseStore;
import org.dromara.web.enterprise.execution.ExecutionProof;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/** A signed Main observation of an actual diagnostic case/turn. It records evidence only. */
@Service
@ConditionalOnProperty(name = {"enterprise.enabled", "enterprise.ai.gateway.enabled"}, havingValue = "true")
public final class DesktopNativeDiagnosticCaseConfirmationService {
    public record Confirmation(int schemaVersion, String profile, String id, String operationId,
                               String caseId, String holdId, String executionInstanceId,
                               String signatureHash, String confirmedAt) { }

    private final EnterpriseStore store;
    private final EnterpriseSessions sessions;

    public DesktopNativeDiagnosticCaseConfirmationService(EnterpriseStore store, EnterpriseSessions sessions) {
        this.store = store;
        this.sessions = sessions;
    }

    public Confirmation confirm(String rawHoldId, String caseId, String rawInstanceId, String signature) {
        outsideTransaction();
        String holdId = AiJson.uuid(rawHoldId).toString();
        String instanceId = AiJson.uuid(rawInstanceId).toString();
        if (!NativeModelDiagnosticSuite.isCallCase(caseId) || signature == null
            || !signature.matches("[A-Za-z0-9+/]{86}==")) throw AiJson.invalid();
        EnterpriseActor actor = sessions.requireDesktop();
        if (!actor.isEnterpriseAdmin()) throw unavailable();
        String reference = sessions.desktopOriginReference();
        var origin = sessions.requireDesktopOrigin(actor.userId(), actor.authVersion(), reference);
        return store.tx(() -> {
            sessions.requireDesktopOriginCommit(origin.userId(), origin.authVersion(), origin.reference());
            store.requireCurrentActor(actor);
            store.lockInstance();
            var rows = store.jdbc().queryForList("""
                select h.* from enterprise_ai_native_model_check_request_hold h
                join enterprise_ai_operation o on o.id=h.operation_id
                where h.id=?::uuid and o.actor_id=? and o.actor_auth_version=?
                    and o.state='RUNNING' and o.phase='CHECKING' and not o.cancel_requested
                    and h.expires_at>clock_timestamp()
                for share of h
                """, holdId, actor.userId(), actor.authVersion());
            if (rows.size() != 1) throw unavailable();
            var hold = held(rows.getFirst());
            var proofs = store.jdbc().queryForList("""
                select public_key from enterprise_ai_execution_instance
                where id=?::uuid and session_ref=?::uuid and expires_at>clock_timestamp()
                """, instanceId, origin.reference());
            if (proofs.size() != 1) throw unavailable();
            ExecutionProof.verify(proofs.getFirst().get("public_key").toString(),
                NativeDiagnosticCaseConfirmationProof.payload(hold, caseId, instanceId, origin.reference()), signature);
            String id = UUID.randomUUID().toString();
            store.jdbc().update("""
                insert into enterprise_ai_native_model_check_case_confirmation
                    (id,operation_id,case_id,hold_id,execution_instance_id,session_ref,
                     actor_id,actor_auth_version,signature_hash)
                values (?::uuid,?::uuid,?,?::uuid,?::uuid,?::uuid,?,?,?)
                """, id, hold.operationId(), caseId, hold.id(), instanceId, origin.reference(),
                actor.userId(), actor.authVersion(), ExecutionProof.hash(signature.getBytes(StandardCharsets.US_ASCII)));
            return view(store.jdbc().queryForMap("""
                select * from enterprise_ai_native_model_check_case_confirmation where id=?::uuid
                """, id));
        });
    }

    /** A lost POST response is read by original hold ID; this never creates another confirmation. */
    public Confirmation get(String rawHoldId) {
        outsideTransaction();
        String holdId = AiJson.uuid(rawHoldId).toString();
        EnterpriseActor actor = sessions.requireDesktop();
        if (!actor.isEnterpriseAdmin()) throw unavailable();
        String reference = sessions.desktopOriginReference();
        var origin = sessions.requireDesktopOrigin(actor.userId(), actor.authVersion(), reference);
        return store.tx(() -> {
            sessions.requireDesktopOriginCommit(origin.userId(), origin.authVersion(), origin.reference());
            store.requireCurrentActor(actor);
            var rows = store.jdbc().queryForList("""
                select c.* from enterprise_ai_native_model_check_case_confirmation c
                join enterprise_ai_operation o on o.id=c.operation_id
                where c.hold_id=?::uuid and o.actor_id=? and o.actor_auth_version=?
                    and c.session_ref=?::uuid
                """, holdId, actor.userId(), actor.authVersion(), origin.reference());
            if (rows.size() != 1) throw unavailable();
            return view(rows.getFirst());
        });
    }

    private static NativeModelCheckRequestHoldStore.Hold held(Map<String, Object> row) {
        return new NativeModelCheckRequestHoldStore.Hold(
            row.get("id").toString(), row.get("operation_id").toString(),
            row.get("service_id").toString(), row.get("gateway_id").toString(),
            row.get("logical_request_id").toString(), row.get("authenticated_key_fingerprint").toString(),
            row.get("native_thread_id").toString(), row.get("native_turn_id").toString(),
            row.get("request_digest").toString(), EnterpriseStore.instant(row.get("observed_at")),
            EnterpriseStore.instant(row.get("expires_at")));
    }

    private static Confirmation view(Map<String, Object> row) {
        return new Confirmation(1, NativeDiagnosticCaseConfirmationProof.PROFILE,
            row.get("id").toString(), row.get("operation_id").toString(), row.get("case_id").toString(),
            row.get("hold_id").toString(), row.get("execution_instance_id").toString(),
            row.get("signature_hash").toString(), EnterpriseStore.instant(row.get("confirmed_at")).toString());
    }

    private static void outsideTransaction() {
        if (TransactionSynchronizationManager.isActualTransactionActive())
            throw new IllegalStateException("诊断确认必须独立提交");
    }

    private static EnterpriseException unavailable() {
        return new EnterpriseException("NATIVE_DIAGNOSTIC_CASE_UNAVAILABLE", 409,
            "原诊断 case、桌面实例和网关观察无法核对");
    }
}
