package org.dromara.web.enterprise.execution;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.gateway.GatewayRequestHoldStore.Hold;
import org.dromara.web.enterprise.gateway.GatewayRequestHoldStore.Owner;
import org.dromara.web.enterprise.integration.AiJson;
import org.dromara.web.enterprise.model.DesktopModelCatalogService;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.*;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.*;

/** Internal activation owner, called after the store verifies the Main signature. Supplies no HTTP, process or logical-request authority. */
@Service
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class NativeTurnActivationService {
    public record Receipt(String taskId,String generation,String preparationOperationId,String holdId,String versionBefore,String versionAfter,
        String nativeThreadId,String nativeTurnId,String confirmationHash,Instant activatedAt) { }
    private final EnterpriseStore store;private final EnterpriseSessions sessions;private final ExecutionInstanceService instances;
    private final ExecutionAdmissionPolicy admissionPolicy;private final DesktopModelCatalogService catalog;
    private final TaskExecutionLimitService limits;private final AiJson json;
    public NativeTurnActivationService(EnterpriseStore store,EnterpriseSessions sessions,ExecutionInstanceService instances,
        ExecutionAdmissionPolicy admissionPolicy,DesktopModelCatalogService catalog,TaskExecutionLimitService limits,AiJson json){
        this.store=store;this.sessions=sessions;this.instances=instances;this.admissionPolicy=admissionPolicy;this.catalog=catalog;this.limits=limits;this.json=json;
    }
    /** Caller verifies the current authenticated request owner and live Desktop bearer before the signed hold transaction. */
    public Receipt activateCommit(Hold confirmed){return activate(confirmed,false);}
    /** V2 final owner has verified a retained proof and reserved the slot in this same transaction. */
    public Receipt activateRegisteredCommit(Hold confirmed){return activate(confirmed,true);}
    private Receipt activate(Hold confirmed,boolean registered){
        transaction();var p=current(confirmed,false,registered);var prior=receiptRows(confirmed);
        if(prior.isEmpty()){
            long version=EnterpriseStore.number(p.get("task_version"));
            store.jdbc().update("""
                insert into enterprise_ai_native_turn_activation(task_id,generation,preparation_operation_id,hold_id,task_version_before,task_version_after,native_thread_id,native_turn_id,confirmation_hash)
                values(?::uuid,?,?::uuid,?::uuid,?,?,?,?,?)
                """,confirmed.owner().taskId(),AiJson.version(confirmed.owner().generation(),false),p.get("operation_id").toString(),confirmed.id(),version,Math.addExact(version,1),confirmed.owner().nativeThreadId(),confirmed.nativeTurnId(),confirmed.confirmationHash());
            if(store.jdbc().update("update enterprise_ai_generation set state='RUNNING',native_turn_id=? where task_id=?::uuid and generation=? and state='PREPARED' and native_turn_id is null",confirmed.nativeTurnId(),confirmed.owner().taskId(),AiJson.version(confirmed.owner().generation(),false))!=1)throw denied("NATIVE_TURN_ACTIVATION_CONFLICT");
            if(store.jdbc().update("update enterprise_ai_binding set state='ACTIVE' where id=?::uuid and state='PENDING'",confirmed.owner().bindingId())!=1)throw denied("NATIVE_TURN_ACTIVATION_CONFLICT");
            if(store.jdbc().update("update enterprise_ai_task set state='RUNNING',version=version+1 where id=?::uuid and version=? and state='READY'",confirmed.owner().taskId(),version)!=1)throw denied("TASK_VERSION_CONFLICT");
        }
        else if(!Objects.equals(prior.getFirst().get("native_turn_id"),confirmed.nativeTurnId())&&goalRows(confirmed).isEmpty()){
            store.jdbc().update("""
                insert into enterprise_ai_goal_turn_activation(task_id,generation,native_thread_id,native_turn_id,hold_id,confirmation_hash)
                values(?::uuid,?,?,?,?,?)
                """,confirmed.owner().taskId(),AiJson.version(confirmed.owner().generation(),false),confirmed.owner().nativeThreadId(),confirmed.nativeTurnId(),UUID.fromString(confirmed.id()),confirmed.confirmationHash());
        }
        // V2 commits activation and SEND_CLAIMED together. Its beforeCommit check observes both,
        // so another complete check before that state transition repeats the same locked sources.
        if(!registered)current(confirmed,true,false);
        limits.requireNativeDispatchCommit(confirmed.id());recheckBeforeCommit(confirmed,registered);
        return receipt(receiptRows(confirmed).getFirst());
    }
    /** Check the reserved slot now; revalidate the complete original turn and permissions before committing the one-way claim. */
    public void requireDispatchCommit(Hold confirmed){
        // The hold owner already checked admission under the root/control locks. No send permission
        // escapes its transaction; the full current() check still runs after SEND_CLAIMED, before commit.
        transaction();limits.requireNativeDispatchCommit(confirmed.id());recheckBeforeCommit(confirmed);
    }
    private Map<String,Object> current(Hold original,boolean requireActive){return current(original,requireActive,false);}
    private Map<String,Object> current(Hold original,boolean requireActive,boolean registered){
        if(original==null)throw denied("NATIVE_TURN_ACTIVATION_SOURCE_UNAVAILABLE");AiJson.uuid(original.id());
        store.lockInstance();store.jdbc().queryForMap("select instance_id from enterprise_ai_control_state where instance_id=1 for update");
        var rows=store.jdbc().queryForList("select * from enterprise_ai_native_request_hold where id=?::uuid for update",original.id());
        if(rows.size()!=1)throw denied("NATIVE_TURN_ACTIVATION_SOURCE_UNAVAILABLE");var h=rows.getFirst();
        if(!Set.of("CONFIRMED","SEND_CLAIMED").contains(h.get("state"))||!json.read(h.get("owner").toString(),Owner.class).equals(original.owner())
            ||!Objects.equals(h.get("service_id"),original.serviceId())||!Objects.equals(h.get("gateway_id"),original.gatewayId())
            ||!Objects.equals(h.get("native_turn_id"),original.nativeTurnId())||!Objects.equals(h.get("request_digest"),original.requestDigest())
            ||!Objects.equals(h.get("owner_hash"),original.ownerHash())||!Objects.equals(h.get("nonce"),original.nonce())
            ||!Objects.equals(h.get("confirmation_hash"),original.confirmationHash())||original.confirmationHash()==null
            ||!EnterpriseStore.instant(h.get("issued_at")).equals(original.issuedAt())||!EnterpriseStore.instant(h.get("expires_at")).equals(original.expiresAt()))throw denied("NATIVE_TURN_ACTIVATION_CONFLICT");
        boolean hasRegistration=Boolean.TRUE.equals(store.jdbc().queryForObject("select exists(select 1 from enterprise_ai_native_request_admission where hold_id=?::uuid)",Boolean.class,original.id()));
        if(hasRegistration!=registered)throw denied("NATIVE_REQUEST_REGISTRATION_PROFILE_CONFLICT");
        var preparations=store.jdbc().queryForList("select p.*,g.model_id,g.model_revision from enterprise_ai_generation_preparation p join enterprise_ai_generation g using(task_id,generation) where p.task_id=?::uuid and p.generation=? for update of g",original.owner().taskId(),AiJson.version(original.owner().generation(),false));
        if(preparations.size()!=1)throw denied("NATIVE_TURN_ACTIVATION_SOURCE_UNAVAILABLE");var p=preparations.getFirst();
        var first=receiptRows(original);
        boolean active=!first.isEmpty()&&(Objects.equals(first.getFirst().get("native_turn_id"),original.nativeTurnId())||!goalRows(original).isEmpty());
        if(requireActive&&!active)throw denied("NATIVE_TURN_ACTIVATION_UNAVAILABLE");
        if(!Boolean.TRUE.equals(store.jdbc().queryForObject("select enterprise_ai_native_turn_hold_source_is_current(?::uuid,?)",Boolean.class,original.id(),active)))throw denied("NATIVE_TURN_ACTIVATION_SOURCE_UNAVAILABLE");
        // V2 materializes only local, reversible facts under the admission owner's locks.
        // Its complete Java checks run once after SEND_CLAIMED, before the transaction
        // can publish any result. PG origin/activation guards still check each write.
        if(registered&&!requireActive)return p;
        long actor=EnterpriseStore.number(p.get("runtime_actor_id")),auth=EnterpriseStore.number(p.get("runtime_auth_version"));
        EnterpriseSessions.DesktopOrigin origin;
        if(registered)origin=instances.requireCurrentProofOriginCommit(actor,auth,p.get("runtime_session_ref").toString(),p.get("runtime_execution_instance_id").toString());
        else {
            origin=sessions.requireDesktopOriginCommit(actor,auth,p.get("runtime_session_ref").toString());
            instances.requireCurrentProofCommit(actor,auth,origin.reference(),p.get("runtime_execution_instance_id").toString());
        }
        Instant now=Objects.requireNonNull(store.jdbc().queryForObject("select clock_timestamp()",Timestamp.class)).toInstant();
        admissionPolicy.requireCurrent(new ExecutionAdmissionPolicy.Scope(origin.enterpriseId(),actor,auth,origin.reference(),original.owner().executionInstanceId(),p.get("runtime_key_fingerprint").toString(),now),p);
        if(registered)catalog.requireSelectedCommit(p.get("model_id").toString(),p.get("model_revision").toString(),p.get("price_revision").toString(),p.get("capability_digest").toString());
        else {
            var allowed=catalog.currentCommit(origin);var model=allowed.models().stream().filter(item->item.id().equals(p.get("model_id").toString())).findFirst();
            if(model.isEmpty()||!allowed.policyEpoch().equals(p.get("policy_epoch").toString())||!allowed.catalogVersion().equals(p.get("catalog_version").toString())
                ||!model.get().revision().equals(p.get("model_revision").toString())||!model.get().priceRevision().equals(p.get("price_revision").toString())
                ||!model.get().capabilityDigest().equals(p.get("capability_digest")))throw denied("MODEL_RESELECT_REQUIRED");
        }
        limits.snapshotCommit(original.owner().taskId());return p;
    }
    private void recheckBeforeCommit(Hold original){recheckBeforeCommit(original,false);}
    private void recheckBeforeCommit(Hold original,boolean registered){TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization(){
        @Override public void beforeCommit(boolean readOnly){current(original,true,registered);}
    });}
    private List<Map<String,Object>> receiptRows(Hold hold){return store.jdbc().queryForList("select * from enterprise_ai_native_turn_activation where task_id=?::uuid and generation=?",hold.owner().taskId(),AiJson.version(hold.owner().generation(),false));}
    private List<Map<String,Object>> goalRows(Hold hold){return store.jdbc().queryForList("select * from enterprise_ai_goal_turn_activation where task_id=?::uuid and generation=? and native_turn_id=?",hold.owner().taskId(),AiJson.version(hold.owner().generation(),false),hold.nativeTurnId());}
    private static Receipt receipt(Map<String,Object> row){return new Receipt(row.get("task_id").toString(),row.get("generation").toString(),row.get("preparation_operation_id").toString(),row.get("hold_id").toString(),row.get("task_version_before").toString(),row.get("task_version_after").toString(),row.get("native_thread_id").toString(),row.get("native_turn_id").toString(),row.get("confirmation_hash").toString(),EnterpriseStore.instant(row.get("activated_at")));}
    private static void transaction(){if(!TransactionSynchronizationManager.isActualTransactionActive()||!TransactionSynchronizationManager.isSynchronizationActive())throw new IllegalStateException("Native turn activation requires the signed hold owner's short transaction");}
    private static EnterpriseException denied(String code){return new EnterpriseException(code,409,"真实 turn、原准备来源或当前授权无法核对");}
}
