package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.gateway.NativeV1Contracts;
import org.dromara.web.enterprise.integration.AiJson;

import java.util.ArrayList;
import java.util.List;

/** Whitelisted original check-Key facts. Neither this projection nor a matching snapshot grants execution authority. */
public final class NativeModelCheckKeyDiagnostic {
    private NativeModelCheckKeyDiagnostic() { }

    public record Subjects(String organizationId, String userId, String teamId, List<String> ancestorTags,
                           String organizationVersion, String policyEpoch) { }
    public record Model(String modelId, String modelRevision, String priceRevision, String deploymentId,
                        String route, List<String> allowedEndpoints) { }
    public record NativeObservation(String visibility, String identityState, String expiresAt,
                                    String observedAt, String source) { }
    public record Cleanup(String state, String sendClaimedAt) { }
    public record View(String contractVersion, NativeV1Contracts.ExecutionBackend executionBackend,
                       String purpose, String operationId, String checkId, String businessCredentialId,
                       String plannedAt, String issuanceClaimedAt, String nativeCreatedAt, String expiresAt,
                       Subjects issuedSubjects, String currentSubjectsState, Model issuedModel,
                       NativeModelCheckReadService.ReportBinding currentModelBinding,
                       String currentAuthorizationState, String operationState, String operationPhase,
                       String businessRevokedAt, NativeObservation nativeObservation, Cleanup cleanup,
                       List<String> reasonCodes, String asOf) { }

    public static View project(NativeModelCheckReadService.View facts, NativeModelCheckKeyJournal.Journal journal) {
        var plan = journal.original();
        var key = plan.diagnosticKey();
        if (!plan.operationId().equals(facts.operationId()) || !key.checkId().equals(facts.checkId())
            || !Long.toString(plan.modelId()).equals(facts.modelId())
            || !Long.toString(plan.modelRevision()).equals(facts.modelRevision())
            || !Long.toString(plan.priceRevision()).equals(facts.priceRevision())
            || !plan.deploymentId().equals(facts.deploymentId())) throw AiJson.invalid();
        var subject = key.diagnosticSubject();
        var latest = journal.observations().isEmpty() ? null : journal.observations().getLast();
        var ack = journal.acknowledgement();
        boolean matched = latest != null && "PRESENT".equals(latest.visibility()) && ack != null
            && ack.fingerprint().equals(latest.fingerprint());
        String identity = latest == null || !"PRESENT".equals(latest.visibility()) ? "NOT_VISIBLE"
            : ack == null ? "UNCONFIRMED" : matched ? "MATCHED" : "CONFLICT";
        // Do not carry an older expiry forward after an unknown, absent or conflicting observation.
        var observation = new NativeObservation(latest == null ? "UNOBSERVED" : latest.visibility(), identity,
            matched && latest.nativeExpiresAt() != null ? latest.nativeExpiresAt().toString() : null,
            latest == null ? null : latest.recordedAt().toString(), latest == null ? null : "LITELLM_KEY_LIST");
        var reasons = new ArrayList<>(List.of("DIAGNOSTIC_SUBJECT_IS_NOT_EMPLOYEE",
            "CURRENT_SUBJECTS_NOT_OBSERVED", "CURRENT_AUTHORIZATION_NOT_CHECKED",
            "NATIVE_CREATED_AT_NOT_RECORDED", "BUSINESS_REVOKED_AT_NOT_RECORDED"));
        if (latest != null && "MISSING".equals(latest.visibility())) reasons.add("ABSENCE_IS_NOT_NONEXECUTION_PROOF");
        if ("CONFLICT".equals(identity)) reasons.add("NATIVE_KEY_IDENTITY_CONFLICT");
        return new View(NativeV1Contracts.VERSION, NativeV1Contracts.ExecutionBackend.LITELLM_DB_API,
            "MODEL_DIAGNOSTIC", plan.operationId(), key.checkId(), key.checkId(), plan.createdAt().toString(),
            journal.claimedAt() == null ? null : journal.claimedAt().toString(), null, key.expiresAt().toString(),
            new Subjects(subject.organizationId(), subject.userId(), subject.teamId(), subject.ancestorTags(),
                Long.toString(subject.organizationVersion()), Long.toString(subject.policyEpoch())),
            "NOT_OBSERVED", new Model(facts.modelId(), facts.modelRevision(), facts.priceRevision(),
                facts.deploymentId(), key.route(), key.endpoints()), facts.reportBinding(), "NOT_CHECKED",
            facts.state().name(), facts.phase().name(), null, observation,
            new Cleanup(facts.keyCleanupState(), facts.keyCleanupClaimedAt()), List.copyOf(reasons), facts.asOf());
    }
}
