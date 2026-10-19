package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.execution.*;
import org.dromara.web.enterprise.integration.AiJson;
import org.dromara.web.enterprise.model.DesktopModelCatalogService;
import org.springframework.transaction.support.*;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.*;
import static org.dromara.web.enterprise.gateway.GatewayRequestHoldStore.*;

/** First-phase business admission. Main's registered signing key proves possession, never OS/process provenance. */
public final class NativeBusinessRequestAuthority implements Authority {
    private final EnterpriseStore store;private final EnterpriseSessions sessions;private final ExecutionInstanceService instances;
    private final ExecutionAdmissionPolicy admission;private final DesktopModelCatalogService catalog;
    private final TaskExecutionLimitService limits;private final NativeTurnActivationService activation;private final AiJson json;
    public NativeBusinessRequestAuthority(EnterpriseStore store,EnterpriseSessions sessions,ExecutionInstanceService instances,
        ExecutionAdmissionPolicy admission,DesktopModelCatalogService catalog,TaskExecutionLimitService limits,
        NativeTurnActivationService activation,AiJson json){
        this.store=store;this.sessions=sessions;this.instances=instances;this.admission=admission;this.catalog=catalog;
        this.limits=limits;this.activation=activation;this.json=json;
    }
    /** The authenticated gateway allocates one ID per actual HTTP request; caller metadata grants no authority. */
    @Override public Owner currentCommit(String credentialId,String logicalRequestId,Phase phase){
        transaction();AiJson.uuid(credentialId);AiJson.uuid(logicalRequestId);Objects.requireNonNull(phase);
        // The root/control locks serialize business changes. Observe grants no send permission;
        // activation owns the final pre-commit recheck and PG constraints still enforce the original deadline.
        return current(credentialId,logicalRequestId,phase);
    }
    /** The store verifies the retained Main signature before this atomic real-turn activation. */
    @Override public void confirmTurnCommit(Hold original){activation.activateCommit(original);}
    /** Activation rechecks the frozen preparation, actual turn and task-wide limits before the single send claim. */
    @Override public void requireDispatchCommit(Hold original){activation.requireDispatchCommit(original);}
    private Owner current(String credentialId,String logicalRequestId,Phase phase){
        store.lockInstance();store.jdbc().queryForMap("select instance_id from enterprise_ai_control_state where instance_id=1 for update");
        var rows=store.jdbc().queryForList("""
            select p.*,g.thread_id,g.model_id,g.model_revision,t.version current_task_version,
                e.public_key,c.native_fingerprint,l.sequence lease_sequence,a.hold_id activation_hold_id,
                a.task_version_before,a.task_version_after,
                least(c.native_expires_at,l.expires_at,e.expires_at,s.expires_at,p.runtime_expires_at) deadline
            from enterprise_ai_generation_preparation p
            join enterprise_ai_native_credential c on c.id=p.credential_id
            join enterprise_ai_native_delivery d on d.id=p.delivery_id
            join enterprise_ai_generation g on g.task_id=p.task_id and g.generation=p.generation
            join enterprise_ai_task t on t.id=p.task_id
            join enterprise_ai_desktop_task_owner o on o.task_id=p.task_id
            join enterprise_ai_binding b on b.id=p.binding_id
            join enterprise_ai_binding_lease l on l.id=p.lease_id
            join enterprise_ai_execution_instance e on e.id=p.runtime_execution_instance_id
            join enterprise_ai_desktop_session s on s.ref=p.runtime_session_ref
            left join enterprise_ai_native_turn_activation a on a.task_id=p.task_id and a.generation=p.generation
            cross join enterprise_ai_control_state control
            where c.id=?::uuid and control.instance_id=1
                and c.contract_version='LITELLM_NATIVE_V1' and c.state='ACTIVE' and c.cleanup_state='NOT_REQUESTED'
                and c.native_expires_at>clock_timestamp() and c.protocol='RESPONSES'
                and c.task_id=p.task_id and c.generation=p.generation and c.binding_id=p.binding_id and c.lease_id=p.lease_id
                and c.delivery_id=d.id and d.credential_id=c.id and d.state='CLAIMED' and d.claimed_at is not null
                and d.session_ref=p.runtime_session_ref and d.execution_instance_id=p.runtime_execution_instance_id
                and c.session_ref=p.runtime_session_ref and c.execution_instance_id=p.runtime_execution_instance_id
                and b.task_id=p.task_id and b.generation=p.generation and b.model_id=g.model_id and b.model_revision=g.model_revision and b.purpose='BUSINESS'
                and l.binding_id=b.id and l.task_id=p.task_id and l.generation=p.generation and l.state='LIVE'
                and l.policy_epoch=p.policy_epoch and l.expires_at>clock_timestamp()
                and l.session_ref=p.runtime_session_ref and l.execution_instance_id=p.runtime_execution_instance_id
                and g.session_ref=p.runtime_session_ref and g.execution_instance_id=p.runtime_execution_instance_id
                and e.session_ref=s.ref and e.key_fingerprint=p.runtime_key_fingerprint and e.expires_at>clock_timestamp()
                and o.actor_id=p.runtime_actor_id and s.actor_id=p.runtime_actor_id and s.auth_version=p.runtime_auth_version
                and p.policy_epoch=control.policy_epoch and g.policy_epoch=p.policy_epoch and p.catalog_version=control.catalog_version
                and enterprise_ai_native_execution_key_is_current(c.id)
                and not exists(select 1 from enterprise_ai_billing_model_pause where model_id=g.model_id)
                and not exists(select 1 from enterprise_ai_request where task_id=p.task_id)
                and ((a.hold_id is null and l.sequence=1 and enterprise_ai_prepared_credential_source_is_current(p.binding_id))
                    or (a.hold_id is not null and g.state='RUNNING' and b.state='ACTIVE' and t.state='RUNNING'
                        and t.version=a.task_version_after and g.thread_id=a.native_thread_id and g.native_turn_id=a.native_turn_id))
            for update of g,t,c,b,l
            """,credentialId);
        if(rows.size()!=1)throw denied();var p=rows.getFirst();
        if(!"TRUSTED_MAIN_V1".equals(p.get("admission_profile")))throw denied();
        String task=p.get("task_id").toString();long generation=EnterpriseStore.number(p.get("generation"));
        GatewayAuthenticationTermination.requireOpenCommit(store,task,generation);
        long actor=EnterpriseStore.number(p.get("runtime_actor_id")),auth=EnterpriseStore.number(p.get("runtime_auth_version"));
        var origin=sessions.requireDesktopOriginCommit(actor,auth,p.get("runtime_session_ref").toString());
        instances.requireCurrentProofCommit(actor,auth,origin.reference(),p.get("runtime_execution_instance_id").toString());
        Instant now=Objects.requireNonNull(store.jdbc().queryForObject("select clock_timestamp()",Timestamp.class)).toInstant();
        admission.requireCurrent(new ExecutionRuntimeQualification.Scope(origin.enterpriseId(),actor,auth,origin.reference(),
            p.get("runtime_execution_instance_id").toString(),p.get("runtime_key_fingerprint").toString(),now),p);
        var allowed=catalog.currentCommit(origin);var model=allowed.models().stream().filter(m->m.id().equals(p.get("model_id").toString())).findFirst();
        if(model.isEmpty()||!allowed.policyEpoch().equals(p.get("policy_epoch").toString())||!allowed.catalogVersion().equals(p.get("catalog_version").toString())
            ||!model.get().revision().equals(p.get("model_revision").toString())||!model.get().priceRevision().equals(p.get("price_revision").toString())
            ||!model.get().capabilityDigest().equals(p.get("capability_digest")))throw denied();
        var counters=limits.snapshotCommit(task);
        if(counters.currentGeneration()==null||counters.currentGeneration()!=generation||!Objects.equals(counters.currentThread(),p.get("thread_id"))
            ||!counters.limits().policyRef().equals(p.get("limit_policy_ref")))throw denied();
        var prior=store.jdbc().queryForList("select id,owner from enterprise_ai_native_request_hold where binding_id=?::uuid and logical_request_id=?::uuid for update",p.get("binding_id").toString(),logicalRequestId);
        if(prior.size()>1||prior.isEmpty()&&phase!=Phase.OBSERVE)throw denied();
        String version=p.get("current_task_version").toString();
        Instant deadline=limits.capActiveDeadlineCommit(task,EnterpriseStore.instant(p.get("deadline")));
        Owner retained=prior.isEmpty()?null:json.read(prior.getFirst().get("owner").toString(),Owner.class);
        if(retained!=null){
            // Activation increments the task once. Its first hold keeps the original signed version and deadline.
            if(Objects.equals(prior.getFirst().get("id"),p.get("activation_hold_id")))version=p.get("task_version_before").toString();
            Instant original=Instant.parse(retained.expiresAt());if(original.isAfter(deadline))throw denied();deadline=original;
        }else limits.requireNativeHoldCommit(task,generation);
        if(!deadline.isAfter(now))throw denied();
        var owner=new Owner(p.get("runtime_enterprise_id").toString(),credentialId,logicalRequestId,task,Long.toString(generation),version,
            Long.toString(auth),p.get("policy_epoch").toString(),p.get("binding_id").toString(),p.get("lease_id").toString(),p.get("lease_sequence").toString(),
            origin.reference(),p.get("runtime_execution_instance_id").toString(),null,p.get("thread_id").toString(),p.get("native_fingerprint").toString(),
            p.get("runtime_key_fingerprint").toString(),p.get("public_key").toString(),deadline.toString());
        if(retained!=null&&!owner.equals(retained))throw denied();return owner;
    }
    private static void transaction(){if(!TransactionSynchronizationManager.isActualTransactionActive()||!TransactionSynchronizationManager.isSynchronizationActive())throw new IllegalStateException("Business admission requires the hold owner's short transaction");}
    private static EnterpriseException denied(){return new EnterpriseException("REQUEST_HOLD_BUSINESS_SOURCE_UNAVAILABLE",409,"当前业务归属、授权或原准备来源无法核对");}
}
