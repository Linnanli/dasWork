package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseStore;
import org.dromara.web.enterprise.gateway.GatewayServiceIdentity;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;

/**
 * Records the authenticated gateway's original diagnostic request. A hold is metadata only:
 * there is no confirmation, call claim, or upstream dispatch method in this component.
 */
@Component
@ConditionalOnProperty(name = {"enterprise.enabled", "enterprise.ai.gateway.enabled"}, havingValue = "true")
public final class NativeModelCheckRequestHoldStore {
    public record Hold(String id, String operationId, String serviceId, String gatewayId,
                       String logicalRequestId, String authenticatedKeyFingerprint,
                       String nativeThreadId, String nativeTurnId, String requestDigest,
                       Instant observedAt, Instant expiresAt) { }

    private final EnterpriseStore store;
    private final GatewayServiceIdentity identities;

    public NativeModelCheckRequestHoldStore(EnterpriseStore store, GatewayServiceIdentity identities) {
        this.store = Objects.requireNonNull(store);
        this.identities = Objects.requireNonNull(identities);
    }

    /** The fingerprint must come from LiteLLM post-auth metadata, never a client header. */
    public Hold observe(GatewayServiceIdentity.Principal principal, String fingerprint,
                        String logicalRequestId, String threadId, String turnId, String digest) {
        outsideTransaction();
        hash(fingerprint); AiJson.uuid(logicalRequestId); nativeId(threadId); nativeId(turnId); hash(digest);
        return store.tx(() -> {
            store.lockInstance();
            store.jdbc().queryForMap("select instance_id from enterprise_ai_control_state where instance_id=1 for update");
            identities.require(principal);
            var sources = store.jdbc().queryForList("""
                select operation_id from enterprise_ai_native_model_check_key_ack where fingerprint=?
                """, fingerprint);
            if (sources.size() != 1) throw unavailable();
            String operationId = sources.getFirst().get("operation_id").toString();
            var prior = store.jdbc().queryForList("""
                select * from enterprise_ai_native_model_check_request_hold
                where logical_request_id=?::uuid for update
                """, logicalRequestId);
            if (!prior.isEmpty()) {
                if (prior.size() != 1) throw unavailable();
                Hold old = held(prior.getFirst());
                if (!old.operationId().equals(operationId) || !old.serviceId().equals(principal.id())
                    || !old.gatewayId().equals(principal.gatewayId())
                    || !old.authenticatedKeyFingerprint().equals(fingerprint)
                    || !old.nativeThreadId().equals(threadId) || !old.nativeTurnId().equals(turnId)
                    || !old.requestDigest().equals(digest)) throw unavailable();
                return old;
            }
            String id = UUID.randomUUID().toString();
            store.jdbc().update("""
                insert into enterprise_ai_native_model_check_request_hold(id,operation_id,service_id,gateway_id,
                    logical_request_id,authenticated_key_fingerprint,native_thread_id,native_turn_id,
                    request_digest)
                values(?::uuid,?::uuid,?,?,?::uuid,?,?,?,?)
                """, id, operationId, principal.id(), principal.gatewayId(), logicalRequestId,
                fingerprint, threadId, turnId, digest);
            return held(store.jdbc().queryForMap("""
                select * from enterprise_ai_native_model_check_request_hold where id=?::uuid
                """, id));
        });
    }

    /** Readback is never an authorization to claim a slot or send. */
    public Hold get(GatewayServiceIdentity.Principal principal, String rawId) {
        outsideTransaction();
        String id = AiJson.uuid(rawId).toString();
        return store.tx(() -> {
            store.lockInstance();
            identities.require(principal);
            var rows = store.jdbc().queryForList("""
                select * from enterprise_ai_native_model_check_request_hold where id=?::uuid
                    and service_id=? and gateway_id=?
                """, id, principal.id(), principal.gatewayId());
            if (rows.size() != 1) throw unavailable();
            return held(rows.getFirst());
        });
    }

    private static Hold held(Map<String, Object> row) {
        return new Hold(row.get("id").toString(), row.get("operation_id").toString(),
            row.get("service_id").toString(), row.get("gateway_id").toString(),
            row.get("logical_request_id").toString(), row.get("authenticated_key_fingerprint").toString(),
            row.get("native_thread_id").toString(), row.get("native_turn_id").toString(),
            row.get("request_digest").toString(), EnterpriseStore.instant(row.get("observed_at")),
            EnterpriseStore.instant(row.get("expires_at")));
    }

    private static void outsideTransaction() {
        if (TransactionSynchronizationManager.isActualTransactionActive())
            throw new IllegalStateException("诊断原请求观察必须独立提交");
    }

    private static void nativeId(String value) {
        if (value == null || !value.matches("[A-Za-z0-9._:-]{1,128}")) throw AiJson.invalid();
    }

    private static void hash(String value) {
        if (value == null || !value.matches("[0-9a-f]{64}")) throw AiJson.invalid();
    }

    private static EnterpriseException unavailable() {
        return new EnterpriseException("NATIVE_DIAGNOSTIC_REQUEST_HOLD_UNAVAILABLE", 409,
            "当前诊断 Key 与原生请求身份无法核对");
    }
}
