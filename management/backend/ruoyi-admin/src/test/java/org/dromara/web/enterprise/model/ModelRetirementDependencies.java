package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.*;
import java.util.*;

/** Test projection of the SQL retirement dependency guard; it cannot preview or execute retirement. */
public final class ModelRetirementDependencies {
    public record Dependency(String type,String id,String reason,boolean unknown) { }
    public record Census(Map<String,Object> model,Map<String,Object> revision,List<Dependency> dependencies) { }
    private final EnterpriseStore store;
    public ModelRetirementDependencies(EnterpriseStore store,AiJson json){this.store=store;}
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
