package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.transaction.support.*;
import java.util.*;
import java.util.function.Supplier;

/** Internal adopted-leaf replacement preparation. No HTTP endpoint, native I/O, plaintext or adoption authority. */
public final class HistoricalNativeCredentialReplacementIntentFixture {
    private final EnterpriseStore store;
    private final HistoricalNativeBusinessRequestScopeFixture authority;
    private final HistoricalGatewayCredentialIntentFixture intents;
    private final GatewayCredentialOwnership ownership;
    private final HistoricalGatewayBindingLeaseFixture leases;

    public HistoricalNativeCredentialReplacementIntentFixture(EnterpriseStore store,HistoricalNativeBusinessRequestScopeFixture authority,
        HistoricalGatewayBindingLeaseFixture leases,HistoricalNativeKeyBindingResolver resolver,GatewayCredentialOwnership ownership){
        this.store=Objects.requireNonNull(store);this.authority=Objects.requireNonNull(authority);this.ownership=Objects.requireNonNull(ownership);this.leases=Objects.requireNonNull(leases);
        this.intents=new HistoricalGatewayCredentialIntentFixture(store,leases,resolver,ownership);
    }

    public record Renewed(GatewayCredentialService.Metadata credential,GatewayBindingLeaseService.Lease lease) { }
    /** The signed owner consumes its challenge and retains the result in this same transaction. No external I/O occurs. */
    public Renewed renewAndPrepare(String credentialId,String deliveryId,String replacesCredentialId,long expectedLeaseSequence){
        return store.tx(()->renewAndPrepareCurrentCommit(credentialId,deliveryId,replacesCredentialId,
            authority.requireReplacementSourceCommit(replacesCredentialId,expectedLeaseSequence)));
    }

    /** Reuses the signed owner's current source under its existing root/control locks; final authorization still runs before commit. */
    Renewed renewAndPrepareCurrentCommit(String credentialId,String deliveryId,String replacesCredentialId,HistoricalNativeBusinessRequestScopeFixture.ReplacementScope source){
        if(!TransactionSynchronizationManager.isActualTransactionActive()||!TransactionSynchronizationManager.isSynchronizationActive())
            throw new IllegalStateException("Replacement renewal requires the current source owner's transaction");
        Objects.requireNonNull(source);ownership.requireRuntimeCommit(replacesCredentialId);
        var renewed=leases.renew(source.leaseId(),source.leaseSequence());
        var next=new HistoricalNativeBusinessRequestScopeFixture.ReplacementScope(source.bindingId(),source.leaseId(),renewed.sequence());
        return new Renewed(prepareCommit(credentialId,deliveryId,replacesCredentialId,renewed.sequence(),()->next),renewed);
    }

    /** One immutable candidate per adopted leaf. Replays retain metadata, including after expiry or revocation. */
    public GatewayCredentialService.Metadata prepare(String credentialId,String deliveryId,String replacesCredentialId,long expectedLeaseSequence){
        return store.tx(()->prepareCommit(credentialId,deliveryId,replacesCredentialId,expectedLeaseSequence,
            ()->authority.requireReplacementSourceCommit(replacesCredentialId,expectedLeaseSequence)));
    }
    private GatewayCredentialService.Metadata prepareCommit(String credentialId,String deliveryId,String replacesCredentialId,long expectedLeaseSequence,
        Supplier<HistoricalNativeBusinessRequestScopeFixture.ReplacementScope> currentSource){
        AiJson.uuid(credentialId);AiJson.uuid(deliveryId);AiJson.uuid(replacesCredentialId);
        if(credentialId.equals(replacesCredentialId)||expectedLeaseSequence<1)throw AiJson.invalid();
        store.lockInstance();store.jdbc().queryForMap("select instance_id from enterprise_ai_control_state where instance_id=1 for update");
        var prior=store.jdbc().queryForList("select * from enterprise_ai_native_credential_replacement where credential_id=?::uuid for update",credentialId);
        if(!prior.isEmpty()){
            var old=prior.getFirst();
            if(!replacesCredentialId.equals(old.get("replaces_credential_id").toString())
                ||expectedLeaseSequence!=EnterpriseStore.number(old.get("lease_sequence")))throw conflict();
            return intents.prepare(credentialId,deliveryId,old.get("binding_id").toString(),old.get("lease_id").toString(),LiteLlmAdminAdapter.Protocol.RESPONSES);
        }
        if(!store.jdbc().queryForList("select credential_id from enterprise_ai_native_credential_replacement where replaces_credential_id=?::uuid",replacesCredentialId).isEmpty()
            ||!store.jdbc().queryForList("select id from enterprise_ai_native_credential where id=?::uuid",credentialId).isEmpty())throw conflict();
        var source=currentSource.get();
        ownership.requireRuntimeCommit(replacesCredentialId);
        var result=intents.prepare(credentialId,deliveryId,source.bindingId(),source.leaseId(),LiteLlmAdminAdapter.Protocol.RESPONSES);
        store.jdbc().update("""
            insert into enterprise_ai_native_credential_replacement(credential_id,replaces_credential_id,binding_id,lease_id,lease_sequence)
            values(?::uuid,?::uuid,?::uuid,?::uuid,?)
            """,credentialId,replacesCredentialId,source.bindingId(),source.leaseId(),source.leaseSequence());
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization(){
            @Override public void beforeCommit(boolean readOnly){
                authority.requireReplacementSourceCommit(replacesCredentialId,expectedLeaseSequence);
                ownership.requireRuntimeCommit(replacesCredentialId);
            }
        });
        return result;
    }

    private static EnterpriseException conflict(){return new EnterpriseException("NATIVE_CREDENTIAL_REPLACEMENT_CONFLICT",409,"原 Key 的替换准备已固定，请查询原意图");}
}
