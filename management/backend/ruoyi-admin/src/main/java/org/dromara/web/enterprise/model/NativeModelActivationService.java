package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.gateway.NativeV1Contracts;
import org.dromara.web.enterprise.integration.*;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;

import java.util.List;
import java.util.Map;
import java.util.UUID;

/** Explicit versioned activation acceptance; replay returns its original receipt before checking mutable readiness. */
@Service
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class NativeModelActivationService {
    public record Request(String contractVersion,NativeV1Contracts.ExecutionBackend executionBackend,String commandId,String reason,
        String expectedVersion,String modelRevision,String priceRevision,String checkId,String previewId) { }
    private final EnterpriseStore store;
    private final EnterpriseSessions sessions;
    private final AiJson json;
    private final AiImpactService impacts;
    private final AiOperationService operations;
    private final NativeModelActivationRepository intents;
    public NativeModelActivationService(EnterpriseStore store,EnterpriseSessions sessions,AiJson json,AiImpactService impacts,
        AiOperationService operations,NativeModelActivationRepository intents) {
        this.store=store;this.sessions=sessions;this.json=json;this.impacts=impacts;this.operations=operations;this.intents=intents;
    }
    public AiContracts.Accepted activate(EnterpriseActor actor,String origin,String modelId,Request input) {
        return start(actor,origin,modelId,input,false);
    }
    public AiContracts.Accepted rollback(EnterpriseActor actor,String origin,String modelId,Request input) {
        return start(actor,origin,modelId,input,true);
    }
    private AiContracts.Accepted start(EnterpriseActor actor,String origin,String modelId,Request input,boolean rollback) {
        actor.requireAiAdmin();long model=AiJson.version(modelId,false);
        if(input==null)throw AiJson.invalid();
        NativeModelCatalogContracts.requireVersion(input.contractVersion(),input.executionBackend());
        String command=AiJson.uuid(input.commandId()).toString();EnterpriseStore.requireReason(input.reason());
        AiJson.version(input.expectedVersion(),false);AiJson.version(input.modelRevision(),false);AiJson.version(input.priceRevision(),false);
        AiJson.uuid(input.checkId());AiJson.uuid(input.previewId());sessions.requireAiOrigin(actor.userId(),actor.authVersion(),origin);
        var result=store.command(actor,command,rollback?"AI_NATIVE_MODEL_ROLLBACK":"AI_NATIVE_MODEL_ACTIVATE",modelId,json.map(input),()->{
            sessions.requireAiOriginCommit(actor.userId(),actor.authVersion(),origin);
            var value=intents.candidate(modelId,input.modelRevision(),input.priceRevision(),input.checkId());
            ModelControlImpactSource.expected(value.modelVersion(),input.expectedVersion(),false);
            impacts.confirm(actor,input.previewId(),NativeModelActivationImpactSource.request(modelId,input.expectedVersion(),input.modelRevision(),input.priceRevision(),input.checkId(),rollback));
            NativeModelActivationRepository.requireReady(value);
            String historical=rollback?intents.rollbackTarget(value).orElseThrow(()->new EnterpriseException(
                "NATIVE_ROLLBACK_TARGET_UNAVAILABLE",422,"回退目标不是曾成功激活且当前非活动的原生版本")):null;
            var pending=store.jdbc().queryForList("select id from enterprise_ai_operation where target_type='MODEL' and target_id=? and kind='MODEL_ACTIVATE' and state in ('ACCEPTED','RUNNING','UNKNOWN','RECOVERY_REQUIRED')",model);
            if(!pending.isEmpty())throw new EnterpriseException("OPERATION_IN_PROGRESS",409,"此模型已有原激活操作",Map.of("operationId",pending.getFirst().get("id").toString()));
            String operation=UUID.randomUUID().toString();
            var intent=new AiOperationService.Intent(value.providerId(),modelId,value.revision(),value.priceRevision(),value.credentialVersion(),
                value.providerConfigVersion(),List.of(),value.checkId(),value.modelVersion());
            var accepted=operations.acceptNativeActivation(actor,origin,command,modelId,intent,value.previousRevision(),input.reason(),operation);
            intents.register(operation,input.previewId(),value);
            if(rollback)intents.registerRollback(operation,historical);
            return json.map(accepted);
        });
        return json.read(json.write(result),AiContracts.Accepted.class);
    }
}
