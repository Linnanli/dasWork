package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.EnterpriseActor;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseStore;
import org.dromara.web.enterprise.gateway.NativeV1Contracts;
import org.dromara.web.enterprise.integration.AiContracts;
import org.dromara.web.enterprise.integration.AiJson;
import org.dromara.web.enterprise.integration.AiOperationService;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;

import java.time.Instant;
import java.util.List;

/** Admin-only original diagnostic facts. This projection cannot create a Key, call or report. */
@Service
@ConditionalOnProperty(name = "enterprise.enabled", havingValue = "true")
public final class NativeModelCheckReadService {
    public record CallClaim(String caseId, int ordinal, String claimedAt) { }
    /** Current identity comparison only; CURRENT never grants production qualification. */
    public record ReportBinding(String state, String reasonCode) { }
    /** A latest native Key readback, never a final charge or a cleanup receipt. */
    public record NativeSpendObservation(String rawAmount, String currencyEvidence, String observedAt,
                                         String nativeKeyExpiresAt, String source) { }
    public record View(String contractVersion, NativeV1Contracts.ExecutionBackend executionBackend,
                       String operationId, String checkId, String modelId, String modelRevision,
                       String priceRevision, String deploymentId, String configDigest,
                       String effectiveCostDigest, String suiteId, String suiteVersion, int maxCalls,
                       String expiresAt, AiContracts.State state, AiContracts.Phase phase,
                       String keyState, String keyVisibility, String keyIdentityState,
                       String keyCleanupState, String keyCleanupClaimedAt, String maxBudgetCny,
                       NativeSpendObservation nativeSpendObservation, List<CallClaim> callClaims,
                       DesktopNativeDiagnosticResultService.View functionalResult,
                       ReportBinding reportBinding,
                       String asOf) { }

    private final EnterpriseStore store;
    private final AiOperationService operations;
    private final NativeModelCheckKeyJournal keys;
    private final DesktopNativeDiagnosticResultService results;

    public NativeModelCheckReadService(EnterpriseStore store, AiOperationService operations,
                                       NativeModelCheckKeyJournal keys, DesktopNativeDiagnosticResultService results) {
        this.store = store;
        this.operations = operations;
        this.keys = keys;
        this.results = results;
    }

    public View read(EnterpriseActor actor, String rawOperationId) {
        String id = AiJson.uuid(rawOperationId).toString();
        return store.tx(() -> {
            store.lockInstance();
            return readWithin(actor, id);
        });
    }

    /** One authorized local snapshot; no Key creation, native refresh, cleanup or credential material is returned. */
    public NativeModelCheckKeyDiagnostic.View executionKey(EnterpriseActor actor, String rawOperationId) {
        String id = AiJson.uuid(rawOperationId).toString();
        return store.tx(() -> {
            store.lockInstance();
            authorize(actor);
            var facts = readWithin(actor, id);
            return NativeModelCheckKeyDiagnostic.project(facts, keys.get(id));
        });
    }

    /** Canonical check ID resolves to the original operation; it never creates another check. */
    public View byCheckId(EnterpriseActor actor, String rawCheckId) {
        String checkId = AiJson.uuid(rawCheckId).toString();
        return store.tx(() -> {
            store.lockInstance();
            authorize(actor);
            var rows = store.jdbc().queryForList("""
                select operation_id from enterprise_ai_native_model_check_intent where check_id=?::uuid
                """, checkId);
            if (rows.size() != 1) throw notFound();
            var view = readWithin(actor, rows.getFirst().get("operation_id").toString());
            if (!checkId.equals(view.checkId())) throw unavailable();
            return view;
        });
    }

    /** Only immutable native check identities are listed; each item is rechecked against its operation. */
    public AiContracts.Page<View> list(EnterpriseActor actor, String rawModelId, int page, int pageSize) {
        long modelId = AiJson.version(rawModelId, false);
        AiJson.page(page, pageSize);
        return store.tx(() -> {
            store.lockInstance();
            authorize(actor);
            Long total = store.jdbc().queryForObject("""
                select count(*) from enterprise_ai_native_model_check_intent where model_id=?
                """, Long.class, modelId);
            var rows = store.jdbc().queryForList("""
                select operation_id from enterprise_ai_native_model_check_intent where model_id=?
                order by created_at desc,check_id desc limit ? offset ?
                """, modelId, pageSize, (page - 1) * pageSize);
            var items = rows.stream().map(row -> readWithin(actor, row.get("operation_id").toString())).toList();
            if (items.stream().anyMatch(item -> !Long.toString(modelId).equals(item.modelId()))) throw unavailable();
            return new AiContracts.Page<>(items, total, page, pageSize, Instant.now().toString());
        });
    }

    private void authorize(EnterpriseActor actor) {
        actor.requireAiAdmin();
        store.requireCurrentActor(actor);
    }

