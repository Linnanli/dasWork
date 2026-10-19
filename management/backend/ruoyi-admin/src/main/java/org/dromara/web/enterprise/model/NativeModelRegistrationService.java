package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.*;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import java.util.*;

/** Registers an already frozen native candidate. M07/M11 source-aware draft entry points are wired separately. */
@Service
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class NativeModelRegistrationService {
    public record Request(String commandId,String reason,String expectedVersion) { }
    private final EnterpriseStore store;private final EnterpriseSessions sessions;private final AiJson json;
    private final AiOperationService operations;private final NativeModelIntentRepository intents;
    public NativeModelRegistrationService(EnterpriseStore store,EnterpriseSessions sessions,AiJson json,AiOperationService operations,NativeModelIntentRepository intents){
        this.store=store;this.sessions=sessions;this.json=json;this.operations=operations;this.intents=intents;
    }
    /** Public business IDs only; native deployment/route/credential identities always resolve from immutable server metadata. */
    public AiContracts.Accepted register(EnterpriseActor actor,String origin,String modelId,String revision,String price,Request request){
        actor.requireAiAdmin();long model=AiJson.version(modelId,false),mapping=AiJson.version(revision,false),cost=AiJson.version(price,false);
        if(request==null)throw AiJson.invalid();String command=AiJson.uuid(request.commandId()).toString();EnterpriseStore.requireReason(request.reason());long expected=AiJson.version(request.expectedVersion(),false);
        sessions.requireAiOrigin(actor.userId(),actor.authVersion(),origin);
        var payload=new LinkedHashMap<>(json.map(request));payload.put("modelId",modelId);payload.put("revision",revision);payload.put("priceRevision",price);
        var result=store.command(actor,command,"AI_NATIVE_MODEL_REGISTER",modelId,payload,()->{
            var existing=store.jdbc().queryForList("select operation_id from enterprise_ai_native_model_intent where model_id=? and model_revision=? and price_revision=?",model,mapping,cost);
            if(!existing.isEmpty())throw new EnterpriseException("NATIVE_MODEL_ALREADY_REGISTERED",409,"此固定模型部署已有原操作",Map.of("operationId",existing.getFirst().get("operation_id").toString()));
            return json.map(acceptInCommand(actor,origin,model,mapping,cost,expected,command,request.reason()));
        });
        return json.read(json.write(result),AiContracts.Accepted.class);
    }

    /** Called only inside the owning price command; acceptance, price, receipt and outbox commit together. */
    public AiContracts.Accepted acceptInCommand(EnterpriseActor actor,String origin,long model,long mapping,long cost,long expected,String command,String reason){
        intents.requireSendable(model,mapping,cost,expected);String operation=UUID.randomUUID().toString();
        var specification=intents.resolve(model,mapping,cost,command,operation);var credential=specification.credential();
        var intent=new AiOperationService.Intent(String.valueOf(credential.providerId()),String.valueOf(model),String.valueOf(mapping),String.valueOf(cost),String.valueOf(credential.credentialVersion()),
            String.valueOf(specification.providerConfigVersion()),null,List.of(),null,String.valueOf(expected),null);
        var accepted=operations.acceptNativeModel(actor,origin,command,String.valueOf(model),intent,reason,operation);
        intents.register(actor,expected,specification);return accepted;
    }
}
