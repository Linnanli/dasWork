package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.gateway.*;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import java.util.*;
import java.util.concurrent.atomic.AtomicReference;
import static org.dromara.web.enterprise.gateway.NativeV1Contracts.ExecutionBackend.LITELLM_DB_API;

/** Explicit manual deletion. Durable claims fence mutations; native I/O holds no business transaction or lock. */
@Service
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class NativeModelDeletionService {
    public record Delete(String contractVersion,NativeV1Contracts.ExecutionBackend executionBackend,String commandId,String reason,
        String expectedVersion,boolean confirmed) { }
    public record View(String contractVersion,NativeV1Contracts.ExecutionBackend executionBackend,String modelId,String commandId,
        String modelVersion,String state,String visibility,String acknowledgedAt,String observedAt,String errorCode,String scope) { }
    private record Plan(String command,long model,NativeModelApiAdapter.ManagedIdentity identity) { }
    private static final String TYPE="AI_NATIVE_MODEL_DELETE";
    private final EnterpriseStore store;private final EnterpriseSessions sessions;private final AiJson json;
    private final AiControlService control;private final ObjectProvider<NativeModelApiAdapter> api;
    public NativeModelDeletionService(EnterpriseStore store,EnterpriseSessions sessions,AiJson json,AiControlService control,ObjectProvider<NativeModelApiAdapter> api){
        this.store=store;this.sessions=sessions;this.json=json;this.control=control;this.api=api;
    }
    public View delete(EnterpriseActor actor,String origin,String id,Delete input){
        if(input==null)throw AiJson.invalid();NativeModelCatalogContracts.requireVersion(input.contractVersion(),input.executionBackend());
        actor.requireAiAdmin();long model=AiJson.version(id,false);AiJson.uuid(input.commandId());AiJson.version(input.expectedVersion(),false);
        EnterpriseStore.requireReason(input.reason());if(!input.confirmed())throw new EnterpriseException("MODEL_DELETE_CONFIRMATION_REQUIRED",422,"请明确确认删除当前模型配置");
        sessions.requireAiOrigin(actor.userId(),actor.authVersion(),origin);
        var send=new AtomicReference<Plan>();
        store.command(actor,input.commandId(),TYPE,id,json.map(input),()->{
            sessions.requireAiOriginCommit(actor.userId(),actor.authVersion(),origin);var current=model(model);
            ProviderConfigurationService.version(current.get("version").toString(),input.expectedVersion());requireMutable(store,current);
            if(Boolean.TRUE.equals(current.get("enabled")))throw new EnterpriseException("MODEL_DELETE_REQUIRES_DISABLED",409,"请先停用当前模型");
            if(Boolean.TRUE.equals(store.jdbc().queryForObject("""
                select exists(select 1 from enterprise_ai_model where native_group_model_id=? and native_deleted_at is null
                    and native_model_id is not null)
                """,Boolean.class,model)))throw new EnterpriseException("MODEL_GROUP_HAS_DEPLOYMENTS",409,"请先移除该模型组中的其他部署");
            // This is a write-order guard, not a task/key/fee/history reference-drain requirement.
            if(Boolean.TRUE.equals(store.jdbc().queryForObject("""
                select exists(select 1 from enterprise_ai_native_model_configuration where model_id=?
                        and (state='SENDING' or state='UNKNOWN' and command_id=?))
                    or exists(select 1 from enterprise_ai_operation where target_type='MODEL' and target_id=?
                        and kind in ('MODEL_REGISTER','MODEL_ACTIVATE','REVISION_RETIRE') and state in ('ACCEPTED','RUNNING','UNKNOWN','RECOVERY_REQUIRED'))
                """,Boolean.class,model,current.get("native_configuration_command_id"),model)))throw new EnterpriseException("NATIVE_MODEL_MUTATION_UNRESOLVED",409,"原生模型写入尚未核对，请先查询原结果");
            var identity=identity(current);long version=EnterpriseStore.number(current.get("version"))+1;
            store.jdbc().update("""
                insert into enterprise_ai_native_model_deletion(command_id,model_id,actor_id,model_version,native_model_id,native_model_route,state)
                values(?,?,?,?,?::uuid,?,'SENDING')
                """,input.commandId(),model,actor.userId(),version,identity.deploymentId(),identity.route());
            store.jdbc().update("update enterprise_ai_model set native_deletion_command_id=?,version=version+1,updated_at=now() where id=?",input.commandId(),model);
            control.catalogChanged();send.set(new Plan(input.commandId(),model,identity));
            var result=view(model,record(model,input.commandId()));
            store.audit(actor,TYPE,"AI_MODEL",id,Map.of("modelVersion",input.expectedVersion()),json.map(result),input.reason());return json.map(result);
        });
        var plan=send.get();
        if(plan!=null){
            NativeModelApiAdapter adapter;
            try{
                sessions.requireAiOrigin(actor.userId(),actor.authVersion(),origin);adapter=adapter();
                store.tx(()->{store.lockInstance();authorize(actor);sessions.requireAiOriginCommit(actor.userId(),actor.authVersion(),origin);
                    var row=model(model);if(Boolean.TRUE.equals(row.get("enabled")) || !plan.command().equals(row.get("native_deletion_command_id"))
                        || !"SENDING".equals(record(model,plan.command()).get("state")))throw new EnterpriseException("MODEL_DELETE_CHANGED",409,"删除目标状态已变化");return null;});
            }catch(EnterpriseException failure){failure(plan,"FAILED","BEFORE_NATIVE_DELETE:"+failure.code());throw failure;}
            boolean acknowledged=false;
            try{
                var ack=adapter.deleteManaged(plan.identity());
                if(ack==null || !plan.identity().equals(ack.identity()) || ack.acknowledgedAt()==null)throw new EnterpriseException("NATIVE_MODEL_RESULT_UNKNOWN",503,"原生删除确认无法核对");
                acknowledged=true;
                store.tx(()->{store.lockInstance();store.jdbc().update("""
                    update enterprise_ai_native_model_deletion set acknowledged_at=?::timestamptz,updated_at=now() where command_id=? and acknowledged_at is null
                    """,ack.acknowledgedAt().toString(),plan.command());return null;});
            }catch(EnterpriseException error){failure(plan,"NATIVE_MODEL_DELETE_NOT_SENT".equals(error.code())?"FAILED":"UNKNOWN",
                (acknowledged?"ACK_COMMIT:":"NATIVE_DELETE:")+error.code());}
            catch(RuntimeException error){failure(plan,"UNKNOWN",acknowledged?"NATIVE_DELETE_ACK_COMMIT_FAILED":"NATIVE_DELETE_UNCONFIRMED");}
        }
        return current(actor,id,input.commandId());
    }
    /** A replay/query can read only the original identity. Absence without its ACK leaves the original result unknown. */
    public View current(EnterpriseActor actor,String id,String command){
        long model=AiJson.version(id,false);if(command!=null)AiJson.uuid(command);
        var selected=store.tx(()->{
            store.lockInstance();authorize(actor);var current=model(model);String target=command==null?Objects.toString(current.get("native_deletion_command_id"),null):command;
            return target==null?null:record(model,target);
        });
        if(selected==null)return store.tx(()->{store.lockInstance();authorize(actor);return view(model,null);});
        String selectedCommand=selected.get("command_id").toString();
        if(!Set.of("FAILED","DELETED").contains(selected.get("state").toString())){
            NativeModelApiAdapter.ManagedDeletionObservation observed=null;String error=null;
            try{
                observed=adapter().observeManagedDeletion(identity(selected));
                if(observed==null || !identity(selected).equals(observed.identity()) || observed.observedAt()==null
                    || !Set.of("PRESENT","NOT_VISIBLE").contains(observed.visibility()))throw new EnterpriseException("NATIVE_MODEL_RESULT_UNKNOWN",503,"原生删除查询结果无法核对");
            }catch(EnterpriseException failure){observed=null;error=failure.code();}
            var sample=observed;String readError=error;
            store.tx(()->{
                store.lockInstance();authorize(actor);var row=record(model,selectedCommand);
                if(Set.of("FAILED","DELETED").contains(row.get("state").toString()))return null;
                boolean deleted=sample!=null && "NOT_VISIBLE".equals(sample.visibility()) && row.get("acknowledged_at")!=null
                    && !sample.observedAt().isBefore(EnterpriseStore.instant(row.get("acknowledged_at")));
                String state=deleted?"DELETED":row.get("acknowledged_at")!=null?"UNKNOWN":row.get("state").toString();
                String code=deleted?null:sample==null?"DELETE_READ:"+readError:row.get("acknowledged_at")==null?"NATIVE_DELETE_ACK_UNAVAILABLE":"NATIVE_DELETE_VISIBILITY_UNCONFIRMED";
                store.jdbc().update("""
                    update enterprise_ai_native_model_deletion set state=?,visibility=?,observed_at=?::timestamptz,error_code=?,updated_at=now() where command_id=?
                    """,state,sample==null?"UNAVAILABLE":sample.visibility(),sample==null?null:sample.observedAt().toString(),code,selectedCommand);
                if(deleted){
                    var current=model(model);
                    if(!selectedCommand.equals(current.get("native_deletion_command_id")) || Boolean.TRUE.equals(current.get("enabled")))throw new EnterpriseException("MODEL_DELETE_CHANGED",409,"删除目标状态已变化");
                    store.jdbc().update("update enterprise_ai_model set native_deleted_at=?::timestamptz,version=version+1,updated_at=now() where id=?",EnterpriseStore.instant(row.get("acknowledged_at")).toString(),model);
                    control.catalogChanged();
                }
                return null;
            });
        }
        return store.tx(()->{store.lockInstance();authorize(actor);return view(model,record(model,selectedCommand));});
    }
    /** Called under the existing instance commit lock, including before current configuration and activation writes. */
    static void requireMutable(EnterpriseStore store,Map<String,Object> row){
        if(row.get("native_deleted_at")!=null)throw new EnterpriseException("MODEL_NATIVE_DELETED",409,"该模型配置已删除，历史记录只读");
        if(row.get("native_deletion_command_id")!=null){
            String state=store.jdbc().queryForObject("select state from enterprise_ai_native_model_deletion where command_id=?",String.class,row.get("native_deletion_command_id"));
            if(!"FAILED".equals(state))throw new EnterpriseException("MODEL_DELETE_PENDING",409,"模型删除结果尚未核对，不能重新启用或覆盖配置");
        }
    }
    private NativeModelApiAdapter.ManagedIdentity identity(Map<String,Object> row){
        long model=EnterpriseStore.number(row.containsKey("model_id")?row.get("model_id"):row.get("id"));
        if(row.get("native_model_id")!=null)return new NativeModelApiAdapter.ManagedIdentity(model,row.get("native_model_id").toString(),row.get("native_model_route").toString());
        if(row.get("active_revision")!=null && row.get("active_price_revision")!=null){
            var prior=store.jdbc().queryForList("select deployment_id,route from enterprise_ai_native_model_revision where model_id=? and model_revision=? and price_revision=?",model,row.get("active_revision"),row.get("active_price_revision"));
            if(prior.size()==1)return new NativeModelApiAdapter.ManagedIdentity(model,prior.getFirst().get("deployment_id").toString(),prior.getFirst().get("route").toString());
        }
        throw new EnterpriseException("NATIVE_MODEL_IDENTITY_MISSING",409,"尚无可精确定位的原生模型配置");
    }
    private void failure(Plan plan,String state,String code){
        store.tx(()->{store.lockInstance();store.jdbc().update("update enterprise_ai_native_model_deletion set state=?,error_code=?,updated_at=now() where command_id=? and state in ('SENDING','UNKNOWN')",state,code,plan.command());return null;});
    }
    private View view(long model,Map<String,Object> row){
        return new View(NativeV1Contracts.VERSION,LITELLM_DB_API,String.valueOf(model),row==null?null:row.get("command_id").toString(),
            model(model).get("version").toString(),row==null?"NOT_REQUESTED":row.get("state").toString(),row==null?"NOT_CHECKED":row.get("visibility").toString(),
            row==null?null:instant(row.get("acknowledged_at")),row==null?null:instant(row.get("observed_at")),row==null?null:Objects.toString(row.get("error_code"),null),"PROCESS_LOCAL");
    }
    private static String instant(Object value){return value==null?null:EnterpriseStore.instant(value).toString();}
    private Map<String,Object> model(long model){var rows=store.jdbc().queryForList("select * from enterprise_ai_model where id=?",model);if(rows.size()!=1)throw new EnterpriseException("NOT_FOUND",404,"模型不存在");return rows.getFirst();}
    private Map<String,Object> record(long model,String command){var rows=store.jdbc().queryForList("select * from enterprise_ai_native_model_deletion where model_id=? and command_id=?",model,command);if(rows.size()!=1)throw new EnterpriseException("NOT_FOUND",404,"模型删除记录不存在");return rows.getFirst();}
    private void authorize(EnterpriseActor actor){actor.requireAiAdmin();store.requireCurrentActor(actor);}
    private NativeModelApiAdapter adapter(){var adapter=api.getIfAvailable();if(adapter==null)throw new EnterpriseException("NATIVE_MODEL_TRANSPORT_UNAVAILABLE",503,"原生模型管理连接尚未配置");return adapter;}
}
