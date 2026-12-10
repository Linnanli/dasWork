package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.EnterpriseActor;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.EnterpriseStore;
import org.dromara.web.enterprise.gateway.LiteLlmAdminAdapter;
import org.dromara.web.enterprise.gateway.NativeV1AdminAdapter;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Optional;

/** An explicit, live native log read for an original diagnostic call claim; never a check report. */
@Service
@ConditionalOnProperty(name = "enterprise.enabled", havingValue = "true")
public final class NativeModelCheckSpendLogReadService {
    public record Observation(String operationId, String caseId, int ordinal, String state,
                              String nativeRequestId, String rawAmount, String currencyEvidence,
                              String nativeStatus, String startedAt, String endedAt,
                              String observedAt, String source) { }

    private final EnterpriseStore store;
    private final EnterpriseSessions sessions;
    private final NativeModelCheckReadService checks;
    private final NativeModelCheckKeyJournal keys;
    private final ObjectProvider<NativeV1AdminAdapter> nativeAdmin;
    private final NativeModelCheckFeeJournal fees;

    public NativeModelCheckSpendLogReadService(EnterpriseStore store, EnterpriseSessions sessions,
                                               NativeModelCheckReadService checks, NativeModelCheckKeyJournal keys,
                                               ObjectProvider<NativeV1AdminAdapter> nativeAdmin,NativeModelCheckFeeJournal fees) {
        this.store = store;
        this.sessions = sessions;
        this.checks = checks;
        this.keys = keys;
        this.nativeAdmin = nativeAdmin;
        this.fees = fees;
    }

    public Observation refresh(EnterpriseActor actor, String rawOperationId, String caseId) {
        String operationId = AiJson.uuid(rawOperationId).toString();
        if (!NativeModelDiagnosticSuite.isCallCase(caseId)) throw AiJson.invalid();
        actor.requireAiAdmin();
        checks.read(actor, operationId);
        String sessionRef = sessions.aiOriginReference();
        var journal = keys.get(operationId);
        var acknowledgement = journal.acknowledgement();
        if (acknowledgement == null || journal.original().diagnosticKey().protocol()
            != LiteLlmAdminAdapter.Protocol.RESPONSES) throw unavailable();
        List<Map<String, Object>> rows = store.jdbc().queryForList("""
            select id,ordinal,logical_request_id,authenticated_key_fingerprint
            from enterprise_ai_native_model_check_call_claim
            where operation_id=?::uuid and case_id=?
            """, operationId, caseId);
        if (rows.size() != 1) throw unavailable();
        var claim = rows.getFirst();
        if (!acknowledgement.fingerprint().equals(claim.get("authenticated_key_fingerprint")))
            throw unavailable();
        String callId = AiJson.uuid(claim.get("logical_request_id").toString()).toString();
        int ordinal = ((Number) claim.get("ordinal")).intValue();
        if (ordinal < 1 || ordinal > journal.original().diagnosticKey().maxCalls()) throw unavailable();
        var admin = nativeAdmin.getIfAvailable();
        if (admin == null) throw new EnterpriseException("NATIVE_MANAGEMENT_NOT_READY", 503,
            "原生管理读取尚未配置");
        var source=fees.begin(operationId,caseId,admin.channelDigest());
        Optional<NativeV1AdminAdapter.SpendLog> observed;
        try {
            observed = admin.observeDiagnosticSpendByPolicyCallId(journal.original().diagnosticKey(),
                acknowledgement.fingerprint(), journal.original().deploymentId(), callId);
        } catch (RuntimeException nativeFailure) {
            requireSameAdmin(actor, sessionRef);
            checks.read(actor, operationId);
            return retain(actor,sessionRef,source,empty(operationId, caseId, ordinal, "UNKNOWN"));
        }
        requireSameAdmin(actor, sessionRef);
        checks.read(actor, operationId);
        if (observed.isEmpty()) return retain(actor,sessionRef,source,empty(operationId, caseId, ordinal, "MISSING"));
        var log = observed.get();
        if (!callId.equals(log.litellmCallId())
            || !acknowledgement.fingerprint().equals(log.keyFingerprint())
            || !journal.original().deploymentId().equals(log.deploymentId())
            || !journal.original().diagnosticKey().route().equals(log.route())
            || !"UNVERIFIED".equals(log.currencyEvidence())) {
            retain(actor,sessionRef,source,empty(operationId,caseId,ordinal,"UNKNOWN"));
            throw unavailable();
        }
        return retain(actor,sessionRef,source,new Observation(operationId, caseId, ordinal, "PRESENT", log.requestId(),
            log.rawSpend().toPlainString(), log.currencyEvidence(), log.status(),
            log.startedAt().toString(), log.endedAt().toString(), log.observedAt().toString(),
            "LITELLM_SPEND_LOGS_V2"));
    }

    private Observation retain(EnterpriseActor actor,String sessionRef,NativeModelCheckFeeJournal.Source source,Observation reading) {
        fees.record(actor,sessionRef,source,reading);
        return reading;
    }

    private EnterpriseActor requireSameAdmin(EnterpriseActor actor, String sessionRef) {
        var current = sessions.requireAiAdmin();
        if (!actor.equals(current)) throw forbidden();
        var origin = sessions.requireAiOrigin(actor.userId(), actor.authVersion(), sessionRef);
        if (!actor.equals(origin)) throw forbidden();
        return origin;
    }

    private static Observation empty(String operationId, String caseId, int ordinal, String state) {
        return new Observation(operationId, caseId, ordinal, state, null, null, null,
            null, null, null, Instant.now().toString(), "LITELLM_SPEND_LOGS_V2");
    }

    private static EnterpriseException unavailable() {
        return new EnterpriseException("NATIVE_DIAGNOSTIC_SPEND_SOURCE_UNAVAILABLE", 409,
            "诊断调用占用或原生费用身份无法核对");
    }

    private static EnterpriseException forbidden() {
        return new EnterpriseException("FORBIDDEN", 403, "原生费用查回期间管理员会话已变更");
    }
}
