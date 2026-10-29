package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.gateway.NativeV1Contracts;
import org.dromara.web.enterprise.integration.*;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

import java.time.Instant;
import java.util.Set;
import static org.dromara.web.enterprise.integration.AiContracts.*;

/** Activation is one fenced local commit; reconciliation never substitutes another candidate or report. */
@Component
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class NativeModelActivationHandler implements AiOperationHandler {
    private final NativeModelActivationRepository intents;
    public NativeModelActivationHandler(NativeModelActivationRepository intents) {this.intents=intents;}
    public NativeV1Contracts.ExecutionBackend executionBackend() {return NativeV1Contracts.ExecutionBackend.LITELLM_DB_API;}
    public Set<Kind> kinds() {return Set.of(Kind.MODEL_ACTIVATE);}
    public Set<String> allowedActions(AiOperationService.Snapshot operation) {return Set.of("RECONCILE","CANCEL");}
    public Transition perform(AiOperationService.Work work,LeaseControl lease) {
        lease.requireCurrent();
        if(work.operation().kind()!=Kind.MODEL_ACTIVATE||work.operation().executionBackend()!=executionBackend())throw new IllegalArgumentException("非原生激活操作");
        if(work.operation().cancelRequested()||work.action()==WorkAction.CANCEL)
            return new Transition(State.CANCELLED,Phase.COMMITTING,CleanupState.NOT_REQUIRED,null,null,false);
        var plan=intents.get(work.operation().id());
        try {intents.read(()->{intents.requireCurrent(plan);return null;});}
        catch(EnterpriseException unavailable) {
            return new Transition(State.RECOVERY_REQUIRED,Phase.COMMITTING,CleanupState.NOT_REQUIRED,null,unavailable.code(),false);
        }
        lease.requireCurrent();var frozen=plan.candidate();
        var result=new OperationResult(Long.toString(Math.addExact(Long.parseLong(frozen.modelVersion()),1)),
            Long.toString(Math.addExact(Long.parseLong(frozen.policyEpoch()),1)),Instant.now().toString());
        return new Transition(State.SUCCEEDED,Phase.COMMITTING,CleanupState.NOT_REQUIRED,result,null,true);
    }
    public void commit(AiOperationService.Work work,Transition transition) {
        if(transition.appliesBusiness())intents.apply(work,transition.result());
    }
}
