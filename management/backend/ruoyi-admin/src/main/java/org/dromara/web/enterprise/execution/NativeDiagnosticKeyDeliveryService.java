package org.dromara.web.enterprise.execution;

import org.dromara.web.enterprise.EnterpriseActor;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.EnterpriseStore;
import org.dromara.web.enterprise.gateway.LiteLlmAdminAdapter;
import org.dromara.web.enterprise.gateway.NativeDiagnosticKeyDeliveryStore;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.Arrays;
import java.util.Map;

/** PG commits the one-use owner before Redis GETDEL; only a final authorized commit may output material. */
@Service
@ConditionalOnProperty(name = {"enterprise.enabled", "enterprise.ai.native-credential.enabled"}, havingValue = "true")
public final class NativeDiagnosticKeyDeliveryService {
    public static final String PROFILE = "NATIVE_DIAGNOSTIC_KEY_DELIVERY_V1";
    public record Delivery(int schemaVersion, String profile, String operationId, String checkId,
                           String fingerprint, String expiresAt, String nativeExpiresAt, String state) { }
    public record Claim(int schemaVersion, String executionInstanceId, String claimNonce, String signature) {
        @Override public String toString() { return "Claim[schemaVersion=" + schemaVersion + "]"; }
    }
    private record Source(Delivery delivery, String ciphertextHash) { }
    private final EnterpriseStore store;
    private final EnterpriseSessions sessions;
    private final NativeDiagnosticKeyDeliveryStore copies;

    public NativeDiagnosticKeyDeliveryService(EnterpriseStore store, EnterpriseSessions sessions,
                                               NativeDiagnosticKeyDeliveryStore copies) {
        this.store = store;
        this.sessions = sessions;
        this.copies = copies;
    }

    /** Called only by the original generation callback after its immutable native ACK has committed. */
    public void publish(String rawOperationId, char[] material) {
        outsideTransaction();
        String operationId = canonical(rawOperationId);
        var context = store.tx(() -> {
            store.lockInstance();
            var rows = store.jdbc().queryForList("""
                select i.check_id,a.fingerprint,least(clock_timestamp()+interval '25 seconds',
                    i.expires_at-interval '1 second',a.native_expires_at-interval '1 second') as expires_at
                from enterprise_ai_native_model_check_intent i
                join enterprise_ai_native_model_check_key_ack a on a.operation_id=i.operation_id
                join enterprise_ai_operation o on o.id=i.operation_id
                where i.operation_id=?::uuid and o.state='RUNNING' and not o.cancel_requested
                    and not exists(select 1 from enterprise_ai_native_model_check_key_delivery d where d.operation_id=i.operation_id)
                for update of o
                """, operationId);
            if (rows.size() != 1) throw unavailable();
            var row = rows.getFirst();
            return new NativeDiagnosticKeyDeliveryStore.Context(operationId, row.get("check_id").toString(),
                row.get("fingerprint").toString(), EnterpriseStore.instant(row.get("expires_at")));
        });
        var prepared = copies.prepare(context, material);
        store.tx(() -> {
            store.lockInstance();
            // The frozen PG guard rechecks the original operation, intent, native ACK and current candidate.
            store.jdbc().update("""
                insert into enterprise_ai_native_model_check_key_delivery
                    (operation_id,check_id,fingerprint,ciphertext_hash,expires_at,state)
                values(?::uuid,?::uuid,?,?,?,'AVAILABLE')
                """, operationId, context.checkId(), context.fingerprint(), prepared.ciphertextHash(),
                Timestamp.from(context.expiresAt()));
            return null;
        });
        try {
            copies.publish(prepared);
        } catch (RuntimeException failure) {
            // The durable original row prevents republishing after a crash, Redis loss or uncertain write.
            try { copies.delete(operationId); } catch (RuntimeException cleanup) { failure.addSuppressed(cleanup); }
            throw failure;
        }
    }

    /** Readback returns original metadata only, including after a lost claim response. */
    public Delivery current(String rawOperationId, String rawInstanceId) {
        outsideTransaction();
        String operationId = canonical(rawOperationId), instanceId = canonical(rawInstanceId);
        var actor = administrator();
        var origin = origin(actor);
        return store.tx(() -> {
            authorize(actor, origin, instanceId);
            return source(operationId, actor, false).delivery();
        });
    }

