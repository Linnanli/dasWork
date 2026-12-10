package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.gateway.NativeModelApiAdapter;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import java.time.Instant;
import java.util.*;

/** Immutable destruction reservation. No caller receives native DELETE authority from these metadata alone. */
@Component
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class NativeModelRetirementIntentRepository {
    public record Target(NativeModelApiAdapter.Specification specification,String creatorDisposition) { }
    public record Reservation(String operationId,String originCommandId,long actorId,long modelId,long modelRevision,
        long expectedModelVersion,Instant reservedAt,List<Target> targets) { }
    private final EnterpriseStore store;private final EnterpriseSessions sessions;private final NativeModelIntentRepository creators;
    public NativeModelRetirementIntentRepository(EnterpriseStore store,EnterpriseSessions sessions,NativeModelIntentRepository creators){
        this.store=store;this.sessions=sessions;this.creators=creators;
    }
    /** Internal command participant. Reserve only after the public workflow has confirmed the preview and original authority.
     * This permanently closes new references, including if the owning operation is later cancelled. It does not send DELETE. */
    public Reservation reserve(EnterpriseActor actor,String operationId,long model,long revision,long expectedVersion){
        transaction();actor.requireAiAdmin();store.lockInstance();store.requireCurrentActor(actor);String operation=AiJson.uuid(operationId).toString();
        var rows=store.jdbc().queryForList("select * from enterprise_ai_operation where id=?::uuid for update",operation);
        if(rows.size()!=1)throw unavailable();var owner=rows.getFirst();
        if(EnterpriseStore.number(owner.get("actor_id"))!=actor.userId()
            || EnterpriseStore.number(owner.get("actor_auth_version"))!=actor.authVersion())throw unavailable();
        sessions.requireAiOriginCommit(actor.userId(),actor.authVersion(),owner.get("origin_session_ref").toString());
        store.jdbc().queryForObject("select enterprise_ai_native_retirement_require_reservable(?,?,?,?::uuid)",Object.class,model,revision,expectedVersion,operation);
        var originals=store.jdbc().queryForList("select operation_id from enterprise_ai_native_model_intent where model_id=? and model_revision=? order by price_revision",model,revision);
        var plans=originals.stream().map(row->creators.get(row.get("operation_id").toString())).toList();
        store.jdbc().update("""
            insert into enterprise_ai_native_model_retirement_intent(operation_id,origin_command_id,actor_id,model_id,model_revision,expected_model_version)
            values(?::uuid,?,?,?,?,?)
            """,operation,owner.get("origin_command_id").toString(),actor.userId(),model,revision,expectedVersion);
        for(var plan:plans){
            var spec=plan.specification();var id=spec.identity();
            store.jdbc().update("""
                insert into enterprise_ai_native_model_retirement_target(operation_id,model_id,model_revision,price_revision,deployment_id,
                    create_operation_id,create_command_id,specification_version,specification_digest,effective_cost_digest,creator_disposition)
                select ?::uuid,model_id,model_revision,price_revision,?::uuid,operation_id,origin_command_id,specification_version,
                    specification_digest,?,? from enterprise_ai_native_model_intent where operation_id=?::uuid
                """,operation,id.deploymentId(),spec.cost().effectiveDigest(),disposition(plan),plan.operationId());
        }
        return get(operation);
    }
    /** Reconstruct the original CREATE identity, never a replacement identity derived from this retirement command. */
    public Reservation get(String operationId){
        String operation=AiJson.uuid(operationId).toString();
        return store.tx(()->{store.lockInstance();
            var rows=store.jdbc().queryForList("select * from enterprise_ai_native_model_retirement_intent where operation_id=?::uuid",operation);
            if(rows.size()!=1)throw unavailable();var owner=rows.getFirst();
            var targets=new ArrayList<Target>();
            for(var row:store.jdbc().queryForList("select * from enterprise_ai_native_model_retirement_target where operation_id=?::uuid order by price_revision",operation)){
                var plan=creators.get(row.get("create_operation_id").toString());var spec=plan.specification();var id=spec.identity();
                if(id.modelId()!=EnterpriseStore.number(owner.get("model_id")) || id.modelRevision()!=EnterpriseStore.number(owner.get("model_revision"))
                    || id.priceRevision()!=EnterpriseStore.number(row.get("price_revision")) || !id.deploymentId().equals(row.get("deployment_id").toString())
                    || !id.originCommandId().equals(row.get("create_command_id"))
                    || !NativeModelIntentRepository.SPECIFICATION_VERSION.equals(row.get("specification_version"))
                    || !creators.fingerprint(spec).equals(row.get("specification_digest"))
                    || !spec.cost().effectiveDigest().equals(row.get("effective_cost_digest"))
                    || !disposition(plan).equals(row.get("creator_disposition")))throw unavailable();
                targets.add(new Target(spec,row.get("creator_disposition").toString()));
            }
            Long expected=store.jdbc().queryForObject("select count(*) from enterprise_ai_native_model_revision where model_id=? and model_revision=?",Long.class,owner.get("model_id"),owner.get("model_revision"));
            if(targets.isEmpty() || targets.size()>4096 || expected==null || expected!=targets.size())throw unavailable();
            return new Reservation(operation,owner.get("origin_command_id").toString(),EnterpriseStore.number(owner.get("actor_id")),
                EnterpriseStore.number(owner.get("model_id")),EnterpriseStore.number(owner.get("model_revision")),
                EnterpriseStore.number(owner.get("expected_model_version")),EnterpriseStore.instant(owner.get("created_at")),List.copyOf(targets));
        });
    }
    private static String disposition(NativeModelIntentRepository.Plan plan){
        if("SEND_CLAIMED".equals(plan.sendState()) && plan.writeAckAt()!=null)return "ACKNOWLEDGED";
        if("NOT_STARTED".equals(plan.sendState()) && plan.cancelledAt()!=null)return "CANCELLED_NOT_SENT";
        throw unavailable();
    }
    private static EnterpriseException unavailable(){return new EnterpriseException("NATIVE_RETIREMENT_SOURCE_UNAVAILABLE",409,"原生退役原始来源尚未核清");}
    private static void transaction(){if(!TransactionSynchronizationManager.isActualTransactionActive())throw new IllegalStateException("删除占用必须与原命令同事务提交");}
}
