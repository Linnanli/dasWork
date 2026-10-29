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
    private final org.dromara.web.enterprise.model.NativeModelPermissionEffectivenessService permissions;
    public NativeBusinessRequestAuthority(EnterpriseStore store,EnterpriseSessions sessions,ExecutionInstanceService instances,
        ExecutionAdmissionPolicy admission,DesktopModelCatalogService catalog,TaskExecutionLimitService limits,
        NativeTurnActivationService activation,AiJson json){
        this(store,sessions,instances,admission,catalog,limits,activation,json,null);
    }
    public NativeBusinessRequestAuthority(EnterpriseStore store,EnterpriseSessions sessions,ExecutionInstanceService instances,
        ExecutionAdmissionPolicy admission,DesktopModelCatalogService catalog,TaskExecutionLimitService limits,
        NativeTurnActivationService activation,AiJson json,org.dromara.web.enterprise.model.NativeModelPermissionEffectivenessService permissions){
        this.store=store;this.sessions=sessions;this.instances=instances;this.admission=admission;this.catalog=catalog;
        this.limits=limits;this.activation=activation;this.json=json;this.permissions=permissions;
    }
    /** The authenticated gateway allocates one ID per actual HTTP request; caller metadata grants no authority. */
    @Override public Owner currentCommit(String credentialId,String logicalRequestId,Phase phase){
        transaction();AiJson.uuid(credentialId);AiJson.uuid(logicalRequestId);Objects.requireNonNull(phase);
        // The root/control locks serialize business changes. Observe grants no send permission;
        // activation owns the final pre-commit recheck and PG constraints still enforce the original deadline.
        return current(credentialId,logicalRequestId,phase,false);
    }
    /** An already claimed candidate may be held only after actual native authentication. */
    @Override public Owner authenticatedObserveCommit(String credentialId,String logicalRequestId){
        transaction();AiJson.uuid(credentialId);AiJson.uuid(logicalRequestId);var observed=current(credentialId,logicalRequestId,Phase.OBSERVE,true);
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization(){
            @Override public void beforeCommit(boolean readOnly){authenticatedSource(credentialId);}
        });return observed;
    }
    /** The store verifies the retained Main signature before this atomic real-turn activation. */
    @Override public void confirmTurnCommit(Hold original){
        activation.activateCommit(original);adoptCommit(original,false);
    }
    /** Only the V2 final admission owner materializes this confirmed fact; no second confirm/claim transaction. */
    void confirmRegisteredTurnCommit(Hold original){
        activation.activateRegisteredCommit(original);adoptCommit(original,true);
    }
    private void adoptCommit(Hold original,boolean finalAdmission){
        var replacements=store.jdbc().queryForList("""
            select r.replaces_credential_id,c.delivery_id,p.runtime_actor_id,u.user_name
            from enterprise_ai_native_credential_replacement r
            join enterprise_ai_native_credential c on c.id=r.replaces_credential_id
            join enterprise_ai_generation_preparation p on p.binding_id=r.binding_id and p.lease_id=r.lease_id
            join sys_user u on u.user_id=p.runtime_actor_id
            where r.credential_id=?::uuid and not exists(select 1 from enterprise_ai_native_credential_adoption a where a.credential_id=r.credential_id)
            """,original.owner().credentialId());
        if(replacements.isEmpty())return;if(replacements.size()!=1)throw denied();var source=replacements.getFirst();
        if(permissions==null)throw denied();
        var candidate=store.jdbc().queryForMap("select native_user_id,route,native_binding from enterprise_ai_native_credential where id=?::uuid",original.owner().credentialId());
        long user=EnterpriseStore.number(candidate.get("native_user_id"));String route=candidate.get("route").toString();
        var binding=json.read(candidate.get("native_binding").toString(),NativeV1Contracts.KeyBinding.class);
        // V2 publishes no result until all DB-only adoption, withdrawal and send facts pass beforeCommit.
        if(finalAdmission)permissions.requireCurrentBeforeCommit(user,route,binding);
        else permissions.requireCurrentCommit(user,route,binding);
        store.jdbc().update("""
            insert into enterprise_ai_native_credential_adoption(credential_id,replaces_credential_id,hold_id,task_id,generation,binding_id,lease_id,lease_sequence,native_key_fingerprint,confirmation_hash)
            values(?::uuid,?::uuid,?::uuid,?::uuid,?,?::uuid,?::uuid,?,?,?)
            """,original.owner().credentialId(),source.get("replaces_credential_id").toString(),original.id(),original.owner().taskId(),
            AiJson.version(original.owner().generation(),false),original.owner().bindingId(),original.owner().leaseId(),AiJson.version(original.owner().leaseSequence(),false),original.owner().nativeKeyFingerprint(),original.confirmationHash());
        new GatewayCredentialRevocationService(store).revokeCommit(source.get("replaces_credential_id").toString(),source.get("delivery_id").toString());
        var actor=new EnterpriseActor(EnterpriseStore.number(source.get("runtime_actor_id")),source.get("user_name").toString(),EnterpriseActor.EMPLOYEE,EnterpriseActor.NORMAL,AiJson.version(original.owner().authVersion(),false),EnterpriseActor.DESKTOP);
        store.audit(actor,"ADOPT_NATIVE_CREDENTIAL","AI_TASK",original.owner().taskId(),null,
            Map.of("holdId",original.id(),"nativeCredentialId",original.owner().credentialId(),"replacesNativeCredentialId",source.get("replaces_credential_id").toString(),"state","ADOPTED"),"Main 签名确认实际原生认证的候选，原子撤销旧 Key 新请求权限");
    }
    /** Activation rechecks the frozen preparation, actual turn and task-wide limits before the single send claim. */
    @Override public void requireDispatchCommit(Hold original){activation.requireDispatchCommit(original);}
    record ReplacementScope(String bindingId,String leaseId,long leaseSequence) { }
    /** Internal preparation only. The signed control owner must separately authenticate its caller; this grants no issue, claim or send permission. */
    ReplacementScope requireReplacementSourceCommit(String credentialId,long expectedLeaseSequence){
        transaction();AiJson.uuid(credentialId);if(expectedLeaseSequence<1)throw AiJson.invalid();
        var p=currentSource(credentialId);
        if(p.get("activation_hold_id")==null||EnterpriseStore.number(p.get("lease_sequence"))!=expectedLeaseSequence
            ||Boolean.TRUE.equals(store.jdbc().queryForObject("select enterprise_ai_native_generation_is_fenced(?::uuid,?)",Boolean.class,
                p.get("task_id").toString(),EnterpriseStore.number(p.get("generation")))))throw denied();
        Instant now=Objects.requireNonNull(store.jdbc().queryForObject("select clock_timestamp()",Timestamp.class)).toInstant();
        if(!limits.capActiveDeadlineCommit(p.get("task_id").toString(),EnterpriseStore.instant(p.get("deadline"))).isAfter(now))throw denied();
        return new ReplacementScope(p.get("binding_id").toString(),p.get("lease_id").toString(),expectedLeaseSequence);
    }
    private Map<String,Object> currentSource(String credentialId){return currentSource(credentialId,false);}
    private Map<String,Object> currentSource(String credentialId,boolean authenticatedCandidate){return currentSource(credentialId,authenticatedCandidate,false);}
    private Map<String,Object> currentSource(String credentialId,boolean authenticatedCandidate,boolean sentRequest){
        store.lockInstance();
        // Renewal also reaches this exact-ID scope outside the hold store. Bound planning for its transaction too.
        store.jdbc().execute("set local join_collapse_limit=1");
        store.jdbc().queryForMap("select instance_id from enterprise_ai_control_state where instance_id=1 for update");
        var rows=store.jdbc().queryForList("""
            select p.*,g.thread_id,g.model_id,g.model_revision,t.version current_task_version,
                e.public_key,c.native_fingerprint,l.sequence lease_sequence,a.hold_id activation_hold_id,
                a.task_version_before,a.task_version_after,
                least(case when ? then 'infinity'::timestamptz else c.native_expires_at end,l.expires_at,e.expires_at,s.expires_at,p.runtime_expires_at) deadline,
                least(e.expires_at,s.expires_at,p.runtime_expires_at) authority_deadline
            from enterprise_ai_generation_preparation p
            join enterprise_ai_native_credential c on c.task_id=p.task_id and c.generation=p.generation
            join enterprise_ai_native_delivery d on d.id=c.delivery_id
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
                and ((c.id=p.credential_id and not exists(select 1 from enterprise_ai_native_credential_adoption x where x.replaces_credential_id=c.id))
                    or exists(select 1 from enterprise_ai_native_credential_adoption x where x.credential_id=c.id and x.binding_id=p.binding_id and x.lease_id=p.lease_id and enterprise_ai_native_adopted_key_is_current(c.id))
                    or (? and exists(select 1 from enterprise_ai_native_credential_replacement r where r.credential_id=c.id
                        and r.binding_id=p.binding_id and r.lease_id=p.lease_id and enterprise_ai_native_claimed_candidate_is_current(c.id)))
                    or (? and (c.id=p.credential_id or exists(select 1 from enterprise_ai_native_credential_replacement r
                        where r.credential_id=c.id and r.binding_id=p.binding_id and r.lease_id=p.lease_id))))
                and c.contract_version='LITELLM_NATIVE_V1' and c.protocol='RESPONSES'
                and ((c.state='ACTIVE' and c.cleanup_state='NOT_REQUESTED') or (? and c.state='REVOKED'
                    and exists(select 1 from enterprise_ai_native_credential_adoption x where x.replaces_credential_id=c.id)))
                and (? or c.native_expires_at>clock_timestamp())
                and c.task_id=p.task_id and c.generation=p.generation and c.binding_id=p.binding_id and c.lease_id=p.lease_id
                and c.delivery_id=d.id and d.credential_id=c.id and d.claimed_at is not null
                and (d.state='CLAIMED' or (? and d.state='INVALIDATED' and c.state='REVOKED'
                    and exists(select 1 from enterprise_ai_native_credential_adoption x where x.replaces_credential_id=c.id)))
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
                and ((a.hold_id is null and l.sequence=1 and enterprise_ai_prepared_credential_source_is_current(p.binding_id))
                    or (a.hold_id is not null and g.state='RUNNING' and b.state='ACTIVE' and t.state='RUNNING'
                        and t.version=a.task_version_after and g.thread_id=a.native_thread_id and g.native_turn_id=a.native_turn_id))
            for update of g,t,c,b,l
            """,sentRequest,credentialId,authenticatedCandidate,sentRequest,sentRequest,sentRequest,sentRequest);
        if(rows.size()!=1)throw denied();var p=rows.getFirst();
        if(!"TRUSTED_MAIN_V1".equals(p.get("admission_profile")))throw denied();
        String task=p.get("task_id").toString();long generation=EnterpriseStore.number(p.get("generation"));
        GatewayAuthenticationTermination.requireOpenCommit(store,task,generation);
        long actor=EnterpriseStore.number(p.get("runtime_actor_id")),auth=EnterpriseStore.number(p.get("runtime_auth_version"));
        var origin=sessions.requireDesktopOriginCommit(actor,auth,p.get("runtime_session_ref").toString());
        instances.requireCurrentProofCommit(actor,auth,origin.reference(),p.get("runtime_execution_instance_id").toString());
        Instant now=Objects.requireNonNull(store.jdbc().queryForObject("select clock_timestamp()",Timestamp.class)).toInstant();
        admission.requireCurrent(new ExecutionAdmissionPolicy.Scope(origin.enterpriseId(),actor,auth,origin.reference(),
            p.get("runtime_execution_instance_id").toString(),p.get("runtime_key_fingerprint").toString(),now),p);
        var allowed=catalog.currentCommit(origin);var model=allowed.models().stream().filter(m->m.id().equals(p.get("model_id").toString())).findFirst();
        if(model.isEmpty()||!allowed.policyEpoch().equals(p.get("policy_epoch").toString())||!allowed.catalogVersion().equals(p.get("catalog_version").toString())
            ||!model.get().revision().equals(p.get("model_revision").toString())||!model.get().priceRevision().equals(p.get("price_revision").toString())
            ||!model.get().capabilityDigest().equals(p.get("capability_digest")))throw denied();
        var counters=limits.snapshotCommit(task);
        if(counters.currentGeneration()==null||counters.currentGeneration()!=generation||!Objects.equals(counters.currentThread(),p.get("thread_id"))
            ||!counters.limits().policyRef().equals(p.get("limit_policy_ref")))throw denied();
        return p;
    }
    /** V2 continuation observation: exact sent source, session and original clock only; no model catalog or permission tree. */
    NativeRequestAdmissionStore.ExecutionDeadline registeredExecutionDeadlineCommit(Hold original){
        transaction();var owner=original.owner();long generation=AiJson.version(owner.generation(),false);
        var rows=store.jdbc().queryForList("""
            select p.*,g.thread_id,g.model_id,g.model_revision,e.public_key,c.native_fingerprint,l.sequence lease_sequence,
                least(l.expires_at,e.expires_at,s.expires_at,p.runtime_expires_at) deadline,
                least(e.expires_at,s.expires_at,p.runtime_expires_at) authority_deadline,clock_timestamp() checked_at
            from enterprise_ai_generation_preparation p
            join enterprise_ai_native_credential c on c.task_id=p.task_id and c.generation=p.generation
            join enterprise_ai_native_delivery d on d.id=c.delivery_id and d.credential_id=c.id and d.claimed_at is not null
            join enterprise_ai_generation g on g.task_id=p.task_id and g.generation=p.generation
            join enterprise_ai_task t on t.id=p.task_id
            join enterprise_ai_desktop_task_owner o on o.task_id=p.task_id
            join enterprise_ai_binding b on b.id=p.binding_id
            join enterprise_ai_binding_lease l on l.id=p.lease_id
            join enterprise_ai_execution_instance e on e.id=p.runtime_execution_instance_id
            join enterprise_ai_desktop_session s on s.ref=p.runtime_session_ref
            join enterprise_ai_native_turn_activation a on a.task_id=p.task_id and a.generation=p.generation
            cross join enterprise_ai_control_state control
            where c.id=?::uuid and control.instance_id=1 and c.contract_version='LITELLM_NATIVE_V1' and c.protocol='RESPONSES'
                and (c.id=p.credential_id or exists(select 1 from enterprise_ai_native_credential_adoption x
                    where x.credential_id=c.id and x.binding_id=p.binding_id and x.lease_id=p.lease_id))
                and ((c.state='ACTIVE' and c.cleanup_state='NOT_REQUESTED' and d.state='CLAIMED')
                    or (c.state='REVOKED' and d.state='INVALIDATED' and exists(select 1 from enterprise_ai_native_credential_adoption x
                        where x.replaces_credential_id=c.id)))
                and c.binding_id=p.binding_id and c.lease_id=p.lease_id
                and c.session_ref=p.runtime_session_ref and c.execution_instance_id=p.runtime_execution_instance_id
                and d.session_ref=p.runtime_session_ref and d.execution_instance_id=p.runtime_execution_instance_id
                and b.task_id=p.task_id and b.generation=p.generation and b.model_id=g.model_id and b.model_revision=g.model_revision
                and b.purpose='BUSINESS' and b.state='ACTIVE'
                and l.binding_id=b.id and l.task_id=p.task_id and l.generation=p.generation and l.state='LIVE'
                and l.policy_epoch=p.policy_epoch and l.expires_at>clock_timestamp()
                and l.session_ref=p.runtime_session_ref and l.execution_instance_id=p.runtime_execution_instance_id
                and g.session_ref=p.runtime_session_ref and g.execution_instance_id=p.runtime_execution_instance_id
                and e.session_ref=s.ref and e.key_fingerprint=p.runtime_key_fingerprint and e.expires_at>clock_timestamp()
                and o.actor_id=p.runtime_actor_id and s.actor_id=p.runtime_actor_id and s.auth_version=p.runtime_auth_version
                and p.policy_epoch=control.policy_epoch and g.policy_epoch=p.policy_epoch and p.catalog_version=control.catalog_version
                and g.state='RUNNING' and t.state='RUNNING' and t.version=a.task_version_after
                and g.thread_id=a.native_thread_id and g.native_turn_id=a.native_turn_id
                and not enterprise_ai_native_generation_is_fenced(p.task_id,p.generation)
                and not enterprise_ai_native_authentication_is_terminated(p.task_id,p.generation)
                and exists(select 1 from enterprise_ai_native_turn_activation first_turn where first_turn.task_id=p.task_id
                    and first_turn.generation=p.generation and first_turn.native_thread_id=g.thread_id and first_turn.native_turn_id=?
                    union all select 1 from enterprise_ai_goal_turn_activation goal_turn where goal_turn.task_id=p.task_id
                        and goal_turn.generation=p.generation and goal_turn.native_thread_id=g.thread_id and goal_turn.native_turn_id=?)
            """,owner.credentialId(),original.nativeTurnId(),original.nativeTurnId());
        if(rows.size()!=1)throw denied();var p=rows.getFirst();
        if(!Objects.equals(p.get("task_id").toString(),owner.taskId())||EnterpriseStore.number(p.get("generation"))!=generation
            ||!Objects.equals(p.get("binding_id").toString(),owner.bindingId())||!Objects.equals(p.get("lease_id").toString(),owner.leaseId())
            ||!Objects.equals(p.get("runtime_session_ref").toString(),owner.sessionRef())||!Objects.equals(p.get("runtime_execution_instance_id").toString(),owner.executionInstanceId())
            ||!Objects.equals(p.get("thread_id"),owner.nativeThreadId())||!Objects.equals(p.get("native_fingerprint"),owner.nativeKeyFingerprint())
            ||!Objects.equals(p.get("runtime_key_fingerprint"),owner.proofKeyFingerprint())||!Objects.equals(p.get("public_key"),owner.publicKey())
            ||!Objects.equals(p.get("policy_epoch").toString(),owner.policyEpoch())||!Objects.equals(p.get("runtime_auth_version").toString(),owner.authVersion()))throw denied();
        long actor=EnterpriseStore.number(p.get("runtime_actor_id")),auth=EnterpriseStore.number(p.get("runtime_auth_version"));
        var origin=sessions.readDesktopOriginCommit(actor,auth,owner.sessionRef());if(!origin.enterpriseId().equals(owner.enterpriseId()))throw denied();
        admission.requireCurrent(new ExecutionAdmissionPolicy.Scope(origin.enterpriseId(),actor,auth,origin.reference(),owner.executionInstanceId(),
            owner.proofKeyFingerprint(),EnterpriseStore.instant(p.get("checked_at"))),p);
        long sequence=sentLeaseSequenceCommit(original,p);
        Instant ceiling=limits.readActiveDeadlineCommit(owner.taskId(),generation,owner.nativeThreadId(),p.get("limit_policy_ref").toString(),EnterpriseStore.instant(p.get("authority_deadline")));
        Instant expires=EnterpriseStore.instant(p.get("deadline"));if(ceiling.isBefore(expires))expires=ceiling;
        Instant observed=Objects.requireNonNull(store.jdbc().queryForObject("select clock_timestamp()",Timestamp.class)).toInstant();
        if(!expires.isAfter(observed)||!ceiling.isAfter(observed))throw denied();
        return new NativeRequestAdmissionStore.ExecutionDeadline(2,"NATIVE_SENT_REQUEST_EXECUTION_DEADLINE_V2",original.id(),original.ownerHash(),original.confirmationHash(),
            Long.toString(sequence),observed,expires,ceiling,false);
    }
    /** A signed renewal may extend only the already authenticated and irreversibly sent HTTP request. */
    @Override public ExecutionDeadline executionDeadlineCommit(Hold original){
        transaction();var owner=original.owner();var p=currentSource(owner.credentialId(),false,true);
        if(!Objects.equals(p.get("task_id").toString(),owner.taskId())||!Objects.equals(p.get("generation").toString(),owner.generation())
            ||!Objects.equals(p.get("binding_id").toString(),owner.bindingId())||!Objects.equals(p.get("lease_id").toString(),owner.leaseId())
            ||!Objects.equals(p.get("runtime_session_ref").toString(),owner.sessionRef())||!Objects.equals(p.get("runtime_execution_instance_id").toString(),owner.executionInstanceId())
            ||!Objects.equals(p.get("thread_id"),owner.nativeThreadId())||!Objects.equals(p.get("native_fingerprint"),owner.nativeKeyFingerprint())
            ||!Boolean.TRUE.equals(store.jdbc().queryForObject("""
                select exists(select 1 from enterprise_ai_native_turn_activation where task_id=?::uuid and generation=?
                    and native_thread_id=? and native_turn_id=?
                    union all select 1 from enterprise_ai_goal_turn_activation where task_id=?::uuid and generation=?
                        and native_thread_id=? and native_turn_id=?)
                """,Boolean.class,owner.taskId(),AiJson.version(owner.generation(),false),owner.nativeThreadId(),original.nativeTurnId(),
                    owner.taskId(),AiJson.version(owner.generation(),false),owner.nativeThreadId(),original.nativeTurnId())))throw denied();
        long sequence=sentLeaseSequenceCommit(original,p);
        Instant ceiling=limits.capActiveDeadlineCommit(owner.taskId(),EnterpriseStore.instant(p.get("authority_deadline")));
        // Both deadlines share the same frozen task clock under the original control locks.
        // Cap once, then retain the earlier lease/source deadline; no second counter snapshot is needed.
        Instant expires=EnterpriseStore.instant(p.get("deadline"));if(ceiling.isBefore(expires))expires=ceiling;
        Instant observed=Objects.requireNonNull(store.jdbc().queryForObject("select clock_timestamp()",Timestamp.class)).toInstant();
        if(!expires.isAfter(observed)||!ceiling.isAfter(observed))throw denied();
        return new ExecutionDeadline(1,"NATIVE_SENT_REQUEST_EXECUTION_DEADLINE_V1",original.id(),original.ownerHash(),original.confirmationHash(),
            Long.toString(sequence),observed,expires,ceiling,false);
    }
    /** Same original signed-renewal evidence for both protocols; a raw lease advance cannot extend either observation. */
    private long sentLeaseSequenceCommit(Hold original,Map<String,Object> p){
        var owner=original.owner();long sequence=EnterpriseStore.number(p.get("lease_sequence")),before=AiJson.version(owner.leaseSequence(),false);
        if(sequence<before)throw denied();
        if(sequence>before&&!Boolean.TRUE.equals(store.jdbc().queryForObject("""
            select exists(select 1 from enterprise_ai_credential_replacement_receipt r
                join enterprise_ai_credential_replacement_challenge c using(operation_id)
                join enterprise_ai_binding_lease l on l.id=r.lease_id
                where r.state='ACCEPTED' and r.lease_id=?::uuid and r.lease_sequence_after=? and r.lease_expires_at=l.expires_at
                    and c.task_id=?::uuid and c.generation=? and c.preparation_operation_id=?::uuid
                    and c.session_ref=?::uuid and c.execution_instance_id=?::uuid)
            """,Boolean.class,owner.leaseId(),sequence,owner.taskId(),AiJson.version(owner.generation(),false),p.get("operation_id").toString(),owner.sessionRef(),owner.executionInstanceId())))throw denied();
        return sequence;
    }
    private Map<String,Object> authenticatedSource(String credentialId){
        // Only actual native authentication (or its retained signed confirmation) opens the claimed candidate branch.
        // Its deadline comes from the candidate; the original Key still must not have been explicitly withdrawn.
        return currentSource(credentialId,true);
    }
    private Owner current(String credentialId,String logicalRequestId,Phase phase,boolean authenticated){
        // Confirmation is still signature checked by the store. A candidate needs a retained actual post-auth request first.
        boolean candidateConfirmation=phase==Phase.CONFIRM&&Boolean.TRUE.equals(store.jdbc().queryForObject("""
            select exists(select 1 from enterprise_ai_native_authenticated_request f join enterprise_ai_native_credential_replacement r on r.credential_id=f.credential_id
                where f.credential_id=?::uuid and f.logical_request_id=?::uuid)
            """,Boolean.class,credentialId,logicalRequestId));
        var p=authenticated||candidateConfirmation?authenticatedSource(credentialId):currentSource(credentialId);
        String task=p.get("task_id").toString();long generation=EnterpriseStore.number(p.get("generation"));
        long auth=EnterpriseStore.number(p.get("runtime_auth_version"));
        Instant now=Objects.requireNonNull(store.jdbc().queryForObject("select clock_timestamp()",Timestamp.class)).toInstant();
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
            p.get("runtime_session_ref").toString(),p.get("runtime_execution_instance_id").toString(),null,p.get("thread_id").toString(),p.get("native_fingerprint").toString(),
            p.get("runtime_key_fingerprint").toString(),p.get("public_key").toString(),deadline.toString());
        if(retained!=null&&!owner.equals(retained))throw denied();return owner;
    }
    private static void transaction(){if(!TransactionSynchronizationManager.isActualTransactionActive()||!TransactionSynchronizationManager.isSynchronizationActive())throw new IllegalStateException("Business admission requires the hold owner's short transaction");}
    private static EnterpriseException denied(){return new EnterpriseException("REQUEST_HOLD_BUSINESS_SOURCE_UNAVAILABLE",409,"当前业务归属、授权或原准备来源无法核对");}
}