    private View readWithin(EnterpriseActor actor, String id) {
        // The existing operation read performs the current AI-admin/session authorization.
        var operation = operations.get(actor, id);
        if (operation.kind() != AiContracts.Kind.MODEL_CHECK
            || operation.executionBackend() != NativeV1Contracts.ExecutionBackend.LITELLM_DB_API)
            throw notFound();
        var journal = keys.get(id);
        var plan = journal.original();
        if (!Long.toString(plan.modelId()).equals(operation.targetId())
            || !Long.toString(plan.modelRevision()).equals(operation.desiredRevision()))
            throw unavailable();
        var rows = store.jdbc().queryForList("""
            select case_id,ordinal,claimed_at from enterprise_ai_native_model_check_call_claim
            where operation_id=?::uuid order by ordinal
            """, id);
        var claims = rows.stream().map(row -> new CallClaim(row.get("case_id").toString(),
            ((Number) row.get("ordinal")).intValue(), EnterpriseStore.instant(row.get("claimed_at")).toString())).toList();
        if (claims.size() > plan.diagnosticKey().maxCalls()) throw unavailable();
        for (int index = 0; index < claims.size(); index++)
            if (claims.get(index).ordinal() != index + 1
                || !NativeModelDiagnosticSuite.isCallCase(claims.get(index).caseId()))
                throw unavailable();
        String keyState = journal.claimedAt() == null ? "NOT_CLAIMED"
            : journal.acknowledgement() == null ? "SEND_CLAIMED" : "ACKNOWLEDGED";
        var latest = journal.observations().isEmpty() ? null : journal.observations().getLast();
        String visibility = latest == null ? "UNOBSERVED" : latest.visibility();
        String identityState = latest == null || !"PRESENT".equals(latest.visibility()) ? "NOT_VISIBLE"
            : journal.acknowledgement() == null ? "UNCONFIRMED"
            : journal.acknowledgement().fingerprint().equals(latest.fingerprint()) ? "MATCHED" : "CONFLICT";
        var cleanupRows = store.jdbc().queryForList("""
            select claimed_at from enterprise_ai_native_model_check_key_cleanup_claim
            where operation_id=?::uuid
            """, id);
        String cleanupClaimedAt = cleanupRows.isEmpty() ? null
            : EnterpriseStore.instant(cleanupRows.getFirst().get("claimed_at")).toString();
        String cleanupState = journal.claimedAt() == null ? "NOT_REQUIRED"
            : journal.acknowledgement() == null ? "UNKNOWN"
            : latest != null && "MISSING".equals(latest.visibility()) ? "ABSENT_OBSERVED"
            : "CONFLICT".equals(identityState) ? "CONFLICT"
            : latest != null && "UNKNOWN".equals(latest.visibility()) || cleanupClaimedAt != null ? "UNKNOWN"
            : "PENDING";
        NativeSpendObservation spend = latest != null && "PRESENT".equals(latest.visibility())
            && "MATCHED".equals(identityState)
            && latest.nativeSpend() != null && latest.nativeExpiresAt() != null
            ? new NativeSpendObservation(latest.nativeSpend().toPlainString(), "UNVERIFIED", latest.recordedAt().toString(),
                latest.nativeExpiresAt().toString(), "LITELLM_KEY_LIST") : null;
        var specification = plan.diagnosticKey();
        return new View(NativeV1Contracts.VERSION, NativeV1Contracts.ExecutionBackend.LITELLM_DB_API,
            id, specification.checkId(), Long.toString(plan.modelId()), Long.toString(plan.modelRevision()),
            Long.toString(plan.priceRevision()), plan.deploymentId(), plan.configDigest(),
            plan.effectiveCostDigest(), specification.suiteId(), specification.suiteVersion(),
            specification.maxCalls(), specification.expiresAt().toString(), operation.state(),
            operation.phase(), keyState, visibility, identityState, cleanupState, cleanupClaimedAt,
            specification.maxBudget().toPlainString(),
            spend, List.copyOf(claims), results.view(id), reportBinding(id), Instant.now().toString());
    }

    private ReportBinding reportBinding(String operationId) {
        String state=store.jdbc().queryForObject("""
            select case when qualification_binding is null then 'UNBOUND'
                when enterprise_ai_native_model_business_binding(model_id,model_revision,price_revision) is null then 'UNAVAILABLE'
                when qualification_binding=enterprise_ai_native_model_business_binding(model_id,model_revision,price_revision)
                    then 'CURRENT' else 'CHANGED' end
            from enterprise_ai_native_model_check_intent where operation_id=?::uuid
            """,String.class,operationId);
        String reason=switch(state) {
            case "CURRENT" -> null;
            case "CHANGED" -> "NATIVE_CHECK_BINDING_CHANGED";
            default -> "NATIVE_CHECK_BINDING_UNAVAILABLE";
        };
        return new ReportBinding(state,reason);
    }

    private static EnterpriseException notFound() {
        return new EnterpriseException("NOT_FOUND", 404, "操作不存在");
    }

    private static EnterpriseException unavailable() {
        return new EnterpriseException("NATIVE_DIAGNOSTIC_SOURCE_UNAVAILABLE", 409,
            "诊断原始身份或调用占用无法核对");
    }
}
