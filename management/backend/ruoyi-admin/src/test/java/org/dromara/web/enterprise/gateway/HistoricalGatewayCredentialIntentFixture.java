package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.AiJson;
import java.util.*;
import static org.dromara.web.enterprise.gateway.LiteLlmAdminAdapter.Protocol;
import static org.dromara.web.enterprise.gateway.GatewayCredentialService.Metadata;

/** Durable issue intent only. No adapter, Redis delivery, Key material or network side effect is available here. */
public final class HistoricalGatewayCredentialIntentFixture {
    private final EnterpriseStore store;private final HistoricalGatewayBindingLeaseFixture leases;private final HistoricalNativeExecutionKeyContext nativeContext;private final GatewayCredentialOwnership ownership;
    public HistoricalGatewayCredentialIntentFixture(EnterpriseStore store,HistoricalGatewayBindingLeaseFixture leases,HistoricalNativeKeyBindingResolver resolver,GatewayCredentialOwnership ownership){this.store=store;this.leases=leases;this.nativeContext=new HistoricalNativeExecutionKeyContext(store,resolver);this.ownership=Objects.requireNonNull(ownership);}
    /** One stable issue intent, frozen recipient and route. Same ID returns original metadata; it cannot reset either expiry. */
    public Metadata prepare(String id,String deliveryId,String bindingId,String leaseId,Protocol protocol) {
        AiJson.uuid(id);AiJson.uuid(deliveryId);AiJson.uuid(bindingId);AiJson.uuid(leaseId);if(protocol==null)throw AiJson.invalid();
        return store.tx(()->{control();var prior=store.jdbc().queryForList("select * from enterprise_ai_native_credential where id=?::uuid for update",id);
            if(!prior.isEmpty()){var old=prior.getFirst();NativeExecutionKeyContext.requireNative(old);if(!deliveryId.equals(text(old,"delivery_id")) || !bindingId.equals(text(old,"binding_id")) || !leaseId.equals(text(old,"lease_id")) || !protocol.name().equals(old.get("protocol")))throw conflict();return metadata(old);}
            var lease=leases.get(leaseId);leases.requirePreparing(leaseId,bindingId,lease.sessionRef(),lease.executionInstanceId());
            var snapshot=nativeContext.freeze(bindingId);GatewayAuthenticationTermination.requireOpenCommit(store,lease.taskId(),lease.generation());
            store.jdbc().update("""
                insert into enterprise_ai_native_credential(id,delivery_id,binding_id,lease_id,task_id,generation,session_ref,execution_instance_id,route,protocol,key_alias,
                    contract_version,native_user_id,native_model_id,native_model_revision,native_price_revision,native_binding)
                values(?::uuid,?::uuid,?::uuid,?::uuid,?::uuid,?,?::uuid,?::uuid,?,?,?,?,?,?,?,?,?::jsonb)
                """,id,deliveryId,bindingId,leaseId,lease.taskId(),lease.generation(),lease.sessionRef(),lease.executionInstanceId(),snapshot.route(),protocol.name(),"dw-credential-"+id,
                NativeV1Contracts.VERSION,snapshot.userId(),snapshot.modelId(),
                snapshot.modelRevision(),snapshot.priceRevision(),NativeProtocolJson.write(snapshot.binding()));
            ownership.freezeCommit(id);credentialEvent(id);return metadata(credential(id));});
    }

    private void credentialEvent(String id){store.jdbc().update("insert into enterprise_ai_native_credential_event(credential_id,version,state,cleanup_state) select id,version,state,cleanup_state from enterprise_ai_native_credential where id=?::uuid",id);}
    private Map<String,Object> credential(String id){return store.jdbc().queryForMap("select * from enterprise_ai_native_credential where id=?::uuid for update",id);}
    private void control(){store.lockInstance();store.jdbc().queryForMap("select instance_id from enterprise_ai_control_state where instance_id=1 for update");}
    private static String text(Map<String,Object> row,String field){return row.get(field).toString();}
    private static Metadata metadata(Map<String,Object> row){return new Metadata(text(row,"id"),text(row,"binding_id"),text(row,"lease_id"),text(row,"delivery_id"),text(row,"state"),EnterpriseStore.number(row.get("version")),Objects.toString(row.get("native_fingerprint"),null),row.get("native_expires_at")==null?null:EnterpriseStore.instant(row.get("native_expires_at")),text(row,"cleanup_state"));}
    private static EnterpriseException conflict(){return new EnterpriseException("NATIVE_CREDENTIAL_INTENT_CONFLICT",409,"凭据签发意图的原归属不可更换");}
}
