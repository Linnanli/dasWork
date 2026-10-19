package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseStore;
import org.dromara.web.enterprise.credential.CredentialMetadataRepository;
import org.dromara.web.enterprise.deployment.DeploymentLeaseService;
import org.dromara.web.enterprise.deployment.ResourceReferenceService;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.util.*;
import static org.dromara.web.enterprise.deployment.ResourceReferenceService.*;

/** Exact physical dependencies share the owner's short PG transaction. They never grant model or execution permission. */
public final class GatewayResourceDependencyService {
    private final EnterpriseStore store;
    private final ResourceReferenceService resources;
    public GatewayResourceDependencyService(EnterpriseStore store,AiJson json) {
        this(store,new ResourceReferenceService(store,new DeploymentLeaseService(store,json),new CredentialMetadataRepository(store.jdbc(),json)));
    }
    public GatewayResourceDependencyService(EnterpriseStore store,ResourceReferenceService resources) {this.store=store;this.resources=resources;}

    /** Generation closure comes from the task owner, never lease expiry, logout, cancellation or billing alone. */
    public void reconcileGeneration(String taskId,long generation) {
        transaction();AiJson.uuid(taskId);if(generation<1)throw AiJson.invalid();
        var rows=store.jdbc().queryForList("select model_id,model_revision,state from enterprise_ai_generation where task_id=?::uuid and generation=?",taskId,generation);
        if(rows.size()!=1)throw unavailable();var row=rows.getFirst();
        reconcile(new Owner(OwnerType.GENERATION,generationOwner(taskId,generation),null),number(row,"model_id"),number(row,"model_revision"),
            "CLOSED".equals(row.get("state"))?ReferenceState.RELEASED:ReferenceState.LIVE);
    }
    public void reconcileBinding(String bindingId) {
        transaction();AiJson.uuid(bindingId);var rows=store.jdbc().queryForList("select task_id,generation from enterprise_ai_binding where id=?::uuid",bindingId);
        if(rows.size()!=1)throw unavailable();var row=rows.getFirst();reconcileGeneration(row.get("task_id").toString(),number(row,"generation"));
    }
    /** Called after request/attempt creation and every authoritative accounting or execution transition. */
    public void reconcileRequest(String requestId) {
        transaction();AiJson.uuid(requestId);var rows=store.jdbc().queryForList("select * from enterprise_ai_request where id=?::uuid",requestId);
        if(rows.size()!=1)throw unavailable();var request=rows.getFirst();
        reconcileGeneration(request.get("task_id").toString(),number(request,"generation"));
        var attempts=store.jdbc().queryForList("select id,dispatch_state,accounting_state from enterprise_ai_attempt where request_id=?::uuid order by ordinal",requestId);
        ReferenceState requestState=attempts.isEmpty()?ReferenceState.LIVE:ReferenceState.RELEASED;
        for(var attempt:attempts) {
            ReferenceState state=state(attempt);
            reconcile(new Owner(OwnerType.ATTEMPT,attempt.get("id").toString(),null),number(request,"model_id"),number(request,"model_revision"),state);
            if(state==ReferenceState.UNKNOWN)requestState=ReferenceState.UNKNOWN;
            else if(state==ReferenceState.LIVE && requestState!=ReferenceState.UNKNOWN)requestState=ReferenceState.LIVE;
        }
        reconcile(new Owner(OwnerType.REQUEST,requestId,null),number(request,"model_id"),number(request,"model_revision"),requestState);
    }
    /** New physical instances inherit all current owners, including old generations and UNKNOWN, before package commit. */
    public void protectMapping(Resource resource,long modelId,long revision) {
        transaction();if(modelId<1 || revision<1)throw AiJson.invalid();
        if(store.jdbc().queryForList("select 1 from enterprise_ai_resource_route where environment_id=? and resource_id=? and incarnation=?::uuid and model_id=? and revision=?",
            resource.environmentId(),resource.resourceId(),resource.incarnation(),modelId,revision).isEmpty())throw unavailable();
        for(var row:store.jdbc().queryForList("select owner_type,owner_id,reference_state from enterprise_ai_gateway_resource_requirement where model_id=? and revision=? order by owner_type,owner_id",modelId,revision))
            reference(resource,new Owner(OwnerType.valueOf(row.get("owner_type").toString()),row.get("owner_id").toString(),null),ReferenceState.valueOf(row.get("reference_state").toString()));
    }
    private void reconcile(Owner owner,long modelId,long revision,ReferenceState state) {
        // Retained original references remain queryable even after their resource has been removed. No released owner is revived.
        var originals=store.jdbc().queryForList("select environment_id,resource_id,incarnation from enterprise_ai_resource_reference where owner_type=? and owner_id=? order by environment_id,resource_id,incarnation",owner.type().name(),owner.id());
        var originalResources=new HashSet<Resource>();
        for(var row:originals){var resource=resource(row);originalResources.add(resource);reference(resource,owner,state);}
        if(state==ReferenceState.RELEASED)return;
        for(var row:store.jdbc().queryForList("""
            select b.environment_id,b.resource_id,b.incarnation from enterprise_ai_resource_route b
            join enterprise_ai_deployment_resource r using(environment_id,resource_id,incarnation)
            where b.model_id=? and b.revision=? and r.state<>'DELETED' order by b.environment_id,b.resource_id,b.incarnation
            """,modelId,revision)) {var resource=resource(row);if(!originalResources.contains(resource))reference(resource,owner,state);}
    }
    private void reference(Resource resource,Owner owner,ReferenceState state) {
        var prior=store.jdbc().queryForList("select state from enterprise_ai_resource_reference where environment_id=? and resource_id=? and incarnation=?::uuid and owner_type=? and owner_id=?",
            resource.environmentId(),resource.resourceId(),resource.incarnation(),owner.type().name(),owner.id());
        if(prior.isEmpty()){if(state!=ReferenceState.RELEASED)resources.add(resource,owner,state);return;}
        resources.change(resource,owner,state);
    }
    private static ReferenceState state(Map<String,Object> attempt) {
        String dispatch=attempt.get("dispatch_state").toString(),accounting=attempt.get("accounting_state").toString();
        if((dispatch.equals("REJECTED") && accounting.equals("RELEASED")) || (Set.of("SUCCEEDED","FAILED","CANCELLED").contains(dispatch) && accounting.equals("SETTLED")))return ReferenceState.RELEASED;
        if(dispatch.equals("UNKNOWN") || Set.of("UNKNOWN","REVIEW_REQUIRED").contains(accounting))return ReferenceState.UNKNOWN;
        return ReferenceState.LIVE;
    }
    public static String generationOwner(String taskId,long generation) {return "generation:"+AiJson.uuid(taskId)+":"+generation;}
    private static Resource resource(Map<String,Object> row) {return new Resource(row.get("environment_id").toString(),row.get("resource_id").toString(),row.get("incarnation").toString());}
    private static long number(Map<String,Object> row,String field){return EnterpriseStore.number(row.get(field));}
    private void transaction() {
        if(!TransactionSynchronizationManager.isActualTransactionActive())throw new IllegalStateException("Gateway resource ownership requires the owner's short transaction");
        store.jdbc().queryForObject("select catalog_version from enterprise_ai_control_state where instance_id=1 for share",Long.class);
    }
    private static EnterpriseException unavailable(){return new EnterpriseException("GATEWAY_RESOURCE_DEPENDENCY_UNAVAILABLE",409,"原运行依赖无法核对，不能新增引用或放行清理");}
}
