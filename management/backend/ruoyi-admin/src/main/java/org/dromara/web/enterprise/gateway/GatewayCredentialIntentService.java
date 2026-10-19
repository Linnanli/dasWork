package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.AiJson;
import java.util.*;
import static org.dromara.web.enterprise.gateway.LiteLlmAdminAdapter.Protocol;
import static org.dromara.web.enterprise.gateway.GatewayCredentialService.Metadata;

/** Durable issue intent only. No adapter, Redis delivery, Key material or network side effect is available here. */
public final class GatewayCredentialIntentService {
    private final EnterpriseStore store;private final GatewayBindingLeaseService leases;private final NativeExecutionKeyContext nativeContext;private final GatewayCredentialOwnership ownership;
    public GatewayCredentialIntentService(EnterpriseStore store,GatewayBindingLeaseService leases){this(store,leases,null);}
    public GatewayCredentialIntentService(EnterpriseStore store,GatewayBindingLeaseService leases,NativeKeyBindingResolver resolver){this(store,leases,resolver,null);}
    public GatewayCredentialIntentService(EnterpriseStore store,GatewayBindingLeaseService leases,NativeKeyBindingResolver resolver,GatewayCredentialOwnership ownership){this.store=store;this.leases=leases;this.nativeContext=new NativeExecutionKeyContext(store,resolver);this.ownership=ownership;}
    /** One stable issue intent, frozen recipient and route. Same ID returns original metadata; it cannot reset either expiry. */
    public Metadata prepare(String id,String deliveryId,String bindingId,String leaseId,Protocol protocol) {
        AiJson.uuid(id);AiJson.uuid(deliveryId);AiJson.uuid(bindingId);AiJson.uuid(leaseId);if(protocol==null)throw AiJson.invalid();
        return store.tx(()->{control();var prior=store.jdbc().queryForList("select * from enterprise_ai_native_credential where id=?::uuid for update",id);
            if(!prior.isEmpty()){var old=prior.getFirst();if(!deliveryId.equals(text(old,"delivery_id")) || !bindingId.equals(text(old,"binding_id")) || !leaseId.equals(text(old,"lease_id")) || !protocol.name().equals(old.get("protocol")))throw conflict();return metadata(old);}
            var lease=leases.get(leaseId);leases.requirePreparing(leaseId,bindingId,lease.sessionRef(),lease.executionInstanceId());
            var binding=store.jdbc().queryForMap("select model_id,model_revision from enterprise_ai_binding where id=?::uuid",bindingId);String route="m-"+binding.get("model_id")+"-r-"+binding.get("model_revision");
            var snapshot=nativeContext.freeze(bindingId);if(snapshot!=null){if(ownership==null)throw GatewayCredentialOwnership.unavailable();GatewayAuthenticationTermination.requireOpenCommit(store,lease.taskId(),lease.generation());route=snapshot.route();}
            store.jdbc().update("""
                insert into enterprise_ai_native_credential(id,delivery_id,binding_id,lease_id,task_id,generation,session_ref,execution_instance_id,route,protocol,key_alias,
                    contract_version,native_user_id,native_model_id,native_model_revision,native_price_revision,native_binding)
                values(?::uuid,?::uuid,?::uuid,?::uuid,?::uuid,?,?::uuid,?::uuid,?,?,?,?,?,?,?,?,?::jsonb)
                """,id,deliveryId,bindingId,leaseId,lease.taskId(),lease.generation(),lease.sessionRef(),lease.executionInstanceId(),route,protocol.name(),"dw-credential-"+id,
                snapshot==null?NativeExecutionKeyContext.LEGACY:NativeV1Contracts.VERSION,snapshot==null?null:snapshot.userId(),snapshot==null?null:snapshot.modelId(),
                snapshot==null?null:snapshot.modelRevision(),snapshot==null?null:snapshot.priceRevision(),snapshot==null?null:NativeProtocolJson.write(snapshot.binding()));
            if(snapshot!=null)ownership.freezeCommit(id);credentialEvent(id);return metadata(credential(id));});
    }

    private void credentialEvent(String id){store.jdbc().update("insert into enterprise_ai_native_credential_event(credential_id,version,state,cleanup_state) select id,version,state,cleanup_state from enterprise_ai_native_credential where id=?::uuid",id);}
    private Map<String,Object> credential(String id){return store.jdbc().queryForMap("select * from enterprise_ai_native_credential where id=?::uuid for update",id);}
    private void control(){store.lockInstance();store.jdbc().queryForMap("select instance_id from enterprise_ai_control_state where instance_id=1 for update");}
    private static String text(Map<String,Object> row,String field){return row.get(field).toString();}
    private static Metadata metadata(Map<String,Object> row){return new Metadata(text(row,"id"),text(row,"binding_id"),text(row,"lease_id"),text(row,"delivery_id"),text(row,"state"),EnterpriseStore.number(row.get("version")),Objects.toString(row.get("native_fingerprint"),null),row.get("native_expires_at")==null?null:EnterpriseStore.instant(row.get("native_expires_at")),text(row,"cleanup_state"));}
    private static EnterpriseException conflict(){return new EnterpriseException("NATIVE_CREDENTIAL_INTENT_CONFLICT",409,"凭据签发意图的原归属不可更换");}
}
