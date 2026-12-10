package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.gateway.*;
import org.dromara.web.enterprise.integration.*;
import org.springframework.beans.factory.ObjectProvider;
import java.time.Instant;
import java.util.Set;
import java.util.UUID;
import java.util.function.Function;
import static org.dromara.web.enterprise.integration.AiContracts.*;

/** Test-only original protocol fixture for immutable legacy history/SQL invariants; never evidence of the current execution chain. */
public final class HistoricalModelRegistrationFixture implements AiOperationHandler {
    // V009 preserves samples produced by this original fixed cost map.
    static final NativeModelCostApiAdapter.Catalog COST_CATALOG = new NativeModelCostApiAdapter.Catalog(
        "bf7f1db7a318fcb4199629d56af05e35f913af3d",
        "9142d8a7a80cfd3f32aa797286157ca9ac81addabbca40ff043051052a2d4482",
        Instant.parse("2026-10-15T00:00:00Z"));
    private final EnterpriseStore store;
    private final NativeModelIntentRepository intents;
    private final ObjectProvider<NativeModelApiAdapter> api;
    private final Function<NativeModelApiAdapter.Specification,NativeModelCostApiAdapter.Sample> sample;
    public HistoricalModelRegistrationFixture(EnterpriseStore store,NativeModelIntentRepository intents,
        ObjectProvider<NativeModelApiAdapter> api,Function<NativeModelApiAdapter.Specification,NativeModelCostApiAdapter.Sample> sample){
        this.store=store;this.intents=intents;this.api=api;this.sample=sample;
    }
    @Override public NativeV1Contracts.ExecutionBackend executionBackend(){return NativeV1Contracts.ExecutionBackend.LITELLM_DB_API;}
    @Override public Set<Kind> kinds(){return Set.of(Kind.MODEL_REGISTER);}
    @Override public Set<String> allowedActions(AiOperationService.Snapshot operation){return Set.of("RECONCILE","CANCEL");}
    @Override public boolean requiresOrigin(AiOperationService.Work work){return false;}
    @Override public Transition perform(AiOperationService.Work work,LeaseControl lease){
        lease.requireCurrent();var plan=intents.get(work.operation().id());
        if("NOT_STARTED".equals(plan.sendState()) && (work.operation().cancelRequested() || plan.cancelledAt()!=null))
            return new Transition(State.CANCELLED,work.operation().phase(),CleanupState.NOT_REQUIRED,null,null,false);
        var adapter=api.getIfAvailable();if(adapter==null)throw new EnterpriseException("NATIVE_MANAGEMENT_UNAVAILABLE",503,"原生管理通道尚未配置");
        if("NOT_STARTED".equals(plan.sendState())){
            var claim=intents.claim(work,lease);
            if(claim.isPresent()){
                lease.requireCurrent();
                try{intents.acknowledge(claim.get(),adapter.create(claim.get().specification()));}
                catch(EnterpriseException unknown){/* Claimed creates are never repeated, even if a local GET is missing. */}
            }
        }
        lease.requireCurrent();plan=intents.get(work.operation().id());
        if(!"SEND_CLAIMED".equals(plan.sendState()))throw new EnterpriseException("NATIVE_MODEL_SEND_NOT_ALLOWED",409,"此意图未取得原发送占用");
        boolean matched;
        try{intents.observe(plan.operationId(),adapter.lookup(plan.specification()));matched=true;}
        catch(EnterpriseException unknown){matched=false;}
        lease.requireCurrent();plan=intents.get(work.operation().id());
        if(work.operation().cancelRequested() || plan.cancelledAt()!=null || intents.credentialSourceClosed(plan))
            return new Transition(State.UNKNOWN,work.operation().phase(),CleanupState.UNKNOWN,null,"NATIVE_MODEL_CLEANUP_REQUIRED",false);
        if(plan.writeAckAt()==null || !matched)return new Transition(State.UNKNOWN,work.operation().phase(),CleanupState.NOT_REQUIRED,null,"NATIVE_MODEL_WRITE_UNCONFIRMED",false);
        NativeModelCostApiAdapter.Sample cost=null;
        try{cost=sample.apply(plan.specification());observeCost(store,intents,plan.operationId(),cost);}
        catch(EnterpriseException unavailable){cost=null;/* Recheck cancellation and lease even after a failed sample. */}
        lease.requireCurrent();plan=intents.get(work.operation().id());
        if(work.operation().cancelRequested() || plan.cancelledAt()!=null || intents.credentialSourceClosed(plan))
            return new Transition(State.UNKNOWN,work.operation().phase(),CleanupState.UNKNOWN,null,"NATIVE_MODEL_CLEANUP_REQUIRED",false);
        if(cost==null)return new Transition(State.RECOVERY_REQUIRED,Phase.VERIFYING_NATIVE,CleanupState.NOT_REQUIRED,null,"NATIVE_MODEL_COST_UNVERIFIED",false);
        String gate=!cost.declaredRatesMatch()?"NATIVE_MODEL_COST_RATES_MISMATCH":!cost.catalogDeclarationMatches()?"NATIVE_MODEL_COST_CATALOG_MISMATCH":
            !cost.undeclaredFields().isEmpty()?"NATIVE_MODEL_COST_FIELDS_UNRESOLVED":"NATIVE_MODEL_CNY_SOURCE_UNVERIFIED";
        return new Transition(State.RECOVERY_REQUIRED,Phase.VERIFYING_NATIVE,CleanupState.NOT_REQUIRED,null,gate,false);
    }

    /** Retain safe native prices independently of write ACK, current lease and business qualification. */
    static void observeCost(EnterpriseStore store,NativeModelIntentRepository intents,String operationId,NativeModelCostApiAdapter.Sample sample){
        if(sample==null)throw NativeCostSchema.unavailable();
        store.tx(()->{store.lockInstance();var plan=intents.get(operationId);
            if(!"SEND_CLAIMED".equals(plan.sendState()) || !plan.specification().equals(sample.specification()))throw new EnterpriseException("NATIVE_MODEL_SEND_NOT_ALLOWED",409,"原模型意图与历史样本不匹配");
            var identity=sample.specification().identity();
            store.jdbc().update("""
                insert into enterprise_ai_native_model_cost_sample(id,operation_id,model_id,model_revision,price_revision,deployment_id,
                 catalog_revision,catalog_sha256,catalog_loaded_at,declared_cost_digest,pricing_digest,snapshot,observed_at)
                values(?::uuid,?::uuid,?,?,?,?::uuid,?,?,?::timestamptz,?,?,?::jsonb,?::timestamptz)
                on conflict(operation_id,catalog_revision,catalog_loaded_at,pricing_digest) do nothing
                """,UUID.randomUUID().toString(),operationId,identity.modelId(),identity.modelRevision(),identity.priceRevision(),identity.deploymentId(),
                sample.catalog().revision(),sample.catalog().sha256(),sample.catalog().loadedAt().toString(),plan.specification().cost().effectiveDigest(),sample.pricingDigest(),NativeCostSchema.writeValues(sample.evidence()),sample.observedAt().toString());return null;});
    }
}
