package org.dromara.web.enterprise.credential;

import org.dromara.web.enterprise.EnterpriseStore;
import org.dromara.web.enterprise.gateway.NativeCredentialApiAdapter;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionSynchronizationManager;

/** Business references are registered before any native model send and retained through unknown results.
 * Registration and replay are metadata only; neither grants a new network send, serving adoption or physical deletion. */
@Component
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class NativeModelCredentialReferences {
    private final EnterpriseStore store;
    public NativeModelCredentialReferences(EnterpriseStore store){this.store=store;}

    /** Requires the immutable native deployment and its explicit credential association in the same short transaction.
     * An identical replay preserves the original association; another provider/version/origin cannot replace it. */
    public void bind(long modelId,long modelRevision,long priceRevision,NativeCredentialApiAdapter.Reference credential){
        if(!TransactionSynchronizationManager.isActualTransactionActive())throw new IllegalStateException("Native model references require a short transaction");
        if(modelId<1 || modelRevision<1 || priceRevision<1 || credential==null)throw AiJson.invalid();
        store.lockInstance();
        var prior=store.jdbc().queryForList("""
            select c.provider_id,c.credential_version,c.credential_operation_id,i.origin_command_id
            from enterprise_ai_native_model_credential c join enterprise_ai_native_provider_credential i
              on i.operation_id=c.credential_operation_id
            where c.model_id=? and c.model_revision=? and c.price_revision=?
            """,modelId,modelRevision,priceRevision);
        if(!prior.isEmpty()){
            var row=prior.getFirst();
            if(EnterpriseStore.number(row.get("provider_id"))!=credential.providerId()
                || EnterpriseStore.number(row.get("credential_version"))!=credential.credentialVersion()
                || !credential.operationId().equals(row.get("credential_operation_id").toString())
                || !credential.originCommandId().equals(row.get("origin_command_id")))throw new org.dromara.web.enterprise.EnterpriseException("NATIVE_REFERENCE_CONFLICT",409,"原生模型凭据关联与原意图不一致");
            return;
        }
        // The name is derived; verify the whole stable original association rather than the numeric version alone.
        var count=store.jdbc().queryForObject("""
            select count(*) from enterprise_ai_native_provider_credential where operation_id=?::uuid
              and provider_id=? and credential_version=? and origin_command_id=?
            """,Integer.class,credential.operationId(),credential.providerId(),credential.credentialVersion(),credential.originCommandId());
        if(!Integer.valueOf(1).equals(count))throw new org.dromara.web.enterprise.EnterpriseException("NATIVE_REFERENCE_CONFLICT",409,"原生模型凭据关联与原意图不一致");
        store.jdbc().update("""
            insert into enterprise_ai_native_model_credential(model_id,model_revision,price_revision,provider_id,credential_version,credential_operation_id)
            values(?,?,?,?,?,?::uuid)
            """,modelId,modelRevision,priceRevision,credential.providerId(),credential.credentialVersion(),credential.operationId());
    }
}
