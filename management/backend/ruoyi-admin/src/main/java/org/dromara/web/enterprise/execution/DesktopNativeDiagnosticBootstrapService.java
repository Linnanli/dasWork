package org.dromara.web.enterprise.execution;

import org.dromara.web.enterprise.EnterpriseActor;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.EnterpriseStore;
import org.dromara.web.enterprise.gateway.GatewayCredentialOwnership;
import org.dromara.web.enterprise.gateway.LiteLlmAdminAdapter;
import org.dromara.web.enterprise.model.NativeModelCheckKeyJournal;
import org.dromara.web.enterprise.model.NativeModelDiagnosticSuite;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;

/** Current, non-secret diagnostic connection source. It cannot issue a Key, start a turn or allow a send. */
@Service
@ConditionalOnProperty(name={"enterprise.enabled","enterprise.ai.gateway.enabled"},havingValue="true")
public final class DesktopNativeDiagnosticBootstrapService {
    public static final String PROFILE="NATIVE_DIAGNOSTIC_BOOTSTRAP_CONFIG_V1";
    public record Input(int schemaVersion,String operationId,String executionInstanceId) { }

    private final EnterpriseStore store;
    private final EnterpriseSessions sessions;
    private final ExecutionInstanceService instances;
    private final GatewayCredentialOwnership ownership;
    private final NativeModelCheckKeyJournal keys;
    private final String inference;

    public DesktopNativeDiagnosticBootstrapService(EnterpriseStore store,EnterpriseSessions sessions,
        ExecutionInstanceService instances,GatewayCredentialOwnership ownership,NativeModelCheckKeyJournal keys,
        @Value("${enterprise.ai.native-credential.inference-base-url:}") String inference) {
        this.store=store;this.sessions=sessions;this.instances=instances;this.ownership=ownership;
        this.keys=keys;this.inference=inference;
    }

