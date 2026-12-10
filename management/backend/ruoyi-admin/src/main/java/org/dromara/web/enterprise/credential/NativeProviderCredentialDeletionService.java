package org.dromara.web.enterprise.credential;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.gateway.*;
import org.dromara.web.enterprise.integration.AiJson;
import org.dromara.web.enterprise.model.ProviderConfigurationService;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import java.util.*;
import java.util.concurrent.atomic.AtomicReference;
import static org.dromara.web.enterprise.gateway.NativeV1Contracts.ExecutionBackend.LITELLM_DB_API;

/** Administrator deletion of an unbound native credential. No worker or automatic resend owns this command. */
@Service
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class NativeProviderCredentialDeletionService {
    public record Delete(String contractVersion,NativeV1Contracts.ExecutionBackend executionBackend,String commandId,String reason,
        String expectedVersion,String expectedCredentialGeneration,boolean confirmed) { }
    public record View(String contractVersion,NativeV1Contracts.ExecutionBackend executionBackend,String providerId,String commandId,
        String providerVersion,String credentialGeneration,String nativeCredentialName,String state,String visibility,
        String acknowledgedAt,String observedAt,String errorCode,String scope,boolean currentTarget) { }
    private record Plan(String command,long provider,long generation,NativeCredentialApiAdapter.ManagedReference reference) { }
    private static final String TYPE="AI_NATIVE_CREDENTIAL_DELETE";
    private final EnterpriseStore store;private final EnterpriseSessions sessions;private final AiJson json;
    private final ObjectProvider<NativeCredentialApiAdapter> api;private final NativeProviderIo providerIo;
    public NativeProviderCredentialDeletionService(EnterpriseStore store,EnterpriseSessions sessions,AiJson json,
        ObjectProvider<NativeCredentialApiAdapter> api,NativeProviderIo providerIo){
        this.store=store;this.sessions=sessions;this.json=json;this.api=api;this.providerIo=providerIo;
    }
    public View delete(EnterpriseActor actor,String origin,String id,Delete input){
        if(input==null)throw AiJson.invalid();NativeProviderCredentialContracts.version(input.contractVersion(),input.executionBackend());
        actor.requireAiAdmin();long provider=AiJson.version(id,false);AiJson.uuid(input.commandId());AiJson.version(input.expectedVersion(),false);
        long generation=AiJson.version(input.expectedCredentialGeneration(),true);EnterpriseStore.requireReason(input.reason());
        if(!input.confirmed())throw new EnterpriseException("CREDENTIAL_DELETE_CONFIRMATION_REQUIRED",422,"请明确确认删除当前供应商凭据");
        sessions.requireAiOrigin(actor.userId(),actor.authVersion(),origin);
        var projection=json.map(input);
        if(store.preflightCommand(actor,input.commandId(),TYPE,id,projection).isPresent())return current(actor,id,input.commandId());
        // Reuse the provider-scoped I/O guard. Ordinary saves still share it with other ordinary saves.
        try(var ignored=providerIo.checking(provider)){
            var send=new AtomicReference<Plan>();
            store.command(actor,input.commandId(),TYPE,id,projection,()->{
                sessions.requireAiOriginCommit(actor.userId(),actor.authVersion(),origin);var row=provider(provider);
                ProviderConfigurationService.version(row.get("version").toString(),input.expectedVersion());requireWritable(store,provider);
                if(generation!=EnterpriseStore.number(row.get("native_credential_generation")))throw new EnterpriseException("CREDENTIAL_CHANGED",409,"凭据已被修改，请重新核对后确认删除");
                var reference=reference(row);requireUnbound(reference);
                if(Boolean.TRUE.equals(store.jdbc().queryForObject("""
                    select exists(select 1 from enterprise_ai_operation where
                        (target_type='PROVIDER' and target_id=? and kind='CREDENTIAL_REPLACE'
                            or intent->>'providerId'=?::text and kind in ('MODEL_REGISTER','MODEL_ACTIVATE','REVISION_RETIRE'))
                        and state in ('ACCEPTED','RUNNING','UNKNOWN','RECOVERY_REQUIRED'))
                    """,Boolean.class,provider,provider)))throw new EnterpriseException("NATIVE_CREDENTIAL_MUTATION_UNRESOLVED",409,"关联的原生写入尚未核对，请先查询原结果");
                long version=EnterpriseStore.number(row.get("version"))+1;
                store.jdbc().update("""
                    insert into enterprise_ai_native_credential_deletion(command_id,provider_id,actor_id,provider_version,credential_generation,native_credential_name,state)
                    values(?,?,?,?,?,?,'SENDING')
                    """,input.commandId(),provider,actor.userId(),version,generation+1,reference.name());
                store.jdbc().update("""
                    update enterprise_ai_provider set native_credential_deletion_command_id=?,version=version+1,
                        native_credential_generation=native_credential_generation+1,updated_at=now() where id=?
                    """,input.commandId(),provider);
                send.set(new Plan(input.commandId(),provider,generation+1,reference));
                var result=view(provider,record(provider,input.commandId()));
                store.audit(actor,TYPE,"PROVIDER",id,Map.of(),json.map(result),input.reason());return json.map(result);
            });
            var plan=send.get();if(plan!=null)send(actor,origin,plan);
            return current(actor,id,input.commandId());
        }
    }
    private void send(EnterpriseActor actor,String origin,Plan plan){
        NativeCredentialApiAdapter adapter;
        try{
            sessions.requireAiOrigin(actor.userId(),actor.authVersion(),origin);adapter=adapter();
            store.tx(()->{
                store.lockInstance();authorize(actor);sessions.requireAiOriginCommit(actor.userId(),actor.authVersion(),origin);var row=provider(plan.provider());
                if(!plan.command().equals(row.get("native_credential_deletion_command_id")) || plan.generation()!=EnterpriseStore.number(row.get("native_credential_generation"))
                    || !plan.reference().equals(reference(row)) || !"SENDING".equals(record(plan.provider(),plan.command()).get("state")))throw changed();
                requireUnbound(plan.reference());return null;
            });
        }catch(EnterpriseException error){failure(plan,"FAILED","BEFORE_NATIVE_DELETE:"+error.code());throw error;}
        boolean acknowledged=false;
        try{
            var ack=adapter.deleteManaged(plan.reference());
            if(ack==null || !plan.reference().equals(ack.reference()) || ack.acknowledgedAt()==null)throw new EnterpriseException("NATIVE_RESULT_UNKNOWN",503,"原生删除确认无法核对");
            acknowledged=true;
            store.tx(()->{store.lockInstance();store.jdbc().update("""
                update enterprise_ai_native_credential_deletion set acknowledged_at=?::timestamptz,updated_at=now() where command_id=? and acknowledged_at is null
                """,ack.acknowledgedAt().toString(),plan.command());return null;});
        }catch(EnterpriseException error){failure(plan,"NATIVE_CREDENTIAL_DELETE_NOT_SENT".equals(error.code())?"FAILED":"UNKNOWN",(acknowledged?"ACK_COMMIT:":"NATIVE_DELETE:")+error.code());}
        catch(RuntimeException error){failure(plan,"UNKNOWN",acknowledged?"NATIVE_DELETE_ACK_COMMIT_FAILED":"NATIVE_DELETE_UNCONFIRMED");}
    }
    /** Terminal receipts remain historical even when an administrator later creates a new credential. */
    public View current(EnterpriseActor actor,String id,String command){
        long provider=AiJson.version(id,false);if(command!=null)AiJson.uuid(command);
        var selected=store.tx(()->{store.lockInstance();authorize(actor);var row=provider(provider);
            String target=command==null?Objects.toString(row.get("native_credential_deletion_command_id"),null):command;
            return target==null?null:record(provider,target);});
        if(selected==null)return store.tx(()->{store.lockInstance();authorize(actor);return view(provider,null);});
        String selectedCommand=selected.get("command_id").toString();
        if(!Set.of("FAILED","DELETED").contains(selected.get("state").toString())){
            var reference=new NativeCredentialApiAdapter.ManagedReference(provider,selected.get("native_credential_name").toString());
            NativeCredentialApiAdapter.ManagedObservation observed=null;String error=null;
            try{
                observed=adapter().inspect(reference);
                if(observed==null || !reference.equals(observed.reference()) || observed.observedAt()==null)throw new EnterpriseException("NATIVE_RESULT_UNKNOWN",503,"原生删除查询无法核对");
            }catch(EnterpriseException failure){observed=null;error=failure.code();}
            var sample=observed;String readError=error;
            store.tx(()->{
                store.lockInstance();authorize(actor);var row=record(provider,selectedCommand);
                if(Set.of("FAILED","DELETED").contains(row.get("state").toString()))return null;
                boolean deleted=sample!=null && !sample.present() && row.get("acknowledged_at")!=null
                    && !sample.observedAt().isBefore(EnterpriseStore.instant(row.get("acknowledged_at")));
                String state=deleted?"DELETED":row.get("acknowledged_at")!=null?"UNKNOWN":row.get("state").toString();
                String code=deleted?null:sample==null?"DELETE_READ:"+readError:row.get("acknowledged_at")==null?"NATIVE_DELETE_ACK_UNAVAILABLE":"NATIVE_DELETE_VISIBILITY_UNCONFIRMED";
                store.jdbc().update("""
                    update enterprise_ai_native_credential_deletion set state=?,visibility=?,observed_at=?::timestamptz,error_code=?,updated_at=now() where command_id=?
                    """,state,sample==null?"UNAVAILABLE":sample.present()?"PRESENT":"ABSENT",sample==null?null:sample.observedAt().toString(),code,selectedCommand);
                if(deleted){
                    var current=provider(provider);
                    if(!selectedCommand.equals(current.get("native_credential_deletion_command_id"))
                        || EnterpriseStore.number(row.get("credential_generation"))!=EnterpriseStore.number(current.get("native_credential_generation")))throw changed();
                    requireUnbound(reference);
                    store.jdbc().update("update enterprise_ai_provider set native_credential_name=null,native_credential_saved_at=null,version=version+1,updated_at=now() where id=?",provider);
                }
                return null;
            });
        }
        return store.tx(()->{store.lockInstance();authorize(actor);return view(provider,record(provider,selectedCommand));});
    }
    /** Existing instance commit lock and provider row lock serialize these checks with binding writes. */
    public static void requireWritable(EnterpriseStore store,long provider){
        if(Boolean.TRUE.equals(store.jdbc().queryForObject("select exists(select 1 from enterprise_ai_native_credential_deletion where provider_id=? and state in ('SENDING','UNKNOWN'))",Boolean.class,provider)))
            throw new EnterpriseException("CREDENTIAL_DELETE_PENDING",409,"凭据删除结果尚未核对，不能保存或新增模型绑定");
    }
    private void requireUnbound(NativeCredentialApiAdapter.ManagedReference reference){
        var bindings=store.jdbc().queryForList("""
            select model_id from enterprise_ai_current_native_credential_binding where provider_id=? and native_credential_name=? order by model_id limit 51
            """,reference.providerId(),reference.name());
        if(!bindings.isEmpty())throw new EnterpriseException("CREDENTIAL_HAS_CURRENT_BINDINGS",409,"凭据仍有当前模型绑定（含停用模型），请先改绑并确认保存或删除模型配置",
            Map.of("modelIds",bindings.stream().limit(50).map(row->row.get("model_id").toString()).toList(),"hasMore",bindings.size()>50));
    }
    private void failure(Plan plan,String state,String code){store.tx(()->{store.lockInstance();store.jdbc().update("update enterprise_ai_native_credential_deletion set state=?,error_code=?,updated_at=now() where command_id=? and state in ('SENDING','UNKNOWN')",state,code,plan.command());return null;});}
    private View view(long provider,Map<String,Object> row){
        var current=provider(provider);var reference=reference(current);
        return new View(NativeV1Contracts.VERSION,LITELLM_DB_API,String.valueOf(provider),row==null?null:row.get("command_id").toString(),
            current.get("version").toString(),current.get("native_credential_generation").toString(),row==null?reference.name():row.get("native_credential_name").toString(),
            row==null?"NOT_REQUESTED":row.get("state").toString(),row==null?"NOT_CHECKED":row.get("visibility").toString(),row==null?null:instant(row.get("acknowledged_at")),
            row==null?null:instant(row.get("observed_at")),row==null?null:Objects.toString(row.get("error_code"),null),"WORKER_LOCAL",
            row==null || reference.name().equals(row.get("native_credential_name")) && EnterpriseStore.number(current.get("native_credential_generation"))==EnterpriseStore.number(row.get("credential_generation")));
    }
    private Map<String,Object> provider(long provider){var rows=store.jdbc().queryForList("select * from enterprise_ai_provider where id=?",provider);if(rows.size()!=1)throw new EnterpriseException("NOT_FOUND",404,"Provider 不存在");return rows.getFirst();}
    private Map<String,Object> record(long provider,String command){var rows=store.jdbc().queryForList("select * from enterprise_ai_native_credential_deletion where provider_id=? and command_id=?",provider,command);if(rows.size()!=1)throw new EnterpriseException("NOT_FOUND",404,"凭据删除记录不存在");return rows.getFirst();}
    private static NativeCredentialApiAdapter.ManagedReference reference(Map<String,Object> row){long provider=EnterpriseStore.number(row.get("id"));return row.get("native_credential_name")==null?NativeCredentialApiAdapter.ManagedReference.forProvider(provider):new NativeCredentialApiAdapter.ManagedReference(provider,row.get("native_credential_name").toString());}
    private static String instant(Object value){return value==null?null:EnterpriseStore.instant(value).toString();}
    private static EnterpriseException changed(){return new EnterpriseException("CREDENTIAL_DELETE_CHANGED",409,"凭据删除目标已变化");}
    private void authorize(EnterpriseActor actor){actor.requireAiAdmin();store.requireCurrentActor(actor);}
    private NativeCredentialApiAdapter adapter(){var adapter=api.getIfAvailable();if(adapter==null)throw new EnterpriseException("NATIVE_MANAGEMENT_UNAVAILABLE",503,"原生凭据管理通道尚未配置");return adapter;}
}
