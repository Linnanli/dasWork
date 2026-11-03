package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.*;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;

/** Readonly native export: no snapshot, file table, signing key or background job. Native I/O stays outside PG locks. */
@Service
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class NativeUsageCsvExportService {
    private record Context(String origin,String organizationVersion,NativeSubjectService.Mapping organization) { }
    private final EnterpriseStore store;private final EnterpriseSessions sessions;private final ObjectProvider<NativeUsageCsvApiAdapter> adapters;
    public NativeUsageCsvExportService(EnterpriseStore store,EnterpriseSessions sessions,ObjectProvider<NativeUsageCsvApiAdapter> adapters){
        this.store=store;this.sessions=sessions;this.adapters=adapters;
    }
    public NativeUsageCsvApiAdapter.File read(EnterpriseActor actor,NativeUsageCsvApiAdapter.Request request){
        if(request==null)throw org.dromara.web.enterprise.integration.AiJson.invalid();
        var before=context(actor);
        if(before.organization()==null || !"VERIFIED".equals(before.organization().state()))
            throw new EnterpriseException("NATIVE_ORGANIZATION_UNVERIFIED",409,"企业原生映射尚未核验，无法导出");
        var api=adapters.getIfAvailable();if(api==null)throw new EnterpriseException("NATIVE_USAGE_EXPORT_UNAVAILABLE",503,"原生 CSV 来源暂不可用");
        var file=api.read(before.organization().nativeId(),request);
        // Resolve the actual Web token again after external I/O, including logout/expiry and account authorization changes.
        if(!before.equals(context(actor)))throw new EnterpriseException("USAGE_SCOPE_CHANGED",409,"导出期间统计范围已变化，请重新导出");
        return file;
    }
    private Context context(EnterpriseActor actor){return store.tx(()->{
        actor.requireAiAdmin();var instance=store.lockInstance();store.requireCurrentActor(actor);
        if(!actor.equals(sessions.requireAiAdmin()))throw new EnterpriseException("AUTH_REVOKED",401,"导出期间会话已变化");
        var rows=store.jdbc().queryForList("select * from enterprise_ai_native_subject where instance_id=1 and subject_type='ORGANIZATION' and subject_id=1");
        return new Context(sessions.aiOriginReference(),instance.get("organization_version").toString(),rows.size()==1?NativeSubjectService.mapping(rows.getFirst()):null);
    });}
}
