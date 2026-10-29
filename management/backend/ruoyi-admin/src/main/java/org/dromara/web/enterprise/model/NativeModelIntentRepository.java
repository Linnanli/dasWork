package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.gateway.*;
import org.dromara.web.enterprise.integration.*;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.*;

/** Durable native model authority. Immutable source rows reconstruct the request; no secret or encrypted native response is retained. */
@Component
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class NativeModelIntentRepository {
    public static final String SPECIFICATION_VERSION="NATIVE_MODEL_SPEC_V1";
    public record Plan(String operationId,String originCommandId,long actorId,long expectedModelVersion,NativeModelApiAdapter.Specification specification,
        String sendState,String sendClaim,long version,Instant claimedAt,Instant writeAckAt,Instant observedAt,Instant cancelledAt) { }
    public record Claim(String operationId,String token,NativeModelApiAdapter.Specification specification) { }
    private final EnterpriseStore store;private final EnterpriseSessions sessions;private final AiJson json;
    public NativeModelIntentRepository(EnterpriseStore store,EnterpriseSessions sessions,AiJson json){this.store=store;this.sessions=sessions;this.json=json;}
    public Plan get(String operationId){
        var rows=store.jdbc().queryForList("select * from enterprise_ai_native_model_intent where operation_id=?::uuid",AiJson.uuid(operationId).toString());
        if(rows.isEmpty())throw new EnterpriseException("NOT_FOUND",404,"原生模型意图不存在");var row=rows.getFirst();
        var specification=resolve(number(row,"model_id"),number(row,"model_revision"),number(row,"price_revision"),row.get("origin_command_id").toString(),operationId);
        if(!SPECIFICATION_VERSION.equals(row.get("specification_version")) || !fingerprint(specification).equals(row.get("specification_digest")))throw sourceUnavailable();
        return new Plan(operationId,row.get("origin_command_id").toString(),number(row,"actor_id"),number(row,"expected_model_version"),specification,
            row.get("send_state").toString(),text(row.get("send_claim")),number(row,"version"),instant(row.get("claimed_at")),instant(row.get("write_ack_at")),instant(row.get("observed_at")),instant(row.get("cancelled_at")));
    }
    public NativeModelApiAdapter.Specification resolve(long model,long revision,long price,String command,String operation){
        var rows=store.jdbc().queryForList("""
            select n.*,r.provider_id,r.provider_config_version,r.config_digest,r.snapshot as model_snapshot,
             p.protocol_profile_id,p.endpoint,c.credential_version,c.credential_operation_id,i.origin_command_id as credential_origin_command
            from enterprise_ai_native_model_revision n
            join enterprise_ai_model_revision r on r.model_id=n.model_id and r.revision=n.model_revision
            join enterprise_ai_provider_config_revision p on p.provider_id=r.provider_id and p.revision=r.provider_config_version
            join enterprise_ai_native_model_credential c on (c.model_id,c.model_revision,c.price_revision)=(n.model_id,n.model_revision,n.price_revision)
            join enterprise_ai_native_provider_credential i on i.operation_id=c.credential_operation_id
            where (n.model_id,n.model_revision,n.price_revision)=(?,?,?)
            """,model,revision,price);
        if(rows.size()!=1)throw sourceUnavailable();var row=rows.getFirst();
        var mapping=json.read(row.get("model_snapshot").toString(),AiCatalogContracts.ModelRevisionSnapshot.class);
        if(!String.valueOf(model).equals(mapping.modelId()) || !String.valueOf(revision).equals(mapping.revision())
            || !row.get("provider_id").toString().equals(mapping.providerId()) || !row.get("provider_config_version").toString().equals(mapping.providerConfigVersion())
            || !row.get("config_digest").equals(mapping.configDigest()) || mapping.credentialVersion()!=null
            || mapping.upstreamModel()==null)throw sourceUnavailable();
        var values=NativeCostSchema.readEvidence(row.get("effective_cost_snapshot").toString());var fields=new TreeMap<String,BigDecimal>();
        Map<String,Object> offPeak=Map.of();
        if(values.containsKey("off_peak_pricing")){
            if(!(values.get("off_peak_pricing") instanceof Map<?,?> raw))throw sourceUnavailable();
            offPeak=new LinkedHashMap<>();for(var entry:raw.entrySet()){if(!(entry.getKey() instanceof String key))throw sourceUnavailable();offPeak.put(key,entry.getValue());}
        }
        for(Object key:values.keySet()){
            if("off_peak_pricing".equals(key))continue;
            Object value=values.get(key);if(!(key instanceof String name) || !(value instanceof Number))throw sourceUnavailable();
            try{fields.put(name,new BigDecimal(value.toString()));}catch(NumberFormatException invalid){throw sourceUnavailable();}
        }
        var cost=new NativeModelApiAdapter.CostConfiguration(row.get("cost_catalog_id").toString(),row.get("cost_catalog_version").toString(),row.get("cost_catalog_digest").toString(),row.get("currency").toString(),fields,offPeak);
        if(!cost.effectiveDigest().equals(row.get("effective_cost_digest")))throw sourceUnavailable();
        var identity=new NativeModelApiAdapter.Identity(model,revision,price,row.get("deployment_id").toString(),command,operation);
        String upstream=mapping.upstreamModel().startsWith("openai/")?mapping.upstreamModel():"openai/"+mapping.upstreamModel();
        return new NativeModelApiAdapter.Specification(identity,number(row,"provider_config_version"),row.get("protocol_profile_id").toString(),row.get("endpoint").toString(),upstream,
            new NativeCredentialApiAdapter.Reference(number(row,"provider_id"),number(row,"credential_version"),row.get("credential_origin_command").toString(),row.get("credential_operation_id").toString()),cost);
    }
    public void register(EnterpriseActor actor,long expectedVersion,NativeModelApiAdapter.Specification specification){
        transaction();var id=specification.identity();
        store.jdbc().update("""
            insert into enterprise_ai_native_model_intent(operation_id,origin_command_id,actor_id,model_id,model_revision,price_revision,
             expected_model_version,specification_version,specification_digest) values(?::uuid,?,?,?,?,?,?,?,?)
            """,id.operationId(),id.originCommandId(),actor.userId(),id.modelId(),id.modelRevision(),id.priceRevision(),expectedVersion,SPECIFICATION_VERSION,fingerprint(specification));
    }
    /** A live origin is rechecked even for RECONCILE of an unsent intent; claimed sends are never reclaimed. */
    public Optional<Claim> claim(AiOperationService.Work work,AiOperationHandler.LeaseControl lease){
        var authority=work.authorization();sessions.requireAiOrigin(authority.actorId(),authority.actorAuthVersion(),authority.sessionRef());
        return store.tx(()->{store.lockInstance();lock(work.operation().id());lease.requireCurrent();
            sessions.requireAiOriginCommit(authority.actorId(),authority.actorAuthVersion(),authority.sessionRef());
            var plan=get(work.operation().id());if(!"NOT_STARTED".equals(plan.sendState()))return Optional.empty();
            if(plan.cancelledAt()!=null || work.operation().cancelRequested())throw sendNotAllowed();
            String token=UUID.randomUUID().toString();
            int changed=store.jdbc().update("""
                update enterprise_ai_native_model_intent set version=version+1,send_state='SEND_CLAIMED',send_claim=?::uuid,
                 sender_event_id=?::uuid,sender_worker_id=?,sender_fence=?,sender_operation_version=?,sender_command_id=?,sender_actor_id=?,
                 sender_auth_version=?,sender_session_ref=?::uuid,claimed_at=clock_timestamp(),updated_at=clock_timestamp()
                where operation_id=?::uuid and version=? and send_state='NOT_STARTED' and cancelled_at is null
                """,token,work.eventId(),work.workerId(),work.fence(),work.operationVersion(),authority.commandId(),authority.actorId(),authority.actorAuthVersion(),authority.sessionRef(),plan.operationId(),plan.version());
            if(changed!=1)throw sendNotAllowed();return Optional.of(new Claim(plan.operationId(),token,plan.specification()));});
    }
    /** Preserve the original sender's fact after cancellation, lease loss or revocation; it never grants business availability. */
    public void acknowledge(Claim claim,NativeModelApiAdapter.WriteAcknowledgement ack){
        if(ack==null || !claim.specification().identity().equals(ack.identity()) || !claim.specification().cost().effectiveDigest().equals(ack.effectiveCostDigest()))throw sendNotAllowed();
        store.tx(()->{store.lockInstance();lock(claim.operationId());var plan=get(claim.operationId());
            if(!Objects.equals(claim.token(),plan.sendClaim()) || !claim.specification().equals(plan.specification()))throw sendNotAllowed();
            if(plan.writeAckAt()==null){store.jdbc().update("update enterprise_ai_native_model_intent set write_ack_at=clock_timestamp(),version=version+1,updated_at=clock_timestamp() where operation_id=?::uuid and send_claim=?::uuid and write_ack_at is null",claim.operationId(),claim.token());wakeLateSender(claim.operationId());}
            return null;});
    }
    /** Matched local metadata is retained independently and cannot synthesize an original ACK. */
    public void observe(String operationId,NativeModelApiAdapter.Observation observation){
        store.tx(()->{store.lockInstance();lock(operationId);var plan=get(operationId);
            if(!"SEND_CLAIMED".equals(plan.sendState()) || observation==null || !plan.specification().identity().equals(observation.identity())
                || !plan.specification().cost().effectiveDigest().equals(observation.effectiveCostDigest()))throw sendNotAllowed();
            store.jdbc().update("update enterprise_ai_native_model_intent set observed_at=clock_timestamp(),version=version+1,updated_at=clock_timestamp() where operation_id=?::uuid",operationId);return null;});
    }
    /** Retain safe native prices independently of write ACK, current lease and business qualification. */
    public void observeCost(String operationId,NativeModelCostApiAdapter.Sample sample){
        if(sample==null)throw NativeCostSchema.unavailable();
        store.tx(()->{store.lockInstance();lock(operationId);var plan=get(operationId);
            if(!"SEND_CLAIMED".equals(plan.sendState()) || !plan.specification().equals(sample.specification()))throw sendNotAllowed();
            var identity=sample.specification().identity();
            store.jdbc().update("""
                insert into enterprise_ai_native_model_cost_sample(id,operation_id,model_id,model_revision,price_revision,deployment_id,
                 catalog_revision,catalog_sha256,catalog_loaded_at,declared_cost_digest,pricing_digest,snapshot,observed_at)
                values(?::uuid,?::uuid,?,?,?,?::uuid,?,?,?::timestamptz,?,?,?::jsonb,?::timestamptz)
                on conflict(operation_id,catalog_revision,catalog_loaded_at,pricing_digest) do nothing
                """,UUID.randomUUID().toString(),operationId,identity.modelId(),identity.modelRevision(),identity.priceRevision(),identity.deploymentId(),
                sample.catalog().revision(),NativeCostSchema.CATALOG_SHA256,sample.catalog().loadedAt().toString(),plan.specification().cost().effectiveDigest(),sample.pricingDigest(),NativeCostSchema.writeValues(sample.evidence()),sample.observedAt().toString());return null;});
    }
    /** A source cancellation may race an already claimed POST; keep its ACK but require unknown cleanup. */
    public boolean credentialSourceClosed(Plan plan){
        return Boolean.TRUE.equals(store.jdbc().queryForObject("""
            select not exists(select 1 from enterprise_ai_native_provider_credential i
              join enterprise_ai_operation o on o.id=i.operation_id
              where i.operation_id=?::uuid and i.provider_id=? and i.credential_version=?
               and not o.cancel_requested and o.state not in ('FAILED','CANCELLED') and not exists(
                 select 1 from enterprise_ai_native_credential_reference_fence f
                 where f.provider_id=i.provider_id and f.credential_version=i.credential_version))
            """,Boolean.class,plan.specification().credential().operationId(),plan.specification().credential().providerId(),plan.specification().credential().credentialVersion()));
    }
    private void wakeLateSender(String id){
        var changed=store.jdbc().queryForList("""
            update enterprise_ai_operation o set version=version+1,state='RUNNING',updated_at=clock_timestamp()
            where o.id=?::uuid and o.state not in ('SUCCEEDED','FAILED','CANCELLED') and not exists(
              select 1 from enterprise_ai_native_model_intent i join enterprise_ai_integration_outbox e on e.id=i.sender_event_id
              where i.operation_id=o.id and e.worker_id=i.sender_worker_id and e.fence=i.sender_fence and e.state='CLAIMED'
               and e.claimed_operation_version=i.sender_operation_version and o.version=i.sender_operation_version and e.lease_until>clock_timestamp())
            returning o.version
            """,id);
        if(!changed.isEmpty())store.jdbc().update("insert into enterprise_ai_integration_outbox(id,operation_id,aggregate_version,event_type) values(?::uuid,?::uuid,?,'RECONCILE')",UUID.randomUUID().toString(),id,number(changed.getFirst(),"version"));
    }
    public void requireSendable(long model,long revision,long price,long version){
        transaction();store.jdbc().queryForObject("select enterprise_ai_native_model_require_sendable(?,?,?,?)",Object.class,model,revision,price,version);
    }
    private void lock(String id){transaction();if(store.jdbc().queryForList("select id from enterprise_ai_operation where id=?::uuid for update",id).isEmpty())throw sourceUnavailable();}
    String fingerprint(NativeModelApiAdapter.Specification specification){
        try{return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest((SPECIFICATION_VERSION+"\n"+json.write(specification)).getBytes(StandardCharsets.UTF_8)));}
        catch(java.security.NoSuchAlgorithmException invalid){throw new IllegalStateException(invalid);}
    }
    private static long number(Map<String,Object> row,String key){return EnterpriseStore.number(row.get(key));}
    private static String text(Object value){return value==null?null:value.toString();}
    private static Instant instant(Object value){return value==null?null:EnterpriseStore.instant(value);}
    private static void transaction(){if(!TransactionSynchronizationManager.isActualTransactionActive())throw new IllegalStateException("Native model authority requires a short transaction");}
    private static EnterpriseException sendNotAllowed(){return new EnterpriseException("NATIVE_MODEL_SEND_NOT_ALLOWED",409,"原模型意图已占用发送机会或当前事实不允许发送");}
    private static EnterpriseException sourceUnavailable(){return new EnterpriseException("NATIVE_MODEL_SOURCE_UNAVAILABLE",409,"原生模型来源或固定成本身份尚未核验");}
}
