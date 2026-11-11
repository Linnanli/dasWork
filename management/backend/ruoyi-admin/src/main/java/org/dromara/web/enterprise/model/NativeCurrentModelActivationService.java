package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.gateway.NativeV1Contracts;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import java.util.*;
import static org.dromara.web.enterprise.gateway.NativeV1Contracts.ExecutionBackend.LITELLM_DB_API;

/** Explicit enable against the current saved configuration and health result. */
@Service
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class NativeCurrentModelActivationService {
    public record Enable(String contractVersion,NativeV1Contracts.ExecutionBackend executionBackend,String commandId,String reason,
        String expectedVersion,String configurationCommandId) { }
    public record View(String contractVersion,NativeV1Contracts.ExecutionBackend executionBackend,String modelId,String commandId,
        String configurationCommandId,String modelVersion,String state,String errorCode,boolean current) { }
    private static final String TYPE="AI_NATIVE_CURRENT_MODEL_ENABLE";
    private final EnterpriseStore store;private final EnterpriseSessions sessions;private final AiJson json;
    private final NativeCurrentModelQualificationService qualification;private final AiControlService control;
    public NativeCurrentModelActivationService(EnterpriseStore store,EnterpriseSessions sessions,AiJson json,
        NativeCurrentModelQualificationService qualification,AiControlService control){
        this.store=store;this.sessions=sessions;this.json=json;this.qualification=qualification;this.control=control;
    }
    public View enable(EnterpriseActor actor,String origin,String id,Enable input){
        if(input==null)throw AiJson.invalid();NativeModelCatalogContracts.requireVersion(input.contractVersion(),input.executionBackend());
        actor.requireAiAdmin();long model=AiJson.version(id,false);AiJson.uuid(input.commandId());AiJson.uuid(input.configurationCommandId());
        AiJson.version(input.expectedVersion(),false);EnterpriseStore.requireReason(input.reason());
        sessions.requireAiOrigin(actor.userId(),actor.authVersion(),origin);
        // Replays verify the original input and current caller even after sources change.
        if(store.preflightCommand(actor,input.commandId(),TYPE,id,json.map(input)).isPresent())return current(actor,id,input.commandId());
        var selected=qualification.prepareActivation(actor,id,input.expectedVersion(),input.configurationCommandId());var source=selected.source();
        store.command(actor,input.commandId(),TYPE,id,json.map(input),()->{
            sessions.requireAiOriginCommit(actor.userId(),actor.authVersion(),origin);
            qualification.requireCurrentCommit(selected,input.expectedVersion());
            long version=Long.parseLong(input.expectedVersion())+1;
            store.jdbc().update("""
                insert into enterprise_ai_native_current_activation(command_id,model_id,actor_id,model_version,configuration_command_id,mapping_revision,
                    health_command_id,provider_id,provider_config_version,credential_generation,provider_disable_epoch,model_disable_epoch,state,finished_at)
                values(?,?,?,?,?,?,?,?,?,?,?,?,'CONFIRMED',clock_timestamp())
                """,input.commandId(),model,actor.userId(),version,source.command(),source.mapping(),selected.health().commandId(),source.provider(),
                Long.parseLong(selected.providerConfigVersion()),source.credentialGeneration(),selected.providerDisableEpoch(),selected.modelDisableEpoch());
            store.jdbc().update("""
                update enterprise_ai_model set enabled=true,active_revision=?,active_price_revision=null,current_native_activation_command_id=?,
                    version=version+1,updated_at=now() where id=?
                """,source.mapping(),input.commandId(),model);
            control.change("MODEL_ACTIVATED","MODEL",model,version,true,true);
            var result=new View(NativeV1Contracts.VERSION,LITELLM_DB_API,id,input.commandId(),source.command(),String.valueOf(version),"CONFIRMED",null,true);
            store.audit(actor,TYPE,"AI_MODEL",id,Map.of("modelVersion",input.expectedVersion()),json.map(result),input.reason());
            return json.map(result);
        });
        sessions.requireAiOrigin(actor.userId(),actor.authVersion(),origin);
        return current(actor,id,input.commandId());
    }
    public View current(EnterpriseActor actor,String id,String command){
        long model=AiJson.version(id,false);AiJson.uuid(command);
        return store.tx(()->{
            store.lockInstance();actor.requireAiAdmin();store.requireCurrentActor(actor);
            var rows=store.jdbc().queryForList("""
                select a.*,m.current_native_activation_command_id,m.native_configuration_command_id,m.enabled,m.active_revision,m.active_price_revision from enterprise_ai_native_current_activation a
                join enterprise_ai_model m on m.id=a.model_id where a.model_id=? and a.command_id=?
                """,model,command);
            if(rows.size()!=1)throw new EnterpriseException("NOT_FOUND",404,"原启用命令不存在");
            var row=rows.getFirst();boolean current=command.equals(row.get("current_native_activation_command_id"))
                && Boolean.TRUE.equals(row.get("enabled"))&&NativeCurrentModelEligibility.matches(qualification.snapshot(model),row);
            return new View(NativeV1Contracts.VERSION,LITELLM_DB_API,id,command,row.get("configuration_command_id").toString(),row.get("model_version").toString(),
                row.get("state").toString(),Objects.toString(row.get("error_code"),null),current);
        });
    }
}
