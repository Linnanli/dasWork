package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.gateway.NativeV1Contracts;
import org.dromara.web.enterprise.integration.AiOperationHandler;
import org.dromara.web.enterprise.integration.AiOperationService;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

import java.time.Instant;
import java.util.Set;
import static org.dromara.web.enterprise.integration.AiContracts.*;

/** Native diagnostic lifecycle. Key readiness never substitutes for a suite report or business qualification. */
@Component
@ConditionalOnProperty(name = "enterprise.enabled", havingValue = "true")
public final class NativeModelCheckHandler implements AiOperationHandler {
    private final EnterpriseSessions sessions;
    private final NativeModelCheckKeyJournal keys;
    private final NativeModelCheckKeyIssuanceService issuance;
    private final NativeModelCheckLifecycle lifecycle;
    private final NativeModelCheckKeyCleanupWorker cleanup;
    private final DesktopNativeDiagnosticResultService results;

    public NativeModelCheckHandler(EnterpriseSessions sessions, NativeModelCheckKeyJournal keys,
                                   NativeModelCheckKeyIssuanceService issuance, NativeModelCheckLifecycle lifecycle,
                                   NativeModelCheckKeyCleanupWorker cleanup, DesktopNativeDiagnosticResultService results) {
        this.sessions = sessions; this.keys = keys; this.issuance = issuance;
        this.lifecycle = lifecycle; this.cleanup = cleanup; this.results = results;
    }

    @Override public NativeV1Contracts.ExecutionBackend executionBackend() { return NativeV1Contracts.ExecutionBackend.LITELLM_DB_API; }
    @Override public Set<Kind> kinds() { return Set.of(Kind.MODEL_CHECK); }
    @Override public Set<String> allowedActions(AiOperationService.Snapshot operation) { return Set.of("RECONCILE", "CLEANUP", "CANCEL"); }
    @Override public boolean requiresOrigin(AiOperationService.Work work) { return false; }
    @Override public int continuationDelaySeconds(AiOperationService.Work work, Transition next) {
        return next.phase() == Phase.CHECKING ? 3 : 0;
    }

    @Override public Transition perform(AiOperationService.Work work, LeaseControl lease) {
        lease.requireCurrent();
        var operation = work.operation();
        if (operation.kind() != Kind.MODEL_CHECK || operation.executionBackend() != executionBackend())
            throw new IllegalArgumentException("诊断工作者不支持此操作");
        if (operation.phase() == Phase.CLEANUP) return clean(work, lease);
        var original = keys.get(operation.id());
        if (operation.cancelRequested() || work.action() == WorkAction.CANCEL)
            return closing("NATIVE_DIAGNOSTIC_CANCELLED");
        var completed = results.original(operation.id());
        if (completed != null) return closing("NATIVE_DIAGNOSTIC_SUITE_" + completed.outcome().state());
        Instant now = Instant.now();
        if (!original.original().diagnosticKey().expiresAt().isAfter(now)
            || original.acknowledgement() != null && !original.acknowledgement().nativeExpiresAt().isAfter(now))
            return closing("NATIVE_DIAGNOSTIC_EXPIRED");
        try {
            var authority = work.authorization();
            sessions.requireAiOrigin(authority.actorId(), authority.actorAuthVersion(), authority.sessionRef());
        } catch (EnterpriseException revoked) {
            if (revoked.status() != 401 && revoked.status() != 403) throw revoked;
            return closing("ORIGIN_AUTHORIZATION_REVOKED");
        }
        if (!lifecycle.current(original.original())) return closing("NATIVE_DIAGNOSTIC_CANDIDATE_CHANGED");
        // First generation is claimed by the issuance journal. Reclaimed work only reads that original claim.
        try { original = issuance.issue(work, lease); }
        catch (RuntimeException uncertain) {
            lease.requireCurrent();
            if (keys.get(operation.id()).claimedAt() == null) throw uncertain;
            return closing("NATIVE_DIAGNOSTIC_KEY_UNCONFIRMED");
        }
        if (original.acknowledgement() == null) return closing("NATIVE_DIAGNOSTIC_KEY_UNCONFIRMED");
        var latest = original.observations().isEmpty() ? null : original.observations().getLast();
        if (latest == null || !"PRESENT".equals(latest.visibility())
            || !original.acknowledgement().fingerprint().equals(latest.fingerprint())
            || !original.acknowledgement().nativeExpiresAt().equals(latest.nativeExpiresAt()))
            return closing("NATIVE_DIAGNOSTIC_KEY_UNCONFIRMED");
        if (latest.nativeSpend() == null || latest.nativeSpend().compareTo(original.original().diagnosticKey().maxBudget()) >= 0)
            return closing("NATIVE_DIAGNOSTIC_BUDGET_EXHAUSTED");
        NativeModelCheckLifecycle.Delivery delivery;
        try { delivery = lifecycle.delivery(original); }
        catch (EnterpriseException unavailable) { return closing("NATIVE_DIAGNOSTIC_DELIVERY_UNCONFIRMED"); }
        if (!"CLAIMED".equals(delivery.state()) && !delivery.expiresAt().isAfter(Instant.now().plusSeconds(5)))
            return closing("NATIVE_DIAGNOSTIC_DELIVERY_EXPIRED");
        lease.requireCurrent();
        // The one-use claim requires CHECKING. READY is a committed step before Main can claim the Key.
        Phase next = operation.phase() == Phase.CHECK_DEPLOYING ? Phase.CHECK_READY : Phase.CHECKING;
        return new Transition(State.RUNNING, next, CleanupState.PENDING, null, null, false);
    }

    private Transition clean(AiOperationService.Work work, LeaseControl lease) {
        var outcome = cleanup.cleanup(work, lease);
        if (outcome == NativeModelCheckKeyCleanupWorker.Outcome.UNKNOWN)
            return new Transition(State.UNKNOWN, Phase.CLEANUP, CleanupState.UNKNOWN, null,
                "NATIVE_DIAGNOSTIC_CLEANUP_UNCONFIRMED", false);
        boolean cancelled = work.operation().cancelRequested() || work.action() == WorkAction.CANCEL
            || "NATIVE_DIAGNOSTIC_CANCELLED".equals(work.operation().errorCode());
        var retained = results.original(work.operation().id());
        String functional = retained == null ? null : retained.outcome().state();
        State state = cancelled || "CANCELLED".equals(functional) ? State.CANCELLED
            : "PASSED".equals(functional) ? State.SUCCEEDED
            : "UNKNOWN".equals(functional) ? State.UNKNOWN : State.FAILED;
        String reason = state == State.SUCCEEDED || state == State.CANCELLED ? null
            : functional == null ? work.operation().errorCode() : "NATIVE_DIAGNOSTIC_SUITE_" + functional;
        // Functional success with a closed original Key never activates a model or supplies billing evidence.
        return new Transition(state, Phase.CLEANUP,
            outcome == NativeModelCheckKeyCleanupWorker.Outcome.NOT_REQUIRED ? CleanupState.NOT_REQUIRED : CleanupState.CONFIRMED,
            null, reason, false);
    }

    private static Transition closing(String reason) {
        return new Transition(State.RUNNING, Phase.CLEANUP, CleanupState.PENDING, null, reason, false);
    }
}
