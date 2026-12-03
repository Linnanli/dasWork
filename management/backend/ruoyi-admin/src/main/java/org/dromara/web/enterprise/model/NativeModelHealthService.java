package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.credential.NativeProviderIo;
import org.dromara.web.enterprise.gateway.*;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import java.util.*;
import java.util.concurrent.atomic.AtomicReference;
import static org.dromara.web.enterprise.gateway.NativeV1Contracts.ExecutionBackend.LITELLM_DB_API;
import static org.dromara.web.enterprise.model.NativeModelConfigurationService.HealthSource;

/** Administrator's explicit once-send endpoint check. GET and command replay never call a provider. */
@Service
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class NativeModelHealthService {
    public record Check(String contractVersion,NativeV1Contracts.ExecutionBackend executionBackend,String commandId,String reason,
        String expectedVersion,String configurationCommandId,
        @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL) String deploymentId) {
        public Check(String contractVersion,NativeV1Contracts.ExecutionBackend executionBackend,String commandId,String reason,
            String expectedVersion,String configurationCommandId){
            this(contractVersion,executionBackend,commandId,reason,expectedVersion,configurationCommandId,null);
        }
    }
    public record View(String contractVersion,NativeV1Contracts.ExecutionBackend executionBackend,String modelId,String commandId,
        String configurationCommandId,String state,boolean current,String observedAt,String errorCode,String scope) { }
    private final EnterpriseStore store;private final EnterpriseSessions sessions;private final AiJson json;
    private final NativeModelConfigurationService configurations;private final ObjectProvider<NativeModelHealthApiAdapter> api;
    private final NativeProviderIo providerIo;
    public NativeModelHealthService(EnterpriseStore store,EnterpriseSessions sessions,AiJson json,NativeModelConfigurationService configurations,
        ObjectProvider<NativeModelHealthApiAdapter> api,NativeProviderIo providerIo){
        this.store=store;this.sessions=sessions;this.json=json;this.configurations=configurations;this.api=api;this.providerIo=providerIo;
    }
    public View check(EnterpriseActor actor,String origin,String id,Check input){
        if(input==null)throw AiJson.invalid();NativeModelCatalogContracts.requireVersion(input.contractVersion(),input.executionBackend());
        actor.requireAiAdmin();long model=AiJson.version(id,false);AiJson.uuid(input.commandId());AiJson.uuid(input.configurationCommandId());
        AiJson.version(input.expectedVersion(),false);EnterpriseStore.requireReason(input.reason());
        sessions.requireAiOrigin(actor.userId(),actor.authVersion(),origin);var send=new AtomicReference<HealthSource>();
        store.command(actor,input.commandId(),"AI_NATIVE_MODEL_HEALTH_CHECK",id,json.map(input),()->{
            sessions.requireAiOriginCommit(actor.userId(),actor.authVersion(),origin);
            var source=configurations.healthSource(model);
            String version=store.jdbc().queryForObject("select version::text from enterprise_ai_model where id=?",String.class,model);
            ProviderConfigurationService.version(version,input.expectedVersion());
            if(!source.command().equals(input.configurationCommandId()))throw changed();
            if(input.deploymentId()!=null && !source.spec().identity().deploymentId().equals(AiJson.uuid(input.deploymentId()).toString()))throw changed();
            store.jdbc().update("""
                insert into enterprise_ai_native_model_health(command_id,model_id,configuration_command_id,provider_id,credential_generation,actor_id,state,error_code)
                values(?,?,?,?,?,?,'SENDING','NATIVE_MODEL_HEALTH_SEND_UNCONFIRMED')
                """,input.commandId(),model,source.command(),source.provider(),source.credentialGeneration(),actor.userId());
            send.set(source);var result=new View(NativeV1Contracts.VERSION,LITELLM_DB_API,id,input.commandId(),source.command(),
                "SENDING",true,null,"NATIVE_MODEL_HEALTH_SEND_UNCONFIRMED","MANAGEMENT_CHANNEL_ENDPOINT_CHECK");
            store.audit(actor,"AI_NATIVE_MODEL_HEALTH_CHECK","AI_MODEL",id,Map.of(),json.map(result),input.reason());return json.map(result);
        });
        var source=send.get();
        if(source!=null)run(actor,origin,input.commandId(),source);
        sessions.requireAiOrigin(actor.userId(),actor.authVersion(),origin);
        return current(actor,id,input.commandId());
    }
    private void run(EnterpriseActor actor,String origin,String command,HealthSource source){
        NativeProviderIo.Guard guard;
        try{guard=providerIo.checking(source.provider());}
        catch(EnterpriseException failure){finish(command,"REJECTED",failure.code(),null);return;}
        try(guard){
            NativeModelHealthApiAdapter adapter;
            try{
                sessions.requireAiOrigin(actor.userId(),actor.authVersion(),origin);
                store.tx(()->{store.lockInstance();authorize(actor);sessions.requireAiOriginCommit(actor.userId(),actor.authVersion(),origin);
                    if(!same(source))throw changed();return null;});
                adapter=api.getIfAvailable();if(adapter==null)throw new EnterpriseException("NATIVE_MANAGEMENT_UNAVAILABLE",503,"原生管理通道尚未配置");
            }catch(EnterpriseException failure){finish(command,"REJECTED",failure.code(),null);throw failure;}
            NativeModelHealthApiAdapter.Observation result;
            try{result=adapter.check(source.spec());}
            catch(EnterpriseException failure){finish(command,"UNVERIFIED",failure.code(),null);return;}
            catch(RuntimeException failure){finish(command,"UNVERIFIED","NATIVE_MODEL_HEALTH_UNVERIFIED",null);return;}
            // Store the original safe observation even if the caller loses authority; output authorization is checked again below.
            finish(command,result.state(),result.errorCode(),result.observedAt().toString());
        }
    }
    private void finish(String command,String state,String error,String observed){
        store.tx(()->{store.lockInstance();store.jdbc().update("""
            update enterprise_ai_native_model_health set state=?,error_code=?,observed_at=?::timestamptz,finished_at=clock_timestamp()
            where command_id=? and state='SENDING'
            """,state,error,observed,command);return null;});
    }
    /** Local original-result read only; a process crash remains unconfirmed and never authorizes a resend. */
    public View current(EnterpriseActor actor,String id,String command){
        long model=AiJson.version(id,false);if(command!=null)AiJson.uuid(command);
        return store.tx(()->{store.lockInstance();authorize(actor);return view(model,command);});
    }
    private View view(long model,String command){
        if(store.jdbc().queryForList("select id from enterprise_ai_model where id=?",model).isEmpty())throw new EnterpriseException("NOT_FOUND",404,"模型不存在");
        var rows=command==null?store.jdbc().queryForList("select * from enterprise_ai_native_model_health where model_id=? order by sequence_id desc limit 1",model)
            :store.jdbc().queryForList("select * from enterprise_ai_native_model_health where model_id=? and command_id=?",model,command);
        if(rows.isEmpty()){
            if(command!=null)throw new EnterpriseException("NOT_FOUND",404,"原基础检查命令不存在");
            return new View(NativeV1Contracts.VERSION,LITELLM_DB_API,String.valueOf(model),null,null,"NOT_CHECKED",false,null,null,"MANAGEMENT_CHANNEL_ENDPOINT_CHECK");
        }
        var row=rows.getFirst();boolean current=false;
        try{
            var source=configurations.healthSource(model);
            current=source.command().equals(row.get("configuration_command_id")) && source.provider()==EnterpriseStore.number(row.get("provider_id"))
                && source.credentialGeneration()==EnterpriseStore.number(row.get("credential_generation"));
        }catch(EnterpriseException changed){ /* A retained result cannot qualify a changed or unconfirmed configuration. */ }
        return result(model,row,current);
    }
    /** Reuse the caller's already checked immutable configuration source in the same business transaction. */
    View currentCommit(HealthSource source){
        if(!org.springframework.transaction.support.TransactionSynchronizationManager.isActualTransactionActive())throw new IllegalStateException("Health qualification requires a transaction");
        var rows=store.jdbc().queryForList("select * from enterprise_ai_native_model_health where model_id=? order by sequence_id desc limit 1",source.model());
        if(rows.isEmpty())return new View(NativeV1Contracts.VERSION,LITELLM_DB_API,String.valueOf(source.model()),null,null,"NOT_CHECKED",false,null,null,"MANAGEMENT_CHANNEL_ENDPOINT_CHECK");
        var row=rows.getFirst();boolean current=source.command().equals(row.get("configuration_command_id")) && source.provider()==EnterpriseStore.number(row.get("provider_id"))
            && source.credentialGeneration()==EnterpriseStore.number(row.get("credential_generation"));
        return result(source.model(),row,current);
    }
    private static View result(long model,Map<String,Object> row,boolean current){
        return new View(NativeV1Contracts.VERSION,LITELLM_DB_API,String.valueOf(model),row.get("command_id").toString(),row.get("configuration_command_id").toString(),
            current?row.get("state").toString():"SUPERSEDED",current,row.get("observed_at")==null?null:EnterpriseStore.instant(row.get("observed_at")).toString(),
            current?Objects.toString(row.get("error_code"),null):"MODEL_CONFIGURATION_CHANGED","MANAGEMENT_CHANNEL_ENDPOINT_CHECK");
    }
    private boolean same(HealthSource source){return source.equals(configurations.healthSource(source.model()));}
    private void authorize(EnterpriseActor actor){actor.requireAiAdmin();store.requireCurrentActor(actor);}
    private static EnterpriseException changed(){return new EnterpriseException("MODEL_CONFIGURATION_CHANGED",409,"当前配置或供应商凭据已变化，请重新核对");}
}
