package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.execution.HistoricalTaskExecutionLimitFixture;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import java.time.Instant;
import java.util.*;
import static org.dromara.web.enterprise.gateway.GatewayRequestHoldStore.*;

import org.dromara.web.enterprise.gateway.NativeRequestAdmissionStore.Result;
import org.dromara.web.enterprise.gateway.NativeRequestAdmissionStore.ExecutionDeadline;
import static org.dromara.web.enterprise.gateway.NativeRequestAdmissionStore.PROFILE;

/** Test-only historical admission producer; original reads, cancellation, completion and deadlines use production. */
public final class HistoricalNativeRequestAdmissionFixture {
    private final EnterpriseStore store;private final AiJson json;private final GatewayServiceIdentity identities;
    private final HistoricalTaskExecutionLimitFixture limits;private final HistoricalNativeBusinessRequestAuthorityFixture authority;
    private final NativeRequestAdmissionStore current;
    public HistoricalNativeRequestAdmissionFixture(EnterpriseStore store,AiJson json,GatewayServiceIdentity identities,
        HistoricalTaskExecutionLimitFixture limits,HistoricalNativeBusinessRequestAuthorityFixture authority){
        this.store=store;this.json=json;this.identities=identities;this.limits=limits;this.authority=authority;
        this.current=new NativeRequestAdmissionStore(store,json,identities,authority.currentAuthority());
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
    NativeRequestAdmissionStore currentStore(){return current;}
    public Result get(GatewayServiceIdentity.Principal principal,String id){return current.get(principal,id);}
    public Result cancel(GatewayServiceIdentity.Principal principal,String id){return current.cancel(principal,id);}
    public Result finish(GatewayServiceIdentity.Principal principal,String id,boolean transportFinished){return current.finish(principal,id,transportFinished);}
    public ExecutionDeadline executionDeadline(GatewayServiceIdentity.Principal principal,String id){return current.executionDeadline(principal,id);}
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
