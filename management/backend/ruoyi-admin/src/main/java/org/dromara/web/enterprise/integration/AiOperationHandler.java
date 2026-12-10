package org.dromara.web.enterprise.integration;

import org.dromara.web.enterprise.gateway.NativeV1Contracts.ExecutionBackend;
import java.util.Set;
import static org.dromara.web.enterprise.integration.AiContracts.*;

/** A domain-owned, fixed-kind worker. External facts are observed outside PG transactions. */
public interface AiOperationHandler {
    ExecutionBackend executionBackend();
    Set<Kind> kinds();
    Set<String> allowedActions(AiOperationService.Snapshot operation);
    /** Irreversible, already-reserved destruction and cancellation must converge after the initiating session expires. */
    default boolean requiresOrigin(AiOperationService.Work work) {
        return work.action() == WorkAction.EXECUTE || work.action() == WorkAction.RETRY;
    }
    /** On reclaimed leases work.action is RECONCILE, regardless of the interrupted original action. */
    Transition perform(AiOperationService.Work work, LeaseControl lease);
    /** Pure scheduling decision for a RUNNING continuation; polling must not spin the outbox. */
    default int continuationDelaySeconds(AiOperationService.Work work, Transition transition) { return 0; }
    /** Local DB changes only. Called under the current lease/version CAS in the same transaction as the outcome. */
    default void commit(AiOperationService.Work work, Transition transition) { }
    interface LeaseControl {
        void requireCurrent();
        boolean renew();
    }
    record Transition(State state, Phase phase, CleanupState cleanupState, OperationResult result,
                      String errorCode, boolean appliesBusiness) { }
}