    public void claim(String rawOperationId, Claim claim, LiteLlmAdminAdapter.KeyConsumer consume) {
        outsideTransaction();
        String operationId = canonical(rawOperationId);
        if (claim == null || claim.schemaVersion() != 1 || consume == null) throw AiJson.invalid();
        String instanceId = canonical(claim.executionInstanceId()), nonce = canonical(claim.claimNonce());
        var actor = administrator();
        var origin = origin(actor);
        Source original = store.tx(() -> {
            String publicKey = authorize(actor, origin, instanceId);
            var found = source(operationId, actor, true);
            if (!"AVAILABLE".equals(found.delivery().state())) throw unavailable();
            ExecutionProof.verify(publicKey,
                NativeDiagnosticKeyClaimProof.payload(found.delivery(), instanceId, origin.reference(), nonce), claim.signature());
            if (store.jdbc().update("""
                update enterprise_ai_native_model_check_key_delivery
                set state='CLAIMING',session_ref=?::uuid,execution_instance_id=?::uuid,claim_nonce=?::uuid
                where operation_id=?::uuid and state='AVAILABLE'
                """, origin.reference(), instanceId, nonce, operationId) != 1) throw unavailable();
            return found;
        });
        var delivery = original.delivery();
        char[] material = copies.take(new NativeDiagnosticKeyDeliveryStore.Context(operationId, delivery.checkId(),
            delivery.fingerprint(), Instant.parse(delivery.expiresAt())), original.ciphertextHash());
        try {
            store.tx(() -> {
                authorize(actor, origin, instanceId);
                // Cancellation, actor/session expiry, stale observations and candidate changes are checked again by PG.
                if (store.jdbc().update("""
                    update enterprise_ai_native_model_check_key_delivery set state='CLAIMED'
                    where operation_id=?::uuid and state='CLAIMING' and session_ref=?::uuid
                        and execution_instance_id=?::uuid and claim_nonce=?::uuid
                    """, operationId, origin.reference(), instanceId, nonce) != 1) throw unavailable();
                return null;
            });
            consume.accept(new LiteLlmAdminAdapter.NativeKey(delivery.fingerprint(),
                "dw-diagnostic-" + delivery.checkId(), Instant.parse(delivery.nativeExpiresAt())), material);
        } finally {
            Arrays.fill(material, '\0');
        }
    }

    private String authorize(EnterpriseActor actor, EnterpriseSessions.DesktopOrigin origin, String instanceId) {
        store.lockInstance();
        sessions.requireDesktopOriginCommit(actor.userId(), actor.authVersion(), origin.reference());
        store.requireCurrentActor(actor);
        var proofs = store.jdbc().queryForList("""
            select public_key from enterprise_ai_execution_instance
            where id=?::uuid and session_ref=?::uuid and expires_at>clock_timestamp()
            """, instanceId, origin.reference());
        if (proofs.size() != 1) throw unavailable();
        return proofs.getFirst().get("public_key").toString();
    }

    private Source source(String operationId, EnterpriseActor actor, boolean lock) {
        var rows = store.jdbc().queryForList("""
            select d.*,a.native_expires_at from enterprise_ai_native_model_check_key_delivery d
            join enterprise_ai_native_model_check_key_ack a on a.operation_id=d.operation_id
            join enterprise_ai_operation o on o.id=d.operation_id
            where d.operation_id=?::uuid and o.actor_id=? and o.actor_auth_version=?
                and o.kind='MODEL_CHECK' and o.execution_backend='LITELLM_DB_API'
            """ + (lock ? " for update of d" : ""), operationId, actor.userId(), actor.authVersion());
        if (rows.size() != 1) throw unavailable();
        Map<String, Object> row = rows.getFirst();
        return new Source(new Delivery(1, PROFILE, operationId, row.get("check_id").toString(),
            row.get("fingerprint").toString(), EnterpriseStore.instant(row.get("expires_at")).toString(),
            EnterpriseStore.instant(row.get("native_expires_at")).toString(), row.get("state").toString()),
            row.get("ciphertext_hash").toString());
    }

    private EnterpriseActor administrator() {
        var actor = sessions.requireDesktop();
        actor.requireEnterpriseAdmin();
        return actor;
    }

    private EnterpriseSessions.DesktopOrigin origin(EnterpriseActor actor) {
        return sessions.requireDesktopOrigin(actor.userId(), actor.authVersion(), sessions.desktopOriginReference());
    }

    private static String canonical(String value) {
        if (value == null || !AiJson.uuid(value).toString().equals(value)) throw AiJson.invalid();
        return value;
    }

    private static void outsideTransaction() {
        if (TransactionSynchronizationManager.isActualTransactionActive())
            throw new IllegalStateException("诊断 Key 交付必须独立提交");
    }

    private static EnterpriseException unavailable() {
        return new EnterpriseException("NATIVE_DIAGNOSTIC_DELIVERY_UNAVAILABLE", 410,
            "原诊断 Key 交付已消费、丢失或无法核对，请查看原检查结果");
    }
}
