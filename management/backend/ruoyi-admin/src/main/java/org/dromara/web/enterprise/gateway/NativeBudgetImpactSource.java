package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.*;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;
import java.time.Instant;
import java.util.*;
import static org.dromara.web.enterprise.integration.AiContracts.*;

/** Preview uses current PG identities only; native baseline checks belong to the worker outside the transaction. */
@Component @ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class NativeBudgetImpactSource implements AiImpactSource {
    private final NativeBudgetIntentRepository budgets;private final AiJson json;
    public NativeBudgetImpactSource(NativeBudgetIntentRepository budgets,AiJson json){this.budgets=budgets;this.json=json;}
    @Override public Set<ImpactAction> actions(){return Set.of(ImpactAction.BUDGET_ADJUST);}
    @Override public Snapshot inspect(EnterpriseActor actor,PreviewRequest input){
        actor.requireAiAdmin();var proposed=input.proposed();
        if(proposed==null || json.map(proposed).entrySet().stream().anyMatch(e->e.getValue()!=null && !Set.of("subjectType","subjectId","budgetAction","budgetAmount").contains(e.getKey())))throw AiJson.invalid();
        NativeBudgetContracts.SubjectType type;NativeV1Contracts.BudgetAction action;
        try{type=NativeBudgetContracts.SubjectType.valueOf(proposed.subjectType());action=NativeV1Contracts.BudgetAction.valueOf(proposed.budgetAction());}
        catch(RuntimeException invalid){throw AiJson.invalid();}
        NativeBudgetManagementContracts.change(type,action,proposed.budgetAmount());
        if(!(type+":"+proposed.subjectId()).equals(input.targetId()))throw AiJson.invalid();
        var context=budgets.context(type,AiJson.version(proposed.subjectId(),false));
        if(context.version()!=AiJson.version(input.expectedVersion(),false))throw new EnterpriseException("VERSION_CONFLICT",409,"Budget control version changed");
        var blocked=budgets.active(context.mapping().id());
        return new Snapshot(new Versions(null,null,Long.toString(context.version()),null,context.organizationVersion(),context.ancestors()),
            new Counts(null,null,null,null,null,null,null,Instant.now().toString()),List.of(),
            List.of("NATIVE_CNY_SOURCE_UNVERIFIED","CACHE_ACK_UNAVAILABLE","NATIVE_BASELINE_CHECK_REQUIRED"),
            blocked.isPresent()?List.of("BUDGET_OPERATION_IN_PROGRESS"):List.of());
    }
}
