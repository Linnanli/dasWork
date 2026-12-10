package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.*;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;

import java.time.Instant;
import java.util.*;

import static org.dromara.web.enterprise.gateway.NativeUsageContracts.*;

/** Enterprise-only reference; historical department/person scoping is not inferred from current memberships. */
@Service
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class NativeUsageReadService {
    private record Context(String organizationVersion,NativeSubjectService.Mapping organization) { }
    private final EnterpriseStore store;
    private final EnterpriseSessions sessions;
    private final ObjectProvider<NativeUsageApiAdapter> adapters;
    private final ObjectProvider<NativeDiagnosticSubjectPin> diagnosticPins;
    public NativeUsageReadService(EnterpriseStore store,EnterpriseSessions sessions,ObjectProvider<NativeUsageApiAdapter> adapters,
                                  ObjectProvider<NativeDiagnosticSubjectPin> diagnosticPins){
        this.store=store;this.sessions=sessions;this.adapters=adapters;this.diagnosticPins=diagnosticPins;
    }
    public View read(EnterpriseActor actor,Range range){
        actor.requireAiAdmin();Context before=context(actor);String origin=sessions.aiOriginReference();
        Reference reference=null;String reason="NATIVE_MANAGEMENT_UNAVAILABLE";
        var adapter=adapters.getIfAvailable();var pin=diagnosticPins.getIfAvailable();
        String diagnosticOrganizationId=pin!=null && pin.configured()?pin.document().organizationId():null;
        if(before.organization()==null || !"VERIFIED".equals(before.organization().state()))reason="NATIVE_ORGANIZATION_UNVERIFIED";
        else if(before.organization().nativeId().equals(diagnosticOrganizationId))reason="DIAGNOSTIC_ORGANIZATION_CONFLICT";
        else if(adapter!=null){
            try{reference=adapter.observe(before.organization().nativeId(),diagnosticOrganizationId,range);reason=null;}
            catch(RuntimeException unavailable){reason="NATIVE_SOURCE_UNAVAILABLE";}
        }
        var observed=reference;var sourceReason=reason;
        boolean diagnosticFiltered=observed!=null && diagnosticOrganizationId!=null;
        return store.tx(()->{
            if(!actor.equals(sessions.requireAiAdmin()) || !actor.equals(sessions.requireAiOrigin(actor.userId(),actor.authVersion(),origin)))
                throw new EnterpriseException("FORBIDDEN",403,"读取期间管理员会话已变化");
            if(!before.equals(contextInTransaction(actor)))throw new EnterpriseException("USAGE_SCOPE_CHANGED",409,"统计范围已变化，请重新查询");
            Reference value=observed==null?new Reference("UNKNOWN","UNVERIFIED","UNVERIFIED","UNVERIFIED",
                "ALL_NATIVE_RECORDED_KINDS",null,List.of(),Timing.unknown("NATIVE_SOURCE_UNAVAILABLE"),null,CacheTokens.unknown(),
                List.of(Grouping.unknown("MODEL"),Grouping.unknown("MODEL_GROUP"),Grouping.unknown("PROVIDER"))):observed;
            boolean cny = "CNY".equals(value.currencyEvidence());
            var gaps=new ArrayList<>(List.of(new Gap("logicalUsage","NOT_INTEGRATED"),
                new Gap("shanghaiTrends","NATIVE_DAILY_BOUNDARY_UNVERIFIED"),new Gap("usagePresence","SOURCE_UNAVAILABLE"),
                new Gap("watermark","SOURCE_UNAVAILABLE"),new Gap("historicalDepartmentScope","NOT_SUPPORTED"),
                new Gap("ttft","NOT_SUPPORTED_BY_DAILY_AGGREGATE"),new Gap("durationPercentiles","NOT_SUPPORTED_BY_DAILY_AGGREGATE")));
            if(!"OBSERVED".equals(value.timing().state()))gaps.add(new Gap("nativeTiming",value.timing().reasonCode()));
            if(!"OBSERVED".equals(value.cacheTokens().state()))gaps.add(new Gap("nativeCacheTokens",value.cacheTokens().reasonCode()));
            for(var grouping:value.groupings())if(!"OBSERVED".equals(grouping.state()))gaps.add(new Gap("nativeGrouping."+grouping.dimension(),grouping.reasonCode()));
            gaps.add(new Gap("nativeDeploymentGrouping","NOT_SUPPORTED_BY_DAILY_AGGREGATE"));
            var reasons=new ArrayList<>(List.of("BUSINESS_USAGE_NOT_INTEGRATED","NATIVE_DAILY_BOUNDARY_UNVERIFIED",
                "DEFAULT_ZERO_IS_NOT_PRESENCE_PROOF","COMPLETENESS_UNCONFIRMED","NON_MODEL_KIND_NOT_EXCLUDED"));
            if (!cny) {
                gaps.add(new Gap("nativeCnyCost","CURRENCY_UNVERIFIED"));
                reasons.add("CURRENCY_UNVERIFIED");
            }
            if(sourceReason!=null)reasons.add(sourceReason);
            if(observed!=null && !diagnosticFiltered)reasons.add("DIAGNOSTIC_ISOLATION_UNVERIFIED");
            var view=new View(NativeV1Contracts.VERSION,UUID.randomUUID().toString(),new Scope("ENTERPRISE","1",before.organizationVersion()),range,
                NativeV1Contracts.ZONE.getId(),"NOT_INTEGRATED",cny ? value.totals().rawSpend() : null,"UNAVAILABLE",value,"LITELLM_ORGANIZATION_DAILY_AGGREGATED",
                observed==null?"UNKNOWN":"PARTIAL",Instant.now().truncatedTo(java.time.temporal.ChronoUnit.MILLIS).toString(),null,false,
                new Coverage("UNCONFIRMED","NOT_SUPPORTED",diagnosticFiltered?"SEPARATE_ORGANIZATION_FILTERED":"UNVERIFIED",value.days().size()),List.copyOf(gaps),List.copyOf(reasons),null);
            return view.withExport(new ExportSnapshot("UNAVAILABLE",null,null,"NATIVE_EXPORT_V2_REQUIRED"));
        });
    }
    private Context context(EnterpriseActor actor){return store.tx(()->contextInTransaction(actor));}
    private Context contextInTransaction(EnterpriseActor actor){
        actor.requireAiAdmin();var instance=store.lockInstance();store.requireCurrentActor(actor);
        var rows=store.jdbc().queryForList("select * from enterprise_ai_native_subject where instance_id=1 and subject_type='ORGANIZATION' and subject_id=1");
        return new Context(instance.get("organization_version").toString(),rows.size()==1?NativeSubjectService.mapping(rows.getFirst()):null);
    }
}
