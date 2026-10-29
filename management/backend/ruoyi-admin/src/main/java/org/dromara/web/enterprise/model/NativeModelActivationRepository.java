package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.*;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.time.Instant;
import java.util.*;

/** Frozen business activation and its atomic local receipt. Native prices and in-flight identities are never rewritten. */
@Component
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class NativeModelActivationRepository {
    public record Candidate(String modelId,String revision,String priceRevision,String checkId,String checkOperationId,
        String modelVersion,String providerId,String providerVersion,String providerConfigVersion,String credentialVersion,
        String providerDisableEpoch,String modelDisableEpoch,String configDigest,String effectiveCostDigest,
        String organizationVersion,String policyEpoch,String controlVersion,String previousRevision,String previousPriceRevision,
        List<String> blockedReasons) {
        AiModelQualification.Binding binding() {
            return new AiModelQualification.Binding(modelId,revision,priceRevision,configDigest,providerId,
                providerConfigVersion,credentialVersion,providerDisableEpoch,modelDisableEpoch);
        }
    }
    public record Plan(String operationId,String previewId,Candidate candidate) { }
    private final EnterpriseStore store;
    private final AiJson json;
    private final AiControlService control;
    private final List<AiModelQualification> qualifications;

    public NativeModelActivationRepository(EnterpriseStore store,AiJson json,AiControlService control,List<AiModelQualification> qualifications) {
        this.store=store;this.json=json;this.control=control;this.qualifications=List.copyOf(qualifications);
    }

    /** Caller owns the current administrator and short business transaction; qualification sources must be local. */
    public Candidate candidate(String modelId,String revision,String priceRevision,String checkId) {
        transaction();long model=AiJson.version(modelId,false),mapping=AiJson.version(revision,false),price=AiJson.version(priceRevision,false);
        String check=AiJson.uuid(checkId).toString();store.lockInstance();control.lockControl();
        var rows=store.jdbc().queryForList("""
            select m.version as model_version,m.disable_epoch as model_disable_epoch,m.active_revision,m.active_price_revision,
                r.provider_id,r.provider_config_version,r.config_digest,r.retired_at,r.snapshot as mapping,
                p.version as provider_version,p.state as provider_state,p.current_config_version,p.disable_epoch as provider_disable_epoch,
                pr.effective_at,pr.currency,pr.cost_source,pr.snapshot as price,n.effective_cost_digest,n.deployment_id,
                ref.credential_version,
                exists(select 1 from enterprise_ai_native_provider_credential source join enterprise_ai_operation op on op.id=source.operation_id
                    where source.operation_id=ref.credential_operation_id and source.provider_id=r.provider_id
                    and source.credential_version=ref.credential_version and source.send_state='SEND_CLAIMED' and source.write_ack_at is not null
                    and not op.cancel_requested and op.state not in ('FAILED','CANCELLED')
                    and not exists(select 1 from enterprise_ai_native_credential_reference_fence f
                        where f.provider_id=source.provider_id and f.credential_version=source.credential_version)) as credential_current,
                c.version as control_version,c.policy_epoch,i.organization_version
            from enterprise_ai_model m join enterprise_ai_model_revision r on r.model_id=m.id and r.revision=?
            join enterprise_ai_provider p on p.id=r.provider_id
            join enterprise_ai_price_revision pr on pr.model_id=m.id and pr.model_revision=r.revision and pr.revision=?
            join enterprise_ai_native_model_revision n on (n.model_id,n.model_revision,n.price_revision)=(m.id,r.revision,pr.revision)
            join enterprise_ai_native_model_credential ref on (ref.model_id,ref.model_revision,ref.price_revision)=(m.id,r.revision,pr.revision)
            cross join enterprise_ai_control_state c join enterprise_instance i on i.id=c.instance_id
            where m.id=? and c.instance_id=1
            """,mapping,price,model);
        if(rows.size()!=1)throw unavailable("NATIVE_ACTIVATION_CANDIDATE_UNAVAILABLE");
        var row=rows.getFirst();var blockers=new LinkedHashSet<String>();
        if(row.get("retired_at")!=null)blockers.add("NATIVE_REVISION_RETIRED");
        if(!"ENABLED".equals(row.get("provider_state")))blockers.add("PROVIDER_NOT_ENABLED");
        if(!Objects.equals(row.get("current_config_version"),row.get("provider_config_version")))blockers.add("NATIVE_ACTIVATION_SOURCE_CHANGED");
        if(!Boolean.TRUE.equals(row.get("credential_current")))blockers.add("CREDENTIAL_NOT_CURRENT");
        if(!json.read(row.get("mapping").toString(),AiCatalogContracts.ModelRevisionSnapshot.class).missingFields().isEmpty())blockers.add("MAPPING_INCOMPLETE");
        Object missing=EnterpriseStore.jsonMap(row.get("price").toString()).get("missingFields");
        if(!"CNY".equals(row.get("currency"))||!"LITELLM_NATIVE".equals(row.get("cost_source")))blockers.add("NATIVE_PRICE_CURRENCY_UNVERIFIED");
        if(EnterpriseStore.instant(row.get("effective_at")).isAfter(Instant.now()))blockers.add("PRICE_NOT_EFFECTIVE");
        if(Boolean.TRUE.equals(store.jdbc().queryForObject("""
            select exists(select 1 from enterprise_ai_native_model_retirement_intent where model_id=? and model_revision=?)
                or exists(select 1 from enterprise_ai_operation where target_type='MODEL' and target_id=?
                    and kind='REVISION_RETIRE' and desired_revision=? and state in ('ACCEPTED','RUNNING','UNKNOWN','RECOVERY_REQUIRED'))
            """,Boolean.class,model,mapping,model,mapping)))blockers.add("RETIREMENT_IN_PROGRESS");
        var reports=store.jdbc().queryForList("""
            select d.operation_id,d.expected_model_version,d.config_digest,d.effective_cost_digest,d.deployment_id,d.organization_version,d.policy_epoch,
                d.qualification_binding,o.state,o.cleanup_state,o.cancel_requested,r.outcome
            from enterprise_ai_native_model_check_intent d join enterprise_ai_operation o on o.id=d.operation_id
            left join enterprise_ai_native_model_check_result r on r.operation_id=d.operation_id
            where d.check_id=?::uuid and d.model_id=? and d.model_revision=? and d.price_revision=?
            """,check,model,mapping,price);
        String checkOperation=null;
        if(reports.size()!=1)blockers.add("NATIVE_ACTIVATION_CHECK_UNAVAILABLE");
        else {
            var report=reports.getFirst();checkOperation=text(report,"operation_id");
            var binding=new AiModelQualification.Binding(modelId,revision,priceRevision,text(row,"config_digest"),
                text(row,"provider_id"),text(row,"provider_config_version"),text(row,"credential_version"),
                text(row,"provider_disable_epoch"),text(row,"model_disable_epoch"));
            if(report.get("qualification_binding")==null)blockers.add("NATIVE_CHECK_BINDING_UNAVAILABLE");
            else if(!binding.equals(json.read(report.get("qualification_binding").toString(),AiModelQualification.Binding.class)))
                blockers.add("NATIVE_CHECK_BINDING_CHANGED");
            if(!"SUCCEEDED".equals(report.get("state"))||!"CONFIRMED".equals(report.get("cleanup_state"))
                ||Boolean.TRUE.equals(report.get("cancel_requested"))||report.get("outcome")==null)
                blockers.add("NATIVE_ACTIVATION_CHECK_NOT_PASSED");
            else {
                var outcome=json.read(report.get("outcome").toString(),NativeDiagnosticSuiteOutcome.class);
                if(!"PASSED".equals(outcome.state())||!outcome.runtimeClosed())blockers.add("NATIVE_ACTIVATION_CHECK_NOT_PASSED");
            }
            if(!Objects.equals(report.get("expected_model_version"),row.get("model_version"))
                ||!Objects.equals(report.get("config_digest"),row.get("config_digest"))
                ||!Objects.equals(report.get("effective_cost_digest"),row.get("effective_cost_digest"))
                ||!Objects.equals(report.get("deployment_id"),row.get("deployment_id"))
                ||!Objects.equals(report.get("organization_version"),row.get("organization_version"))
                ||!Objects.equals(report.get("policy_epoch"),row.get("policy_epoch")))blockers.add("NATIVE_ACTIVATION_SOURCE_CHANGED");
        }
        var value=new Candidate(modelId,revision,priceRevision,check,checkOperation,text(row,"model_version"),text(row,"provider_id"),
            text(row,"provider_version"),text(row,"provider_config_version"),text(row,"credential_version"),text(row,"provider_disable_epoch"),
            text(row,"model_disable_epoch"),text(row,"config_digest"),text(row,"effective_cost_digest"),text(row,"organization_version"),
            text(row,"policy_epoch"),text(row,"control_version"),text(row,"active_revision"),text(row,"active_price_revision"),List.of());
        boolean qualifiedPrice=false;
        if(qualifications.size()!=1)blockers.add("QUALIFICATION_NOT_CONNECTED");
        else {
            var qualified=qualifications.getFirst().blockedReasons(value.binding(),value.checkId());
            if(qualified==null)blockers.add("QUALIFICATION_UNAVAILABLE");else blockers.addAll(qualified);
            qualifiedPrice=qualified!=null && qualified.isEmpty();
        }
        if(AiModelQualification.priceIncomplete(missing,qualifiedPrice))blockers.add("PRICE_INCOMPLETE");
        return new Candidate(value.modelId(),value.revision(),value.priceRevision(),value.checkId(),value.checkOperationId(),value.modelVersion(),
            value.providerId(),value.providerVersion(),value.providerConfigVersion(),value.credentialVersion(),value.providerDisableEpoch(),
            value.modelDisableEpoch(),value.configDigest(),value.effectiveCostDigest(),value.organizationVersion(),value.policyEpoch(),
            value.controlVersion(),value.previousRevision(),value.previousPriceRevision(),List.copyOf(blockers));
    }

    public void register(String operationId,String previewId,Candidate candidate) {
        transaction();requireReady(candidate);
        store.jdbc().update("insert into enterprise_ai_native_model_activation_intent(operation_id,preview_id,model_id,model_revision,price_revision,check_id,snapshot) values(?::uuid,?::uuid,?,?,?,?::uuid,?::jsonb)",
            AiJson.uuid(operationId),AiJson.uuid(previewId),Long.parseLong(candidate.modelId()),Long.parseLong(candidate.revision()),
            Long.parseLong(candidate.priceRevision()),AiJson.uuid(candidate.checkId()),json.write(candidate));
    }

    /** Only a real historical atomic receipt can name a rollback target; current qualification is checked separately. */
    public Optional<String> rollbackTarget(Candidate value) {
        transaction();
        if(Objects.equals(value.revision(),value.previousRevision())&&Objects.equals(value.priceRevision(),value.previousPriceRevision()))
            return Optional.empty();
        return store.jdbc().queryForList("""
            select r.operation_id::text from enterprise_ai_native_model_activation_receipt r
            join enterprise_ai_native_model_activation_intent i on i.operation_id=r.operation_id
            join enterprise_ai_operation o on o.id=r.operation_id
            where r.model_id=? and i.model_revision=? and i.price_revision=? and r.applied_model_version<?
                and o.state='SUCCEEDED' and not o.cancel_requested
            order by r.applied_model_version desc limit 1
            """,Long.parseLong(value.modelId()),Long.parseLong(value.revision()),Long.parseLong(value.priceRevision()),
            Long.parseLong(value.modelVersion())).stream().map(row->text(row,"operation_id")).findFirst();
    }

    public void registerRollback(String operationId,String historicalOperationId) {
        transaction();
        store.jdbc().update("insert into enterprise_ai_native_model_rollback_intent(operation_id,historical_operation_id) values(?::uuid,?::uuid)",
            AiJson.uuid(operationId),AiJson.uuid(historicalOperationId));
    }

    public Plan get(String operationId) {
        var rows=store.jdbc().queryForList("select * from enterprise_ai_native_model_activation_intent where operation_id=?::uuid",AiJson.uuid(operationId));
        if(rows.size()!=1)throw unavailable("NATIVE_ACTIVATION_INTENT_UNAVAILABLE");
        var row=rows.getFirst();var value=json.read(row.get("snapshot").toString(),Candidate.class);
        if(!text(row,"model_id").equals(value.modelId())||!text(row,"model_revision").equals(value.revision())
            ||!text(row,"price_revision").equals(value.priceRevision())||!text(row,"check_id").equals(value.checkId()))
            throw unavailable("NATIVE_ACTIVATION_INTENT_UNAVAILABLE");
        return new Plan(AiJson.uuid(operationId).toString(),text(row,"preview_id"),value);
    }

    public void requireCurrent(Plan plan) {
        var frozen=plan.candidate();var current=candidate(frozen.modelId(),frozen.revision(),frozen.priceRevision(),frozen.checkId());
        requireReady(current);
        if(!frozen.equals(current))throw unavailable("NATIVE_ACTIVATION_SOURCE_CHANGED");
        var rollback=store.jdbc().queryForList("select historical_operation_id::text from enterprise_ai_native_model_rollback_intent where operation_id=?::uuid",AiJson.uuid(plan.operationId()));
        if(!rollback.isEmpty()&&!rollbackTarget(current).filter(text(rollback.getFirst(),"historical_operation_id")::equals).isPresent())
            throw unavailable("NATIVE_ROLLBACK_TARGET_UNAVAILABLE");
    }

    /** Called only by the owning operation's fenced commit, together with its final result and revocation event. */
    public void apply(AiOperationService.Work work,AiContracts.OperationResult result) {
        transaction();var plan=get(work.operation().id());requireCurrent(plan);var value=plan.candidate();
        store.jdbc().update("""
            insert into enterprise_ai_native_model_activation_receipt(operation_id,model_id,applied_model_version,policy_epoch,
                sender_event_id,sender_worker_id,sender_fence,sender_operation_version,applied_at)
            values(?::uuid,?,?,?,?::uuid,?::uuid,?,?,?::timestamptz)
            """,plan.operationId(),Long.parseLong(value.modelId()),Long.parseLong(result.appliedVersion()),Long.parseLong(result.policyEpoch()),
            work.eventId(),work.workerId(),work.fence(),work.operationVersion(),result.appliedAt());
        int changed=store.jdbc().update("""
            update enterprise_ai_model set active_revision=?,active_price_revision=?,enabled=true,version=version+1,updated_at=?::timestamptz
            where id=? and version=? and disable_epoch=?
            """,Long.parseLong(value.revision()),Long.parseLong(value.priceRevision()),result.appliedAt(),Long.parseLong(value.modelId()),
            Long.parseLong(value.modelVersion()),Long.parseLong(value.modelDisableEpoch()));
        if(changed!=1)throw unavailable("NATIVE_ACTIVATION_SOURCE_CHANGED");
        control.change("MODEL_ACTIVATED","MODEL",Long.parseLong(value.modelId()),Long.parseLong(result.appliedVersion()),true,true);
    }

    public <T>T read(java.util.function.Supplier<T> action) {return store.tx(action);}
    public static void requireReady(Candidate value) {
        if(!value.blockedReasons().isEmpty())throw new EnterpriseException("NATIVE_ACTIVATION_BLOCKED",422,"候选报告或业务资格尚未核清",Map.of("blockedReasons",value.blockedReasons()));
    }
    private static String text(Map<String,Object> row,String field) {return Objects.toString(row.get(field),null);}
    private static EnterpriseException unavailable(String code) {return new EnterpriseException(code,409,"原激活候选、报告或控制版本已变化");}
    private static void transaction() {if(!TransactionSynchronizationManager.isActualTransactionActive())throw new IllegalStateException("模型激活必须在业务事务中核对");}
}
