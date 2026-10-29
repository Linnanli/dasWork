package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseActor;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.EnterpriseStore;
import org.dromara.web.enterprise.integration.AiContracts;
import org.dromara.web.enterprise.integration.AiJson;
import org.dromara.web.enterprise.model.AiGrantContracts;
import org.dromara.web.enterprise.model.ModelGrantPolicy;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;

import java.time.Instant;
import java.util.List;
import java.util.Map;

/** Enterprise-Web task-scoped read projection. Neither list nor read may issue, claim, reconcile or revoke a Key. */
@Service
@ConditionalOnProperty(name = "enterprise.enabled", havingValue = "true")
public final class NativeTaskKeyDiagnosticService {
    public record Summary(String businessCredentialId, String taskId, String generation, String bindingId,
                          String leaseId, String version, String state, String createdAt, String sendStartedAt,
                          String nativeExpiresAt, String businessRevokedAt, String nativeCleanupState) { }
    public record IssuedModel(String modelId, String modelRevision, String priceRevision, String route,
                              List<String> allowedEndpoints) { }
    public record Observation(String visibility, String identityState, String expiresAt,
                              String observedAt, String source) { }
    public record Subjects(String organizationId, String userId, String teamId, List<String> ancestorTags,
                           String organizationVersion, String policyEpoch) {
        static Subjects from(NativeV1Contracts.KeyBinding binding) {
            return new Subjects(binding.organizationId(), binding.userId(), binding.teamId(), binding.ancestorTags(),
                Long.toString(binding.organizationVersion()), Long.toString(binding.policyEpoch()));
        }
    }
    public record CurrentSubjects(String state, Subjects subjects, List<String> reasonCodes,
                                  String source, String observedAt) { }
    public record ModelAuthorization(String state, String modelId, String policyEpoch, String organizationVersion,
                                     String controlVersion, List<AiGrantContracts.DenialReason> reasons,
                                     String source, String observedAt) { }
    public record CurrentModelMapping(String state, String modelRevision, String priceRevision, String route,
                                      String source, String observedAt) { }
    public record View(String contractVersion, NativeV1Contracts.ExecutionBackend executionBackend,
                       String purpose, Summary credential, String businessUserId,
                       Subjects issuedSubjects, IssuedModel issuedModel, CurrentSubjects currentSubjects,
                       ModelAuthorization currentModelAuthorization, CurrentModelMapping currentModelMapping,
                       String currentAuthorizationState,
                       Observation nativeObservation, List<String> reasonCodes, String asOf) { }

    private static final String SUMMARY_COLUMNS = """
        c.id,c.task_id,c.generation,c.binding_id,c.lease_id,c.version,c.state,c.created_at,
        c.send_started_at,c.native_expires_at,c.cleanup_state,
        (select min(e.created_at) from enterprise_ai_native_credential_event e
            where e.credential_id=c.id and e.state='REVOKED') as business_revoked_at
        """;
    private final EnterpriseStore store;
    private final EnterpriseSessions sessions;
    private final ObjectProvider<NativeCredentialRuntime> runtimes;
    private final ObjectProvider<NativeKeyBindingResolver> bindings;
    private final ModelGrantPolicy policy;

    public NativeTaskKeyDiagnosticService(EnterpriseStore store, EnterpriseSessions sessions,
                                          ObjectProvider<NativeCredentialRuntime> runtimes,
                                          ObjectProvider<NativeKeyBindingResolver> bindings, ModelGrantPolicy policy) {
        this.store = store;
        this.sessions = sessions;
        this.runtimes = runtimes;
        this.bindings = bindings;
        this.policy = policy;
    }

    public AiContracts.Page<Summary> list(EnterpriseActor actor, String rawTaskId, String rawGeneration,
                                         int page, int pageSize) {
        actor.requireAiAdmin();
        String task = AiJson.uuid(rawTaskId).toString();
        Long generation = rawGeneration == null ? null : AiJson.version(rawGeneration, false);
        AiJson.page(page, pageSize);
        return store.tx(() -> {
            authorize(actor);
            requireTask(task);
            String predicate = " where c.task_id=?::uuid and (?::bigint is null or c.generation=?::bigint)";
            Long total = store.jdbc().queryForObject("select count(*) from enterprise_ai_native_credential c" + predicate,
                Long.class, task, generation, generation);
            var rows = store.jdbc().queryForList("select " + SUMMARY_COLUMNS + " from enterprise_ai_native_credential c"
                + predicate + " order by c.created_at desc,c.id desc limit ? offset ?",
                task, generation, generation, pageSize, (page - 1) * pageSize);
            return new AiContracts.Page<>(rows.stream().map(NativeTaskKeyDiagnosticService::summary).toList(),
                total, page, pageSize, Instant.now().toString());
        });
    }

