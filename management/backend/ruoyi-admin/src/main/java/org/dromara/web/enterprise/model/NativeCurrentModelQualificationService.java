package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.gateway.*;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import java.util.*;
import static org.dromara.web.enterprise.gateway.NativeV1Contracts.ExecutionBackend.LITELLM_DB_API;

/** Current configuration qualification. No report, price-version, diagnostic Key, fee arrival or activation write. */
@Service
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class NativeCurrentModelQualificationService {
    public record View(String contractVersion,NativeV1Contracts.ExecutionBackend executionBackend,String modelId,String modelVersion,
        String configurationCommandId,String mappingRevision,String healthCommandId,String healthState,String healthObservedAt,
        String state,List<String> blockedReasons,String scope) { }
    record Snapshot(long model,String version,NativeModelConfigurationService.HealthSource source,NativeModelHealthService.View health,
        String providerState,String providerConfigVersion,long providerDisableEpoch,long modelDisableEpoch,List<String> blockers) {
        Snapshot atVersion(String currentVersion){return new Snapshot(model,currentVersion,source,health,providerState,providerConfigVersion,providerDisableEpoch,modelDisableEpoch,blockers);}
    }
    private record Evaluation(View view,Snapshot prepared) { }
    private final EnterpriseStore store;private final NativeModelConfigurationService configurations;private final NativeModelHealthService health;
    private final AiJson json;
    public NativeCurrentModelQualificationService(EnterpriseStore store,NativeModelConfigurationService configurations,NativeModelHealthService health,
        AiJson json){
        this.store=store;this.configurations=configurations;this.health=health;this.json=json;
    }
    /** Read the saved configuration and the current local health result. */
    public View current(EnterpriseActor actor,String id){return evaluate(actor,id,null,null).view();}
    Snapshot prepareActivation(EnterpriseActor actor,String id,String expectedVersion,String configuration){
        var result=evaluate(actor,id,expectedVersion,configuration);
        if(!"CONFIGURATION_READY".equals(result.view().state()))throw new EnterpriseException("MODEL_ACTIVATION_NOT_READY",422,"当前配置尚不满足启用条件",Map.of("blockedReasons",result.view().blockedReasons()));
        return result.prepared();
    }
    /** Only the explicitly selected Provider may be enabled by this command; model activation remains separate. */
    Snapshot prepareProviderActivation(EnterpriseActor actor,String id,String expectedVersion,String configuration,long provider){
        var result=evaluate(actor,id,expectedVersion,configuration,provider);
        if(!"CONFIGURATION_READY".equals(result.view().state()))throw new EnterpriseException("PROVIDER_ACTIVATION_NOT_READY",422,"所选模型当前配置尚不满足 Provider 启用条件",Map.of("blockedReasons",result.view().blockedReasons()));
        return result.prepared();
    }
    void requireCurrentCommit(Snapshot prepared,String version){
        if(!prepared.atVersion(version).equals(snapshot(prepared.model())))throw new EnterpriseException("MODEL_QUALIFICATION_SOURCE_CHANGED",409,"启用依据已变化，请重新核对");
    }
    private Evaluation evaluate(EnterpriseActor actor,String id,String expectedVersion,String expectedConfiguration){
        return evaluate(actor,id,expectedVersion,expectedConfiguration,null);
    }
    private Evaluation evaluate(EnterpriseActor actor,String id,String expectedVersion,String expectedConfiguration,Long enablingProvider){
        long model=AiJson.version(id,false);
        var selected=store.readSnapshot(()->{
            authorize(actor);var value=snapshot(model);
            if(expectedVersion!=null){
                ProviderConfigurationService.version(value.version(),expectedVersion);
                if(value.source()!=null && !value.source().command().equals(expectedConfiguration))throw new EnterpriseException("MODEL_QUALIFICATION_SOURCE_CHANGED",409,"启用依据已变化，请重新核对");
            }
            return value;
        });
        if(selected.source()==null)return new Evaluation(view(selected,"BLOCKED",selected.blockers()),null);
        var blockers=new LinkedHashSet<>(selected.blockers());
        if(enablingProvider!=null){
            if(selected.source().provider()!=enablingProvider)throw new EnterpriseException("MODEL_PROVIDER_MISMATCH",409,"所选模型不属于此 Provider");
            if(!Set.of("DRAFT","DISABLED").contains(selected.providerState()))throw new EnterpriseException("PROVIDER_ENABLE_NOT_ALLOWED",409,"Provider 当前状态不允许启用");
            blockers.remove("PROVIDER_NOT_ENABLED");
        }
        return new Evaluation(view(selected,blockers.isEmpty()?"CONFIGURATION_READY":"BLOCKED",List.copyOf(blockers)),
            blockers.isEmpty()?selected:null);
    }
    Snapshot snapshot(long model){
        var rows=store.jdbc().queryForList("select version,disable_epoch from enterprise_ai_model where id=?",model);
        if(rows.size()!=1)throw new EnterpriseException("NOT_FOUND",404,"模型不存在");
        var row=rows.getFirst();String version=row.get("version").toString();long epoch=EnterpriseStore.number(row.get("disable_epoch"));
        NativeModelConfigurationService.HealthSource source;
        try{source=configurations.healthSource(model);}
        catch(EnterpriseException changed){return new Snapshot(model,version,null,null,null,null,0,epoch,List.of(changed.code()));}
        var provider=store.jdbc().queryForMap("select state,disable_epoch,current_config_version from enterprise_ai_provider where id=?",source.provider());
        var mapping=store.jdbc().queryForObject("select snapshot::text from enterprise_ai_model_revision where model_id=? and revision=?",String.class,model,source.mapping());
        var blockers=new LinkedHashSet<String>();
        if(!"ENABLED".equals(provider.get("state")))blockers.add("PROVIDER_NOT_ENABLED");
        if(!json.read(mapping,AiCatalogContracts.ModelRevisionSnapshot.class).missingFields().isEmpty())blockers.add("MAPPING_INCOMPLETE");
        var checked=health.currentCommit(source);
        if(!checked.current() || !"PASSED".equals(checked.state()))blockers.add("NATIVE_CURRENT_HEALTH_NOT_PASSED");
        // Only outstanding model mutations are safety blockers. Check fees and historical report completion are irrelevant.
        boolean mutation=Boolean.TRUE.equals(store.jdbc().queryForObject("""
            select exists(select 1 from enterprise_ai_operation where target_type='MODEL' and target_id=? and kind in ('MODEL_REGISTER','MODEL_ACTIVATE','REVISION_RETIRE')
                and state in ('ACCEPTED','RUNNING','UNKNOWN','RECOVERY_REQUIRED'))
            """,Boolean.class,model));
        if(mutation)blockers.add("NATIVE_MODEL_MUTATION_UNRESOLVED");
        return new Snapshot(model,version,source,checked,provider.get("state").toString(),provider.get("current_config_version").toString(),EnterpriseStore.number(provider.get("disable_epoch")),epoch,List.copyOf(blockers));
    }
    private static View view(Snapshot value,String state,List<String> blockers){
        var source=value.source();var checked=value.health();
        return new View(NativeV1Contracts.VERSION,LITELLM_DB_API,String.valueOf(value.model()),value.version(),source==null?null:source.command(),
            source==null?null:String.valueOf(source.mapping()),checked==null?null:checked.commandId(),checked==null?"NOT_CHECKED":checked.state(),
            checked==null?null:checked.observedAt(),state,List.copyOf(blockers),"LOCAL_CONFIGURATION");
    }
    private void authorize(EnterpriseActor actor){actor.requireAiAdmin();store.requireCurrentActor(actor);}
}
