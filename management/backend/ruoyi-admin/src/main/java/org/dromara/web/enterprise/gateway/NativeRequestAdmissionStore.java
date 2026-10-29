package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.execution.TaskExecutionLimitService;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import java.time.Instant;
import java.util.*;
import static org.dromara.web.enterprise.gateway.GatewayRequestHoldStore.*;

/** V2 final business transaction; only its versioned gateway route can return the original send opportunity. */
public final class NativeRequestAdmissionStore {
    public static final String PROFILE="NATIVE_REQUEST_ATOMIC_ADMISSION_V2";
    /** Only the original committing call may return true; persisted/query results never recover that opportunity. */
    public record Result(String profile,String registrationId,Hold original,boolean maySend) { }
    /** Current observation only; it cannot renew a lease or recover an already committed send opportunity. */
    public record ExecutionDeadline(int schemaVersion,String profile,String registrationId,String ownerHash,String confirmationHash,
        String leaseSequence,Instant observedAt,Instant expiresAt,Instant authorityExpiresAt,boolean maySend) { }
    private final EnterpriseStore store;private final AiJson json;private final GatewayServiceIdentity identities;
    private final TaskExecutionLimitService limits;private final NativeBusinessRequestAuthority authority;
    private final GatewayRequestHoldStore lifecycle;
    public NativeRequestAdmissionStore(EnterpriseStore store,AiJson json,GatewayServiceIdentity identities,
        TaskExecutionLimitService limits,NativeBusinessRequestAuthority authority){
        this.store=store;this.json=json;this.identities=identities;this.limits=limits;this.authority=authority;
        this.lifecycle=new GatewayRequestHoldStore(store,json,identities);
    }
    /** Main proof, current business checks, count, activation, candidate adoption/revocation and send occupancy commit once. */
    public Result admit(GatewayServiceIdentity.Principal principal,String id){
        outside();AiJson.uuid(id);return store.tx(()->{
            lock();identities.require(principal);var registration=registration(id);owned(registration,principal);
            if(admitted(id))return result(id,false);
            if(!"PROVED".equals(registration.get("state"))||!Boolean.TRUE.equals(store.jdbc().queryForObject(
                "select expires_at>clock_timestamp() from enterprise_ai_native_request_registration where id=?::uuid",Boolean.class,id)))throw unavailable();
            String task=registration.get("task_id").toString();long generation=EnterpriseStore.number(registration.get("generation"));
            GatewayAuthenticationTermination.requireOpenCommit(store,task,generation);
            if(Boolean.TRUE.equals(store.jdbc().queryForObject("select enterprise_ai_native_generation_is_fenced(?::uuid,?)",Boolean.class,task,generation)))throw unavailable();
            limits.requireNativeHoldCommit(task,generation);
            store.jdbc().update("""
                insert into enterprise_ai_native_request_admission(registration_id,hold_id,confirmation_hash)
                select id,id,confirmation_hash from enterprise_ai_native_request_registration where id=?::uuid
                """,id);
            store.jdbc().update("""
                insert into enterprise_ai_native_request_hold(id,service_id,gateway_id,credential_id,logical_request_id,binding_id,lease_id,task_id,generation,
                    native_thread_id,native_turn_id,request_digest,owner,owner_hash,nonce,issued_at,expires_at)
                select id,service_id,gateway_id,credential_id,logical_request_id,binding_id,lease_id,task_id,generation,
                    native_thread_id,native_turn_id,request_digest,owner,owner_hash,nonce,issued_at,expires_at
                from enterprise_ai_native_request_registration where id=?::uuid
                """,id);
            store.jdbc().update("""
                insert into enterprise_ai_native_authenticated_request(hold_id,service_id,gateway_id,credential_id,logical_request_id,
                    native_key_fingerprint,native_thread_id,native_turn_id,request_digest,owner_hash)
                select id,service_id,gateway_id,credential_id,logical_request_id,owner->>'nativeKeyFingerprint',native_thread_id,native_turn_id,request_digest,owner_hash
                from enterprise_ai_native_request_registration where id=?::uuid
                """,id);
            if(store.jdbc().update("""
                update enterprise_ai_native_request_hold h set state='CONFIRMED',confirmation_hash=r.confirmation_hash,
                    confirmed_at=clock_timestamp(),version=h.version+1
                from enterprise_ai_native_request_registration r where h.id=?::uuid and r.id=h.id
                    and h.state='HELD' and h.expires_at>clock_timestamp()
                """,id)!=1)throw unavailable();
            authority.confirmRegisteredTurnCommit(hold(id));
            if(store.jdbc().update("""
                update enterprise_ai_native_request_hold set state='SEND_CLAIMED',send_claimed_at=clock_timestamp(),version=version+1
                where id=?::uuid and state='CONFIRMED' and expires_at>clock_timestamp()
                """,id)!=1)throw unavailable();
            var actor=store.jdbc().queryForMap("select u.user_id,u.user_name,u.auth_version from enterprise_ai_desktop_task_owner o join sys_user u on u.user_id=o.actor_id where o.task_id=?::uuid",task);
            store.audit(new EnterpriseActor(EnterpriseStore.number(actor.get("user_id")),actor.get("user_name").toString(),EnterpriseActor.EMPLOYEE,
                    EnterpriseActor.NORMAL,EnterpriseStore.number(actor.get("auth_version")),EnterpriseActor.DESKTOP),
                "ADMIT_NATIVE_REQUEST","AI_TASK",task,null,Map.of("registrationId",id,"holdId",id,"state","SEND_CLAIMED"),"Main 原证明与业务计次、激活、候选采用及发送占用原子提交");
            return result(id,true);
        });
    }
    /** Recover the original state, including an unresolved committed send. Never returns another opportunity. */
    public Result get(GatewayServiceIdentity.Principal principal,String id){
        outside();AiJson.uuid(id);return store.tx(()->{identities.require(principal);var registration=registration(id,false);owned(registration,principal);return result(id,false);});
    }
    /** Serialize pending cancellation with final admission; an admitted send retains its call and becomes UNKNOWN. */
    public Result cancel(GatewayServiceIdentity.Principal principal,String id){
        outside();AiJson.uuid(id);return store.tx(()->{
            lock();identities.require(principal);var registration=registration(id);owned(registration,principal);
            if(admitted(id))lifecycle.cancelCommit(principal,id);
            else if(Set.of("REGISTERED","PROVED").contains(registration.get("state")))store.jdbc().update(
                "update enterprise_ai_native_request_registration set state='CANCELLED',version=version+1 where id=?::uuid",id);
            return result(id,false);
        });
    }
    /** Reuse the original transport completion/UNKNOWN ledger without charging or granting another send. */
    public Result finish(GatewayServiceIdentity.Principal principal,String id,boolean transportFinished){
        var original=get(principal,id);if(original.original()==null)throw unavailable();
        lifecycle.finish(principal,id,transportFinished);return get(principal,id);
    }
    /** Observe only this authenticated V2 send; ordinary reads do not acquire business root/control/request locks. */
    public ExecutionDeadline executionDeadline(GatewayServiceIdentity.Principal principal,String id){
        outside();AiJson.uuid(id);return store.tx(()->{
            store.jdbc().execute("set local join_collapse_limit=1");
            identities.require(principal);var registration=registration(id,false);owned(registration,principal);
            var rows=store.jdbc().queryForList("""
                select h.* from enterprise_ai_native_request_admission a
                join enterprise_ai_native_request_registration r on r.id=a.registration_id
                join enterprise_ai_native_request_hold h on h.id=a.hold_id
                join enterprise_ai_native_authenticated_request n on n.hold_id=h.id
                where a.registration_id=?::uuid and r.state='PROVED' and h.state='SEND_CLAIMED'
                    and r.confirmation_hash=a.confirmation_hash and h.confirmation_hash=a.confirmation_hash
                    and n.service_id=h.service_id and n.gateway_id=h.gateway_id and n.owner_hash=h.owner_hash
                    and n.credential_id=h.credential_id and n.logical_request_id=h.logical_request_id
                    and n.native_thread_id=h.native_thread_id and n.native_turn_id=h.native_turn_id and n.request_digest=h.request_digest
                """,id);
            if(rows.size()!=1||authority==null)throw unavailable();
            return authority.registeredExecutionDeadlineCommit(hold(rows.getFirst()));
        });
    }
    private Result result(String id,boolean maySend){return new Result(PROFILE,id,admitted(id)?hold(id):null,maySend);}
    private boolean admitted(String id){return Boolean.TRUE.equals(store.jdbc().queryForObject("select exists(select 1 from enterprise_ai_native_request_admission where registration_id=?::uuid)",Boolean.class,id));}
    private Map<String,Object> registration(String id){return registration(id,true);}
    private Map<String,Object> registration(String id,boolean locked){
        var rows=store.jdbc().queryForList("select * from enterprise_ai_native_request_registration where id=?::uuid"+(locked?" for update":""),id);
        if(rows.size()!=1)throw new EnterpriseException("NOT_FOUND",404,"原请求登记不存在");return rows.getFirst();
    }
    private Hold hold(String id){
        var r=store.jdbc().queryForMap("select * from enterprise_ai_native_request_hold where id=?::uuid",id);
        return hold(r);
    }
    private Hold hold(Map<String,Object> r){
        return new Hold(r.get("id").toString(),r.get("service_id").toString(),r.get("gateway_id").toString(),json.read(r.get("owner").toString(),Owner.class),
            r.get("native_turn_id").toString(),r.get("request_digest").toString(),r.get("owner_hash").toString(),r.get("nonce").toString(),
            EnterpriseStore.instant(r.get("issued_at")),EnterpriseStore.instant(r.get("expires_at")),r.get("state").toString(),EnterpriseStore.number(r.get("version")),
            Objects.toString(r.get("confirmation_hash"),null),r.get("send_claimed_at")==null?null:EnterpriseStore.instant(r.get("send_claimed_at")));
    }
    private static void owned(Map<String,Object> registration,GatewayServiceIdentity.Principal principal){
        if(!principal.id().equals(registration.get("service_id"))||!principal.gatewayId().equals(registration.get("gateway_id")))throw new EnterpriseException("NOT_FOUND",404,"原请求登记不存在");
    }
    private void lock(){store.lockInstance();store.jdbc().execute("set local join_collapse_limit=1");store.jdbc().queryForMap("select instance_id from enterprise_ai_control_state where instance_id=1 for update");}
    private static void outside(){if(TransactionSynchronizationManager.isActualTransactionActive())throw new IllegalStateException("Final admission commits its own short transaction");}
    private static EnterpriseException unavailable(){return new EnterpriseException("NATIVE_REQUEST_ADMISSION_UNAVAILABLE",409,"原请求证明、最终准入或发送状态不可用");}
}
