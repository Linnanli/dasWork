package org.dromara.web.enterprise.credential;

import org.dromara.web.enterprise.gateway.NativeV1Contracts.ExecutionBackend;
import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.gateway.NativeCredentialApiAdapter;
import org.dromara.web.enterprise.integration.*;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import java.util.*;
import static org.dromara.web.enterprise.credential.NativeProviderCredentialContracts.*;

/** Direct native credential save and current metadata; historical intent writes have exited production. */
@Service
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class NativeProviderCredentialService {
    private final EnterpriseStore store;private final EnterpriseSessions sessions;
    private final ObjectProvider<NativeCredentialApiAdapter> api;private final NativeProviderIo providerIo;
    public NativeProviderCredentialService(EnterpriseStore store,EnterpriseSessions sessions,ObjectProvider<NativeCredentialApiAdapter> api,NativeProviderIo providerIo){
        this.store=store;this.sessions=sessions;this.api=api;this.providerIo=providerIo;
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
    private NativeCredentialApiAdapter requireApi(){var adapter=api.getIfAvailable();if(adapter==null)throw new EnterpriseException("NATIVE_MANAGEMENT_UNAVAILABLE",503,"原生管理通道尚未配置");return adapter;}
    private void authorize(EnterpriseActor actor){actor.requireAiAdmin();store.requireCurrentActor(actor);}
}
