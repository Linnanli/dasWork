package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.EnterpriseStore;
import org.dromara.web.enterprise.gateway.NativeV1AdminAdapter;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;

import java.util.List;

/** Local readback authority for all seven original native fees; CNY and supplier settlement are separate. */
@Service
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class NativeModelQualificationFeeSource implements NativeModelQualificationEvidence {
    private final EnterpriseStore store;
    private final AiJson json;
    private final ObjectProvider<NativeV1AdminAdapter> nativeAdmin;
    public NativeModelQualificationFeeSource(EnterpriseStore store,AiJson json,ObjectProvider<NativeV1AdminAdapter> nativeAdmin) {
        this.store=store;this.json=json;this.nativeAdmin=nativeAdmin;
    }
    public Kind kind(){return Kind.FEES;}
    public Result evaluate(Check check) {
        var admin=nativeAdmin.getIfAvailable();
        if(admin==null)return missing(check);
        String channel=admin.channelDigest();
        var rows=store.jdbc().queryForList("""
            select c.case_id as original_case_id,c.id as original_claim_id,c.ordinal as original_ordinal,
                c.logical_request_id as original_request_id,c.authenticated_key_fingerprint as original_fingerprint,f.*,
                r.outcome->>'completedAt' as report_completed_at,
                item->>'startedAt' as case_started_at,item->>'completedAt' as case_completed_at,
                k.visibility as latest_key_visibility,k.recorded_at as key_observed_at
            from enterprise_ai_native_model_check_call_claim c
            join enterprise_ai_native_model_check_result r on r.operation_id=c.operation_id
            cross join lateral jsonb_array_elements(r.outcome->'cases') item
            left join lateral(select * from enterprise_ai_native_model_check_fee_observation
                where operation_id=c.operation_id and case_id=c.case_id order by recorded_at desc,id desc limit 1) f on true
            left join lateral(select visibility,recorded_at from enterprise_ai_native_model_check_key_observation
                where operation_id=c.operation_id order by recorded_at desc,id desc limit 1) k on true
            where c.operation_id=?::uuid and item->>'caseId'=c.case_id
            """,check.operationId());
        if(rows.size()!=NativeModelDiagnosticSuite.maxCalls())return missing(check);
        var cases=new java.util.HashSet<String>();
        for(var row:rows) {
            String caseId=(String)row.get("original_case_id");
            if(!NativeModelDiagnosticSuite.isCallCase(caseId) || !cases.add(caseId) || !"PRESENT".equals(row.get("state"))
                || !caseId.equals(row.get("case_id")) || !row.get("original_claim_id").equals(row.get("call_claim_id"))
                || !row.get("original_ordinal").equals(row.get("ordinal"))
                || !row.get("original_request_id").equals(row.get("logical_request_id"))
                || !row.get("original_fingerprint").equals(row.get("fingerprint"))
                || !"success".equals(row.get("native_status")) || channel==null || !channel.equals(row.get("channel_digest"))
                || !check.checkId().equals(text(row,"check_id")) || !check.reportPayloadSha256().equals(row.get("report_payload_sha256"))
                || !check.effectiveCostDigest().equals(row.get("effective_cost_digest")) || row.get("qualification_binding")==null
                || !check.binding().equals(json.read(row.get("qualification_binding").toString(),AiModelQualification.Binding.class))
                || !"MISSING".equals(row.get("latest_key_visibility")) || row.get("key_observed_at")==null
                || row.get("observed_at")==null || row.get("native_started_at")==null || row.get("native_ended_at")==null)
                return missing(check);
            var observed=EnterpriseStore.instant(row.get("observed_at"));
            if(observed.isBefore(java.time.Instant.parse(text(row,"report_completed_at")))
                || observed.isBefore(EnterpriseStore.instant(row.get("key_observed_at")))
                || EnterpriseStore.instant(row.get("native_started_at")).isBefore(java.time.Instant.parse(text(row,"case_started_at")).minusSeconds(5))
                || EnterpriseStore.instant(row.get("native_ended_at")).isAfter(java.time.Instant.parse(text(row,"case_completed_at")).plusSeconds(5)))
                return missing(check);
        }
        return new Result(check,true,List.of());
    }
    private static Result missing(Check check){return new Result(check,false,List.of("NATIVE_DIAGNOSTIC_FEES_UNVERIFIED"));}
    private static String text(java.util.Map<String,Object> row,String key){return java.util.Objects.toString(row.get(key),null);}
}
