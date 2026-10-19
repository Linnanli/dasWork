package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.*;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;
import java.time.Instant;
import java.util.*;
import static org.dromara.web.enterprise.integration.AiContracts.*;

/** Current authoritative dependencies. Expiry and an administrator's request never prove completion. */
@Component
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class ModelRetirementDependencies implements AiImpactSource {
    public record Dependency(String type,String id,String reason,boolean unknown) { }
    public record Census(Map<String,Object> model,Map<String,Object> revision,List<Dependency> dependencies) { }
    private final EnterpriseStore store;private final AiJson json;
    public ModelRetirementDependencies(EnterpriseStore store,AiJson json){this.store=store;this.json=json;}
    public Set<ImpactAction> actions(){return Set.of(ImpactAction.REVISION_RETIRE);}
    public Snapshot inspect(EnterpriseActor actor,PreviewRequest request) {
        if(request.action()!=ImpactAction.REVISION_RETIRE || request.proposed()==null
            || json.map(request.proposed()).entrySet().stream().anyMatch(e->e.getValue()!=null && !"revision".equals(e.getKey())))throw AiJson.invalid();
        long model=AiJson.version(request.targetId(),false),revision=AiJson.version(request.proposed().revision(),false);
        var census=census(model,revision,null);
        ModelControlImpactSource.expected(census.model().get("version").toString(),request.expectedVersion(),false);
        var control=store.jdbc().queryForMap("select version from enterprise_ai_control_state where instance_id=1");
        String organization=store.jdbc().queryForObject("select organization_version::text from enterprise_instance where id=1",String.class);
        var dependencies=census.dependencies();
        var items=dependencies.stream().map(d->new ImpactItem(switch(d.type()) {
            case "GENERATION","BINDING","LEASE","REQUEST","ATTEMPT","NATIVE_HOLD","NATIVE_CALL","GENERATION_CLOCK"->ImpactType.TASK;
            case "CREDENTIAL","NATIVE_DELIVERY"->ImpactType.CREDENTIAL;default->ImpactType.REVISION;
        },d.id(),d.type(),List.of(d.reason()))).toList();
        var blocked=new ArrayList<String>();
        if(census.revision().get("retired_at")!=null)blocked.add("REVISION_ALREADY_RETIRED");
        blocked.addAll(dependencies.stream().map(Dependency::reason).distinct().sorted().toList());
        return new Snapshot(new Versions(census.model().get("version").toString(),null,null,control.get("version").toString(),organization,List.of()),
            new Counts(1L,null,null,null,null,dependencies.stream().filter(d->"GENERATION".equals(d.type())).count(),
                dependencies.stream().filter(Dependency::unknown).count(),Instant.now().toString()),items,List.of(),List.copyOf(blocked));
    }
    public Census census(long model,long revision,String ownOperation) {
        var models=store.jdbc().queryForList("select * from enterprise_ai_model where id=?",model);
        var mappings=store.jdbc().queryForList("select * from enterprise_ai_model_revision where model_id=? and revision=?",model,revision);
        if(models.size()!=1 || mappings.size()!=1)throw new EnterpriseException("NOT_FOUND",404,"模型映射不存在");
        var dependencies=new ArrayList<Dependency>();var current=models.getFirst();
        if(Boolean.TRUE.equals(current.get("enabled")) && Objects.equals(current.get("active_revision"),revision))
            dependencies.add(new Dependency("ACTIVE",String.valueOf(model),"ENABLED_ACTIVE_REVISION",false));
        var rows=store.jdbc().queryForList("""
            select dependency_type,dependency_id,reason,unknown from enterprise_ai_revision_retirement_dependency
            where model_id=? and revision=? order by dependency_type,dependency_id,reason limit 4097
            """,model,revision);
        if(rows.size()>4096)throw new EnterpriseException("RETIREMENT_DEPENDENCIES_UNAVAILABLE",503,"退役依赖超过核对容量");
        rows.forEach(r->dependencies.add(new Dependency(r.get("dependency_type").toString(),r.get("dependency_id").toString(),r.get("reason").toString(),Boolean.TRUE.equals(r.get("unknown")))));
        var operations=store.jdbc().queryForList("""
            select id,state from enterprise_ai_operation where kind='REVISION_RETIRE' and target_id=? and desired_revision=?
                and state in ('ACCEPTED','RUNNING','UNKNOWN','RECOVERY_REQUIRED') and (?::uuid is null or id<>?::uuid)
            """,model,revision,ownOperation,ownOperation);
        operations.forEach(r->dependencies.add(new Dependency("OPERATION",r.get("id").toString(),"RETIREMENT_IN_PROGRESS","UNKNOWN".equals(r.get("state")))));
        return new Census(current,mappings.getFirst(),List.copyOf(dependencies));
    }
    public void requireReady(Census census) {
        if(census.revision().get("retired_at")!=null)throw new EnterpriseException("REVISION_ALREADY_RETIRED",409,"映射已退役");
        if(!census.dependencies().isEmpty())throw new EnterpriseException("REVISION_REFERENCED",409,"映射仍有未排空的依赖",
            Map.of("reasons",census.dependencies().stream().map(Dependency::reason).distinct().sorted().toList()));
    }
}
