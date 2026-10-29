package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.EnterpriseStore;
import org.dromara.web.enterprise.execution.ExecutionProof;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/** Original signed Main result intake and readback with a separate current qualification projection. */
@Service
@ConditionalOnProperty(name = "enterprise.enabled", havingValue = "true")
public final class DesktopNativeDiagnosticResultService {
    public record Receipt(int schemaVersion, String profile, String id, String operationId, String checkId,
        String executionInstanceId, String payloadSha256, String signatureHash, String receivedAt) { }
    public record Stored(NativeDiagnosticSuiteOutcome outcome, Receipt receipt) { }
    public record CaseView(String caseId, String state, String reason) { }
    public record View(String state, boolean runtimeClosed, String receivedAt, String source,
        List<CaseView> cases, int sendClaimCount, String actualUpstreamSendCount, String providerStopped,
        String costState, boolean productionQualified, List<String> qualificationBlockedReasons) { }

    private final EnterpriseStore store;
    private final EnterpriseSessions sessions;
    private final NativeModelCheckKeyJournal keys;
    private final AiJson json;
    private final List<AiModelQualification> qualifications;

    public DesktopNativeDiagnosticResultService(EnterpriseStore store, EnterpriseSessions sessions,
                                                NativeModelCheckKeyJournal keys, AiJson json) {
        this(store,sessions,keys,json,List.of());
    }

    @Autowired
    public DesktopNativeDiagnosticResultService(EnterpriseStore store, EnterpriseSessions sessions,
        NativeModelCheckKeyJournal keys, AiJson json, List<AiModelQualification> qualifications) {
        this.store = store; this.sessions = sessions; this.keys = keys; this.json = json;
        this.qualifications=List.copyOf(qualifications);
    }

    /** A retry with exactly the retained signature can only return the first receipt. Main recovery uses GET. */
    public Receipt submit(String rawOperationId, NativeDiagnosticSuiteOutcome outcome, String signature) {
        outsideTransaction();
        String operationId = AiJson.uuid(rawOperationId).toString();
        if (outcome == null || !operationId.equals(outcome.operationId()) || signature == null
            || !signature.matches("[A-Za-z0-9+/]{86}==")) throw AiJson.invalid();
        byte[] payload = outcome.payload();
        String payloadHash = ExecutionProof.hash(payload), signatureHash = ExecutionProof.hash(signature.getBytes(StandardCharsets.US_ASCII));
        var actor = sessions.requireDesktop();
        if (!actor.isEnterpriseAdmin()) throw unavailable();
        var origin = sessions.requireDesktopOrigin(actor.userId(), actor.authVersion(), sessions.desktopOriginReference());
        if (!origin.reference().equals(outcome.sessionRef())) throw unavailable();
        return store.tx(() -> {
            sessions.requireDesktopOriginCommit(origin.userId(), origin.authVersion(), origin.reference());
            store.requireCurrentActor(actor); store.lockInstance();
            var owner = store.jdbc().queryForList("""
                select actor_id,actor_auth_version from enterprise_ai_operation
                where id=?::uuid and kind='MODEL_CHECK' and execution_backend='LITELLM_DB_API' for update
                """, operationId);
            if (owner.size() != 1 || EnterpriseStore.number(owner.getFirst().get("actor_id")) != actor.userId()
                || EnterpriseStore.number(owner.getFirst().get("actor_auth_version")) != actor.authVersion()) throw unavailable();
            Stored retained = original(operationId);
            if (retained != null) {
                if (!retained.receipt().payloadSha256().equals(payloadHash)
                    || !retained.receipt().signatureHash().equals(signatureHash)
                    || !retained.outcome().sessionRef().equals(origin.reference())) throw unavailable();
                return retained.receipt();
            }
            var original = keys.get(operationId);
            var plan = original.original();
            if (original.acknowledgement() == null || !plan.diagnosticKey().checkId().equals(outcome.checkId())
                || !NativeModelDiagnosticSuite.accepts(plan.diagnosticKey())
                || !original.acknowledgement().fingerprint().equals(outcome.authenticatedKeyFingerprint())
                || Instant.parse(outcome.startedAt()).isBefore(plan.createdAt().minusSeconds(5))
                || Instant.parse(outcome.startedAt()).isAfter(plan.diagnosticKey().expiresAt())
                || Instant.parse(outcome.completedAt()).isAfter(Instant.now().plusSeconds(5))) throw unavailable();
            var proofs = store.jdbc().queryForList("""
                select public_key from enterprise_ai_execution_instance
                where id=?::uuid and session_ref=?::uuid and expires_at>clock_timestamp()
                """, outcome.executionInstanceId(), origin.reference());
            if (proofs.size() != 1) throw unavailable();
            ExecutionProof.verify(proofs.getFirst().get("public_key").toString(), payload, signature);
            var deliveries = store.jdbc().queryForList("""
                select state,session_ref,execution_instance_id from enterprise_ai_native_model_check_key_delivery
                where operation_id=?::uuid and check_id=?::uuid and fingerprint=?
                """, operationId, outcome.checkId(), outcome.authenticatedKeyFingerprint());
            if (deliveries.size() != 1) throw unavailable();
            var delivery = deliveries.getFirst();
            boolean bound = !"AVAILABLE".equals(delivery.get("state"));
            if (bound && (!outcome.sessionRef().equals(String.valueOf(delivery.get("session_ref")))
                || !outcome.executionInstanceId().equals(String.valueOf(delivery.get("execution_instance_id"))))) throw unavailable();
            if (!"CLAIMED".equals(delivery.get("state")) && outcome.cases().stream()
                .anyMatch(item -> item.nativeTurnId() != null || "PASSED".equals(item.state()))) throw unavailable();
            for (var item : outcome.cases()) requireOriginalCase(outcome, item);
            String id = UUID.randomUUID().toString();
            store.jdbc().update("""
                insert into enterprise_ai_native_model_check_result
                    (id,operation_id,check_id,execution_instance_id,session_ref,actor_id,actor_auth_version,
                     payload_sha256,signature_hash,outcome)
                values (?::uuid,?::uuid,?::uuid,?::uuid,?::uuid,?,?,?,?,?::jsonb)
                """, id, operationId, outcome.checkId(), outcome.executionInstanceId(), origin.reference(),
                actor.userId(), actor.authVersion(), payloadHash, signatureHash, json.write(outcome));
            return original(operationId).receipt();
        });
    }

