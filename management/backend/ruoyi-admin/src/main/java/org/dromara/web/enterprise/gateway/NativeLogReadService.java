package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.*;
import org.dromara.common.core.utils.ServletUtils;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import java.util.*;
import static org.dromara.web.enterprise.gateway.NativeLogContracts.*;

/** Current Web grants intersect the recorded direct department; no history ledger, admission or Key is required. */
@Service
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class NativeLogReadService {
    private record Context(String organizationVersion,NativeSubjectService.Mapping organization,
                           NativeSubjectService.Mapping employee,NativeSubjectService.Mapping department,Set<String> modelRoutes,
                           Map<String,NativeSubjectService.Mapping> departmentTeams) { }
    private final EnterpriseStore store;private final EnterpriseSessions sessions;private final EnterpriseScopeService scopes;
    private final ObjectProvider<NativeLogApiAdapter> adapters;
    public NativeLogReadService(EnterpriseStore store,EnterpriseSessions sessions,EnterpriseScopeService scopes,ObjectProvider<NativeLogApiAdapter> adapters){
        this.store=store;this.sessions=sessions;this.scopes=scopes;this.adapters=adapters;
    }
    public View read(EnterpriseActor actor,Query query){
        if(query==null)throw org.dromara.web.enterprise.integration.AiJson.invalid();
        var before=context(actor,query);var api=adapters.getIfAvailable();
        if(api==null)throw new EnterpriseException("NATIVE_LOG_SOURCE_UNAVAILABLE",503,"原生日志来源暂不可用");
        Map<String,String> teams=null;
        if(before.departmentTeams()!=null){
            teams=new HashMap<>();for(var entry:before.departmentTeams().entrySet())teams.put(entry.getKey(),entry.getValue().nativeId());
        }
        var result=api.read(new NativeLogApiAdapter.Scope(before.organization().nativeId(),before.employee()==null?null:before.employee().nativeId(),
            before.department()==null?null:before.department().nativeId(),before.modelRoutes(),teams),query);
        if(!actor.equals(sessions.resolve(ServletUtils.getRequest())))throw new EnterpriseException("AUTH_REVOKED",401,"查询期间会话已变化");
        if(!before.equals(context(actor,query)))throw new EnterpriseException("NATIVE_LOG_SCOPE_CHANGED",409,"查询期间日志范围已变化，请重新查询");
        return result;
    }
    private Context context(EnterpriseActor actor,Query query){return store.tx(()->{
        actor.requireAiBudgetRead();var instance=store.lockInstance();store.requireCurrentActor(actor);
        if(!actor.equals(sessions.requireManagement()))throw new EnterpriseException("AUTH_REVOKED",401,"查询期间会话已变化");
        var org=mapping("ORGANIZATION",1,null);
        Map<String,NativeSubjectService.Mapping> teams=null;
        if(!actor.isEnterpriseAdmin()){
            var allowed=scopes.visibleDepartmentIds(actor);
            if(allowed.isEmpty() || query.departmentId()!=null && !allowed.contains(Long.parseLong(query.departmentId())))
                throw new EnterpriseException("NOT_FOUND",404,"部门不存在或不在授权范围内");
            var rows=store.jdbc().queryForList("select * from enterprise_ai_native_subject where instance_id=1 and subject_type='DEPARTMENT' and subject_id in ("
                +String.join(",",Collections.nCopies(allowed.size(),"?"))+")",allowed.toArray());
            teams=new HashMap<>();
            for(var row:rows){
                var value=NativeSubjectService.mapping(row);
                if(!"VERIFIED".equals(value.state()) || !org.nativeId().equals(value.organizationId()) || value.teamId()==null
                    || teams.putIfAbsent(value.teamId(),value)!=null)throw unverified();
            }
            if(teams.size()!=allowed.size())throw unverified();
            teams=Map.copyOf(teams);
        }
        var employee=query.employeeId()==null?null:mapping("USER",Long.parseLong(query.employeeId()),org.nativeId());
        var department=query.departmentId()==null?null:mapping("DEPARTMENT",Long.parseLong(query.departmentId()),org.nativeId());
        var routes=new HashSet<String>();
        if(query.modelId()!=null){
            long modelId=Long.parseLong(query.modelId());
            var models=store.jdbc().queryForList("select native_model_route from enterprise_ai_model where id=?",modelId);
            if(models.size()!=1)throw new EnterpriseException("NOT_FOUND",404,"模型不存在或不在授权范围内");
            Object route=models.getFirst().get("native_model_route");if(route!=null)routes.add(route.toString());
            routes.addAll(store.jdbc().queryForList("select distinct route from enterprise_ai_native_model_revision where model_id=?",String.class,modelId));
            if(routes.isEmpty())throw new EnterpriseException("NATIVE_LOG_MAPPING_UNVERIFIED",409,"模型原生映射尚未核验");
        }
        return new Context(instance.get("organization_version").toString(),org,employee,department,Set.copyOf(routes),teams);
    });}
    private NativeSubjectService.Mapping mapping(String type,long id,String organization){
        var rows=store.jdbc().queryForList("select * from enterprise_ai_native_subject where instance_id=1 and subject_type=? and subject_id=?",type,id);
        if(rows.size()!=1)throw new EnterpriseException("NATIVE_LOG_MAPPING_UNVERIFIED",409,"日志主体原生映射尚未核验");
        var value=NativeSubjectService.mapping(rows.getFirst());
        if(!"VERIFIED".equals(value.state()) || organization!=null && !organization.equals(value.organizationId()))
            throw new EnterpriseException("NATIVE_LOG_MAPPING_UNVERIFIED",409,"日志主体原生映射尚未核验");
        return value;
    }
    private static EnterpriseException unverified(){return new EnterpriseException("NATIVE_LOG_MAPPING_UNVERIFIED",409,"日志主体原生映射尚未核验");}
}
