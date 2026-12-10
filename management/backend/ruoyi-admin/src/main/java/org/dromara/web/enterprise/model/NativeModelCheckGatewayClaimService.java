package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseStore;
import org.dromara.web.enterprise.gateway.GatewayServiceIdentity;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.util.List;
import java.util.Map;

/** The authenticated gateway can consume one original call slot only after Main's durable confirmation. */
@Service
@ConditionalOnProperty(name = {"enterprise.enabled", "enterprise.ai.gateway.enabled"}, havingValue = "true")
public final class NativeModelCheckGatewayClaimService {
    public record Original(NativeModelCheckRequestHoldStore.Hold hold,
                           DesktopNativeDiagnosticCaseConfirmationService.Confirmation confirmation) { }
    public record Claim(Original original, NativeModelCheckCallJournal.Entry call) { }

    private final EnterpriseStore store;
    private final GatewayServiceIdentity identities;

    public NativeModelCheckGatewayClaimService(EnterpriseStore store, GatewayServiceIdentity identities) {
        this.store = store;
        this.identities = identities;
    }

    /** Read-only discovery; a missing confirmation returns null and never reserves a call. */
    public Original discover(GatewayServiceIdentity.Principal principal, String rawHoldId) {
        outsideTransaction();
        String holdId = AiJson.uuid(rawHoldId).toString();
        return store.tx(() -> original(principal, holdId));
    }

    /** One irreversible insert. An uncertain response must never call this method again. */
    public Claim claim(GatewayServiceIdentity.Principal principal, String rawHoldId) {
        outsideTransaction();
        String holdId = AiJson.uuid(rawHoldId).toString();
        Original source = store.tx(() -> original(principal, holdId));
        if (source.confirmation() == null) throw unavailable();
        var hold = source.hold();
        var request = new NativeModelCheckCallJournal.Request(hold.operationId(),
            source.confirmation().caseId(), hold.logicalRequestId(), hold.nativeThreadId(),
            hold.nativeTurnId(), hold.authenticatedKeyFingerprint(), hold.requestDigest());
        var calls = new NativeModelCheckCallJournal(store, current -> {
            Original checked = original(principal, holdId);
            if (checked.confirmation() == null || !same(source, checked)
                || !current.equals(request)) throw unavailable();
        });
        // recordConfirmedCall commits independently before the caller receives maySend.
        NativeModelCheckCallJournal.Entry call = calls.recordConfirmedCall(request);
        return new Claim(source, call);
    }

    private Original original(GatewayServiceIdentity.Principal principal, String holdId) {
        identities.require(principal);
        List<Map<String, Object>> rows = store.jdbc().queryForList("""
            select * from enterprise_ai_native_model_check_request_hold
            where id=?::uuid and service_id=? and gateway_id=?
            """, holdId, principal.id(), principal.gatewayId());
        if (rows.size() != 1) throw unavailable();
        var hold = held(rows.getFirst());
        var confirmations = store.jdbc().queryForList("""
            select * from enterprise_ai_native_model_check_case_confirmation where hold_id=?::uuid
            """, holdId);
        if (confirmations.size() > 1) throw unavailable();
        return new Original(hold, confirmations.isEmpty() ? null : confirmed(confirmations.getFirst()));
    }

    private static boolean same(Original first, Original second) {
        return first.hold().equals(second.hold()) && first.confirmation().equals(second.confirmation());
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

    private static DesktopNativeDiagnosticCaseConfirmationService.Confirmation confirmed(Map<String, Object> row) {
        return new DesktopNativeDiagnosticCaseConfirmationService.Confirmation(1,
            NativeDiagnosticCaseConfirmationProof.PROFILE, row.get("id").toString(),
            row.get("operation_id").toString(), row.get("case_id").toString(),
            row.get("hold_id").toString(), row.get("execution_instance_id").toString(),
            row.get("signature_hash").toString(), EnterpriseStore.instant(row.get("confirmed_at")).toString());
    }

    private static void outsideTransaction() {
        if (TransactionSynchronizationManager.isActualTransactionActive())
            throw new IllegalStateException("诊断调用占用必须独立提交");
    }

    private static EnterpriseException unavailable() {
        return new EnterpriseException("NATIVE_DIAGNOSTIC_CALL_NOT_ALLOWED", 409,
            "原网关观察与 Main case 确认无法核对");
    }
}