    /** Native lookup occurs outside the PG transaction. Session and original version are rechecked before disclosure. */
    public View read(EnterpriseActor actor, String rawTaskId, String rawCredentialId) {
        actor.requireAiAdmin();
        String task = AiJson.uuid(rawTaskId).toString(), id = AiJson.uuid(rawCredentialId).toString();
        var original = store.tx(() -> { authorize(actor); return original(task, id); });
        String origin = sessions.aiOriginReference();
        GatewayCredentialService.ReadObservation observed = null;
        try {
            var runtime = runtimes.getIfAvailable();
            if (runtime != null) observed = runtime.coordinator().observeOriginalKey(id);
        } catch (RuntimeException unavailable) {
            // Native transport, ownership and mismatch errors disclose no raw provider response or transport config.
        }
        var reading = observed;
        return store.tx(() -> {
            requireSameAdmin(actor, origin);
            authorize(actor);
            var current = original(task, id);
            if (!current.credential().version().equals(original.credential().version())
                || reading != null && (!id.equals(reading.credentialId())
                    || reading.version() != Long.parseLong(current.credential().version()))) throw changed();
            var observation = reading == null ? new Observation("UNKNOWN", "NOT_VISIBLE", null, null, null)
                : new Observation(reading.visibility(), reading.identityState(), reading.nativeExpiresAt(),
                    reading.observedAt(), reading.observedAt() == null ? null : "LITELLM_KEY_LIST");
            var reasons = new java.util.ArrayList<>(List.of("CURRENT_EXECUTION_AUTHORIZATION_NOT_CHECKED"));
            if (reading == null) reasons.add("NATIVE_KEY_SOURCE_UNAVAILABLE");
            if ("MISSING".equals(observation.visibility())) reasons.add("ABSENCE_IS_NOT_NONEXECUTION_PROOF");
            if ("CONFLICT".equals(observation.identityState())) reasons.add("NATIVE_KEY_IDENTITY_CONFLICT");
            return new View(NativeV1Contracts.VERSION, NativeV1Contracts.ExecutionBackend.LITELLM_DB_API,
                "BUSINESS", current.credential(), current.businessUserId(), Subjects.from(current.specification().binding()),
                new IssuedModel(current.modelId(), current.modelRevision(), current.priceRevision(),
                    current.specification().route(), current.specification().endpoints()),
                currentSubjects(current), currentModelAuthorization(current), currentModelMapping(current),
                "NOT_CHECKED", observation, List.copyOf(reasons), Instant.now().toString());
        });
    }

    /** Local committed mapping only; this does not observe native membership or grant runtime authority. */
    private CurrentSubjects currentSubjects(Original original) {
        try {
            var resolver = bindings.getIfAvailable();
            if (resolver == null) return subjectsUnknown();
            var current = resolver.observeCurrentInTransaction(Long.parseLong(original.businessUserId()));
            var issued = original.specification().binding();
            boolean samePath = issued.organizationId().equals(current.organizationId())
                && issued.userId().equals(current.userId()) && issued.teamId().equals(current.teamId())
                && issued.ancestorTags().equals(current.ancestorTags());
            var reasons = new java.util.ArrayList<String>();
            if (!samePath) reasons.add("CURRENT_SUBJECT_PATH_CHANGED");
            if (issued.organizationVersion() != current.organizationVersion() || issued.policyEpoch() != current.policyEpoch())
                reasons.add("CURRENT_SUBJECT_SNAPSHOT_VERSION_CHANGED");
            return new CurrentSubjects(issued.equals(current) ? "MATCHED" : "MISMATCH", Subjects.from(current),
                List.copyOf(reasons), "TRUSTED_BUSINESS_PG", Instant.now().toString());
        } catch (RuntimeException unavailable) { return subjectsUnknown(); }
    }
    private static CurrentSubjects subjectsUnknown() {
        return new CurrentSubjects("UNKNOWN", null, List.of("CURRENT_SUBJECT_MAPPING_UNAVAILABLE"), null, Instant.now().toString());
    }

