package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseStore;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import java.util.Set;

/** PG-only revocation. The authenticated command owner must authorize the exact original target in the same transaction. */
public final class GatewayCredentialRevocationService {
    private final EnterpriseStore store;
    public GatewayCredentialRevocationService(EnterpriseStore store){this.store=store;}
    public void revokeCommit(String credentialId,String deliveryId) {
        if(!TransactionSynchronizationManager.isActualTransactionActive())throw new IllegalStateException("Credential revocation requires its authenticated owner's transaction");
        AiJson.uuid(credentialId);AiJson.uuid(deliveryId);store.lockInstance();
        store.jdbc().queryForMap("select instance_id from enterprise_ai_control_state where instance_id=1 for update");
        var row=store.jdbc().queryForMap("select * from enterprise_ai_native_credential where id=?::uuid for update",credentialId);
        if(!deliveryId.equals(row.get("delivery_id").toString()))throw AiJson.invalid();
        if(!Set.of("REVOKED","EXPIRED").contains(row.get("state"))){
            store.jdbc().update("update enterprise_ai_native_credential set state='REVOKED',cleanup_state=?,version=version+1 where id=?::uuid",
                row.get("send_started_at")==null?"CONFIRMED":"PENDING",credentialId);
            store.jdbc().update("insert into enterprise_ai_native_credential_event(credential_id,version,state,cleanup_state) select id,version,state,cleanup_state from enterprise_ai_native_credential where id=?::uuid",credentialId);
        }
        if(store.jdbc().update("update enterprise_ai_native_delivery set state='INVALIDATED',version=version+1 where id=?::uuid and state<>'INVALIDATED'",deliveryId)==1)
            store.jdbc().update("insert into enterprise_ai_native_delivery_event(delivery_id,version,state) select id,version,state from enterprise_ai_native_delivery where id=?::uuid",deliveryId);
    }
}
