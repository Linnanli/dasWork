package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.AiJson;
import java.time.Instant;
import java.util.*;

/** PG-clock temporal ownership. The admission/execution owner must separately establish current identity, permission and runtime qualification. */
public final class GatewayBindingLeaseService {
    public record Lease(String id,String bindingId,String taskId,long generation,String sessionRef,String executionInstanceId,long policyEpoch,long sequence,Instant issuedAt,Instant renewedAt,Instant expiresAt,String state) { }
    private final EnterpriseStore store;
    public GatewayBindingLeaseService(EnterpriseStore store){this.store=store;}
    /** Internal authorized task owner only. This operation accepts no client clock or owner metadata and grants no dispatch permission. */
    public Lease issue(String bindingId,String leaseId) {
        AiJson.uuid(bindingId);AiJson.uuid(leaseId);
        return store.tx(()-> {control();var context=context(bindingId,true);
            var prior=store.jdbc().queryForList("select *,expires_at>clock_timestamp() fresh from enterprise_ai_binding_lease where binding_id=?::uuid for update",bindingId);
            if(!prior.isEmpty()){if(!leaseId.equals(prior.getFirst().get("id").toString()))throw conflict();requireLive(prior.getFirst());return lease(prior.getFirst());}
            store.jdbc().update("""
                with moment as materialized (select clock_timestamp() now)
                insert into enterprise_ai_binding_lease(id,binding_id,task_id,generation,session_ref,execution_instance_id,policy_epoch,issued_at,renewed_at,expires_at)
                select ?::uuid,?::uuid,?::uuid,?,?::uuid,?::uuid,?,now,now,now+interval '300 seconds' from moment
                """,leaseId,bindingId,context.get("task_id").toString(),context.get("generation"),context.get("session_ref").toString(),context.get("execution_instance_id").toString(),context.get("current_policy_epoch"));
            event(leaseId,"ISSUED");return lease(row(leaseId));});
    }
    /** Expected sequence is a compare-and-set. Renewal cannot re-open an expired/revoked lease or change its owner. */
    public Lease renew(String leaseId,long expectedSequence) {
        AiJson.uuid(leaseId);if(expectedSequence<1)throw AiJson.invalid();
        return store.tx(()->{control();var current=row(leaseId);if("PREPARED".equals(context(current.get("binding_id").toString(),true).get("generation_state")))throw stale();requireLive(current);
            if(number(current,"sequence")!=expectedSequence)throw stale();
            requireRenewalWindowCommit(leaseId);
            if(store.jdbc().update("""
                with moment as materialized (select clock_timestamp() now)
                update enterprise_ai_binding_lease l set sequence=sequence+1,renewed_at=moment.now,expires_at=moment.now+interval '300 seconds',policy_epoch=c.policy_epoch
                from moment,enterprise_ai_control_state c where l.id=?::uuid and l.sequence=? and l.state='LIVE' and l.expires_at>moment.now and c.instance_id=1
                """,leaseId,expectedSequence)!=1)throw stale();event(leaseId,"RENEWED");return lease(row(leaseId));});
    }
    /** Revocation commits before asynchronous Key deletion. Replays preserve original expiry and transition history. */
    public Lease revoke(String leaseId) {
        AiJson.uuid(leaseId);return store.tx(()->{control();var current=row(leaseId);if("LIVE".equals(current.get("state"))){
            store.jdbc().update("update enterprise_ai_binding_lease set state='REVOKED',revoked_at=clock_timestamp(),sequence=sequence+1 where id=?::uuid",leaseId);event(leaseId,"REVOKED");}return lease(row(leaseId));});
    }
    /** Marks elapsed time, never reconstructs a new lease on the original binding. */
    public Lease expire(String leaseId) {
        AiJson.uuid(leaseId);return store.tx(()->{control();var current=row(leaseId);
            if("LIVE".equals(current.get("state"))){if(Boolean.TRUE.equals(current.get("fresh")))throw stale();store.jdbc().update("update enterprise_ai_binding_lease set state='EXPIRED',sequence=sequence+1 where id=?::uuid",leaseId);event(leaseId,"EXPIRED");}return lease(row(leaseId));});
    }
    /** Admission and dispatch invoke this inside their transaction; matching a lease reference is only a necessary temporal condition. */
    public Lease requireCurrent(String leaseId,String bindingId,String sessionRef,String executionInstanceId) {
        return require(leaseId,bindingId,sessionRef,executionInstanceId,false);
    }
    /** Issuance preparation may own a PENDING binding; this never admits or dispatches a model request. */
    public Lease requirePreparing(String leaseId,String bindingId,String sessionRef,String executionInstanceId) {
        return require(leaseId,bindingId,sessionRef,executionInstanceId,true);
    }
    private Lease require(String leaseId,String bindingId,String sessionRef,String executionInstanceId,boolean preparing) {
        AiJson.uuid(leaseId);AiJson.uuid(bindingId);AiJson.uuid(sessionRef);AiJson.uuid(executionInstanceId);
        if(!org.springframework.transaction.support.TransactionSynchronizationManager.isActualTransactionActive())throw new IllegalStateException("Binding lease access requires a short transaction");
        control();var current=row(leaseId);context(bindingId,preparing);requireLive(current);
        if(!bindingId.equals(current.get("binding_id").toString()) || !sessionRef.equals(current.get("session_ref").toString()) || !executionInstanceId.equals(current.get("execution_instance_id").toString()))throw stale();return lease(current);
    }
    public Lease get(String leaseId){AiJson.uuid(leaseId);return store.tx(()->{control();return lease(row(leaseId));});}
    /** The caller holds the shared control locks; pending old-sequence sends must settle before renewal. */
    void requireRenewalWindowCommit(String leaseId){
        if(!org.springframework.transaction.support.TransactionSynchronizationManager.isActualTransactionActive())throw new IllegalStateException("Lease renewal check requires a short transaction");
        control();AiJson.uuid(leaseId);
        if(Boolean.TRUE.equals(store.jdbc().queryForObject("select enterprise_ai_binding_lease_has_pending_request(?::uuid)",Boolean.class,leaseId)))
            throw new EnterpriseException("BINDING_LEASE_REQUEST_PENDING",409,"原租约仍有请求等待确认或发送，请先完成原请求");
    }
    private Map<String,Object> context(String binding,boolean preparing) {
        var rows=store.jdbc().queryForList("""
            select b.*,g.session_ref,g.execution_instance_id,g.state generation_state,c.policy_epoch current_policy_epoch from enterprise_ai_binding b
            join enterprise_ai_generation g using(task_id,generation) join enterprise_ai_task t on t.id=b.task_id cross join enterprise_ai_control_state c
            where b.id=?::uuid and (b.state='ACTIVE' or (? and b.state='PENDING')) and (g.state in ('READY','RUNNING') or (? and g.state='PREPARED' and exists(
                    select 1 where enterprise_ai_prepared_credential_source_is_current(b.id)))) and t.state in ('READY','RUNNING') and c.instance_id=1
                for update of b,g,t
            """,binding,preparing,preparing);
        if(rows.size()!=1)throw stale();return rows.getFirst();
    }
    private Map<String,Object> row(String id){var rows=store.jdbc().queryForList("select *,expires_at>clock_timestamp() fresh from enterprise_ai_binding_lease where id=?::uuid for update",id);if(rows.size()!=1)throw stale();return rows.getFirst();}
    private void event(String id,String type){store.jdbc().update("insert into enterprise_ai_binding_lease_event(lease_id,sequence,event_type,policy_epoch,expires_at) select id,sequence,?,policy_epoch,expires_at from enterprise_ai_binding_lease where id=?::uuid",type,id);}
    private void control(){store.lockInstance();store.jdbc().queryForMap("select instance_id from enterprise_ai_control_state where instance_id=1 for update");}
    private static void requireLive(Map<String,Object> row){if(!"LIVE".equals(row.get("state")) || !Boolean.TRUE.equals(row.get("fresh")))throw stale();}
    private static Lease lease(Map<String,Object> row){return new Lease(row.get("id").toString(),row.get("binding_id").toString(),row.get("task_id").toString(),number(row,"generation"),row.get("session_ref").toString(),row.get("execution_instance_id").toString(),number(row,"policy_epoch"),number(row,"sequence"),EnterpriseStore.instant(row.get("issued_at")),EnterpriseStore.instant(row.get("renewed_at")),EnterpriseStore.instant(row.get("expires_at")),row.get("state").toString());}
    private static long number(Map<String,Object> row,String field){return EnterpriseStore.number(row.get(field));}
    private static EnterpriseException stale(){return new EnterpriseException("BINDING_LEASE_UNAVAILABLE",409,"任务租约已过期、撤销或归属不符");}
    private static EnterpriseException conflict(){return new EnterpriseException("BINDING_LEASE_CONFLICT",409,"绑定已固定另一租约，不能重新计时");}
}
