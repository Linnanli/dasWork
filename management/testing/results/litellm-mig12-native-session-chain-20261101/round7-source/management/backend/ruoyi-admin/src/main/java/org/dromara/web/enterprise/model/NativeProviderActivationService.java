package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.gateway.NativeV1Contracts;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import java.util.*;

/** Explicit Provider business enable through an existing current model check. No model is activated implicitly. */
@Service
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class NativeProviderActivationService {
    public record Enable(String contractVersion,NativeV1Contracts.ExecutionBackend executionBackend,String commandId,String reason,
        String expectedVersion,String modelId,String modelExpectedVersion,String configurationCommandId) { }
    public record View(String providerId,String commandId,String providerVersion,String state,String checkedModelId,String configurationCommandId) { }
    private static final String TYPE="AI_NATIVE_PROVIDER_ENABLE";
    private final EnterpriseStore store;private final EnterpriseSessions sessions;private final AiJson json;
    private final NativeCurrentModelQualificationService qualification;private final AiControlService control;
    public NativeProviderActivationService(EnterpriseStore store,EnterpriseSessions sessions,AiJson json,
        NativeCurrentModelQualificationService qualification,AiControlService control){
        this.store=store;this.sessions=sessions;this.json=json;this.qualification=qualification;this.control=control;
    }
    public View enable(EnterpriseActor actor,String origin,String id,Enable input){
        if(input==null)throw AiJson.invalid();NativeModelCatalogContracts.requireVersion(input.contractVersion(),input.executionBackend());
        actor.requireAiAdmin();long provider=AiJson.version(id,false);AiJson.uuid(input.commandId());AiJson.uuid(input.configurationCommandId());
        AiJson.version(input.modelId(),false);AiJson.version(input.expectedVersion(),false);AiJson.version(input.modelExpectedVersion(),false);EnterpriseStore.requireReason(input.reason());
        sessions.requireAiOrigin(actor.userId(),actor.authVersion(),origin);
        var replay=store.preflightCommand(actor,input.commandId(),TYPE,id,json.map(input));
        if(replay.isPresent())return json.read(json.write(replay.get()),View.class);
        store.tx(()->{store.lockInstance();store.requireCurrentActor(actor);requireProvider(provider,input.expectedVersion());return null;});
        // Reuse exact native configuration, live health and pinned CNY review. No network I/O holds the business lock.
        var checked=qualification.prepareProviderActivation(actor,input.modelId(),input.modelExpectedVersion(),input.configurationCommandId(),provider);
        var result=store.command(actor,input.commandId(),TYPE,id,json.map(input),()->{
            sessions.requireAiOriginCommit(actor.userId(),actor.authVersion(),origin);
            requireProvider(provider,input.expectedVersion());qualification.requireCurrentCommit(checked,input.modelExpectedVersion());
            long version=Long.parseLong(input.expectedVersion())+1;
            store.jdbc().update("update enterprise_ai_provider set state='ENABLED',version=version+1,updated_at=now() where id=?",provider);
            // Existing disable epochs still invalidate prior model activations. Each model needs its own explicit enable.
            control.change("CATALOG_CHANGED","PROVIDER",provider,version,true,true);
            var receipt=new View(id,input.commandId(),String.valueOf(version),"ENABLED",input.modelId(),input.configurationCommandId());
            store.audit(actor,TYPE,"PROVIDER",id,Map.of("version",input.expectedVersion()),json.map(receipt),input.reason());return json.map(receipt);
        });
        return json.read(json.write(result),View.class);
    }
    private void requireProvider(long provider,String expected){
        var rows=store.jdbc().queryForList("select version,state from enterprise_ai_provider where id=?",provider);
        if(rows.size()!=1)throw new EnterpriseException("NOT_FOUND",404,"Provider 不存在");var row=rows.getFirst();
        ProviderConfigurationService.version(row.get("version").toString(),expected);
        if(!Set.of("DRAFT","DISABLED").contains(row.get("state")))throw new EnterpriseException("PROVIDER_ENABLE_NOT_ALLOWED",409,"Provider 当前状态不允许启用");
    }
}
