package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.gateway.NativeModelApiAdapter;
import org.dromara.web.enterprise.integration.*;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import java.time.Instant;
import java.util.*;

/** Original-target deletion journal. Consuming a send opportunity does not prove current serving/drain authority.
 * A future sender must establish that authority before claiming and issuing DELETE. No public worker calls this component. */
@Component
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class NativeModelDeletionRepository {
    public record Claim(String operationId,long priceRevision,String token,NativeModelApiAdapter.Specification specification) { }
    public record Observation(String visibility,Instant recordedAt) { }
    public record Target(NativeModelRetirementIntentRepository.Target original,Instant claimedAt,Instant acknowledgedAt,List<Observation> observations) { }
    private final EnterpriseStore store;private final EnterpriseSessions sessions;private final NativeModelRetirementIntentRepository reservations;
    public NativeModelDeletionRepository(EnterpriseStore store,EnterpriseSessions sessions,NativeModelRetirementIntentRepository reservations){
        this.store=store;this.sessions=sessions;this.reservations=reservations;
    }
    /** One irreversible claim per original deployment. Expiry, missing GET, cancellation and reconciliation never reset it.
     * This enforces local source/business fences only; it is not a physical deletion permit. */
    public Optional<Claim> claim(AiOperationService.Work work,long priceRevision,AiOperationHandler.LeaseControl lease){
        if(TransactionSynchronizationManager.isActualTransactionActive())throw new IllegalStateException("删除发送记录必须独立提交后才能返回");
        if(work==null || work.authorization()==null || priceRevision<1)throw AiJson.invalid();
        var authority=work.authorization();sessions.requireAiOrigin(authority.actorId(),authority.actorAuthVersion(),authority.sessionRef());
        return store.tx(()->{store.lockInstance();lock(work.operation().id());lease.requireCurrent();
            sessions.requireAiOriginCommit(authority.actorId(),authority.actorAuthVersion(),authority.sessionRef());
            var original=original(work.operation().id(),priceRevision);
            if(!"ACKNOWLEDGED".equals(original.creatorDisposition()))throw notAllowed();
            if(!store.jdbc().queryForList("select send_claim from enterprise_ai_native_model_delete_claim where operation_id=?::uuid and price_revision=?",work.operation().id(),priceRevision).isEmpty())return Optional.empty();
            String token=UUID.randomUUID().toString();
            store.jdbc().update("""
                insert into enterprise_ai_native_model_delete_claim(operation_id,price_revision,send_claim,sender_event_id,sender_worker_id,
                    sender_fence,sender_operation_version,sender_command_id,sender_actor_id,sender_auth_version,sender_session_ref)
                values(?::uuid,?,?::uuid,?::uuid,?,?,?,?,?,?,?::uuid)
                """,work.operation().id(),priceRevision,token,work.eventId(),work.workerId(),work.fence(),work.operationVersion(),
                authority.commandId(),authority.actorId(),authority.actorAuthVersion(),authority.sessionRef());
            return Optional.of(new Claim(work.operation().id(),priceRevision,token,original.specification()));
        });
    }
    /** Accept the original sender's matching ACK after revocation, cancellation or lease loss. Never infer one from GET. */
    public void acknowledge(Claim claim,NativeModelApiAdapter.DeleteAcknowledgement acknowledgement){
        if(claim==null || claim.specification()==null || claim.token()==null || acknowledgement==null || acknowledgement.acknowledgedAt()==null
            || !claim.specification().identity().equals(acknowledgement.identity())
            || !claim.specification().cost().effectiveDigest().equals(acknowledgement.effectiveCostDigest()))throw notAllowed();
        store.tx(()->{store.lockInstance();lock(claim.operationId());
            var spec=original(claim.operationId(),claim.priceRevision()).specification();
            var rows=store.jdbc().queryForList("select send_claim from enterprise_ai_native_model_delete_claim where operation_id=?::uuid and price_revision=?",claim.operationId(),claim.priceRevision());
            if(rows.size()!=1 || !claim.token().equals(rows.getFirst().get("send_claim").toString()) || !spec.equals(claim.specification()))throw notAllowed();
            store.jdbc().update("""
                insert into enterprise_ai_native_model_delete_ack(operation_id,price_revision,send_claim) values(?::uuid,?,?::uuid)
                on conflict(operation_id,price_revision) do nothing
                """,claim.operationId(),claim.priceRevision(),claim.token());return null;
        });
    }
    /** Append local visible/not-visible evidence independently of ACK; neither value proves fleet-wide deletion. */
    public void observe(String operationId,long priceRevision,NativeModelApiAdapter.DeletionObservation observation){
        if(observation==null || observation.observedAt()==null || observation.visibility()==null || !Set.of("PRESENT","NOT_VISIBLE").contains(observation.visibility()))throw notAllowed();
        record(operationId,priceRevision,observation.visibility(),observation);
    }
    /** A failed read stays UNKNOWN and cannot replace a previous observation or the original sender's fact. */
    public void observeUnknown(String operationId,long priceRevision){record(operationId,priceRevision,"UNKNOWN",null);}
    public Target get(String operationId,long priceRevision){
        String operation=AiJson.uuid(operationId).toString();
        return store.tx(()->{store.lockInstance();lock(operation);var original=original(operation,priceRevision);
            var claims=store.jdbc().queryForList("select claimed_at from enterprise_ai_native_model_delete_claim where operation_id=?::uuid and price_revision=?",operation,priceRevision);
            var acks=store.jdbc().queryForList("select recorded_at from enterprise_ai_native_model_delete_ack where operation_id=?::uuid and price_revision=?",operation,priceRevision);
            var observations=store.jdbc().queryForList("select visibility,recorded_at from enterprise_ai_native_model_delete_observation where operation_id=?::uuid and price_revision=? order by recorded_at,id",operation,priceRevision)
                .stream().map(row->new Observation(row.get("visibility").toString(),EnterpriseStore.instant(row.get("recorded_at")))).toList();
            return new Target(original,claims.isEmpty()?null:EnterpriseStore.instant(claims.getFirst().get("claimed_at")),
                acks.isEmpty()?null:EnterpriseStore.instant(acks.getFirst().get("recorded_at")),observations);
        });
    }
    private void record(String operationId,long priceRevision,String visibility,NativeModelApiAdapter.DeletionObservation observation){
        String operation=AiJson.uuid(operationId).toString();
        store.tx(()->{store.lockInstance();lock(operation);var spec=original(operation,priceRevision).specification();
            if(observation!=null && (!spec.identity().equals(observation.identity()) || !spec.cost().effectiveDigest().equals(observation.effectiveCostDigest())))throw notAllowed();
            store.jdbc().update("""
                insert into enterprise_ai_native_model_delete_observation(id,operation_id,price_revision,scope,visibility)
                values(?::uuid,?::uuid,?,'PROCESS_LOCAL',?)
                """,UUID.randomUUID().toString(),operation,priceRevision,visibility);return null;
        });
    }
    private NativeModelRetirementIntentRepository.Target original(String operation,long priceRevision){
        if(priceRevision<1)throw AiJson.invalid();
        return reservations.get(operation).targets().stream().filter(target->target.specification().identity().priceRevision()==priceRevision).findFirst().orElseThrow(NativeModelDeletionRepository::notAllowed);
    }
    private void lock(String operation){if(store.jdbc().queryForList("select id from enterprise_ai_operation where id=?::uuid for update",AiJson.uuid(operation).toString()).isEmpty())throw notAllowed();}
    private static EnterpriseException notAllowed(){return new EnterpriseException("NATIVE_MODEL_DELETE_NOT_ALLOWED",409,"原删除目标、发送占用或原始事实不匹配");}
}
