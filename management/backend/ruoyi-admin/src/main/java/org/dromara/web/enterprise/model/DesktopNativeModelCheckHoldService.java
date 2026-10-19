package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.EnterpriseActor;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.EnterpriseStore;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.util.List;
import java.util.Map;

/** Main may discover one current gateway observation owned by its administrator identity; this grants no send. */
@Service
@ConditionalOnProperty(name = {"enterprise.enabled", "enterprise.ai.gateway.enabled"}, havingValue = "true")
public final class DesktopNativeModelCheckHoldService {
    public record Discovery(int schemaVersion, String profile, List<Map<String, Object>> holds) { }

    private final EnterpriseStore store;
    private final EnterpriseSessions sessions;

    public DesktopNativeModelCheckHoldService(EnterpriseStore store, EnterpriseSessions sessions) {
        this.store = store;
        this.sessions = sessions;
    }

    /** Read only. An actual Main turn and case still need separate confirmation before any call claim. */
    public Discovery discover(String rawOperationId, String threadId, String turnId) {
        if (TransactionSynchronizationManager.isActualTransactionActive())
            throw new IllegalStateException("诊断观察发现必须独立核对桌面会话");
        String operationId = AiJson.uuid(rawOperationId).toString();
        nativeId(threadId);
        nativeId(turnId);
        EnterpriseActor actor = sessions.requireDesktop();
        if (!actor.isEnterpriseAdmin()) throw unavailable();
        String reference = sessions.desktopOriginReference();
        var origin = sessions.requireDesktopOrigin(actor.userId(), actor.authVersion(), reference);
        return store.tx(() -> {
            sessions.requireDesktopOriginCommit(origin.userId(), origin.authVersion(), origin.reference());
            store.requireCurrentActor(actor);
            List<Map<String, Object>> rows = store.jdbc().queryForList("""
                select h.* from enterprise_ai_native_model_check_request_hold h
                join enterprise_ai_native_model_check_intent i on i.operation_id=h.operation_id
                join enterprise_ai_operation o on o.id=i.operation_id
                join enterprise_ai_native_model_check_key_ack k on k.operation_id=i.operation_id
                join enterprise_ai_gateway_service_identity g
                    on g.id=h.service_id and g.gateway_id=h.gateway_id
                where h.operation_id=?::uuid and h.native_thread_id=? and h.native_turn_id=?
                    and o.actor_id=? and o.actor_auth_version=?
                    and o.state='RUNNING' and o.phase='CHECKING' and not o.cancel_requested
                    and i.diagnostic_protocol='RESPONSES' and i.suite_id='main-client-appserver'
                    and i.suite_version='1' and i.max_calls=7
                    and h.authenticated_key_fingerprint=k.fingerprint
                    and h.expires_at>clock_timestamp() and i.expires_at>clock_timestamp()
                    and k.native_expires_at>clock_timestamp() and g.state='LIVE'
                    and not exists(select 1 from enterprise_ai_native_model_check_call_claim c
                        where c.logical_request_id=h.logical_request_id)
                order by h.observed_at desc,h.id desc limit 2
                """, operationId, threadId, turnId, actor.userId(), actor.authVersion());
            if (rows.size() > 1) throw unavailable();
            return new Discovery(1, "NATIVE_DIAGNOSTIC_HOLD_DISCOVERY_V1",
                rows.stream().map(row -> NativeModelCheckRequestHoldController.view(held(row))).toList());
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

    private static void nativeId(String value) {
        if (value == null || !value.matches("[A-Za-z0-9._:-]{1,128}")) throw AiJson.invalid();
    }

    private static EnterpriseException unavailable() {
        return new EnterpriseException("NATIVE_DIAGNOSTIC_HOLD_UNAVAILABLE", 409,
            "原诊断观察与当前桌面操作身份无法唯一核对");
    }
}
