package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.gateway.NativeV1Contracts;
import org.dromara.web.enterprise.integration.AiOperationHandler;
import org.dromara.web.enterprise.integration.AiOperationService;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

import java.util.Set;
import static org.dromara.web.enterprise.integration.AiContracts.*;

/** Retained diagnostic worker only closes old execution authority and cleans the original Key. */
@Component
@ConditionalOnProperty(name = "enterprise.enabled", havingValue = "true")
public final class NativeModelCheckHandler implements AiOperationHandler {
    private final NativeModelCheckKeyCleanupWorker cleanup;
    private final DesktopNativeDiagnosticResultService results;

    public NativeModelCheckHandler(NativeModelCheckKeyCleanupWorker cleanup, DesktopNativeDiagnosticResultService results) {
        this.cleanup = cleanup; this.results = results;
    }

    @Override public NativeV1Contracts.ExecutionBackend executionBackend() { return NativeV1Contracts.ExecutionBackend.LITELLM_DB_API; }
    @Override public Set<Kind> kinds() { return Set.of(Kind.MODEL_CHECK); }
    @Override public Set<String> allowedActions(AiOperationService.Snapshot operation) { return Set.of("RECONCILE", "CLEANUP", "CANCEL"); }
    @Override public boolean requiresOrigin(AiOperationService.Work work) { return false; }
    @Override public Transition perform(AiOperationService.Work work, LeaseControl lease) {
        lease.requireCurrent();
        var operation = work.operation();
        if (operation.kind() != Kind.MODEL_CHECK || operation.executionBackend() != executionBackend())
            throw new IllegalArgumentException("诊断工作者不支持此操作");
        if (operation.phase() == Phase.CLEANUP) return clean(work, lease);
        if (operation.cancelRequested() || work.action() == WorkAction.CANCEL)
            return closing("NATIVE_DIAGNOSTIC_CANCELLED");
        var completed = results.original(operation.id());
        if (completed != null) return closing("NATIVE_DIAGNOSTIC_SUITE_" + completed.outcome().state());
        // Never issue or deliver a diagnostic Key, including work queued before retirement.
        return closing("NATIVE_DIAGNOSTIC_EXECUTION_RETIRED");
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
