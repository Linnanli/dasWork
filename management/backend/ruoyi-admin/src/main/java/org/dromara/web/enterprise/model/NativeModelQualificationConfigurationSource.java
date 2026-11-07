package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseStore;
import org.dromara.web.enterprise.gateway.NativeManagedConfigurationService;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import java.sql.Timestamp;
import java.util.List;
import java.util.Objects;

/**
 * Original single management-channel configuration; legacy deployment proofs cannot qualify it.
 * The historical SQL table and evidence kind stay stable for saved records; only the managed profile is accepted.
 */
@Service @ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class NativeModelQualificationConfigurationSource implements NativeModelQualificationEvidence {
    private final EnterpriseStore store;
    private final AiJson json;
    private final List<NativeManagedConfigurationService> managedConfigurations;
    public NativeModelQualificationConfigurationSource(EnterpriseStore store,AiJson json,
        List<NativeManagedConfigurationService> managedConfigurations) {
        this.store=store;this.json=json;this.managedConfigurations=List.copyOf(managedConfigurations);
    }
    public void recordCommit(String operationId,NativeModelDiagnosticPreflightService.Inspection inspection) {
        if(!TransactionSynchronizationManager.isActualTransactionActive())throw new IllegalStateException("原检查配置来源必须同事务保存");
        if(managedConfigurations.size()!=1 || inspection==null || inspection.managedSource()==null
            || !"READY".equals(inspection.view().state()) || !inspection.view().blockedReasons().isEmpty())throw unavailable();
        var source=inspection.managedSource();managedConfigurations.getFirst().requireCurrent(source);
        int inserted=store.jdbc().update("""
            insert into enterprise_ai_native_model_check_fleet_source(operation_id,check_id,qualification_binding,serving_source,observed_at,contract_version)
            select operation_id,check_id,qualification_binding,?::jsonb,?,? from enterprise_ai_native_model_check_intent where operation_id=?::uuid
            """,json.write(source),Timestamp.from(source.checkedAt()),NativeManagedConfigurationService.PROFILE,AiJson.uuid(operationId));
        if(inserted!=1)throw unavailable();
    }
    @Override public Kind kind(){return Kind.SERVING_FLEET;}
    @Override public Result evaluate(Check check) {
        return evaluateSource(check);
    }
    @Override public Result observe(Check check) {
        return evaluateSource(check);
    }
    private Result evaluateSource(Check check) {
        try {
            var rows=store.jdbc().queryForList("""
                select s.*,c.retention_source,c.effective_cost_digest,r.payload_sha256,
                    enterprise_ai_native_model_business_binding(d.model_id,d.model_revision,d.price_revision) as current_binding
                from enterprise_ai_native_model_check_fleet_source s
                join enterprise_ai_native_model_check_intent d on d.operation_id=s.operation_id and d.check_id=s.check_id
                join enterprise_ai_native_model_check_cost_source c on c.operation_id=s.operation_id and c.check_id=s.check_id
                join enterprise_ai_native_model_check_result r on r.operation_id=s.operation_id and r.check_id=s.check_id
                where s.operation_id=?::uuid and s.check_id=?::uuid and s.qualification_binding=d.qualification_binding
                    and s.qualification_binding=c.qualification_binding
                """,AiJson.uuid(check.operationId()),AiJson.uuid(check.checkId()));
            if(rows.size()!=1)return missing(check);var row=rows.getFirst();
            if(!check.reportPayloadSha256().equals(row.get("payload_sha256")) || !check.effectiveCostDigest().equals(row.get("effective_cost_digest"))
                || !check.binding().equals(json.read(row.get("qualification_binding").toString(),AiModelQualification.Binding.class))
                || !check.binding().equals(json.read(Objects.toString(row.get("current_binding"),"null"),AiModelQualification.Binding.class)))return missing(check);
            if(NativeManagedConfigurationService.PROFILE.equals(row.get("contract_version"))){
                if(managedConfigurations.size()!=1 || !row.get("serving_source").toString().equals(row.get("retention_source").toString()))return missing(check);
                var source=json.read(row.get("serving_source").toString(),NativeManagedConfigurationService.Observed.class);
                managedConfigurations.getFirst().requireCurrent(source);
                return new Result(check,true,List.of());
            }
            return missing(check);
        }catch(RuntimeException invalid){return missing(check);}
    }
    private static Result missing(Check check){return new Result(check,false,List.of("NATIVE_QUALIFICATION_FLEET_SOURCE_UNAVAILABLE"));}
    private static EnterpriseException unavailable(){return new EnterpriseException("NATIVE_QUALIFICATION_FLEET_SOURCE_UNAVAILABLE",409,"原检查管理通道配置来源无法核对");}
}
