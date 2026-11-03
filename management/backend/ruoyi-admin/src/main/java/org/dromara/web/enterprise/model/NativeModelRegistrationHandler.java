package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.gateway.*;
import org.dromara.web.enterprise.integration.*;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;
import java.util.Set;
import static org.dromara.web.enterprise.integration.AiContracts.*;

/** Legacy registration observer. Unsent work terminates; original sent results remain readable without resending. */
@Component
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class NativeModelRegistrationHandler implements AiOperationHandler {
    private final NativeModelIntentRepository intents;private final ObjectProvider<NativeModelApiAdapter> api;
    public NativeModelRegistrationHandler(NativeModelIntentRepository intents,ObjectProvider<NativeModelApiAdapter> api){this.intents=intents;this.api=api;}
    @Override public NativeV1Contracts.ExecutionBackend executionBackend(){return NativeV1Contracts.ExecutionBackend.LITELLM_DB_API;}
    @Override public Set<Kind> kinds(){return Set.of(Kind.MODEL_REGISTER);}
    @Override public Set<String> allowedActions(AiOperationService.Snapshot operation){return Set.of("RECONCILE","CANCEL");}
    @Override public boolean requiresOrigin(AiOperationService.Work work){return false;}
    @Override public Transition perform(AiOperationService.Work work,LeaseControl lease){
        lease.requireCurrent();var original=work.operation();
        if(original.kind()!=Kind.MODEL_REGISTER||original.executionBackend()!=executionBackend())throw new IllegalArgumentException("非原生模型注册操作");
        if(original.state()==State.SUCCEEDED)
            return new Transition(original.state(),original.phase(),original.cleanupState(),original.result(),original.errorCode(),false);
        var plan=intents.get(original.id());
        if("NOT_STARTED".equals(plan.sendState())) {
            boolean cancelled=work.operation().cancelRequested() || work.action()==WorkAction.CANCEL || plan.cancelledAt()!=null;
            return new Transition(cancelled?State.CANCELLED:State.FAILED,work.operation().phase(),CleanupState.NOT_REQUIRED,null,
                cancelled?null:"LEGACY_MODEL_REGISTRATION_RETIRED",false);
        }
        var adapter=api.getIfAvailable();if(adapter==null)throw new EnterpriseException("NATIVE_MANAGEMENT_UNAVAILABLE",503,"原生管理通道尚未配置");
        lease.requireCurrent();
        if(!"SEND_CLAIMED".equals(plan.sendState()))throw new EnterpriseException("NATIVE_MODEL_SEND_NOT_ALLOWED",409,"此意图未取得原发送占用");
        boolean matched;
        try{intents.observe(plan.operationId(),adapter.lookup(plan.specification()));matched=true;}
        catch(EnterpriseException unknown){matched=false;}
        lease.requireCurrent();plan=intents.get(work.operation().id());
        if(work.operation().cancelRequested() || plan.cancelledAt()!=null || intents.credentialSourceClosed(plan))
            return new Transition(State.UNKNOWN,work.operation().phase(),CleanupState.UNKNOWN,null,"NATIVE_MODEL_CLEANUP_REQUIRED",false);
        if(plan.writeAckAt()==null || !matched)return new Transition(State.UNKNOWN,work.operation().phase(),CleanupState.NOT_REQUIRED,null,"NATIVE_MODEL_WRITE_UNCONFIRMED",false);
        NativeModelCostApiAdapter.Sample cost=null;
        try{cost=adapter.observeEffectiveCost(plan.specification());intents.observeCost(plan.operationId(),cost);}
        catch(EnterpriseException unavailable){cost=null;/* Recheck cancellation and lease even after a failed sample. */}
        lease.requireCurrent();plan=intents.get(work.operation().id());
        if(work.operation().cancelRequested() || plan.cancelledAt()!=null || intents.credentialSourceClosed(plan))
            return new Transition(State.UNKNOWN,work.operation().phase(),CleanupState.UNKNOWN,null,"NATIVE_MODEL_CLEANUP_REQUIRED",false);
        if(cost==null)return new Transition(State.RECOVERY_REQUIRED,Phase.VERIFYING_NATIVE,CleanupState.NOT_REQUIRED,null,"NATIVE_MODEL_COST_UNVERIFIED",false);
        String gate=!cost.declaredRatesMatch()?"NATIVE_MODEL_COST_RATES_MISMATCH":!cost.catalogDeclarationMatches()?"NATIVE_MODEL_COST_CATALOG_MISMATCH":
            !cost.undeclaredFields().isEmpty()?"NATIVE_MODEL_COST_FIELDS_UNRESOLVED":"NATIVE_MODEL_CNY_SOURCE_UNVERIFIED";
        return new Transition(State.RECOVERY_REQUIRED,Phase.VERIFYING_NATIVE,CleanupState.NOT_REQUIRED,null,gate,false);
    }
}
