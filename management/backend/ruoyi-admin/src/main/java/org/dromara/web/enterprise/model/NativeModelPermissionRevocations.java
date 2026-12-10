package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.gateway.*;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import java.util.*;

/** Change-time monotonic revocation. Existing private cleanup owns original gateway I/O and UNKNOWN recovery. */
public final class NativeModelPermissionRevocations {
    public record Status(long targets,long originalCleanupPending,long originalCleanupConfirmed) { }
    private final EnterpriseStore store;
    public NativeModelPermissionRevocations(EnterpriseStore store){this.store=store;}

    /** Same transaction as the current desired batch; no Key, secret or network call escapes this method. */
    public void revokeDeniedCommit(String batchId){
        if(!TransactionSynchronizationManager.isActualTransactionActive())throw new IllegalStateException("Permission revocation requires its calculation transaction");
        AiJson.uuid(batchId);store.lockInstance();
        if(!Boolean.TRUE.equals(store.jdbc().queryForObject("""
            select exists(select 1 from enterprise_ai_native_permission_head h join enterprise_ai_native_permission_batch b on b.id=h.batch_id
                join enterprise_ai_control_state c on c.instance_id=h.instance_id join enterprise_instance i on i.id=c.instance_id
                where b.id=?::uuid and (b.control_version,b.policy_epoch,b.organization_version)=(c.version,c.policy_epoch,c.organization_version)
                    and c.organization_version=i.organization_version)
            """,Boolean.class,batchId)))throw unavailable();
        var keys=store.jdbc().queryForList("""
            select c.*,exists(select 1 from enterprise_ai_native_permission_scope s cross join lateral jsonb_array_elements(s.models) allowed_route(value)
                where s.batch_id=?::uuid and s.subject_type='USER' and s.subject_id=c.native_user_id and not s.removed
                    and allowed_route.value->>'modelId'=c.native_model_id::text and allowed_route.value->>'modelRevision'=c.native_model_revision::text
                    and allowed_route.value->>'priceRevision'=c.native_price_revision::text) permitted
            from enterprise_ai_native_credential c where c.contract_version='LITELLM_NATIVE_V1'
                and c.state in ('ISSUING','ISSUE_UNKNOWN','ACTIVE') order by c.id for update of c
            """,batchId);
        var bindings=new HashMap<Long,NativeV1Contracts.KeyBinding>();
        var revocations=new GatewayCredentialRevocationService(store);
        for(var key:keys){
            String reason="MODEL_NOT_PERMITTED",expected=null;
            if(Boolean.TRUE.equals(key.get("permitted"))){
                long user=EnterpriseStore.number(key.get("native_user_id"));
                var current=bindings.computeIfAbsent(user,id->{
                    String encoded=store.jdbc().queryForObject("select enterprise_ai_native_permission_current_binding(?)::text",String.class,id);
                    if(encoded==null)throw unavailable();return NativeProtocolJson.read(encoded,NativeV1Contracts.KeyBinding.class);
                });
                var original=NativeExecutionKeyContext.specification(key).binding();
                if(current.organizationId().equals(original.organizationId()) && current.userId().equals(original.userId())
                    && current.teamId().equals(original.teamId()) && current.ancestorTags().equals(original.ancestorTags()))continue;
                reason="BINDING_CHANGED";expected=NativeProtocolJson.write(current);
            }
            String credential=key.get("id").toString(),delivery=key.get("delivery_id").toString();
            store.jdbc().update("""
                insert into enterprise_ai_native_permission_key_revocation(credential_id,batch_id,delivery_id,credential_version,reason,expected_binding)
                values(?::uuid,?::uuid,?::uuid,?,?,?::jsonb)
                """,credential,batchId,delivery,EnterpriseStore.number(key.get("version")),reason,expected);
            revocations.revokeCommit(credential,delivery);
        }
    }
    /** Original cleanup readback only; a confirmed deletion is not a complete serving-fleet/cache acknowledgement. */
    public Status status(String batchId){
        AiJson.uuid(batchId);var row=store.jdbc().queryForMap("""
            select count(*) targets,count(*) filter(where c.cleanup_state='PENDING') pending,
                count(*) filter(where c.cleanup_state='CONFIRMED') confirmed from enterprise_ai_native_permission_key_revocation r
                join enterprise_ai_native_credential c on c.id=r.credential_id where r.batch_id=?::uuid
            """,batchId);
        return new Status(EnterpriseStore.number(row.get("targets")),EnterpriseStore.number(row.get("pending")),EnterpriseStore.number(row.get("confirmed")));
    }
    private static EnterpriseException unavailable(){return new EnterpriseException("NATIVE_PERMISSION_REVOCATION_SOURCE_UNAVAILABLE",409,"当前权限或原生预算归属无法核对，撤权尚未完成");}
}