    /** Current desktop session reads the original receipt, even if the old Main instance has expired. */
    public Receipt get(String rawOperationId) {
        outsideTransaction();
        String operationId = AiJson.uuid(rawOperationId).toString();
        var actor = sessions.requireDesktop();
        if (!actor.isEnterpriseAdmin()) throw unavailable();
        var origin = sessions.requireDesktopOrigin(actor.userId(), actor.authVersion(), sessions.desktopOriginReference());
        return store.tx(() -> {
            sessions.requireDesktopOriginCommit(origin.userId(), origin.authVersion(), origin.reference());
            store.requireCurrentActor(actor);
            var owners = store.jdbc().queryForList("""
                select id from enterprise_ai_native_model_check_result where operation_id=?::uuid
                    and actor_id=? and actor_auth_version=? and session_ref=?::uuid
                """, operationId, actor.userId(), actor.authVersion(), origin.reference());
            if (owners.size() != 1) throw unavailable();
            return original(operationId).receipt();
        });
    }

    /** Internal immutable source for worker and authorized admin projections; it never polls or sends externally. */
    public Stored original(String rawOperationId) {
        String operationId = AiJson.uuid(rawOperationId).toString();
        var rows = store.jdbc().queryForList("select * from enterprise_ai_native_model_check_result where operation_id=?::uuid", operationId);
        if (rows.isEmpty()) return null;
        if (rows.size() != 1) throw unavailable();
        var row = rows.getFirst();
        var outcome = json.read(row.get("outcome").toString(), NativeDiagnosticSuiteOutcome.class);
        if (!operationId.equals(outcome.operationId())
            || !outcome.checkId().equals(row.get("check_id").toString())
            || !outcome.executionInstanceId().equals(row.get("execution_instance_id").toString())
            || !outcome.sessionRef().equals(row.get("session_ref").toString())
            || !row.get("payload_sha256").equals(ExecutionProof.hash(outcome.payload()))) throw unavailable();
        return new Stored(outcome, receipt(row));
    }

    /** Caller already authorizes the operation. Functional status is separate from supplier stop and billing. */
    public View view(String operationId) {
        return store.tx(()->{store.lockInstance();return currentView(AiJson.uuid(operationId).toString());});
    }

