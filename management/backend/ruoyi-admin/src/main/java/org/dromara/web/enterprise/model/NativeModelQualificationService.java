package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.EnterpriseStore;
import org.dromara.web.enterprise.execution.ExecutionProof;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;

import java.time.Instant;
import java.util.*;

/** Production qualification joins the selected immutable report to current business owners and independent local authorities. */
@Service
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class NativeModelQualificationService implements AiModelQualification {
    private final EnterpriseStore store;
    private final AiJson json;
    private final List<NativeModelQualificationEvidence> evidence;

    public NativeModelQualificationService(EnterpriseStore store,AiJson json,List<NativeModelQualificationEvidence> evidence) {
        this.store=store;this.json=json;this.evidence=List.copyOf(evidence);
    }

    /** Employee availability follows the latest real activation receipt, never a newer unrelated passed check. */
    @Override public List<String> blockedReasons(Binding binding) {
        return latest(binding,false);
    }
    @Override public List<String> observeBlockedReasons(Binding binding) {
        return latest(binding,true);
    }
    private List<String> latest(Binding binding,boolean observation) {
        if(!valid(binding))return List.of("QUALIFICATION_UNAVAILABLE");
        return store.tx(()->{
            if(!observation)store.lockInstance();
            var receipts=store.jdbc().queryForList("""
                select i.check_id,i.model_revision,i.price_revision,r.applied_model_version,m.version,m.active_revision,m.active_price_revision,
                    o.state,o.result,o.cancel_requested,m.enabled
                from enterprise_ai_native_model_activation_receipt r
                join enterprise_ai_native_model_activation_intent i on i.operation_id=r.operation_id
                join enterprise_ai_operation o on o.id=r.operation_id
                join enterprise_ai_model m on m.id=r.model_id
                where r.model_id=? order by r.applied_model_version desc limit 1
                """,Long.parseLong(binding.modelId()));
            if(receipts.size()!=1)return List.of("NATIVE_QUALIFICATION_ACTIVATION_RECEIPT_UNAVAILABLE");
            var row=receipts.getFirst();
            if(!binding.revision().equals(text(row,"model_revision")) || !binding.priceRevision().equals(text(row,"price_revision"))
                || !binding.revision().equals(text(row,"active_revision")) || !binding.priceRevision().equals(text(row,"active_price_revision"))
                || EnterpriseStore.number(row.get("version"))<EnterpriseStore.number(row.get("applied_model_version"))
                || !Boolean.TRUE.equals(row.get("enabled")) || !"SUCCEEDED".equals(row.get("state"))
                || row.get("result")==null || Boolean.TRUE.equals(row.get("cancel_requested")))
                return List.of("NATIVE_QUALIFICATION_ACTIVATION_RECEIPT_UNAVAILABLE");
            return selected(binding,text(row,"check_id"),observation);
        });
    }

    @Override public List<String> blockedReasons(Binding binding,String checkId) {
        if(!valid(binding))return List.of("QUALIFICATION_UNAVAILABLE");
        String check=AiJson.uuid(checkId).toString();
        return store.tx(()->{store.lockInstance();return selected(binding,check);});
    }

    private List<String> selected(Binding binding,String checkId) {
        return selected(binding,checkId,false);
    }
    private List<String> selected(Binding binding,String checkId,boolean observation) {
        var blockers=new LinkedHashSet<String>();
        var rows=store.jdbc().queryForList("""
            select d.operation_id,d.qualification_binding,d.config_digest,d.effective_cost_digest,d.deployment_id,
                o.state,o.cancel_requested,o.cleanup_state,r.outcome,r.payload_sha256,r.check_id as result_check_id,
                r.execution_instance_id,r.session_ref,
                enterprise_ai_native_model_business_binding(d.model_id,d.model_revision,d.price_revision) as current_binding,
                n.effective_cost_digest as current_cost_digest,n.deployment_id as current_deployment_id,
                p.state as provider_state,p.current_config_version,mr.retired_at,mr.snapshot as mapping,
                pr.currency,pr.cost_source,pr.effective_at,pr.snapshot as price,
                exists(select 1 from enterprise_ai_native_model_retirement_intent t
                    where (t.model_id,t.model_revision)=(d.model_id,d.model_revision))
                    or exists(select 1 from enterprise_ai_operation retirement where retirement.target_type='MODEL'
                        and retirement.target_id=d.model_id and retirement.kind='REVISION_RETIRE'
                        and retirement.desired_revision=d.model_revision
                        and retirement.state in ('ACCEPTED','RUNNING','UNKNOWN','RECOVERY_REQUIRED')) as retirement_pending,
                exists(select 1 from enterprise_ai_native_provider_credential c join enterprise_ai_operation co on co.id=c.operation_id
                    join enterprise_ai_native_model_credential ref on ref.credential_operation_id=c.operation_id
                    where (ref.model_id,ref.model_revision,ref.price_revision)=(d.model_id,d.model_revision,d.price_revision)
                    and c.provider_id=ref.provider_id and c.credential_version=ref.credential_version
                    and c.provider_config_version=mr.provider_config_version and c.send_state='SEND_CLAIMED' and c.write_ack_at is not null
                    and not co.cancel_requested and co.state not in ('FAILED','CANCELLED')
                    and not exists(select 1 from enterprise_ai_native_credential_reference_fence f
                        where f.provider_id=c.provider_id and f.credential_version=c.credential_version)) as credential_current,
                a.fingerprint,k.visibility as key_visibility,k.recorded_at as key_observed_at
            from enterprise_ai_native_model_check_intent d join enterprise_ai_operation o on o.id=d.operation_id
            left join enterprise_ai_native_model_check_result r on r.operation_id=d.operation_id
            left join enterprise_ai_model m on m.id=d.model_id
            left join enterprise_ai_model_revision mr on (mr.model_id,mr.revision)=(d.model_id,d.model_revision)
            left join enterprise_ai_provider p on p.id=mr.provider_id
            left join enterprise_ai_price_revision pr on (pr.model_id,pr.model_revision,pr.revision)=(d.model_id,d.model_revision,d.price_revision)
            left join enterprise_ai_native_model_revision n on (n.model_id,n.model_revision,n.price_revision)=(d.model_id,d.model_revision,d.price_revision)
            left join enterprise_ai_native_model_check_key_ack a on a.operation_id=d.operation_id
            left join lateral(select visibility,recorded_at from enterprise_ai_native_model_check_key_observation
                where operation_id=d.operation_id order by recorded_at desc,id desc limit 1) k on true
            where d.check_id=?::uuid and d.model_id=? and d.model_revision=? and d.price_revision=?
            """,checkId,Long.parseLong(binding.modelId()),Long.parseLong(binding.revision()),Long.parseLong(binding.priceRevision()));
        if(rows.size()!=1)return List.of("NATIVE_ACTIVATION_CHECK_UNAVAILABLE");
        var row=rows.getFirst();
        if(row.get("qualification_binding")==null)blockers.add("NATIVE_CHECK_BINDING_UNAVAILABLE");
        else if(!binding.equals(json.read(row.get("qualification_binding").toString(),Binding.class)))blockers.add("NATIVE_CHECK_BINDING_CHANGED");
        if(row.get("current_binding")==null || !binding.equals(json.read(row.get("current_binding").toString(),Binding.class)))
            blockers.add("NATIVE_CHECK_BINDING_CHANGED");
        if(!binding.configDigest().equals(row.get("config_digest")) || !Objects.equals(row.get("effective_cost_digest"),row.get("current_cost_digest"))
            || !Objects.equals(row.get("deployment_id"),row.get("current_deployment_id")))blockers.add("NATIVE_ACTIVATION_SOURCE_CHANGED");
        if(!"ENABLED".equals(row.get("provider_state")))blockers.add("PROVIDER_NOT_ENABLED");
        if(!binding.providerConfigVersion().equals(text(row,"current_config_version")) || !Boolean.TRUE.equals(row.get("credential_current")))
            blockers.add("CREDENTIAL_NOT_CURRENT");
        if(row.get("retired_at")!=null)blockers.add("NATIVE_REVISION_RETIRED");
        if(Boolean.TRUE.equals(row.get("retirement_pending")))blockers.add("RETIREMENT_IN_PROGRESS");
        if(row.get("mapping")==null || !json.read(row.get("mapping").toString(),AiCatalogContracts.ModelRevisionSnapshot.class).missingFields().isEmpty())
            blockers.add("MAPPING_INCOMPLETE");
        Object missing=row.get("price")==null?null:EnterpriseStore.jsonMap(row.get("price").toString()).get("missingFields");
        if(!"CNY".equals(row.get("currency")) || !"LITELLM_NATIVE".equals(row.get("cost_source")))blockers.add("NATIVE_PRICE_CURRENCY_UNVERIFIED");
        if(row.get("effective_at")==null || EnterpriseStore.instant(row.get("effective_at")).isAfter(Instant.now()))blockers.add("PRICE_NOT_EFFECTIVE");
        if(!"CONFIRMED".equals(row.get("cleanup_state")) || row.get("fingerprint")==null || !"MISSING".equals(row.get("key_visibility")))
            blockers.add("NATIVE_DIAGNOSTIC_KEY_CLEANUP_UNVERIFIED");
        NativeDiagnosticSuiteOutcome outcome=null;
        if(row.get("outcome")!=null) {
            try {
                outcome=json.read(row.get("outcome").toString(),NativeDiagnosticSuiteOutcome.class);
                if(!text(row,"operation_id").equals(outcome.operationId()) || !checkId.equals(outcome.checkId())
                    || !checkId.equals(text(row,"result_check_id")) || !outcome.executionInstanceId().equals(text(row,"execution_instance_id"))
                    || !outcome.sessionRef().equals(text(row,"session_ref")) || !outcome.authenticatedKeyFingerprint().equals(row.get("fingerprint"))
                    || !ExecutionProof.hash(outcome.payload()).equals(row.get("payload_sha256")))outcome=null;
            }catch(RuntimeException invalid){outcome=null;}
        }
        if(outcome==null || !"PASSED".equals(outcome.state()) || !outcome.runtimeClosed()
            || !"SUCCEEDED".equals(row.get("state")) || Boolean.TRUE.equals(row.get("cancel_requested")))
            blockers.add("NATIVE_ACTIVATION_CHECK_NOT_PASSED");
        if(outcome!=null && (row.get("key_observed_at")==null
            || EnterpriseStore.instant(row.get("key_observed_at")).isBefore(Instant.parse(outcome.completedAt()))))
            blockers.add("NATIVE_DIAGNOSTIC_KEY_CLEANUP_UNVERIFIED");
        boolean costVerified=false;
        if(outcome!=null) {
            var check=new NativeModelQualificationEvidence.Check(binding,checkId,text(row,"operation_id"),
                text(row,"effective_cost_digest"),text(row,"payload_sha256"));
            for(var kind:NativeModelQualificationEvidence.Kind.values()) {
                if(kind==NativeModelQualificationEvidence.Kind.FEES)continue;
                boolean verified=evaluate(kind,check,blockers,observation);
                if(kind==NativeModelQualificationEvidence.Kind.COST)costVerified=verified;
            }
        }
        if(AiModelQualification.priceIncomplete(missing,costVerified))blockers.add("PRICE_INCOMPLETE");
        return List.copyOf(blockers);
    }

    private boolean evaluate(NativeModelQualificationEvidence.Kind kind,NativeModelQualificationEvidence.Check check,Set<String> blockers,boolean observation) {
        String unavailable=switch(kind) {
            case COST -> "NATIVE_QUALIFICATION_COST_SOURCE_UNAVAILABLE";
            case SERVING_FLEET -> "NATIVE_QUALIFICATION_FLEET_SOURCE_UNAVAILABLE";
            case FEES -> "NATIVE_DIAGNOSTIC_FEES_UNVERIFIED";
        };
        try {
            var sources=evidence.stream().filter(source->source.kind()==kind).toList();
            if(sources.size()!=1){blockers.add(unavailable);return false;}
            var result=observation?sources.getFirst().observe(check):sources.getFirst().evaluate(check);
            if(result==null || !check.equals(result.check()) || result.blockedReasons()==null
                || result.blockedReasons().stream().anyMatch(reason->reason==null || !reason.matches("[A-Z][A-Z0-9_]{0,127}"))
                || result.verified() && !result.blockedReasons().isEmpty()) {blockers.add(unavailable);return false;}
            if(!result.verified())blockers.add(unavailable);
            blockers.addAll(result.blockedReasons());
            return result.verified();
        }catch(RuntimeException unavailableSource){blockers.add(unavailable);return false;}
    }
    private static boolean valid(Binding binding) {
        if(binding==null || binding.configDigest()==null || !binding.configDigest().matches("[0-9a-f]{64}"))return false;
        try {
            for(String value:new String[]{binding.modelId(),binding.revision(),binding.priceRevision(),binding.providerId(),binding.providerConfigVersion(),binding.credentialVersion()})AiJson.version(value,false);
            AiJson.version(binding.providerDisableEpoch(),true);AiJson.version(binding.modelDisableEpoch(),true);
            return true;
        }catch(RuntimeException invalid){return false;}
    }
    private static String text(Map<String,Object> row,String key){return Objects.toString(row.get(key),null);}
}
