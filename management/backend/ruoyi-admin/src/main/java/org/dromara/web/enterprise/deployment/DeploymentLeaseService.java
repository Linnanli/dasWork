package org.dromara.web.enterprise.deployment;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseStore;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.time.Instant;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.UUID;

/** Durable environment serialization. Every executor must recheck this authority before a side effect. */
@Service
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public class DeploymentLeaseService {
    private final EnterpriseStore store;
    private final AiJson json;
    public DeploymentLeaseService(EnterpriseStore store,AiJson json) { this.store=store; this.json=json; }
    public enum Purpose { BUSINESS, DIAGNOSTIC }
    public record Environment(String id,Purpose purpose,int maxMembers,int leaseSeconds,int servingMembers) {
        public Environment(String id,Purpose purpose,int maxMembers,int leaseSeconds) { this(id,purpose,maxMembers,leaseSeconds,1); }
    }
    public record Lease(String id,String environmentId,String operationId,String workerId,String stepId,
                        long fence,long sequence,Instant until) { }

    /** Trusted deployment configuration only; this method is not a browser configuration API. */
    public void register(Environment environment) {
        transaction(); identifier(environment.id(),"[a-z][a-z0-9-]{0,63}");
        if(environment.purpose()==null || environment.maxMembers()<1 || environment.maxMembers()>64
            || environment.leaseSeconds()<5 || environment.leaseSeconds()>300
            || environment.servingMembers()<1 || environment.servingMembers()>environment.maxMembers()) throw AiJson.invalid();
        store.jdbc().update("""
            insert into enterprise_ai_deployment_environment(id,purpose,max_members,lease_seconds,serving_members) values (?,?,?,?,?) on conflict(id) do nothing
            """,environment.id(),environment.purpose().name(),environment.maxMembers(),environment.leaseSeconds(),environment.servingMembers());
        var row=lock(environment.id());
        if(!row.get("purpose").equals(environment.purpose().name()) || EnterpriseStore.number(row.get("max_members"))!=environment.maxMembers()
            || EnterpriseStore.number(row.get("lease_seconds"))!=environment.leaseSeconds()
            || EnterpriseStore.number(row.get("serving_members"))!=environment.servingMembers())
            throw new EnterpriseException("ENVIRONMENT_CONFIGURATION_CONFLICT",409,"已登记环境的用途或容量不一致");
    }

    /** A busy environment yields no claim. An expired lease is replaced with a strictly larger fence. */
    public Optional<Lease> claim(String environmentId,String operationId,String workerId,String stepId) {
        transaction(); identifier(workerId,"[A-Za-z0-9._-]{1,64}"); AiJson.uuid(operationId); AiJson.uuid(stepId);
        var environment=lock(environmentId); String priorId=Objects.toString(environment.get("current_claim_id"),null);
        if(priorId!=null) {
            var prior=row(priorId);
            if(live(prior)) {
                if(operationId.equals(prior.get("operation_id").toString()) && workerId.equals(prior.get("worker_id"))) {
                    if(!stepId.equals(prior.get("step_id").toString())) throw conflict("部署槽位已绑定另一固定步骤");
                    return Optional.of(lease(prior));
                }
                return Optional.empty();
            }
            if("LIVE".equals(prior.get("state"))) store.jdbc().update("update enterprise_ai_deployment_claim set state='EXPIRED' where id=?::uuid",priorId);
        }
        long fence=Math.addExact(EnterpriseStore.number(environment.get("fence")),1); String id=UUID.randomUUID().toString();
        store.jdbc().update("""
            insert into enterprise_ai_deployment_claim(id,environment_id,operation_id,worker_id,step_id,fence,lease_until)
            values (?::uuid,?,?::uuid,?,?::uuid,?,clock_timestamp()+?*interval '1 second')
            """,id,environmentId,operationId,workerId,stepId,fence,EnterpriseStore.number(environment.get("lease_seconds")));
        store.jdbc().update("update enterprise_ai_deployment_environment set fence=?,current_claim_id=?::uuid where id=?",fence,id,environmentId);
        Lease result=lease(row(id)); event(environmentId,"LEASE_ACQUIRED",Map.of("claimId",id,"operationId",operationId,"workerId",workerId,"fence",String.valueOf(fence)));
        return Optional.of(result);
    }

    /** Renew uses both fence and sequence. Neither expiry nor a stale sequence can revive a worker. */
    public Lease renew(Lease expected) {
        transaction(); requireCurrent(expected);
        int changed=store.jdbc().update("""
            update enterprise_ai_deployment_claim c set lease_sequence=lease_sequence+1,
                lease_until=greatest(lease_until+interval '1 microsecond',clock_timestamp()+e.lease_seconds*interval '1 second')
            from enterprise_ai_deployment_environment e where c.id=?::uuid and e.id=c.environment_id
                and c.lease_sequence=? and c.lease_until>clock_timestamp() and c.state='LIVE'
            """,expected.id(),expected.sequence());
        if(changed!=1) throw stale();
        Lease result=lease(row(expected.id())); event(expected.environmentId(),"LEASE_RENEWED",Map.of("claimId",result.id(),"sequence",String.valueOf(result.sequence())));
        return result;
    }

    /** Waiting for drains releases only the environment slot; resource references remain authoritative. */
    public void release(Lease expected) {
        transaction(); requireCurrent(expected);
        store.jdbc().update("update enterprise_ai_deployment_claim set state='RELEASED' where id=?::uuid",expected.id());
        store.jdbc().update("update enterprise_ai_deployment_environment set current_claim_id=null where id=?",expected.environmentId());
        event(expected.environmentId(),"LEASE_RELEASED",Map.of("claimId",expected.id(),"fence",String.valueOf(expected.fence())));
    }

    /** Holds only a short PG lock; callers must finish the transaction before contacting an external service. */
    public void requireCurrent(Lease expected) {
        transaction(); if(expected==null) throw stale();
        var environment=lock(expected.environmentId());
        if(!expected.id().equals(Objects.toString(environment.get("current_claim_id"),null)) || EnterpriseStore.number(environment.get("fence"))!=expected.fence()) throw stale();
        var current=row(expected.id());
        if(!live(current) || !expected.operationId().equals(current.get("operation_id").toString())
            || !expected.workerId().equals(current.get("worker_id")) || !expected.stepId().equals(current.get("step_id").toString())) throw stale();
    }
    public Map<String,Object> lock(String environmentId) {
        transaction(); identifier(environmentId,"[a-z][a-z0-9-]{0,63}");
        var rows=store.jdbc().queryForList("select * from enterprise_ai_deployment_environment where id=? for update",environmentId);
        if(rows.isEmpty()) throw new EnterpriseException("ENVIRONMENT_NOT_FOUND",404,"网关环境尚未登记");
        return rows.getFirst();
    }
    public Lease get(String id) {transaction();return lease(row(id));}
    void event(String environment,String type,Map<String,?> details) {
        transaction(); store.jdbc().update("insert into enterprise_ai_deployment_event(id,environment_id,event_type,details) values (?::uuid,?,?,?::jsonb)",
            UUID.randomUUID().toString(),environment,type,json.write(details));
    }
    private Map<String,Object> row(String id) {
        var rows=store.jdbc().queryForList("select *,state='LIVE' and lease_until>clock_timestamp() as live from enterprise_ai_deployment_claim where id=?::uuid",AiJson.uuid(id));
        if(rows.isEmpty()) throw stale(); return rows.getFirst();
    }
    private static boolean live(Map<String,Object> row) { return Boolean.TRUE.equals(row.get("live")); }
    private static Lease lease(Map<String,Object> row) {
        return new Lease(row.get("id").toString(),row.get("environment_id").toString(),row.get("operation_id").toString(),row.get("worker_id").toString(),
            row.get("step_id").toString(),EnterpriseStore.number(row.get("fence")),EnterpriseStore.number(row.get("lease_sequence")),EnterpriseStore.instant(row.get("lease_until")));
    }
    static void transaction() {
        if(!TransactionSynchronizationManager.isActualTransactionActive()) throw new IllegalStateException("Deployment authority requires a short transaction");
    }
    static void identifier(String value,String pattern) { if(value==null || !value.matches(pattern)) throw AiJson.invalid(); }
    static EnterpriseException stale() { return new EnterpriseException("DEPLOYMENT_FENCE_STALE",409,"部署租约已失效或被其他工作者接管"); }
    static EnterpriseException conflict(String message) { return new EnterpriseException("DEPLOYMENT_STEP_CONFLICT",409,message); }
}
