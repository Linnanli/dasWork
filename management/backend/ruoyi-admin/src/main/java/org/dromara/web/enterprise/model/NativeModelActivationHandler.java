package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.gateway.NativeV1Contracts;
import org.dromara.web.enterprise.integration.*;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

import java.util.Set;
import static org.dromara.web.enterprise.integration.AiContracts.*;

/** Retires queued legacy report switches; an already committed historical result is never applied again. */
@Component
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class NativeModelActivationHandler implements AiOperationHandler {
    public boolean requiresOrigin(AiOperationService.Work work) {return false;}
    public NativeV1Contracts.ExecutionBackend executionBackend() {return NativeV1Contracts.ExecutionBackend.LITELLM_DB_API;}
    public Set<Kind> kinds() {return Set.of(Kind.MODEL_ACTIVATE);}
    public Set<String> allowedActions(AiOperationService.Snapshot operation) {return Set.of("RECONCILE","CANCEL");}
    public Transition perform(AiOperationService.Work work,LeaseControl lease) {
        lease.requireCurrent();
        if(work.operation().kind()!=Kind.MODEL_ACTIVATE||work.operation().executionBackend()!=executionBackend())throw new IllegalArgumentException("非原生激活操作");
        var original=work.operation();
        if(original.state()==State.SUCCEEDED)
            return new Transition(original.state(),original.phase(),original.cleanupState(),original.result(),original.errorCode(),false);
        boolean cancelled=original.cancelRequested()||work.action()==WorkAction.CANCEL;
        return new Transition(cancelled?State.CANCELLED:State.FAILED,original.phase(),CleanupState.NOT_REQUIRED,null,
            cancelled?null:"LEGACY_MODEL_ACTIVATION_RETIRED",false);
    }
}