    private View currentView(String operationId) {
        Stored retained = original(operationId);
        if (retained == null) return null;
        var value = retained.outcome();
        Integer claims = store.jdbc().queryForObject("select count(*) from enterprise_ai_native_model_check_call_claim where operation_id=?::uuid", Integer.class, operationId);
        var blockers=qualification(operationId,value.checkId());
        return new View(value.state(), value.runtimeClosed(), retained.receipt().receivedAt(), "SIGNED_TRUSTED_MAIN_V1",
            value.cases().stream().map(item -> new CaseView(item.caseId(), item.state(), item.reason())).toList(),
            claims, "UNKNOWN", "UNKNOWN", "UNVERIFIED", blockers.isEmpty(),blockers);
    }

    private List<String> qualification(String operationId,String checkId) {
        if(qualifications.size()!=1)return List.of("QUALIFICATION_NOT_CONNECTED");
        var rows=store.jdbc().queryForList("select qualification_binding from enterprise_ai_native_model_check_intent where operation_id=?::uuid and check_id=?::uuid",operationId,checkId);
        if(rows.size()!=1 || rows.getFirst().get("qualification_binding")==null)return List.of("NATIVE_CHECK_BINDING_UNAVAILABLE");
        try {
            var binding=json.read(rows.getFirst().get("qualification_binding").toString(),AiModelQualification.Binding.class);
            var blockers=qualifications.getFirst().blockedReasons(binding,checkId);
            if(blockers==null || blockers.stream().anyMatch(reason->reason==null || !reason.matches("[A-Z][A-Z0-9_]{0,127}")))
                return List.of("QUALIFICATION_UNAVAILABLE");
            return List.copyOf(blockers);
        }catch(RuntimeException unavailable){return List.of("QUALIFICATION_UNAVAILABLE");}
    }

    private void requireOriginalCase(NativeDiagnosticSuiteOutcome outcome, NativeDiagnosticSuiteOutcome.CaseOutcome item) {
        if (item.holdId() == null) return;
        var rows = store.jdbc().queryForList("""
            select h.*,c.id as confirmation_id,c.case_id,c.execution_instance_id,c.session_ref,
                s.id as send_claim_id,s.case_id as send_case_id
            from enterprise_ai_native_model_check_request_hold h
            left join enterprise_ai_native_model_check_case_confirmation c on c.hold_id=h.id
            left join enterprise_ai_native_model_check_call_claim s
                on s.operation_id=h.operation_id and s.logical_request_id=h.logical_request_id
            where h.id=?::uuid
            """, item.holdId());
        if (rows.size() != 1) throw unavailable();
        var row = rows.getFirst();
        if (!outcome.operationId().equals(String.valueOf(row.get("operation_id")))
            || !outcome.nativeThreadId().equals(row.get("native_thread_id"))
            || !item.nativeTurnId().equals(row.get("native_turn_id"))
            || !item.logicalRequestId().equals(String.valueOf(row.get("logical_request_id")))
            || !outcome.authenticatedKeyFingerprint().equals(row.get("authenticated_key_fingerprint"))
            || item.confirmationId() != null && (!item.confirmationId().equals(String.valueOf(row.get("confirmation_id")))
                || !item.caseId().equals(row.get("case_id"))
                || !outcome.executionInstanceId().equals(String.valueOf(row.get("execution_instance_id")))
                || !outcome.sessionRef().equals(String.valueOf(row.get("session_ref"))))) throw unavailable();
        if ("PASSED".equals(item.state()) && (row.get("send_claim_id") == null || !item.caseId().equals(row.get("send_case_id")))) throw unavailable();
    }

    private static Receipt receipt(Map<String,Object> row) {
        return new Receipt(1, NativeDiagnosticSuiteOutcome.PROFILE, row.get("id").toString(),
            row.get("operation_id").toString(), row.get("check_id").toString(), row.get("execution_instance_id").toString(),
            row.get("payload_sha256").toString(), row.get("signature_hash").toString(), EnterpriseStore.instant(row.get("received_at")).toString());
    }
    private static void outsideTransaction() {
        if (TransactionSynchronizationManager.isActualTransactionActive()) throw new IllegalStateException("诊断结果必须独立提交");
    }
    private static EnterpriseException unavailable() {
        return new EnterpriseException("NATIVE_DIAGNOSTIC_RESULT_UNAVAILABLE",409,"原诊断结果、Main 身份或原调用记录无法核对");
    }
}
