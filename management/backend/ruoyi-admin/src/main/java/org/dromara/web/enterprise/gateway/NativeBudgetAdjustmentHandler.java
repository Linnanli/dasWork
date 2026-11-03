package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.integration.*;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;
import java.util.Set;
import static org.dromara.web.enterprise.integration.AiContracts.*;

/** Once-send budget worker. Recovery observes the original intent and never repeats an amount write. */
@Component @ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class NativeBudgetAdjustmentHandler implements AiOperationHandler {
    private final NativeBudgetIntentRepository budgets;private final ObjectProvider<NativeV1AdminAdapter> nativeApi;
    public NativeBudgetAdjustmentHandler(NativeBudgetIntentRepository budgets,ObjectProvider<NativeV1AdminAdapter> nativeApi){this.budgets=budgets;this.nativeApi=nativeApi;}
    @Override public NativeV1Contracts.ExecutionBackend executionBackend(){return NativeV1Contracts.ExecutionBackend.LITELLM_DB_API;}
    @Override public Set<Kind> kinds(){return Set.of(Kind.BUDGET_ADJUST);}
    @Override public Set<String> allowedActions(AiOperationService.Snapshot operation){return "NOT_STARTED".equals(budgets.get(operation.id()).sendState())?Set.of("RECONCILE","CANCEL"):Set.of("RECONCILE");}
    @Override public boolean requiresOrigin(AiOperationService.Work work){return false;}
    @Override public Transition perform(AiOperationService.Work work,LeaseControl lease){
        // A late queued reconcile retains the completed result without observing a newer adjustment.
        if(work.operation().state()==State.SUCCEEDED)return result(State.SUCCEEDED,work.operation().phase(),null);
        lease.requireCurrent();var plan=budgets.get(work.operation().id());
        if("NOT_STARTED".equals(plan.sendState()) && work.operation().cancelRequested())return result(State.CANCELLED,work.operation().phase(),null);
        var api=nativeApi.getIfAvailable();if(api==null)throw new EnterpriseException("NATIVE_MANAGEMENT_UNAVAILABLE",503,"Native management channel is unavailable");
        if("NOT_STARTED".equals(plan.sendState())){
            if(work.action()!=WorkAction.EXECUTE)return result(State.RECOVERY_REQUIRED,work.operation().phase(),"NATIVE_BUDGET_SEND_NOT_STARTED");
            var before=api.observeBudget(NativeBudgetManagementContracts.subject(plan.type()),budgets.nativeId(plan));
            var claim=budgets.claim(work,lease,before);
            if(claim.isPresent()){
                lease.requireCurrent();try{api.sendBudgetAdjustment(claim.get().nativeId(),claim.get().change(),java.time.Instant.parse(claim.get().baseline().resetAt()));budgets.acknowledge(claim.get());}
                catch(EnterpriseException unknown){/* A consumed claim is never released or sent again. */}
            }
        }
        lease.requireCurrent();plan=budgets.get(work.operation().id());if(!"SEND_CLAIMED".equals(plan.sendState()))throw AiJson.invalid();
        boolean matched=false;
        try{matched=NativeBudgetIntentRepository.matches(plan,budgets.nativeId(plan),api.observeBudget(NativeBudgetManagementContracts.subject(plan.type()),budgets.nativeId(plan)));}
        catch(EnterpriseException unknown){/* 404 and failed reads do not prove the write was never sent. */}
        budgets.checked(work,lease,matched);lease.requireCurrent();plan=budgets.get(plan.operationId());
        if(plan.writeAckAt()==null || !matched)return result(State.UNKNOWN,Phase.VERIFYING_NATIVE,"NATIVE_BUDGET_WRITE_UNCONFIRMED");
        return result(State.SUCCEEDED,Phase.VERIFYING_NATIVE,null);
    }
    private static Transition result(State state,Phase phase,String code){return new Transition(state,phase,CleanupState.NOT_REQUIRED,null,code,false);}
}
