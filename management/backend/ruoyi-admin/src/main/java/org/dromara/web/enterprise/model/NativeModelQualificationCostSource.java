package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseStore;
import org.dromara.web.enterprise.gateway.NativeCostSchema;
import org.dromara.web.enterprise.gateway.NativeV1Contracts;
import org.dromara.web.enterprise.gateway.NativeWorkerChannelService;
import org.dromara.web.enterprise.gateway.NativeManagedConfigurationService;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.beans.factory.annotation.Autowired;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Objects;

/** Original check configuration authority. No network, charge calculation, serving-set or settlement claim. */
@Service
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class NativeModelQualificationCostSource implements NativeModelQualificationEvidence {
    private final EnterpriseStore store;
    private final AiJson json;
    private final List<NativeCnyPriceSource> reviews;
    private final List<NativeManagedConfigurationService> managedConfigurations;

    public NativeModelQualificationCostSource(EnterpriseStore store,AiJson json,List<NativeCnyPriceSource> reviews) {
        this(store,json,reviews,List.of());
    }
    @Autowired
    public NativeModelQualificationCostSource(EnterpriseStore store,AiJson json,List<NativeCnyPriceSource> reviews,
        List<NativeManagedConfigurationService> managedConfigurations) {
        this.store=store;this.json=json;this.reviews=List.copyOf(reviews);
        this.managedConfigurations=List.copyOf(managedConfigurations);
    }

    /** Called after intent registration in the same original command transaction; a replay never inserts again. */
    public void recordCommit(String operationId,NativeModelDiagnosticPreflightService.Inspection inspection) {
        if(!TransactionSynchronizationManager.isActualTransactionActive())throw new IllegalStateException("原检查成本来源必须同事务保存");
        var rows=store.jdbc().queryForList("select * from enterprise_ai_native_model_check_intent where operation_id=?::uuid",AiJson.uuid(operationId));
        if(rows.size()!=1 || inspection==null || inspection.view()==null || !"READY".equals(inspection.view().state())
            || !inspection.view().blockedReasons().isEmpty())throw unavailable();
        var row=rows.getFirst();
        var view=inspection.view();
        if(!view.modelId().equals(text(row,"model_id")) || !view.modelRevision().equals(text(row,"model_revision"))
            || !view.priceRevision().equals(text(row,"price_revision")) || !view.configDigest().equals(row.get("config_digest"))
            || !view.effectiveCostDigest().equals(row.get("effective_cost_digest")))throw unavailable();
        var cost=inspection.costSource();var currency=inspection.currencySource();var retained=inspection.retentionSource();
        var managed=inspection.managedSource();
        validate(row,cost,currency,retained,managed);
        Instant now=Instant.now(),observed=managed==null?retained.channels().checkedAt():managed.checkedAt();
        if(observed==null || observed.isAfter(now) || observed.isBefore(now.minusSeconds(10))
            || currency.validUntil().isBefore(EnterpriseStore.instant(row.get("expires_at"))))throw unavailable();
        store.jdbc().update("""
            insert into enterprise_ai_native_model_check_cost_source(operation_id,check_id,qualification_binding,deployment_id,
                config_digest,effective_cost_digest,cost_expectation,currency_source,retention_source,observed_at)
            values(?::uuid,?::uuid,?::jsonb,?::uuid,?,?,?::jsonb,?::jsonb,?::jsonb,?)
            """,operationId,text(row,"check_id"),text(row,"qualification_binding"),text(row,"deployment_id"),
            row.get("config_digest"),row.get("effective_cost_digest"),json.write(cost),json.write(currency),json.write(managed==null?retained:managed),Timestamp.from(observed));
    }

    @Override public Kind kind(){return Kind.COST;}

    @Override public Result evaluate(Check check) {
        try {
            var rows=store.jdbc().queryForList("""
                select s.*,d.model_id,d.model_revision,d.price_revision,r.payload_sha256,
                    n.route,n.currency,n.cost_catalog_id,n.cost_catalog_version,n.cost_catalog_digest,n.effective_cost_snapshot,
                    n.deployment_id as current_deployment_id,n.effective_cost_digest as current_cost_digest,
                    (select public_id::text from enterprise_ai_desktop_identity where instance_id=1) as enterprise_id,
                    enterprise_ai_native_model_business_binding(d.model_id,d.model_revision,d.price_revision) as current_binding
                from enterprise_ai_native_model_check_cost_source s
                join enterprise_ai_native_model_check_intent d on d.operation_id=s.operation_id and d.check_id=s.check_id
                join enterprise_ai_native_model_check_result r on r.operation_id=d.operation_id and r.check_id=d.check_id
                join enterprise_ai_native_model_revision n
                    on (n.model_id,n.model_revision,n.price_revision)=(d.model_id,d.model_revision,d.price_revision)
                where s.operation_id=?::uuid and s.check_id=?::uuid
                """,AiJson.uuid(check.operationId()),AiJson.uuid(check.checkId()));
            if(rows.size()!=1)return missing(check);
            var row=rows.getFirst();
            if(!check.reportPayloadSha256().equals(row.get("payload_sha256"))
                || !check.effectiveCostDigest().equals(row.get("effective_cost_digest"))
                || !Objects.equals(row.get("deployment_id"),row.get("current_deployment_id"))
                || !Objects.equals(row.get("effective_cost_digest"),row.get("current_cost_digest"))
                || !check.binding().equals(json.read(text(row,"qualification_binding"),AiModelQualification.Binding.class))
                || !check.binding().equals(json.read(text(row,"current_binding"),AiModelQualification.Binding.class)))return missing(check);
            var cost=json.read(text(row,"cost_expectation"),NativeWorkerChannelService.CostExpectation.class);
            var currency=json.read(text(row,"currency_source"),NativeCnyPriceSource.Source.class);
            boolean managedSource=NativeManagedConfigurationService.PROFILE.equals(EnterpriseStore.jsonMap(text(row,"retention_source")).get("profile"));
            var retained=managedSource?null:json.read(text(row,"retention_source"),NativeWorkerChannelService.ModelObserved.class);
            var managed=managedSource?json.read(text(row,"retention_source"),NativeManagedConfigurationService.Observed.class):null;
            validate(row,cost,currency,retained,managed);
            if(!currency.enterpriseId().equals(row.get("enterprise_id")) || !"CNY".equals(row.get("currency"))
                || !NativeCostSchema.CATALOG_ID.equals(row.get("cost_catalog_id"))
                || !NativeCostSchema.CATALOG_VERSION.equals(row.get("cost_catalog_version"))
                || !NativeCostSchema.CATALOG_SHA256.equals(row.get("cost_catalog_digest"))
                || !cost.pricing().equals(NativeCostSchema.normalize(NativeCostSchema.readEvidence(text(row,"effective_cost_snapshot"))))
                || !currency.pricingDigest().equals(NativeCostSchema.pricingDigest(cost.pricing())))return missing(check);
            return new Result(check,true,List.of());
        }catch(RuntimeException invalid){return missing(check);}
    }

    private void validate(Map<String,Object> row,NativeWorkerChannelService.CostExpectation cost,
        NativeCnyPriceSource.Source currency,NativeWorkerChannelService.ModelObserved retained,NativeManagedConfigurationService.Observed managed) {
        if(reviews.size()!=1 || cost==null || currency==null
            || managed==null && (retained==null || !retained.retainedPrices())
            || !cost.effectiveCostDigest().equals(row.get("effective_cost_digest"))
            || !currency.effectiveCostDigest().equals(cost.effectiveCostDigest())
            || !currency.configDigest().equals(row.get("config_digest"))
            || !currency.modelId().equals(text(row,"model_id")) || !currency.modelRevision().equals(text(row,"model_revision"))
            || !currency.priceRevision().equals(text(row,"price_revision"))
            || !currency.pricingDigest().equals(NativeCostSchema.pricingDigest(cost.pricing()))
            || (managed==null?retained.adoptions():List.of(managed.adoption())).stream().anyMatch(a->!NativeV1Contracts.VERSION.equals(a.contractVersion())
                || !currency.modelId().equals(a.modelId()) || !currency.modelRevision().equals(a.modelRevision())
                || !currency.priceRevision().equals(a.priceRevision()) || !text(row,"deployment_id").equals(a.deploymentId())
                || !("dw-model-"+currency.modelId()+"-r"+currency.modelRevision()+"-p"+currency.priceRevision()).equals(a.route())
                    || !currency.effectiveCostDigest().equals(a.effectiveCostDigest())))throw unavailable();
        if(managed!=null){
            if(managedConfigurations.size()!=1 || !managed.pricingDigest().equals(NativeCostSchema.pricingDigest(cost.pricing())))throw unavailable();
            managedConfigurations.getFirst().requireCurrent(managed);
        }
        reviews.getFirst().requireCurrent(currency,Instant.now());
    }

    private static Result missing(Check check){return new Result(check,false,List.of("NATIVE_QUALIFICATION_COST_SOURCE_UNAVAILABLE"));}
    private static EnterpriseException unavailable(){return new EnterpriseException("NATIVE_QUALIFICATION_COST_SOURCE_UNAVAILABLE",409,"原检查成本、人民币或价格保持来源无法核对");}
    private static String text(Map<String,Object> row,String key){return Objects.toString(row.get(key),null);}
}
