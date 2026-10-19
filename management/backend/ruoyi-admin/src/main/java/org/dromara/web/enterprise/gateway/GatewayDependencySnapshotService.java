package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseStore;
import org.dromara.web.enterprise.deployment.ResourceReferenceService;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.*;
import static org.dromara.web.enterprise.deployment.ResourceReferenceService.*;

/** Internal C/R census of committed PG facts. A snapshot never grants deletion, model admission or dispatch. */
@Service
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class GatewayDependencySnapshotService {
    public record Generation(String taskId,long generation,String state,String modelId,long modelRevision) { }
    public record Binding(String id,String taskId,long generation,String state,String purpose,String checkId) { }
    public record Lease(String id,String bindingId,String state,long sequence,Instant expiresAt,boolean fresh) { }
    public record Attempt(String id,String requestId,String bindingId,String taskId,long generation,String dispatchState,String accountingState,long version) { }
    public record Snapshot(Resource resource,String physicalState,long catalogVersion,long referenceVersion,Instant asOf,
                           List<Reference> references,List<Generation> generations,List<Binding> bindings,List<Lease> leases,List<Attempt> attempts) {
        public Snapshot {references=List.copyOf(references);generations=List.copyOf(generations);bindings=List.copyOf(bindings);leases=List.copyOf(leases);attempts=List.copyOf(attempts);}
    }
    private static final int LIMIT=4096;
    private final EnterpriseStore store;
    public GatewayDependencySnapshotService(EnterpriseStore store){this.store=store;}

    public Snapshot resource(Resource resource) {
        if(resource==null)throw AiJson.invalid();
        try {return store.tx(()->{
            // Follow the same control -> environment -> exact incarnation order as reference admission and cleanup.
            store.lockInstance();var control=store.jdbc().queryForMap("select catalog_version from enterprise_ai_control_state where instance_id=1 for update");
            if(store.jdbc().queryForList("select id from enterprise_ai_deployment_environment where id=? for update",resource.environmentId()).size()!=1)throw unavailable();
            var targets=store.jdbc().queryForList("select state,reference_version from enterprise_ai_deployment_resource where environment_id=? and resource_id=? and incarnation=?::uuid for update",
                resource.environmentId(),resource.resourceId(),resource.incarnation());
            if(targets.size()!=1)throw unavailable();var target=targets.getFirst();
            var rows=store.jdbc().queryForList("""
                select * from enterprise_ai_resource_reference where environment_id=? and resource_id=? and incarnation=?::uuid and state<>'RELEASED'
                order by owner_type,owner_id limit 4097
                """,resource.environmentId(),resource.resourceId(),resource.incarnation());bounded(rows);
            var references=rows.stream().map(r->new Reference(OwnerType.valueOf(r.get("owner_type").toString()),r.get("owner_id").toString(),ReferenceState.valueOf(r.get("state").toString()),number(r,"catalog_version"),Objects.toString(r.get("takeover_operation_id"),null))).toList();
            var requirements=store.jdbc().queryForList("""
                select distinct q.owner_type,q.owner_id,q.reference_state from enterprise_ai_gateway_resource_requirement q
                join enterprise_ai_resource_route b on b.model_id=q.model_id and b.revision=q.revision
                where b.environment_id=? and b.resource_id=? and b.incarnation=?::uuid order by q.owner_type,q.owner_id limit 4097
                """,resource.environmentId(),resource.resourceId(),resource.incarnation());bounded(requirements);
            if(!"DELETED".equals(target.get("state")))for(var requirement:requirements)if(references.stream().noneMatch(r->
                r.type().name().equals(requirement.get("owner_type")) && r.ownerId().equals(requirement.get("owner_id")) && r.operationId()==null
                    && (!"UNKNOWN".equals(requirement.get("reference_state")) || r.state()==ReferenceState.UNKNOWN)))throw unavailable();
            var generations=new TreeMap<String,Generation>();var attempts=new TreeMap<String,Attempt>();
            for(var reference:references) {
                switch(reference.type()) {
                    case GENERATION -> {
                        String[] parts=reference.ownerId().split(":",-1);
                        if(parts.length!=3 || !parts[0].equals("generation") || !parts[2].matches("[1-9][0-9]{0,18}") || reference.operationId()!=null)throw unavailable();
                        generation(generations,AiJson.uuid(parts[1]).toString(),Long.parseLong(parts[2]));
                    }
                    case REQUEST -> {
                        if(reference.operationId()!=null)throw unavailable();String id=AiJson.uuid(reference.ownerId()).toString();
                        var requests=store.jdbc().queryForList("select task_id,generation from enterprise_ai_request where id=?::uuid",id);
                        if(requests.size()!=1)throw unavailable();var request=requests.getFirst();generation(generations,request.get("task_id").toString(),number(request,"generation"));
                        var children=store.jdbc().queryForList("select id from enterprise_ai_attempt where request_id=?::uuid order by ordinal limit 4097",id);bounded(children);
                        for(var child:children)attempt(attempts,generations,child.get("id").toString());
                    }
                    case ATTEMPT -> {if(reference.operationId()!=null)throw unavailable();attempt(attempts,generations,AiJson.uuid(reference.ownerId()).toString());}
                    default -> { /* Other T08 owners stay visible and continue blocking deletion; their authority belongs to C/R. */ }
                }
                if(generations.size()>LIMIT || attempts.size()>LIMIT)throw unavailable();
            }
            var bindings=new ArrayList<Binding>();var leases=new ArrayList<Lease>();
            Instant asOf=EnterpriseStore.instant(store.jdbc().queryForObject("select clock_timestamp()",Timestamp.class));
            for(var generation:generations.values()) {
                var owned=store.jdbc().queryForList("select * from enterprise_ai_binding where task_id=?::uuid and generation=? order by id limit 4097",generation.taskId(),generation.generation());bounded(owned);
                for(var binding:owned) {
                    String id=binding.get("id").toString();bindings.add(new Binding(id,generation.taskId(),generation.generation(),binding.get("state").toString(),binding.get("purpose").toString(),Objects.toString(binding.get("check_id"),null)));
                    var temporal=store.jdbc().queryForList("select id,state,sequence,expires_at from enterprise_ai_binding_lease where binding_id=?::uuid",id);
                    if(temporal.size()>1)throw unavailable();
                    if(!temporal.isEmpty()){var row=temporal.getFirst();Instant expiry=EnterpriseStore.instant(row.get("expires_at"));leases.add(new Lease(row.get("id").toString(),id,row.get("state").toString(),number(row,"sequence"),expiry,"LIVE".equals(row.get("state")) && expiry.isAfter(asOf)));}
                    if(bindings.size()>LIMIT || leases.size()>LIMIT)throw unavailable();
                }
            }
            return new Snapshot(resource,target.get("state").toString(),number(control,"catalog_version"),number(target,"reference_version"),asOf,references,new ArrayList<>(generations.values()),bindings,leases,new ArrayList<>(attempts.values()));
        });}catch(EnterpriseException failure){if(failure.code().equals("GATEWAY_DEPENDENCY_SNAPSHOT_UNAVAILABLE"))throw failure;throw unavailable();}
        catch(RuntimeException failure){throw unavailable();}
    }
    private void generation(Map<String,Generation> generations,String task,long ordinal) {
        String key=task+":"+ordinal;if(generations.containsKey(key))return;
        var rows=store.jdbc().queryForList("select state,model_id,model_revision from enterprise_ai_generation where task_id=?::uuid and generation=?",task,ordinal);
        if(rows.size()!=1)throw unavailable();var row=rows.getFirst();generations.put(key,new Generation(task,ordinal,row.get("state").toString(),row.get("model_id").toString(),number(row,"model_revision")));
    }
    private void attempt(Map<String,Attempt> attempts,Map<String,Generation> generations,String id) {
        if(attempts.containsKey(id))return;
        var rows=store.jdbc().queryForList("select a.id,a.request_id,a.dispatch_state,a.accounting_state,a.version,r.binding_id,r.task_id,r.generation from enterprise_ai_attempt a join enterprise_ai_request r on r.id=a.request_id where a.id=?::uuid",id);
        if(rows.size()!=1)throw unavailable();var row=rows.getFirst();String task=row.get("task_id").toString();long ordinal=number(row,"generation");generation(generations,task,ordinal);
        attempts.put(id,new Attempt(id,row.get("request_id").toString(),row.get("binding_id").toString(),task,ordinal,row.get("dispatch_state").toString(),row.get("accounting_state").toString(),number(row,"version")));
    }
    private static void bounded(List<?> rows){if(rows.size()>LIMIT)throw unavailable();}
    private static long number(Map<String,Object> row,String field){return EnterpriseStore.number(row.get(field));}
    private static EnterpriseException unavailable(){return new EnterpriseException("GATEWAY_DEPENDENCY_SNAPSHOT_UNAVAILABLE",503,"运行依赖来源或水位无法核对，不能作为零依赖或清理许可");}
}
