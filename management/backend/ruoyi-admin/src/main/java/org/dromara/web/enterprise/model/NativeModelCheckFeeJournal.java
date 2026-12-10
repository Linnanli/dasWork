package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.EnterpriseActor;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.EnterpriseStore;
import org.dromara.web.enterprise.gateway.NativeLogContracts;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;

import java.math.BigDecimal;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

/** Original native fee readbacks only. It never calculates, aggregates or settles money. */
@Service
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class NativeModelCheckFeeJournal {
    public record Source(String operationId,String checkId,String caseId,String claimId,int ordinal,String logicalRequestId,
        String fingerprint,String deploymentId,String effectiveCostDigest,String reportPayloadSha256,String bindingJson,String channelDigest) { }
    private final EnterpriseStore store;
    private final EnterpriseSessions sessions;
    public NativeModelCheckFeeJournal(EnterpriseStore store,EnterpriseSessions sessions){this.store=store;this.sessions=sessions;}

    /** A fee read before a signed report exists remains a live observation and grants no retained authority. */
    public Source begin(String operationId,String caseId,String channelDigest) {
        AiJson.uuid(operationId);
        if(!NativeModelDiagnosticSuite.isCallCase(caseId) || channelDigest==null || !channelDigest.matches("[0-9a-f]{64}"))throw unavailable();
        return store.tx(()->{store.lockInstance();return original(operationId,caseId,channelDigest);});
    }

    /** Network read and current admin origin are rechecked against the same immutable report before append. */
    public void record(EnterpriseActor actor,String sessionRef,Source source,NativeModelCheckSpendLogReadService.Observation reading) {
        if(source==null)return;
        actor.requireAiAdmin();validate(source,reading);
        store.tx(()->{
            store.lockInstance();store.requireCurrentActor(actor);
            sessions.requireAiOriginCommit(actor.userId(),actor.authVersion(),sessionRef);
            if(!source.equals(original(source.operationId(),source.caseId(),source.channelDigest())))throw unavailable();
            store.jdbc().update("""
                insert into enterprise_ai_native_model_check_fee_observation(id,operation_id,check_id,call_claim_id,case_id,ordinal,
                    logical_request_id,fingerprint,deployment_id,effective_cost_digest,report_payload_sha256,qualification_binding,
                    channel_digest,state,native_request_id,raw_amount,native_status,native_started_at,native_ended_at,observed_at)
                values(?::uuid,?::uuid,?::uuid,?::uuid,?,?,?::uuid,?,?::uuid,?,?,?::jsonb,?,?,?,?,?,?,?,?)
                """,UUID.randomUUID(),source.operationId(),source.checkId(),source.claimId(),source.caseId(),source.ordinal(),
                source.logicalRequestId(),source.fingerprint(),source.deploymentId(),source.effectiveCostDigest(),source.reportPayloadSha256(),
                source.bindingJson(),source.channelDigest(),reading.state(),reading.nativeRequestId(),
                reading.rawAmount()==null?null:new BigDecimal(reading.rawAmount()),reading.nativeStatus(),time(reading.startedAt()),
                time(reading.endedAt()),time(reading.observedAt()));
            return null;
        });
    }

    private Source original(String operationId,String caseId,String channelDigest) {
        var rows=store.jdbc().queryForList("""
            select d.check_id,d.deployment_id,d.effective_cost_digest,d.qualification_binding,r.payload_sha256,
                c.id,c.ordinal,c.logical_request_id,c.authenticated_key_fingerprint
            from enterprise_ai_native_model_check_intent d
            join enterprise_ai_native_model_check_result r on r.operation_id=d.operation_id and r.check_id=d.check_id
            join enterprise_ai_native_model_check_call_claim c on c.operation_id=d.operation_id
            join enterprise_ai_native_model_check_key_ack a on a.operation_id=d.operation_id and a.fingerprint=c.authenticated_key_fingerprint
            where d.operation_id=?::uuid and c.case_id=? and d.qualification_binding is not null
            """,operationId,caseId);
        if(rows.isEmpty())return null;
        if(rows.size()!=1)throw unavailable();var row=rows.getFirst();
        return new Source(operationId,row.get("check_id").toString(),caseId,row.get("id").toString(),((Number)row.get("ordinal")).intValue(),
            row.get("logical_request_id").toString(),row.get("authenticated_key_fingerprint").toString(),row.get("deployment_id").toString(),
            row.get("effective_cost_digest").toString(),row.get("payload_sha256").toString(),row.get("qualification_binding").toString(),channelDigest);
    }

    private static void validate(Source source,NativeModelCheckSpendLogReadService.Observation reading) {
        if(reading==null || !source.operationId().equals(reading.operationId()) || !source.caseId().equals(reading.caseId())
            || source.ordinal()!=reading.ordinal() || !"LITELLM_SPEND_LOGS_V2".equals(reading.source())
            || reading.state()==null || !List.of("PRESENT","MISSING","UNKNOWN").contains(reading.state()))throw unavailable();
        try {
            Instant observed=Instant.parse(reading.observedAt());
            if("PRESENT".equals(reading.state())) {
                var amount=new BigDecimal(reading.rawAmount());
                if(amount.signum()<0 || amount.precision()>38 || Math.abs(amount.scale())>128
                    || !"UNVERIFIED".equals(reading.currencyEvidence())
                    || !NativeLogContracts.validDiagnosticRequestId(reading.nativeRequestId())
                    || reading.nativeStatus()!=null && !reading.nativeStatus().matches("[A-Za-z0-9_-]{1,64}")
                    || Instant.parse(reading.endedAt()).isBefore(Instant.parse(reading.startedAt()))
                    || Instant.parse(reading.endedAt()).isAfter(observed.plusSeconds(5)))throw unavailable();
            }else if(reading.nativeRequestId()!=null || reading.rawAmount()!=null || reading.currencyEvidence()!=null
                || reading.nativeStatus()!=null || reading.startedAt()!=null || reading.endedAt()!=null)throw unavailable();
        }catch(RuntimeException invalid){throw unavailable();}
    }
    private static Timestamp time(String value){return value==null?null:Timestamp.from(Instant.parse(value));}
    private static EnterpriseException unavailable(){return new EnterpriseException("NATIVE_DIAGNOSTIC_SPEND_SOURCE_UNAVAILABLE",409,"原诊断报告、调用或费用观察无法核对");}
}
