package org.dromara.web.enterprise.credential;

import org.dromara.web.enterprise.gateway.NativeV1Contracts.ExecutionBackend;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.gateway.NativeCredentialApiAdapter;
import org.dromara.web.enterprise.integration.*;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;
import java.util.Set;
import static org.dromara.web.enterprise.integration.AiContracts.*;

/** Metadata-only native worker. It cannot receive secret input or call create, including on reclaimed outbox work. */
@Component
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class NativeProviderCredentialHandler implements AiOperationHandler {
    private final NativeCredentialIntentRepository intents;private final ObjectProvider<NativeCredentialApiAdapter> api;
    public NativeProviderCredentialHandler(NativeCredentialIntentRepository intents,ObjectProvider<NativeCredentialApiAdapter> api){this.intents=intents;this.api=api;}
    @Override public ExecutionBackend executionBackend(){return ExecutionBackend.LITELLM_DB_API;}
    @Override public Set<Kind> kinds(){return Set.of(Kind.CREDENTIAL_REPLACE);}
    @Override public boolean requiresOrigin(AiOperationService.Work work){return false;}
    @Override public Set<String> allowedActions(AiOperationService.Snapshot operation){
        return Set.of("RECONCILE","CANCEL");
    }
    @Override public Transition perform(AiOperationService.Work work,LeaseControl lease){
        lease.requireCurrent();var original=work.operation();
        if(original.kind()!=Kind.CREDENTIAL_REPLACE||original.executionBackend()!=executionBackend())throw new IllegalArgumentException("非原生凭据操作");
        if(original.state()==State.SUCCEEDED)
            return new Transition(original.state(),original.phase(),original.cleanupState(),original.result(),original.errorCode(),false);
        var plan=intents.get(original.id());
        if("NOT_STARTED".equals(plan.sendState()))return work.operation().cancelRequested()||work.action()==WorkAction.CANCEL
            ?new Transition(State.CANCELLED,work.operation().phase(),CleanupState.NOT_REQUIRED,null,null,false)
            :new Transition(State.FAILED,work.operation().phase(),CleanupState.NOT_REQUIRED,null,"LEGACY_CREDENTIAL_WRITE_RETIRED",false);
        NativeCredentialApiAdapter adapter=api.getIfAvailable();if(adapter==null)throw new EnterpriseException("NATIVE_MANAGEMENT_UNAVAILABLE",503,"原生管理通道尚未配置");
        boolean present=adapter.lookup(plan.reference()).isPresent();intents.observe(work.operation().id(),present);lease.requireCurrent();
        // No object lookup proves original content. Even an original ACK plus local presence does not prove all-worker adoption.
        if(work.operation().cancelRequested())return new Transition(State.UNKNOWN,work.operation().phase(),CleanupState.UNKNOWN,null,"NATIVE_CLEANUP_REQUIRED",false);
        if(plan.writeAckAt()==null || !present)return new Transition(State.UNKNOWN,work.operation().phase(),CleanupState.NOT_REQUIRED,null,"NATIVE_WRITE_UNCONFIRMED",false);
        return new Transition(State.RECOVERY_REQUIRED,Phase.VERIFYING_NATIVE,CleanupState.NOT_REQUIRED,null,"NATIVE_ADOPTION_UNVERIFIED",false);
    }
}