    public Map<String,Object> current(Input input) {
        if(input==null || input.schemaVersion()!=1)throw AiJson.invalid();
        String operationId=AiJson.uuid(input.operationId()).toString();
        String instanceId=AiJson.uuid(input.executionInstanceId()).toString();
        if(!operationId.equals(input.operationId()) || !instanceId.equals(input.executionInstanceId()))throw AiJson.invalid();
        EnterpriseActor actor=sessions.requireDesktop();
        if(!actor.isEnterpriseAdmin())throw unavailable();
        String reference=sessions.desktopOriginReference();
        var live=sessions.requireDesktopOrigin(actor.userId(),actor.authVersion(),reference);
        return store.tx(()->{
            store.lockInstance();
            var origin=sessions.requireDesktopOriginCommit(live.userId(),live.authVersion(),live.reference());
            store.requireCurrentActor(actor);
            instances.requireCurrentProofCommit(origin.userId(),origin.authVersion(),origin.reference(),instanceId);
            var proofs=store.jdbc().queryForList("""
                select key_fingerprint,expires_at from enterprise_ai_execution_instance
                where id=?::uuid and session_ref=?::uuid and expires_at>clock_timestamp()
                """,instanceId,origin.reference());
            if(proofs.size()!=1)throw unavailable();
            var journal=keys.get(operationId);
            var plan=journal.original();
            var key=plan.diagnosticKey();
            var ack=journal.acknowledgement();
            var latest=journal.observations().isEmpty()?null:journal.observations().getLast();
            Instant now=Objects.requireNonNull(store.jdbc().queryForObject("select clock_timestamp()",Timestamp.class)).toInstant();
            if(!NativeModelDiagnosticSuite.accepts(key) || key.protocol()!=LiteLlmAdminAdapter.Protocol.RESPONSES
                || ack==null || !ack.fingerprint().matches("[0-9a-f]{64}") || latest==null
                || !"PRESENT".equals(latest.visibility())
                || !ack.fingerprint().equals(latest.fingerprint())
                || !ack.nativeExpiresAt().equals(latest.nativeExpiresAt())
                || latest.nativeSpend()==null || latest.nativeSpend().signum()<0
                || latest.nativeSpend().compareTo(key.maxBudget())>=0
                || latest.recordedAt().isBefore(now.minusSeconds(10)) || latest.recordedAt().isAfter(now)
                || !plan.operationId().equals(operationId)
                || plan.actorId()!=actor.userId()
                || !key.expiresAt().isAfter(now.plusSeconds(15))
                || !ack.nativeExpiresAt().isAfter(now.plusSeconds(15)))throw unavailable();
            var current=store.jdbc().queryForList("""
                select 1 from enterprise_ai_operation o
                join enterprise_ai_native_model_check_intent i on i.operation_id=o.id
                join enterprise_ai_native_model_check_key_ack k on k.operation_id=i.operation_id
                join lateral (select visibility,fingerprint,native_expires_at,native_spend,recorded_at
                    from enterprise_ai_native_model_check_key_observation
                    where operation_id=i.operation_id order by recorded_at desc,id desc limit 1) observed on true
                join enterprise_ai_model m on m.id=i.model_id
                join enterprise_ai_model_revision r on r.model_id=i.model_id and r.revision=i.model_revision
                join enterprise_ai_native_model_revision n
                    on (n.model_id,n.model_revision,n.price_revision)=(i.model_id,i.model_revision,i.price_revision)
                where o.id=?::uuid and o.actor_id=? and o.actor_auth_version=?
                    and o.kind='MODEL_CHECK' and o.execution_backend='LITELLM_DB_API'
                    and o.state='RUNNING' and o.phase='CHECKING' and not o.cancel_requested
                    and o.target_type='MODEL' and o.target_id=i.model_id and i.actor_id=?
                    and i.check_id=?::uuid and i.diagnostic_protocol='RESPONSES'
                    and i.suite_id='main-client-appserver' and i.suite_version='1' and i.max_calls=7
                    and i.expires_at>clock_timestamp()+interval '15 seconds'
                    and m.version=i.expected_model_version and r.retired_at is null
                    and r.config_digest=i.config_digest and n.deployment_id=i.deployment_id
                    and n.effective_cost_digest=i.effective_cost_digest and n.route=?
                    and k.fingerprint=? and k.native_expires_at>clock_timestamp()+interval '15 seconds'
                    and observed.visibility='PRESENT' and observed.fingerprint=k.fingerprint
                    and observed.native_expires_at=k.native_expires_at
                    and observed.native_spend>=0 and observed.native_spend<i.max_budget
                    and observed.recorded_at>=clock_timestamp()-interval '10 seconds'
                    and observed.recorded_at<=clock_timestamp()
                    and (select count(*) from enterprise_ai_native_model_check_key_ack
                        where fingerprint=k.fingerprint)=1
                    and not exists(select 1 from enterprise_ai_native_credential c
                        where c.native_fingerprint=k.fingerprint)
                    and not exists(select 1 from enterprise_ai_native_model_check_key_cleanup_claim c
                        where c.operation_id=i.operation_id)
                """,operationId,actor.userId(),actor.authVersion(),actor.userId(),key.checkId(),key.route(),ack.fingerprint());
            if(current.size()!=1)throw unavailable();
            var gateway=ownership.bootstrapGatewayCommit();
            String base=NativeThreadBootstrapService.checkedInference(inference);
            Instant expires=Collections.min(List.of(now.plusSeconds(60),origin.expiresAt(),
                EnterpriseStore.instant(proofs.getFirst().get("expires_at")),key.expiresAt(),ack.nativeExpiresAt()));
            if(!expires.isAfter(now.plusSeconds(15)))throw unavailable();
            Map<String,Object> out=new LinkedHashMap<>();
            out.put("schemaVersion",1);out.put("profile",PROFILE);out.put("operationId",operationId);
            out.put("checkId",key.checkId());out.put("route",key.route());
            out.put("suiteId",key.suiteId());out.put("suiteVersion",key.suiteVersion());out.put("maxCalls",key.maxCalls());
            out.put("enterpriseId",origin.enterpriseId());out.put("subjectId",Long.toString(origin.userId()));
            out.put("sessionRef",origin.reference());out.put("executionInstanceId",instanceId);
            out.put("proofKeyFingerprint",proofs.getFirst().get("key_fingerprint"));
            out.put("authenticatedKeyFingerprint",ack.fingerprint());
            out.put("serviceId",gateway.serviceId());out.put("gatewayId",gateway.gatewayId());
            out.put("inferenceBaseUrl",base);out.put("providerId","daswork_enterprise");out.put("wireApi","responses");
            out.put("issuedAt",now.toString());out.put("expiresAt",expires.toString());
            out.put("runtimeQualified",false);out.put("executionAuthorized",false);
            return Collections.unmodifiableMap(out);
        });
    }

    private static EnterpriseException unavailable() {
        return new EnterpriseException("NATIVE_DIAGNOSTIC_BOOTSTRAP_UNAVAILABLE",409,
            "原检查、诊断 Key、桌面实例或网关当前身份无法核验");
    }

}
