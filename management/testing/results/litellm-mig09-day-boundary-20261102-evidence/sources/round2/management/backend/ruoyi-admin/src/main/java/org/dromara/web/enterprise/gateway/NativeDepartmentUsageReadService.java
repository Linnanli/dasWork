package org.dromara.web.enterprise.gateway;

import org.dromara.common.core.utils.ServletUtils;
import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import java.time.Instant;
import java.util.*;
import static org.dromara.web.enterprise.gateway.NativeDepartmentUsageContracts.*;

/** No history ledger: current visibility alone cannot authorize a scoped manager to read a whole ancestor Tag. */
@Service
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class NativeDepartmentUsageReadService {
    private record Context(String organizationVersion,String departmentVersion,NativeSubjectService.Mapping organization,NativeSubjectService.Mapping department) { }
    private final EnterpriseStore store;private final EnterpriseScopeService scopes;private final EnterpriseSessions sessions;
    private final ObjectProvider<NativeDepartmentUsageApiAdapter> adapters;private final ObjectProvider<NativeDiagnosticSubjectPin> pins;
    public NativeDepartmentUsageReadService(EnterpriseStore store,EnterpriseScopeService scopes,EnterpriseSessions sessions,
        ObjectProvider<NativeDepartmentUsageApiAdapter> adapters,ObjectProvider<NativeDiagnosticSubjectPin> pins){
        this.store=store;this.scopes=scopes;this.sessions=sessions;this.adapters=adapters;this.pins=pins;
    }
    public View read(EnterpriseActor actor,long departmentId,NativeUsageContracts.Range range){
        if(departmentId<1)throw AiJson.invalid();var before=context(actor,departmentId);
        Observation observation=null;String reason=null;var adapter=adapters.getIfAvailable();var pin=pins.getIfAvailable();
        if(!actor.isEnterpriseAdmin())reason="HISTORICAL_SCOPE_SOURCE_UNAVAILABLE";
        else if(before.organization()==null || !"VERIFIED".equals(before.organization().state())
            || before.department()==null || !"VERIFIED".equals(before.department().state())
            || !before.organization().nativeId().equals(before.department().organizationId()))reason="NATIVE_DEPARTMENT_MAPPING_UNVERIFIED";
        else if(pin==null || !pin.configured())reason="DIAGNOSTIC_ISOLATION_UNVERIFIED";
        else if(before.organization().nativeId().equals(pin.document().organizationId()))reason="DIAGNOSTIC_ORGANIZATION_CONFLICT";
        else if(adapter==null)reason="NATIVE_MANAGEMENT_UNAVAILABLE";
        else try{observation=adapter.observe(before.department().nativeId(),range);}
            catch(EnterpriseException failure){reason=Set.of("NATIVE_USAGE_PAGE_LIMIT","NATIVE_USAGE_PAGINATION_CHANGED","NATIVE_USAGE_DEADLINE")
                .contains(failure.code())?failure.code():"NATIVE_SOURCE_UNAVAILABLE";}
        // Re-resolve the actual Web token, including logout and expiry; no new persistent session authority is needed.
        if(!actor.equals(sessions.resolve(ServletUtils.getRequest())))throw new EnterpriseException("AUTH_REVOKED",401,"读取期间会话已变化");
        var after=context(actor,departmentId);
        if(!before.equals(after))throw new EnterpriseException("USAGE_SCOPE_CHANGED",409,"部门统计范围已变化，请重新查询");
        var reasons=new ArrayList<>(List.of("CURRENCY_UNVERIFIED","NATIVE_DAILY_BOUNDARY_UNVERIFIED","DEFAULT_ZERO_IS_NOT_PRESENCE_PROOF",
            "COMPLETENESS_UNCONFIRMED","PAGINATION_NOT_ATOMIC","NON_MODEL_KIND_NOT_EXCLUDED","NOT_A_CURRENT_BUDGET_COUNTER"));
        if(reason!=null)reasons.add(reason);
        return new View(VERSION,UUID.randomUUID().toString(),new Scope(Long.toString(departmentId),before.organizationVersion()),range,
            observation!=null?"OBSERVED":actor.isEnterpriseAdmin()?"UNKNOWN":"UNSUPPORTED",observation,"LITELLM_TAG_DAILY_ACTIVITY",
            "UNVERIFIED","UNVERIFIED","UNVERIFIED","UNCONFIRMED","UNCONFIRMED",actor.isEnterpriseAdmin()?"ENTERPRISE_WIDE":"UNSUPPORTED",
            observation==null?"UNVERIFIED":"SEPARATE_ORGANIZATION_MAPPING",Instant.now().toString(),List.copyOf(reasons));
    }
    private Context context(EnterpriseActor actor,long id){return store.tx(()->{
        actor.requireAiBudgetRead();var instance=store.lockInstance();store.requireCurrentActor(actor);
        if(!scopes.visibleDepartmentIds(actor).contains(id))throw new EnterpriseException("NOT_FOUND",404,"部门不存在或不在授权范围内");
        var row=store.jdbc().queryForMap("select version from sys_dept where dept_id=? and del_flag='0'",id);
        return new Context(instance.get("organization_version").toString(),row.get("version").toString(),mapping("ORGANIZATION",1),mapping("DEPARTMENT",id));
    });}
    private NativeSubjectService.Mapping mapping(String type,long id){
        var rows=store.jdbc().queryForList("select * from enterprise_ai_native_subject where instance_id=1 and subject_type=? and subject_id=?",type,id);
        return rows.size()==1?NativeSubjectService.mapping(rows.getFirst()):null;
    }
}
