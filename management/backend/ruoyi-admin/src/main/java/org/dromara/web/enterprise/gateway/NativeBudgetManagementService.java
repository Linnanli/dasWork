package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.*;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import java.util.*;
import static org.dromara.web.enterprise.gateway.NativeBudgetManagementContracts.*;
import static org.dromara.web.enterprise.gateway.NativeBudgetContracts.SubjectType;
import static org.dromara.web.enterprise.integration.AiContracts.*;

/** Acceptance, frozen local identity, command receipt and outbox share one short transaction. */
@Service @ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class NativeBudgetManagementService {
    private final EnterpriseStore store;private final EnterpriseSessions sessions;private final AiJson json;
    private final AiImpactService impacts;private final AiOperationService operations;private final NativeBudgetIntentRepository budgets;
    public NativeBudgetManagementService(EnterpriseStore store,EnterpriseSessions sessions,AiJson json,AiImpactService impacts,
        AiOperationService operations,NativeBudgetIntentRepository budgets){this.store=store;this.sessions=sessions;this.json=json;this.impacts=impacts;this.operations=operations;this.budgets=budgets;}
    public Control get(EnterpriseActor actor,SubjectType type,String id){
        actor.requireAiAdmin();long businessId=AiJson.version(id,false);
        return store.tx(()->{store.lockInstance();store.requireCurrentActor(actor);return budgets.control(type,businessId);});
    }
    public ImpactPreview preview(EnterpriseActor actor,SubjectType type,String id,Proposal input){
        actor.requireAiAdmin();validate(input,type);return impacts.preview(actor,NativeBudgetManagementContracts.preview(type,id,input.expectedVersion(),input.action(),input.maxBudget(),json));
    }
    public Accepted adjust(EnterpriseActor actor,String origin,SubjectType type,String id,Adjust input){
        actor.requireAiAdmin();validate(input,type);long businessId=AiJson.version(id,false);String command=AiJson.uuid(input.commandId()).toString();
        sessions.requireAiOrigin(actor.userId(),actor.authVersion(),origin);
        var payload=new LinkedHashMap<>(json.map(input));payload.put("subjectType",type.name());payload.put("subjectId",id);
        var result=store.command(actor,command,"AI_NATIVE_BUDGET_ADJUST",type+":"+id,payload,()->{
            var context=budgets.context(type,businessId);
            if(context.version()!=AiJson.version(input.expectedVersion(),false))throw new EnterpriseException("VERSION_CONFLICT",409,"Budget control version changed");
            impacts.confirm(actor,input.previewId(),NativeBudgetManagementContracts.preview(type,id,input.expectedVersion(),input.action(),input.maxBudget(),json));
            var occupied=budgets.active(context.mapping().id());
            if(occupied.isPresent())throw new EnterpriseException("BUDGET_OPERATION_IN_PROGRESS",409,"Reconcile the original budget operation",Map.of("operationId",occupied.get()));
            String operation=UUID.randomUUID().toString();
            var intent=new AiOperationService.Intent(null,null,null,null,null,null,null,List.of(),null,input.expectedVersion(),null);
            var accepted=operations.acceptNativeBudget(actor,origin,command,TargetType.valueOf(type.name()),id,intent,input.reason(),operation);
            budgets.register(operation,command,actor.userId(),input.previewId(),context,input.action(),input.maxBudget());return json.map(accepted);
        });
        return json.read(json.write(result),Accepted.class);
    }
}
