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
    public ConfigurationView save(EnterpriseActor actor,String origin,String id,SaveConfiguration input){
        try{
            return saveConfiguration(actor,origin,id,input);
        }finally{
            if(input!=null && input.apiKey()!=null)Arrays.fill(input.apiKey(),'\0');
        }
    }
    private ConfigurationView saveConfiguration(EnterpriseActor actor,String origin,String id,SaveConfiguration input){
        if(input==null)throw AiJson.invalid();requireVersion(input.contractVersion(),input.executionBackend());
        actor.requireAiAdmin();EnterpriseStore.requireReason(input.reason());AiJson.uuid(input.commandId());
        long model=AiJson.version(id,false);
        if((input.mapping()==null)==(input.mappingRevision()==null))throw AiJson.invalid();
        if(input.mappingRevision()!=null)AiJson.version(input.mappingRevision(),false);
        if(input.apiKey()!=null)NativeCredentialApiAdapter.validateInputSecret(input.apiKey());
        String source=AiCatalogPolicy.text(input.priceSource(),1,2000);var adapter=adapter();
        sessions.requireAiOrigin(actor.userId(),actor.authVersion(),origin);var send=new AtomicReference<Plan>();
        var commandInput=new LinkedHashMap<>(json.map(input));
        commandInput.remove("apiKey");
        if(input.apiKey()!=null)commandInput.put("replaceSecret",true);
        store.command(actor,input.commandId(),"AI_NATIVE_MODEL_CONFIGURATION_SAVE",id,commandInput,()->{
            sessions.requireAiOriginCommit(actor.userId(),actor.authVersion(),origin);var current=model(model);
            NativeModelDeletionService.requireMutable(store,current);
            ProviderConfigurationService.version(current.get("version").toString(),input.expectedVersion());
            long mapping;
            if(input.mapping()!=null){
                var fields=input.mapping();String child=UUID.nameUUIDFromBytes(("native-model-mapping:"+input.commandId()).getBytes(StandardCharsets.UTF_8)).toString();
                mapping=Long.parseLong(catalog.saveMapping(actor,origin,id,new SaveMapping(input.contractVersion(),input.executionBackend(),child,input.reason(),
                    input.expectedVersion(),null,fields.providerId(),fields.providerConfigVersion(),fields.upstreamModel(),fields.upstreamVersionOrAlias(),
                    fields.inputTypes(),fields.contextTokens(),fields.maxOutputTokens(),fields.requiredCapabilities(),fields.providerType(),fields.credentialName())).revision().revision());
                current=model(model);
            }else mapping=AiJson.version(input.mappingRevision(),false);
            var binding=binding(current,mapping);var previous=latest(current);String mode="CREATE";
            requireGroupConnection(current,EnterpriseStore.number(binding.get("provider_id")));
            Map<String,Object> overrides=Map.of();
            if(previous!=null){
                String state=previous.get("state").toString();
                if("SENDING".equals(state))throw pending(previous);
                if(previous.get("acknowledged_at")!=null || previous.get("observed_at")!=null || "UPDATE".equals(previous.get("write_mode")))mode="UPDATE";
                else if("UNKNOWN".equals(state))throw pending(previous);
                if (previous.get("acknowledged_at") != null) {
                    overrides = configuredOverrides(previous);
                } else if ("REJECTED".equals(state) && "UPDATE".equals(mode)) {
                    var acknowledged = store.jdbc().queryForList("""
                        select configured_overrides,observed_overrides from enterprise_ai_native_model_configuration
                        where model_id=? and acknowledged_at is not null
                        order by model_version desc limit 1
                        """, model);
                    if (!acknowledged.isEmpty()) overrides = configuredOverrides(acknowledged.getFirst());
                }
            }
            var identity=identity(current);if(current.get("native_model_id")==null && current.get("active_revision")!=null)mode="UPDATE";
            var pricing=NativeModelPricing.resolve(input.pricing(),overrides);
            adapter.requireSupportedPricing(pricing.modelInfo());
            var declared = new LinkedHashMap<>(overrides);
            pricing.parameters().forEach((field, value) -> {
                if (value == null) declared.remove(field);
                else declared.put(field, value);
            });
            declared.putAll(pricing.modelInfo());
            var snapshot=json.read(binding.get("snapshot").toString(),AiCatalogContracts.ModelRevisionSnapshot.class);
            if(snapshot.upstreamModel()==null)throw new EnterpriseException("MODEL_CONFIGURATION_INCOMPLETE",409,"请先填写上游模型");
            String providerType=Objects.toString(binding.get("provider_type"),null);
            String upstream=NativeProviderCatalogService.upstream(providerType==null?NativeProviderCatalogService.COMPATIBLE:providerType,snapshot.upstreamModel());
            String endpoint=policy.endpoint(binding.get("endpoint").toString());
            String credentialName=Objects.toString(binding.get("native_credential_name"),null);
            var credential=credentialName==null?null:new NativeCredentialApiAdapter.ManagedReference(EnterpriseStore.number(binding.get("provider_id")),credentialName);
            if(credential!=null && input.apiKey()!=null)throw AiJson.invalid();
            if(credential==null && input.apiKey()==null){
                var before=previous==null?null:plan(previous).spec();
                if(before==null || !"SAVED".equals(previous.get("state")) || before.credential()!=null
                    || !Objects.equals(providerType,before.providerType()) || !endpoint.equals(before.apiBase()))
                    throw new EnterpriseException("NATIVE_DEPLOYMENT_SECRET_REQUIRED",422,"请填写当前部署的 API Key");
            }
            var spec=new NativeModelApiAdapter.ManagedSpecification(identity,mapping,input.commandId(),endpoint,upstream,credential,pricing,
                providerType,current.get("native_group_model_id")!=null && "CREATE".equals(mode)?Boolean.TRUE:null);
            long version=EnterpriseStore.number(current.get("version"))+1;
            store.jdbc().update("""
                insert into enterprise_ai_native_model_configuration(command_id,model_id,mapping_revision,actor_id,model_version,write_mode,specification,price_source,configured_overrides,state)
                values(?,?,?,?,?,?,?::jsonb,?,?::jsonb,'SENDING')
                """,input.commandId(),model,mapping,actor.userId(),version,mode,NativeProtocolJson.write(spec),source,NativeCostSchema.writeValues(declared));
            store.jdbc().update("update enterprise_ai_model set native_model_id=?::uuid,native_model_route=?,native_configuration_command_id=?,version=version+1,updated_at=now() where id=?",
                identity.deploymentId(),identity.route(),input.commandId(),model);control.catalogChanged();
            send.set(new Plan(input.commandId(),model,mapping,version,mode,spec));
            var result=view(model,input.commandId());
            store.audit(actor,"AI_NATIVE_MODEL_CONFIGURATION_SAVE","AI_MODEL",id,Map.of(),json.map(result),input.reason());return json.map(result);
        });
        var plan=send.get();
        if(plan!=null){
            try{
                // Recheck volatile authorization immediately before I/O, outside any database transaction.
                sessions.requireAiOrigin(actor.userId(),actor.authVersion(),origin);
                var group=store.tx(()->{
                    store.lockInstance();authorize(actor);sessions.requireAiOriginCommit(actor.userId(),actor.authVersion(),origin);
                    requireCurrent(plan);return groupDeployments(plan);
                });
                if(group!=null)adapter.requireManagedGroup(plan.spec().identity().route(),group);
            }catch(EnterpriseException failure){
                recordFailure(plan,"REJECTED","BEFORE_NATIVE_WRITE:"+failure.code());throw failure;
            }
            NativeModelApiAdapter.ManagedWriteAcknowledgement ack=null;
            try{
                ack="CREATE".equals(plan.mode())
                    ?(input.apiKey()==null?adapter.createManaged(plan.spec()):adapter.createManaged(plan.spec(),input.apiKey()))
                    :(input.apiKey()==null?adapter.updateManaged(plan.spec()):adapter.updateManaged(plan.spec(),input.apiKey()));
                var received=ack;
                store.tx(()->{
                    store.lockInstance();
                    boolean current = isCurrent(plan.model(), plan);
                    store.jdbc().update("""
                        update enterprise_ai_native_model_configuration
                        set acknowledged_at=?::timestamptz,state=?,error_code=?,updated_at=now()
                        where command_id=? and state='SENDING'
                        """,received.acknowledgedAt().toString(),current?"SAVED":"UNKNOWN",
                        current?null:"MODEL_CONFIGURATION_CHANGED",plan.command());
                    return null;
                });
            }catch(EnterpriseException failure){
                boolean authRejected="NATIVE_MODEL_AUTH_REJECTED".equals(failure.code());
                // Native PATCH can commit the DB update before a reload failure returns 4xx.
                recordFailure(plan,authRejected?"REJECTED":"UNKNOWN",(ack==null?"NATIVE_WRITE:":"ACK_COMMIT:")+failure.code());
            }
            catch(RuntimeException failure){recordFailure(plan,"UNKNOWN",ack==null?"NATIVE_WRITE_UNCONFIRMED":"NATIVE_ACK_COMMIT_FAILED");}
        }
        return current(actor,id,input.commandId());
    }
    /** Read the local save result. An uncertain write cannot be acknowledged by a read. */
    public ConfigurationView current(EnterpriseActor actor,String id,String command){
        long model=AiJson.version(id,false);if(command!=null)AiJson.uuid(command);
        return store.readSnapshot(()->{
            authorize(actor);
            var row=model(model);
            String selected=command==null?Objects.toString(row.get("native_configuration_command_id"),null):command;
            if(selected==null)return new ConfigurationView(NativeV1Contracts.VERSION,LITELLM_DB_API,id,null,null,null,"NOT_SAVED",true,null,Map.of(),null,null);
            return view(model,selected);
        });
    }
    private void recordFailure(Plan plan,String state,String code){
        store.tx(()->{store.lockInstance();store.jdbc().update("update enterprise_ai_native_model_configuration set state=?,error_code=?,updated_at=now() where command_id=? and state='SENDING'",state,code,plan.command());return null;});
    }
    /** Called under the existing business commit lock; the saved configuration identifies the native health target. */
    HealthSource healthSource(long model){
        var current=model(model);NativeModelDeletionService.requireMutable(store,current);var row=latest(current);
        if(row==null || !"SAVED".equals(row.get("state")))throw new EnterpriseException("NATIVE_CONFIGURATION_UNCONFIRMED",409,"请先成功保存当前原生配置");
        var plan=plan(row);requireCurrent(plan);var linked=binding(current,plan.mapping());
        long provider=EnterpriseStore.number(linked.get("provider_id"));
        long generation=EnterpriseStore.number(linked.get("credential_generation"));
        return new HealthSource(plan.command(),model,plan.mapping(),provider,generation,plan.spec());
    }
    private Map<String,Object> model(long id){
        var rows=store.jdbc().queryForList("select * from enterprise_ai_model where id=?",id);
        if(rows.size()!=1)throw new EnterpriseException("NOT_FOUND",404,"模型不存在");return rows.getFirst();
    }
    private Map<String,Object> binding(Map<String,Object> model,long mapping){
        if(model.get("current_native_mapping_revision")==null || mapping!=EnterpriseStore.number(model.get("current_native_mapping_revision")))throw changed();
        var rows=store.jdbc().queryForList("""
            select r.snapshot,r.provider_id,m.native_credential_name,m.provider_type,c.endpoint,p.native_credential_generation
            from enterprise_ai_native_model_mapping m
            join enterprise_ai_model_revision r on (r.model_id,r.revision)=(m.model_id,m.model_revision)
            join enterprise_ai_provider p on p.id=r.provider_id
            join enterprise_ai_provider_config_revision c on (c.provider_id,c.revision)=(r.provider_id,r.provider_config_version)
            where m.model_id=? and m.model_revision=? and r.retired_at is null and p.state<>'ARCHIVED'
                and (m.provider_type is not null or m.native_credential_name=p.native_credential_name)
                and p.current_config_version=r.provider_config_version
            """,model.get("id"),mapping);
        if(rows.size()!=1)throw changed();
        var row=rows.getFirst();
        String type=Objects.toString(row.get("provider_type"),null), name=Objects.toString(row.get("native_credential_name"),null);
        long generation=0;
        if(type==null){
            org.dromara.web.enterprise.credential.NativeProviderCredentialDeletionService.requireWritable(store,EnterpriseStore.number(row.get("provider_id")));
            generation=EnterpriseStore.number(row.get("native_credential_generation"));
        }else if(name!=null)generation=catalog.requireNamedBinding(name,type,row.get("endpoint").toString());
        row.put("credential_generation",generation);
        return row;
    }
    private void requireGroupConnection(Map<String,Object> model,long provider) {
        long id=EnterpriseStore.number(model.get("id"));
        Object group=model.get("native_group_model_id");
        boolean mismatch=Boolean.TRUE.equals(store.jdbc().queryForObject("""
            select exists(
                select 1 from enterprise_ai_model m
                join enterprise_ai_native_model_mapping binding on
                    (binding.model_id,binding.model_revision)=(m.id,m.current_native_mapping_revision)
                where m.native_deleted_at is null and (m.id=? or m.native_group_model_id=?)
                    and binding.provider_id<>?
            )
            """,Boolean.class,group,id,provider));
        if(mismatch)throw new EnterpriseException("NATIVE_GROUP_CONNECTION_MISMATCH",409,"同一模型组的部署必须使用同一个业务连接");
    }

    private Map<String,String> groupDeployments(Plan plan) {
        var model=model(plan.model());
        if(model.get("requested_native_route")==null && model.get("native_group_model_id")==null)return null;
        String route=plan.spec().identity().route();
        var known=new LinkedHashMap<String,String>();
        store.jdbc().queryForList("""
            select native_model_id::text deployment_id,id::text model_id from enterprise_ai_model
            where native_model_route=? and native_model_id is not null and native_deleted_at is null
            """,route).forEach(row->known.put(row.get("deployment_id").toString(),row.get("model_id").toString()));
        return known;
    }

    private NativeModelApiAdapter.ManagedIdentity identity(Map<String,Object> model){
        long id=EnterpriseStore.number(model.get("id"));
        if(model.get("native_model_id")!=null)return new NativeModelApiAdapter.ManagedIdentity(id,model.get("native_model_id").toString(),model.get("native_model_route").toString());
        if(model.get("active_revision")!=null){
            var old=store.jdbc().queryForList("select deployment_id,route from enterprise_ai_native_model_revision where model_id=? and model_revision=? and price_revision=?",id,model.get("active_revision"),model.get("active_price_revision"));
            if(old.size()!=1)throw changed();return new NativeModelApiAdapter.ManagedIdentity(id,old.getFirst().get("deployment_id").toString(),old.getFirst().get("route").toString());
        }
        String route=Objects.toString(model.get("requested_native_route"),"dw-model-"+id);
        if(model.get("native_group_model_id")!=null){
            var group=model(EnterpriseStore.number(model.get("native_group_model_id")));
            route=Objects.toString(group.get("native_model_route"),null);
            if(route==null || group.get("native_deleted_at")!=null)throw changed();
        }
        return new NativeModelApiAdapter.ManagedIdentity(id,UUID.randomUUID().toString(),route);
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
    private static Map<String,Object> configuredOverrides(Map<String,Object> row){
        Object value=row.get("configured_overrides");
        if(value==null)value=row.get("observed_overrides");
        return value==null?Map.of():NativeCostSchema.readEvidence(value.toString());
    }
    @SuppressWarnings("unchecked") private ConfigurationView view(long model,String command){
        var row=configuration(model,command);var plan=plan(row);
        var acknowledged=row.get("acknowledged_at");
        var overrides=acknowledged==null?Map.<String,Object>of():configuredOverrides(row);
        return new ConfigurationView(NativeV1Contracts.VERSION,LITELLM_DB_API,String.valueOf(model),String.valueOf(plan.version()),command,String.valueOf(plan.mapping()),row.get("state").toString(),isCurrent(model,plan),
            acknowledged==null?null:EnterpriseStore.instant(acknowledged).toString(),(Map<String,Object>)NativeCostSchema.display(overrides),row.get("price_source").toString(),Objects.toString(row.get("error_code"),null),
            plan.spec().providerType()==null?null:plan.spec().identity().deploymentId());
    }
    private void authorize(EnterpriseActor actor){actor.requireAiAdmin();store.requireCurrentActor(actor);}
    private NativeModelApiAdapter adapter(){var value=api.getIfAvailable();if(value==null)throw new EnterpriseException("NATIVE_MANAGEMENT_UNAVAILABLE",503,"原生管理通道尚未配置");return value;}
    private static EnterpriseException changed(){return new EnterpriseException("MODEL_CONFIGURATION_CHANGED",409,"当前模型映射或供应商配置已变化，请重新核对");}
    private static EnterpriseException pending(Map<String,Object> row){return new EnterpriseException("NATIVE_MODEL_SAVE_PENDING",409,"原保存结果待核对，暂时无法再次创建",Map.of("commandId",row.get("command_id").toString()));}
}
