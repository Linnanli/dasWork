package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.gateway.*;
import org.dromara.web.enterprise.integration.*;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.atomic.AtomicReference;
import static org.dromara.web.enterprise.model.NativeModelCatalogContracts.*;
import static org.dromara.web.enterprise.gateway.NativeV1Contracts.ExecutionBackend.LITELLM_DB_API;

/** Direct current-model save. Command receipts claim one send; reads never retry it or grant activation. */
@Service
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class NativeModelConfigurationService {
    private final EnterpriseStore store;private final EnterpriseSessions sessions;private final AiJson json;
    private final AiCatalogPolicy policy;private final AiControlService control;private final ObjectProvider<NativeModelApiAdapter> api;
    private final NativeModelCatalogService catalog;
    private record Plan(String command,long model,long mapping,long version,String mode,NativeModelApiAdapter.ManagedSpecification spec) { }
    private record CostSelection(Plan plan,String state) { }
    record HealthSource(String command,long model,long mapping,long provider,long credentialGeneration,NativeModelApiAdapter.ManagedSpecification spec) { }
    public NativeModelConfigurationService(EnterpriseStore store,EnterpriseSessions sessions,AiJson json,AiCatalogPolicy policy,
        AiControlService control,ObjectProvider<NativeModelApiAdapter> api,NativeModelCatalogService catalog){
        this.store=store;this.sessions=sessions;this.json=json;this.policy=policy;this.control=control;this.api=api;this.catalog=catalog;
    }
    public Map<String,Object> pricingSchema(EnterpriseActor actor){
        authorize(actor);var adapter=api.getIfAvailable();
        if(adapter!=null)return adapter.pricingSchema();
        var result=new LinkedHashMap<>(NativeModelPricing.schema());result.put("offPeakDatesSupported",false);result.put("offPeakDatesState","UNAVAILABLE");return Map.copyOf(result);
    }
    /** Independent read only; native I/O holds no business lock and grants no save/health/activation qualification. */
    public EffectiveCostView effectiveCost(EnterpriseActor actor,String id){
        long model=AiJson.version(id,false);
        var selected=store.tx(()->{
            store.lockInstance();authorize(actor);var row=latest(model(model));
            if(row==null)return new CostSelection(null,"NOT_SAVED");
            var plan=plan(row);
            return new CostSelection(plan,!isCurrent(model,plan)?"SUPERSEDED":"SAVED".equals(row.get("state"))?"SAVED":"CONFIGURATION_UNCONFIRMED");
        });
        var plan=selected.plan();
        if(!"SAVED".equals(selected.state()))return costView(id,plan,selected.state(),null,
            "SUPERSEDED".equals(selected.state())?"MODEL_CONFIGURATION_CHANGED":"CONFIGURATION_UNCONFIRMED".equals(selected.state())?"NATIVE_CONFIGURATION_UNCONFIRMED":null);
        NativeModelCostApiAdapter.ManagedSample sample=null;String error=null;
        try{
            var adapter=adapter();var configuration=adapter.observeManaged(plan.spec());
            sample=adapter.observeEffectiveCost(plan.spec(),configuration);
        }catch(EnterpriseException failure){error=failure.code();}
        return finishCost(actor,id,plan,sample==null?"UNAVAILABLE":"AVAILABLE",sample,error);
    }
    private EffectiveCostView finishCost(EnterpriseActor actor,String id,Plan plan,String state,NativeModelCostApiAdapter.ManagedSample sample,String error){
        return store.tx(()->{
            store.lockInstance();authorize(actor);
            if(!isCurrent(plan.model(),plan))return costView(id,plan,"SUPERSEDED",null,"MODEL_CONFIGURATION_CHANGED");
            return costView(id,plan,state,sample,error);
        });
    }
    @SuppressWarnings("unchecked") private static EffectiveCostView costView(String id,Plan plan,String state,NativeModelCostApiAdapter.ManagedSample sample,String error){
        return new EffectiveCostView(NativeV1Contracts.VERSION,LITELLM_DB_API,id,plan==null?null:plan.command(),plan==null?null:String.valueOf(plan.mapping()),
            state,sample==null?null:sample.observedAt().toString(),"UNVERIFIED","MANAGEMENT_CHANNEL_SAMPLE",
            sample==null?Map.of():(Map<String,Object>)NativeCostSchema.display(sample.pricing()),sample==null?Map.of():sample.sources(),error);
    }
    public ConfigurationView save(EnterpriseActor actor,String origin,String id,SaveConfiguration input){
        if(input==null)throw AiJson.invalid();requireVersion(input.contractVersion(),input.executionBackend());
        actor.requireAiAdmin();EnterpriseStore.requireReason(input.reason());AiJson.uuid(input.commandId());
        long model=AiJson.version(id,false);
        if((input.mapping()==null)==(input.mappingRevision()==null))throw AiJson.invalid();
        if(input.mappingRevision()!=null)AiJson.version(input.mappingRevision(),false);
        String source=AiCatalogPolicy.text(input.priceSource(),1,2000);var adapter=adapter();
        sessions.requireAiOrigin(actor.userId(),actor.authVersion(),origin);var send=new AtomicReference<Plan>();
        store.command(actor,input.commandId(),"AI_NATIVE_MODEL_CONFIGURATION_SAVE",id,json.map(input),()->{
            sessions.requireAiOriginCommit(actor.userId(),actor.authVersion(),origin);var current=model(model);
            NativeModelDeletionService.requireMutable(store,current);
            ProviderConfigurationService.version(current.get("version").toString(),input.expectedVersion());
            long mapping;
            if(input.mapping()!=null){
                var fields=input.mapping();String child=UUID.nameUUIDFromBytes(("native-model-mapping:"+input.commandId()).getBytes(StandardCharsets.UTF_8)).toString();
                mapping=Long.parseLong(catalog.saveMapping(actor,origin,id,new SaveMapping(input.contractVersion(),input.executionBackend(),child,input.reason(),
                    input.expectedVersion(),null,fields.providerId(),fields.providerConfigVersion(),fields.upstreamModel(),fields.upstreamVersionOrAlias(),
                    fields.inputTypes(),fields.contextTokens(),fields.maxOutputTokens(),fields.requiredCapabilities())).revision().revision());
                current=model(model);
            }else mapping=AiJson.version(input.mappingRevision(),false);
            var binding=binding(current,mapping);var previous=latest(current);String mode="CREATE";
            Map<String,Object> overrides=Map.of();
            if(previous!=null){
                String state=previous.get("state").toString();
                if("SENDING".equals(state))throw pending(previous);
                if(previous.get("acknowledged_at")!=null || previous.get("observed_at")!=null || "UPDATE".equals(previous.get("write_mode")))mode="UPDATE";
                else if("UNKNOWN".equals(state))throw pending(previous);
                if(previous.get("observed_overrides")!=null)overrides=NativeCostSchema.readEvidence(previous.get("observed_overrides").toString());
            }
            var identity=identity(current);if(current.get("native_model_id")==null && !identity.route().equals("dw-model-"+model))mode="UPDATE";
            var pricing=NativeModelPricing.resolve(input.pricing(),overrides);
            var snapshot=json.read(binding.get("snapshot").toString(),AiCatalogContracts.ModelRevisionSnapshot.class);
            if(snapshot.upstreamModel()==null)throw new EnterpriseException("MODEL_CONFIGURATION_INCOMPLETE",409,"请先填写上游模型");
            String upstream=snapshot.upstreamModel().startsWith("openai/")?snapshot.upstreamModel():"openai/"+snapshot.upstreamModel();
            var credential=new NativeCredentialApiAdapter.ManagedReference(EnterpriseStore.number(binding.get("provider_id")),binding.get("native_credential_name").toString());
            var spec=new NativeModelApiAdapter.ManagedSpecification(identity,mapping,input.commandId(),policy.endpoint(binding.get("endpoint").toString()),upstream,credential,pricing);
            long version=EnterpriseStore.number(current.get("version"))+1;
            store.jdbc().update("""
                insert into enterprise_ai_native_model_configuration(command_id,model_id,mapping_revision,actor_id,model_version,write_mode,specification,price_source,state)
                values(?,?,?,?,?,?,?::jsonb,?,'SENDING')
                """,input.commandId(),model,mapping,actor.userId(),version,mode,NativeProtocolJson.write(spec),source);
            store.jdbc().update("update enterprise_ai_model set native_model_id=?::uuid,native_model_route=?,native_configuration_command_id=?,version=version+1,updated_at=now() where id=?",
                identity.deploymentId(),identity.route(),input.commandId(),model);control.catalogChanged();
            send.set(new Plan(input.commandId(),model,mapping,version,mode,spec));
            var result=view(model,input.commandId(),"NOT_CHECKED");
            store.audit(actor,"AI_NATIVE_MODEL_CONFIGURATION_SAVE","AI_MODEL",id,Map.of(),json.map(result),input.reason());return json.map(result);
        });
        var plan=send.get();
        if(plan!=null){
            try{
                // Recheck volatile authorization immediately before I/O, outside any database transaction.
                sessions.requireAiOrigin(actor.userId(),actor.authVersion(),origin);
                store.tx(()->{store.lockInstance();authorize(actor);sessions.requireAiOriginCommit(actor.userId(),actor.authVersion(),origin);requireCurrent(plan);return null;});
            }catch(EnterpriseException failure){
                recordFailure(plan,"REJECTED","BEFORE_NATIVE_WRITE:"+failure.code());throw failure;
            }
            NativeModelApiAdapter.ManagedWriteAcknowledgement ack=null;
            try{
                ack="CREATE".equals(plan.mode())?adapter.createManaged(plan.spec()):adapter.updateManaged(plan.spec());
                var received=ack;
                store.tx(()->{
                    store.lockInstance();store.jdbc().update("update enterprise_ai_native_model_configuration set acknowledged_at=?::timestamptz,updated_at=now() where command_id=? and acknowledged_at is null",
                        received.acknowledgedAt().toString(),plan.command());return null;
                });
            }catch(EnterpriseException failure){
                boolean notSent=Set.of("NATIVE_PRICE_RUNTIME_UNSUPPORTED","NATIVE_PRICE_RUNTIME_UNVERIFIED").contains(failure.code());
                // Native PATCH can commit the DB update before a reload failure returns 4xx.
                recordFailure(plan,notSent?"REJECTED":"UNKNOWN",(notSent?"BEFORE_NATIVE_WRITE:":ack==null?"NATIVE_WRITE:":"ACK_COMMIT:")+failure.code());
            }
            catch(RuntimeException failure){recordFailure(plan,"UNKNOWN",ack==null?"NATIVE_WRITE_UNCONFIRMED":"NATIVE_ACK_COMMIT_FAILED");}
        }
        return current(actor,id,input.commandId());
    }
    /** GET only. An absent/mismatched object never permits a blind retry of an uncertain create. */
    public ConfigurationView current(EnterpriseActor actor,String id,String command){
        long model=AiJson.version(id,false);if(command!=null)AiJson.uuid(command);
        var plan=store.tx(()->{
            store.lockInstance();authorize(actor);var row=model(model);String selected=command==null?Objects.toString(row.get("native_configuration_command_id"),null):command;
            if(selected==null)return null;return plan(configuration(model,selected));
        });
        if(plan==null)return new ConfigurationView(NativeV1Contracts.VERSION,LITELLM_DB_API,id,null,null,null,"NOT_SAVED",true,"NOT_CHECKED",null,Map.of(),null,null);
        String readState="UNAVAILABLE";
        try{
            var observed=adapter().observeManaged(plan.spec());
            readState=store.tx(()->{
                store.lockInstance();authorize(actor);var row=configuration(model,plan.command());
                boolean current=isCurrent(model,plan);
                if(!"REJECTED".equals(row.get("state").toString())){
                    String next="SAVED".equals(row.get("state")) || current && row.get("acknowledged_at")!=null?"SAVED":"UNKNOWN";
                    store.jdbc().update("""
                        update enterprise_ai_native_model_configuration set state=?,observed_at=?::timestamptz,observed_overrides=?::jsonb,
                        error_code=?,updated_at=now() where command_id=?
                        """,next,observed.observedAt().toString(),NativeCostSchema.writeValues(observed.overrides()),
                        "SAVED".equals(next)?null:current?"NATIVE_WRITE_ACK_UNAVAILABLE":"MODEL_CONFIGURATION_CHANGED",plan.command());
                }
                return current?"MATCHED":"SUPERSEDED";
            });
        }catch(EnterpriseException failure){
            if(Set.of("AUTH_REVOKED","FORBIDDEN").contains(failure.code()))throw failure;
            // Only classify the read. A previous successful write remains historical evidence, not current health.
        }
        String observedState=readState;
        return store.tx(()->{store.lockInstance();authorize(actor);return view(model,plan.command(),observedState);});
    }
    private void recordFailure(Plan plan,String state,String code){
        store.tx(()->{store.lockInstance();store.jdbc().update("update enterprise_ai_native_model_configuration set state=?,error_code=?,updated_at=now() where command_id=? and state='SENDING'",state,code,plan.command());return null;});
    }
    /** Called under the existing business commit lock; native /health owns the external configuration readback. */
    HealthSource healthSource(long model){
        var current=model(model);NativeModelDeletionService.requireMutable(store,current);var row=latest(current);
        if(row==null || !"SAVED".equals(row.get("state")))throw new EnterpriseException("NATIVE_CONFIGURATION_UNCONFIRMED",409,"请先保存并确认当前原生配置");
        var plan=plan(row);requireCurrent(plan);var linked=binding(current,plan.mapping());
        long provider=EnterpriseStore.number(linked.get("provider_id"));
        long generation=store.jdbc().queryForObject("select native_credential_generation from enterprise_ai_provider where id=?",Long.class,provider);
        return new HealthSource(plan.command(),model,plan.mapping(),provider,generation,plan.spec());
    }
    private Map<String,Object> model(long id){
        var rows=store.jdbc().queryForList("select * from enterprise_ai_model where id=?",id);
        if(rows.size()!=1)throw new EnterpriseException("NOT_FOUND",404,"模型不存在");return rows.getFirst();
    }
    private Map<String,Object> binding(Map<String,Object> model,long mapping){
        if(model.get("current_native_mapping_revision")==null || mapping!=EnterpriseStore.number(model.get("current_native_mapping_revision")))throw changed();
        var rows=store.jdbc().queryForList("""
            select r.snapshot,r.provider_id,p.native_credential_name,c.endpoint from enterprise_ai_native_model_mapping m
            join enterprise_ai_model_revision r on (r.model_id,r.revision)=(m.model_id,m.model_revision)
            join enterprise_ai_provider p on p.id=r.provider_id
            join enterprise_ai_provider_config_revision c on (c.provider_id,c.revision)=(r.provider_id,r.provider_config_version)
            where m.model_id=? and m.model_revision=? and r.retired_at is null and p.state<>'ARCHIVED'
                and m.native_credential_name=p.native_credential_name and p.current_config_version=r.provider_config_version
            """,model.get("id"),mapping);
        if(rows.size()!=1)throw changed();
        org.dromara.web.enterprise.credential.NativeProviderCredentialDeletionService.requireWritable(store,EnterpriseStore.number(rows.getFirst().get("provider_id")));
        return rows.getFirst();
    }
    private NativeModelApiAdapter.ManagedIdentity identity(Map<String,Object> model){
        long id=EnterpriseStore.number(model.get("id"));
        if(model.get("native_model_id")!=null)return new NativeModelApiAdapter.ManagedIdentity(id,model.get("native_model_id").toString(),model.get("native_model_route").toString());
        if(model.get("active_revision")!=null){
            var old=store.jdbc().queryForList("select deployment_id,route from enterprise_ai_native_model_revision where model_id=? and model_revision=? and price_revision=?",id,model.get("active_revision"),model.get("active_price_revision"));
            if(old.size()!=1)throw changed();return new NativeModelApiAdapter.ManagedIdentity(id,old.getFirst().get("deployment_id").toString(),old.getFirst().get("route").toString());
        }
        return new NativeModelApiAdapter.ManagedIdentity(id,UUID.randomUUID().toString(),"dw-model-"+id);
    }
    private Map<String,Object> latest(Map<String,Object> model){return model.get("native_configuration_command_id")==null?null:configuration(EnterpriseStore.number(model.get("id")),model.get("native_configuration_command_id").toString());}
    private Map<String,Object> configuration(long model,String command){
        var rows=store.jdbc().queryForList("select * from enterprise_ai_native_model_configuration where model_id=? and command_id=?",model,command);
        if(rows.size()!=1)throw new EnterpriseException("NOT_FOUND",404,"配置保存记录不存在");return rows.getFirst();
    }
    private Plan plan(Map<String,Object> row){return new Plan(row.get("command_id").toString(),EnterpriseStore.number(row.get("model_id")),EnterpriseStore.number(row.get("mapping_revision")),
        EnterpriseStore.number(row.get("model_version")),row.get("write_mode").toString(),NativeProtocolJson.read(row.get("specification").toString(),NativeModelApiAdapter.ManagedSpecification.class));}
    private boolean isCurrent(long model,Plan plan){
        var current=model(model);
        if(!Objects.equals(current.get("native_configuration_command_id"),plan.command()) || current.get("current_native_mapping_revision")==null
            || EnterpriseStore.number(current.get("current_native_mapping_revision"))!=plan.mapping())return false;
        try{NativeModelDeletionService.requireMutable(store,current);binding(current,plan.mapping());return true;}catch(EnterpriseException changed){return false;}
    }
    private void requireCurrent(Plan plan){if(!isCurrent(plan.model(),plan))throw changed();}
    @SuppressWarnings("unchecked") private ConfigurationView view(long model,String command,String readState){
        var row=configuration(model,command);var plan=plan(row);var overrides=row.get("observed_overrides")==null?Map.<String,Object>of():NativeCostSchema.readEvidence(row.get("observed_overrides").toString());
        return new ConfigurationView(NativeV1Contracts.VERSION,LITELLM_DB_API,String.valueOf(model),String.valueOf(plan.version()),command,String.valueOf(plan.mapping()),row.get("state").toString(),isCurrent(model,plan),readState,
            row.get("observed_at")==null?null:EnterpriseStore.instant(row.get("observed_at")).toString(),(Map<String,Object>)NativeCostSchema.display(overrides),row.get("price_source").toString(),Objects.toString(row.get("error_code"),null));
    }
    private void authorize(EnterpriseActor actor){actor.requireAiAdmin();store.requireCurrentActor(actor);}
    private NativeModelApiAdapter adapter(){var value=api.getIfAvailable();if(value==null)throw new EnterpriseException("NATIVE_MANAGEMENT_UNAVAILABLE",503,"原生管理通道尚未配置");return value;}
    private static EnterpriseException changed(){return new EnterpriseException("MODEL_CONFIGURATION_CHANGED",409,"当前模型映射或供应商配置已变化，请重新核对");}
    private static EnterpriseException pending(Map<String,Object> row){return new EnterpriseException("NATIVE_MODEL_SAVE_PENDING",409,"原保存结果待确认，请查询原对象，不能重复创建",Map.of("commandId",row.get("command_id").toString()));}
}