    /** D01 applies to today's business model, independently of this historical Key's revision and runtime admission. */
    private ModelAuthorization currentModelAuthorization(Original original) {
        try {
            var snapshot = policy.snapshot();
            var effective = snapshot.effective(new AiGrantContracts.Subject(AiGrantContracts.SubjectType.USER, original.businessUserId()));
            boolean allowed = effective.effective().contains(original.modelId());
            var reasons = allowed ? List.<AiGrantContracts.DenialReason>of() : effective.denied().stream()
                .filter(item -> original.modelId().equals(item.modelId())).findFirst()
                .map(AiGrantContracts.Denied::reasons)
                .orElse(List.of(new AiGrantContracts.DenialReason("MODEL_NOT_FOUND", "MODEL", original.modelId())));
            return new ModelAuthorization(allowed ? "ALLOWED" : "DENIED", original.modelId(), snapshot.epoch(),
                snapshot.organizationVersion(), snapshot.controlVersion(), reasons, "CURRENT_D01_POLICY", Instant.now().toString());
        } catch (RuntimeException unavailable) {
            return new ModelAuthorization("UNKNOWN", original.modelId(), null, null, null,
                List.of(new AiGrantContracts.DenialReason("CURRENT_MODEL_POLICY_UNAVAILABLE", "MODEL", original.modelId())),
                null, Instant.now().toString());
        }
    }

    private CurrentModelMapping currentModelMapping(Original original) {
        var rows = store.jdbc().queryForList("""
            select m.active_revision,m.active_price_revision,n.route from enterprise_ai_model m
            left join enterprise_ai_native_model_revision n on (n.model_id,n.model_revision,n.price_revision)=
                (m.id,m.active_revision,m.active_price_revision) where m.id=?
            """, Long.parseLong(original.modelId()));
        if (rows.size() != 1 || rows.getFirst().get("route") == null)
            return new CurrentModelMapping("UNAVAILABLE", null, null, null, "TRUSTED_BUSINESS_PG", Instant.now().toString());
        var row = rows.getFirst();
        String revision = row.get("active_revision").toString(), price = row.get("active_price_revision").toString();
        String route = row.get("route").toString();
        boolean matches = original.modelRevision().equals(revision) && original.priceRevision().equals(price)
            && original.specification().route().equals(route);
        return new CurrentModelMapping(matches ? "MATCHED" : "CHANGED", revision, price, route,
            "TRUSTED_BUSINESS_PG", Instant.now().toString());
    }

    private record Original(Summary credential, String businessUserId, String modelId, String modelRevision,
                            String priceRevision, NativeV1Contracts.KeySpecification specification) { }
    private Original original(String task, String id) {
        requireTask(task);
        var rows = store.jdbc().queryForList("select " + SUMMARY_COLUMNS + """
            ,c.contract_version,c.native_user_id,c.native_model_id,c.native_model_revision,c.native_price_revision,
            c.native_binding,c.route,c.protocol from enterprise_ai_native_credential c
            where c.task_id=?::uuid and c.id=?::uuid
            """, task, id);
        if (rows.size() != 1) throw notFound();
        var row = rows.getFirst();
        var specification = NativeExecutionKeyContext.specification(row);
        return new Original(summary(row), row.get("native_user_id").toString(), row.get("native_model_id").toString(),
            row.get("native_model_revision").toString(), row.get("native_price_revision").toString(), specification);
    }
    private void requireTask(String task) {
        if (store.jdbc().queryForList("select id from enterprise_ai_task where id=?::uuid", task).size() != 1)
            throw notFound();
    }
    private void authorize(EnterpriseActor actor) {
        actor.requireAiAdmin();
        store.lockInstance();
        store.requireCurrentActor(actor);
    }
    private void requireSameAdmin(EnterpriseActor actor, String origin) {
        if (!actor.equals(sessions.requireAiAdmin())
            || !actor.equals(sessions.requireAiOrigin(actor.userId(), actor.authVersion(), origin)))
            throw new EnterpriseException("FORBIDDEN", 403, "读取期间管理员会话已变更");
    }
    private static Summary summary(Map<String,Object> row) {
        return new Summary(row.get("id").toString(), row.get("task_id").toString(), row.get("generation").toString(),
            row.get("binding_id").toString(), row.get("lease_id").toString(), row.get("version").toString(),
            row.get("state").toString(), time(row.get("created_at")), time(row.get("send_started_at")),
            time(row.get("native_expires_at")), time(row.get("business_revoked_at")), row.get("cleanup_state").toString());
    }
    private static String time(Object value) { return value == null ? null : EnterpriseStore.instant(value).toString(); }
    private static EnterpriseException notFound() { return new EnterpriseException("NOT_FOUND",404,"任务或凭据不存在"); }
    private static EnterpriseException changed() { return new EnterpriseException("VERSION_CONFLICT",409,"凭据状态已变化，请重新读取"); }
}
