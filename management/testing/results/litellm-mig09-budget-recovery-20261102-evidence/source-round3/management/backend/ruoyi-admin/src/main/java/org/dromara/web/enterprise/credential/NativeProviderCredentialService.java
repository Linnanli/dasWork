package org.dromara.web.enterprise.credential;

import org.dromara.web.enterprise.gateway.NativeV1Contracts.ExecutionBackend;
import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.command.CommandDigest;
import org.dromara.web.enterprise.gateway.NativeCredentialApiAdapter;
import org.dromara.web.enterprise.integration.*;
import org.dromara.web.enterprise.model.ProviderConfigurationService;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import java.util.*;
import java.util.concurrent.atomic.AtomicReference;
import static org.dromara.web.enterprise.credential.NativeProviderCredentialContracts.*;
import static org.dromara.web.enterprise.integration.AiContracts.*;

/** Direct native saves; legacy orchestration remains internal for historical reconciliation until its consumers exit. */
@Service
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class NativeProviderCredentialService {
    private final EnterpriseStore store;private final AiJson json;private final EnterpriseSessions sessions;
    private final AiImpactService impacts;private final AiOperationService operations;private final NativeSecretContentHmac hmac;
    private final NativeCredentialIntentRepository intents;private final ObjectProvider<NativeCredentialApiAdapter> api;private final NativeProviderIo providerIo;
    public NativeProviderCredentialService(EnterpriseStore store,AiJson json,EnterpriseSessions sessions,AiImpactService impacts,
        AiOperationService operations,NativeSecretContentHmac hmac,NativeCredentialIntentRepository intents,ObjectProvider<NativeCredentialApiAdapter> api,NativeProviderIo providerIo){
        this.store=store;this.json=json;this.sessions=sessions;this.impacts=impacts;this.operations=operations;this.hmac=hmac;this.intents=intents;this.api=api;this.providerIo=providerIo;
    }
    /** No operation registration, HMAC, edit-version freeze or secret recovery precedes the native call. */
    public Saved save(EnterpriseActor actor,String origin,String providerId,Save input){
        if(input==null)throw AiJson.invalid();
        try(input){
            version(input.contractVersion(),input.executionBackend());EnterpriseStore.requireReason(input.reason());
            long provider=AiJson.version(providerId,false);var adapter=requireApi();
            sessions.requireAiOrigin(actor.userId(),actor.authVersion(),origin);
            try(var ignored=providerIo.writing(provider)){
            var reference=store.tx(()->{
                store.lockInstance();authorize(actor);sessions.requireAiOriginCommit(actor.userId(),actor.authVersion(),origin);
                var selected=managedProvider(provider,true);
                // Invalidate before sending, including an overwrite whose acknowledgement is later lost.
                store.jdbc().update("update enterprise_ai_provider set native_credential_generation=native_credential_generation+1 where id=?",provider);
                return selected;
            });
            NativeCredentialApiAdapter.SaveAcknowledgement acknowledged;
            try{acknowledged=adapter.saveApiKey(reference,input.apiKey());}
            catch(EnterpriseException failure){
                if("NATIVE_RESULT_UNKNOWN".equals(failure.code()))throw saveUnconfirmed(reference,"NATIVE_WRITE",failure.code());
                throw failure;
            }
            // HTTP has finished. This short commit stores only the native identifier and reuses existing audit.
            try{return store.tx(()->{
                store.lockInstance();authorize(actor);sessions.requireAiOriginCommit(actor.userId(),actor.authVersion(),origin);
                if(!reference.equals(managedProvider(provider,true)))throw new EnterpriseException("NATIVE_CREDENTIAL_ASSOCIATION_CHANGED",409,"凭据关联已变化");
                store.jdbc().update("update enterprise_ai_provider set native_credential_name=?,native_credential_saved_at=?::timestamptz,updated_at=now() where id=?",
                    reference.name(),acknowledged.acknowledgedAt().toString(),provider);
                store.audit(actor,"AI_NATIVE_CREDENTIAL_SAVE","PROVIDER",provider,Map.of(),
                    Map.of("nativeCredentialName",reference.name(),"nativeAcknowledgedAt",acknowledged.acknowledgedAt().toString()),input.reason());
                return new Saved(input.contractVersion(),input.executionBackend(),providerId,reference.name(),"SAVED",acknowledged.acknowledgedAt().toString());
            });}catch(RuntimeException associationFailure){
                String causeCode=associationFailure instanceof EnterpriseException failure?failure.code():"BUSINESS_COMMIT_FAILED";
                throw saveUnconfirmed(reference,"BUSINESS_ASSOCIATION",causeCode);
            }
            }
        }
    }
    public Current current(EnterpriseActor actor,String providerId){
        long provider=AiJson.version(providerId,false);
        var reference=store.tx(()->{store.lockInstance();authorize(actor);return managedProvider(provider,false);});
        var observed=requireApi().inspect(reference);
        return new Current(org.dromara.web.enterprise.gateway.NativeV1Contracts.VERSION,ExecutionBackend.LITELLM_DB_API,providerId,reference.name(),
            observed.present()?"PRESENT":"ABSENT",observed.nativeFieldNames(),"WORKER_LOCAL",observed.observedAt().toString(),false);
    }
    private NativeCredentialApiAdapter.ManagedReference managedProvider(long provider,boolean writing){
        if(writing)NativeProviderCredentialDeletionService.requireWritable(store,provider);
        var rows=store.jdbc().queryForList("""
            select p.state,p.native_credential_name,c.protocol_profile_id from enterprise_ai_provider p
            join enterprise_ai_provider_config_revision c on (c.provider_id,c.revision)=(p.id,p.current_config_version) where p.id=?
            """,provider);
        if(rows.isEmpty())throw new EnterpriseException("NOT_FOUND",404,"Provider 不存在");var row=rows.getFirst();
        if(writing && "ARCHIVED".equals(row.get("state")))throw new EnterpriseException("OBJECT_ARCHIVED",409,"Provider 已归档");
        if(writing && !"OPENAI_CHAT_COMPLETIONS_V1".equals(row.get("protocol_profile_id")))throw AiJson.invalid();
        return row.get("native_credential_name")==null?NativeCredentialApiAdapter.ManagedReference.forProvider(provider)
            :new NativeCredentialApiAdapter.ManagedReference(provider,row.get("native_credential_name").toString());
    }
    private static EnterpriseException saveUnconfirmed(NativeCredentialApiAdapter.ManagedReference reference,String checkpoint,String causeCode){
        return new EnterpriseException("NATIVE_CREDENTIAL_SAVE_UNCONFIRMED",503,"保存结果待确认，请查询现状；再次保存将作为新的覆盖修改",
            Map.of("providerId",String.valueOf(reference.providerId()),"nativeCredentialName",reference.name(),"checkpoint",checkpoint,"causeCode",causeCode));
    }
    public Accepted replace(EnterpriseActor actor,String origin,String providerId,Replace input){
        if(input==null)throw AiJson.invalid();
        try(input){
            version(input.contractVersion(),input.executionBackend());String command=validate(input.commandId(),input.reason(),input.expectedVersion());
            long provider=AiJson.version(providerId,false);AiJson.uuid(input.previewId());Long base=optional(input.baseCredentialVersion());
            try(var secret=secrets(input.fields())){
                var acceptedNew=new AtomicReference<String>();
                Accepted receipt=store.tx(()->{
                    store.lockInstance();authorize(actor);boolean prior=store.requireCommandVerification(actor,command);
                    var existing=intents.byCommand(command).orElse(null);
                    if(prior && existing==null)throw CommandDigest.conflict();
                    var content=existing==null?new NativeSecretContentHmac.Intent(1,actor.userId(),command,UUID.randomUUID().toString(),provider,store.nextId(),base,
                        input.expectedVersion(),input.previewId(),List.of(new NativeSecretContentHmac.FieldPlan("apiKey",NativeSecretContentHmac.Action.REPLACE))):existing.content();
                    NativeSecretContentHmac.Stamp stamp;if(existing==null)stamp=hmac.create(content,secret);else{hmac.verify(content,secret,existing.stamp());stamp=existing.stamp();}
                    var projection=new LinkedHashMap<String,Object>();projection.put("contractVersion",input.contractVersion());projection.put("executionBackend",input.executionBackend().name());
                    projection.put("commandId",command);projection.put("providerId",providerId);projection.put("reason",input.reason());projection.put("expectedVersion",input.expectedVersion());
                    projection.put("baseCredentialVersion",input.baseCredentialVersion());projection.put("previewId",input.previewId());projection.put("fields",content.fields());projection.put("contentProof",stamp);
                    var result=store.command(actor,command,"AI_NATIVE_CREDENTIAL_REPLACE",providerId,projection,()->{
                        // Config lookup is local. No native HTTP occurs while the command transaction is open.
                        requireApi();var row=currentProvider(provider,input.expectedVersion(),base,null);
                        String profile=row.get("protocol_profile_id").toString();if(!"OPENAI_CHAT_COMPLETIONS_V1".equals(profile))throw AiJson.invalid();
                        impacts.confirm(actor,input.previewId(),preview(providerId,input.expectedVersion(),base));
                        var operationIntent=new AiOperationService.Intent(providerId,null,null,null,String.valueOf(content.credentialVersion()),row.get("current_config_version").toString(),List.of("apiKey"),null,input.expectedVersion());
                        Accepted accepted=operations.acceptNativeCredential(actor,origin,command,providerId,operationIntent,input.baseCredentialVersion(),input.reason(),content.operationId());
                        intents.register(content,stamp,EnterpriseStore.number(row.get("current_config_version")));acceptedNew.set(accepted.operationId());return json.map(accepted);
                    });return json.read(json.write(result),Accepted.class);
                });
                if(acceptedNew.get()!=null){
                    try {
                    sessions.requireAiOrigin(actor.userId(),actor.authVersion(),origin);
                    // This request alone still owns its input. A replay returns its original receipt and cannot send.
                    var claim=store.tx(()->{
                        store.lockInstance();authorize(actor);sessions.requireAiOriginCommit(actor.userId(),actor.authVersion(),origin);
                        var operation=intents.lockOperation(acceptedNew.get());var plan=intents.get(acceptedNew.get());
                        currentProvider(provider,input.expectedVersion(),base,plan.providerConfigVersion());
                        if(Boolean.TRUE.equals(operation.get("cancel_requested")) || !"NOT_STARTED".equals(plan.sendState()))return null;
                        return intents.claim(actor,origin,command,plan,EnterpriseStore.number(operation.get("version")),false);
                    });
                    if(claim!=null)send(claim,secret);
                    } catch(EnterpriseException noLongerAuthorized) {
                        // Acceptance is already committed. The metadata worker will expose NOT_STARTED as waiting; this request cannot send.
                    }
                }
                return receipt;
            }
        }
    }
    public Accepted resubmit(EnterpriseActor actor,String origin,String operationId,Resubmit input){
        if(input==null)throw AiJson.invalid();
        try(input){
            version(input.contractVersion(),input.executionBackend());String command=validate(input.commandId(),input.reason(),input.expectedVersion());
            String id=AiJson.uuid(operationId).toString();AiJson.uuid(input.originCommandId());
            if(command.equalsIgnoreCase(input.originCommandId()))throw AiJson.invalid();
            try(var secret=secrets(input.fields())){
                sessions.requireAiOrigin(actor.userId(),actor.authVersion(),origin);
                var winner=new AtomicReference<NativeCredentialIntentRepository.Claim>();
                Accepted receipt=store.tx(()->{
                    store.lockInstance();authorize(actor);store.requireCommandVerification(actor,command);var plan=intents.get(id);
                    if(!plan.content().originCommandId().equalsIgnoreCase(input.originCommandId()))throw CommandDigest.conflict();
                    hmac.verify(plan.content(),secret,plan.stamp());
                    // The recovery command's own HMAC commits to the verified irreversible content proof as well as its new actor/command and original identity.
                    var projection=Map.<String,Object>of("contractVersion",input.contractVersion(),"executionBackend",input.executionBackend().name(),"commandId",command,
                        "originCommandId",input.originCommandId(),"operationId",id,"expectedVersion",input.expectedVersion(),"reason",input.reason(),"fields",plan.content().fields(),"contentProof",plan.stamp());
                    var result=store.command(actor,command,"AI_NATIVE_CREDENTIAL_RESUBMIT",id,projection,()->{
                        var operation=intents.lockOperation(id);
                        ProviderConfigurationService.version(operation.get("version").toString(),input.expectedVersion());
                        if(!"LITELLM_DB_API".equals(operation.get("execution_backend")) || !"RUNNING".equals(operation.get("state"))
                            || !"WAITING_FOR_SECRET".equals(operation.get("phase")) || Boolean.TRUE.equals(operation.get("cancel_requested")) || !"NOT_STARTED".equals(plan.sendState()))
                            throw new EnterpriseException("RECOVERY_ACTION_NOT_ALLOWED",409,"原意图当前不允许同值重输");
                        requireApi();sessions.requireAiOriginCommit(actor.userId(),actor.authVersion(),origin);
                        currentProvider(plan.content().providerId(),plan.content().expectedVersion(),plan.content().baseCredentialVersion(),plan.providerConfigVersion());
                        var claim=intents.claim(actor,origin,command,plan,EnterpriseStore.number(operation.get("version")),true);winner.set(claim);
                        store.audit(actor,"AI_NATIVE_CREDENTIAL_RESUBMIT","PROVIDER",String.valueOf(plan.content().providerId()),Map.of("operationId",id),
                            Map.of("operationId",id,"originCommandId",plan.content().originCommandId(),"originalActorId",String.valueOf(plan.content().actorId())),input.reason());
                        return json.map(new Accepted(command,id,Kind.CREDENTIAL_REPLACE,String.valueOf(plan.content().providerId()),State.ACCEPTED,EnterpriseStore.instant(operation.get("created_at")).toString(),2, TargetType.PROVIDER));
                    });return json.read(json.write(result),Accepted.class);
                });
                if(winner.get()!=null)send(winner.get(),secret);return receipt;
            }
        }
    }
    private void send(NativeCredentialIntentRepository.Claim claim,NativeSecretContentHmac.Input secret){
        // No retries. ACK recording failure is also uncertain; a readback cannot recover its content proof.
        try{secret.useValue("apiKey",material->{var ack=requireApi().createApiKey(claim.reference(),material);intents.acknowledge(claim,ack);});}
        catch(RuntimeException uncertain){intents.uncertain(claim);}
    }
    private Map<String,Object> currentProvider(long provider,String expected,Long base,Long config){
        var rows=store.jdbc().queryForList("""
            select p.*,c.protocol_profile_id from enterprise_ai_provider p join enterprise_ai_provider_config_revision c
             on c.provider_id=p.id and c.revision=p.current_config_version where p.id=? for update of p
            """,provider);
        if(rows.isEmpty())throw new EnterpriseException("NOT_FOUND",404,"Provider 不存在");var row=rows.getFirst();
        ProviderConfigurationService.version(row.get("version").toString(),expected);
        if("ARCHIVED".equals(row.get("state")))throw new EnterpriseException("OBJECT_ARCHIVED",409,"Provider 已归档");
        Long current=row.get("current_credential_version")==null?null:EnterpriseStore.number(row.get("current_credential_version"));
        if(!Objects.equals(base,current) || config!=null && config!=EnterpriseStore.number(row.get("current_config_version")))
            throw new EnterpriseException("VERSION_CONFLICT",409,"Provider 或凭据基准版本已变化");return row;
    }
    static PreviewRequest preview(String id,String expected,Long base){
        return ProviderCredentialPreview.create(id,expected,base,
            List.of(new FieldChange("apiKey",FieldAction.REPLACE)));
    }
    private NativeCredentialApiAdapter requireApi(){var adapter=api.getIfAvailable();if(adapter==null)throw new EnterpriseException("NATIVE_MANAGEMENT_UNAVAILABLE",503,"原生管理通道尚未配置");return adapter;}
    private void authorize(EnterpriseActor actor){actor.requireAiAdmin();store.requireCurrentActor(actor);}
    private static String validate(String id,String reason,String expected){String value=AiJson.uuid(id).toString();EnterpriseStore.requireReason(reason);AiJson.version(expected,false);return value;}
    private static Long optional(String value){return value==null?null:AiJson.version(value,false);}
}
