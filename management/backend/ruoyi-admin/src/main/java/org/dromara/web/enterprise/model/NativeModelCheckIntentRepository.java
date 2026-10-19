package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.EnterpriseActor;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.EnterpriseStore;
import org.dromara.web.enterprise.gateway.LiteLlmAdminAdapter;
import org.dromara.web.enterprise.gateway.NativeDiagnosticKeyContract;
import org.dromara.web.enterprise.gateway.NativeDiagnosticSubjectResolver;
import org.dromara.web.enterprise.gateway.NativeV1Contracts;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.time.Instant;
import java.util.Arrays;
import java.util.List;
import java.util.Map;

/** Original diagnostic intent. Reading it grants neither Key issuance nor a model call. */
@Component
@ConditionalOnProperty(name = "enterprise.enabled", havingValue = "true")
public final class NativeModelCheckIntentRepository {
    public record Plan(String operationId, String originCommandId, long actorId, long modelId,
                       long modelRevision, long priceRevision, long expectedModelVersion,
                       String deploymentId, String configDigest, String effectiveCostDigest,
                       NativeDiagnosticKeyContract.Specification diagnosticKey,
                       String diagnosticSourceSha256, String diagnosticBudgetPathSha256, Instant createdAt) { }

    private final EnterpriseStore store;
    private final EnterpriseSessions sessions;
    private final AiJson json;
    private final List<NativeDiagnosticSubjectResolver> diagnosticSubjects;

    public NativeModelCheckIntentRepository(EnterpriseStore store, EnterpriseSessions sessions, AiJson json) {
        this(store,sessions,json,List.of());
    }

    @Autowired
    public NativeModelCheckIntentRepository(EnterpriseStore store, EnterpriseSessions sessions, AiJson json,
                                            List<NativeDiagnosticSubjectResolver> diagnosticSubjects) {
        this.store = store;
        this.sessions = sessions;
        this.json = json;
        this.diagnosticSubjects = List.copyOf(diagnosticSubjects);
    }

    /** Called inside the original AI_NATIVE_MODEL_CHECK command transaction, after all external preflight facts are verified. */
    public Plan register(EnterpriseActor actor, String operationId, long modelId, long modelRevision,
                         long priceRevision, long expectedModelVersion,
                         NativeDiagnosticKeyContract.Specification key,
                         NativeDiagnosticSubjectResolver.Resolution resolvedSubject) {
        if (!TransactionSynchronizationManager.isActualTransactionActive())
            throw new IllegalStateException("原生诊断意图必须与原命令同事务提交");
        if (actor == null || key == null || modelId < 1 || modelRevision < 1 || priceRevision < 1
            || expectedModelVersion < 1) throw AiJson.invalid();
        actor.requireAiAdmin();
        store.lockInstance();
        store.requireCurrentActor(actor);
        String operation = AiJson.uuid(operationId).toString();
        String route = "dw-model-" + modelId + "-r" + modelRevision + "-p" + priceRevision;
        // A new full Main/client/app-server check must allow the actual /responses route.
        // Older CHAT intents remain readable but cannot be silently upgraded.
        if (!route.equals(key.route()) || key.protocol() != LiteLlmAdminAdapter.Protocol.RESPONSES
            || !NativeModelDiagnosticSuite.accepts(key))
            throw unavailable();
        if (diagnosticSubjects.size()!=1 || resolvedSubject==null
            || !key.diagnosticSubject().equals(resolvedSubject.binding())
            || key.maxBudget().compareTo(resolvedSubject.maxCheckBudgetCny())>0)
            throw unavailable();
        diagnosticSubjects.getFirst().requireCurrentSnapshot(resolvedSubject);
        var owners = store.jdbc().queryForList("select * from enterprise_ai_operation where id=?::uuid for update", operation);
        if (owners.size() != 1) throw unavailable();
        var owner = owners.getFirst();
        if (EnterpriseStore.number(owner.get("actor_id")) != actor.userId()
            || EnterpriseStore.number(owner.get("actor_auth_version")) != actor.authVersion()) throw unavailable();
        sessions.requireAiOriginCommit(actor.userId(), actor.authVersion(), owner.get("origin_session_ref").toString());
        var subject = key.diagnosticSubject();
        store.jdbc().update("""
            insert into enterprise_ai_native_model_check_intent(operation_id,check_id,origin_command_id,actor_id,
                model_id,model_revision,price_revision,expected_model_version,deployment_id,config_digest,
                effective_cost_digest,suite_id,suite_version,diagnostic_organization_id,diagnostic_user_id,
                diagnostic_team_id,ancestry_tags,organization_version,policy_epoch,max_calls,max_budget,expires_at,
                diagnostic_source_sha256,diagnostic_budget_path_sha256,
                diagnostic_protocol)
            select ?::uuid,?::uuid,o.origin_command_id,o.actor_id,?,?,?,?,n.deployment_id,r.config_digest,
                n.effective_cost_digest,?,?,?,?,?,?::jsonb,?,?,?,?,?::timestamptz,?,?,?
            from enterprise_ai_operation o
            join enterprise_ai_model_revision r on r.model_id=? and r.revision=?
            join enterprise_ai_native_model_revision n on (n.model_id,n.model_revision,n.price_revision)=(r.model_id,r.revision,?)
            where o.id=?::uuid
            """, operation, key.checkId(), modelId, modelRevision, priceRevision, expectedModelVersion,
            key.suiteId(), key.suiteVersion(), subject.organizationId(), subject.userId(), subject.teamId(),
            json.write(subject.ancestorTags()), subject.organizationVersion(), subject.policyEpoch(), key.maxCalls(),
            key.maxBudget(), key.expiresAt().toString(), resolvedSubject.sourceSha256(),
            resolvedSubject.budgetPathSha256(),key.protocol().name(), modelId, modelRevision,
            priceRevision, operation);
        return get(operation);
    }

    /** Reconstruct only from immutable local sources; never accept a caller-provided replacement specification. */
    public Plan get(String operationId) {
        String operation = AiJson.uuid(operationId).toString();
        var rows = store.jdbc().queryForList("""
            select i.*,n.route,n.deployment_id as native_deployment_id,
                n.effective_cost_digest as native_cost_digest,r.config_digest as current_config_digest,
                p.protocol_profile_id,o.kind,o.execution_backend,o.target_type,o.target_id,
                o.origin_command_id as operation_command_id,o.actor_id as operation_actor_id,
                o.desired_revision,o.intent as operation_intent
            from enterprise_ai_native_model_check_intent i
            join enterprise_ai_operation o on o.id=i.operation_id
            join enterprise_ai_native_model_revision n
                on (n.model_id,n.model_revision,n.price_revision)=(i.model_id,i.model_revision,i.price_revision)
            join enterprise_ai_model_revision r on r.model_id=i.model_id and r.revision=i.model_revision
            join enterprise_ai_provider_config_revision p
                on p.provider_id=r.provider_id and p.revision=r.provider_config_version
            where i.operation_id=?::uuid
            """, operation);
        if (rows.size() != 1) throw unavailable();
        Map<String,Object> row = rows.getFirst();
        long model = number(row, "model_id"), revision = number(row, "model_revision"), price = number(row, "price_revision");
        if (!"MODEL_CHECK".equals(row.get("kind")) || !"LITELLM_DB_API".equals(row.get("execution_backend"))
            || !"MODEL".equals(row.get("target_type")) || number(row, "target_id") != model
            || number(row, "desired_revision") != revision
            || !row.get("origin_command_id").equals(row.get("operation_command_id"))
            || number(row, "actor_id") != number(row, "operation_actor_id")
            || !row.get("deployment_id").equals(row.get("native_deployment_id"))
            || !row.get("effective_cost_digest").equals(row.get("native_cost_digest"))
            || !row.get("config_digest").equals(row.get("current_config_digest"))
            || !AiCatalogPolicy.PROTOCOL.equals(row.get("protocol_profile_id"))) throw unavailable();
        String route = "dw-model-" + model + "-r" + revision + "-p" + price;
        if (!route.equals(row.get("route"))) throw unavailable();
        List<String> tags = List.copyOf(Arrays.asList(json.read(row.get("ancestry_tags").toString(), String[].class)));
        var subject = new NativeV1Contracts.KeyBinding(row.get("diagnostic_organization_id").toString(),
            row.get("diagnostic_user_id").toString(), row.get("diagnostic_team_id").toString(), tags,
            number(row, "organization_version"), number(row, "policy_epoch"));
        LiteLlmAdminAdapter.Protocol protocol = switch (row.get("diagnostic_protocol").toString()) {
            case "CHAT" -> LiteLlmAdminAdapter.Protocol.CHAT;
            case "RESPONSES" -> LiteLlmAdminAdapter.Protocol.RESPONSES;
            default -> throw unavailable();
        };
        var key = new NativeDiagnosticKeyContract.Specification(row.get("check_id").toString(), route,
            protocol, subject, row.get("suite_id").toString(),
            row.get("suite_version").toString(), (int) number(row, "max_calls"),
            EnterpriseStore.instant(row.get("expires_at")), (java.math.BigDecimal) row.get("max_budget"));
        String sourceHash=row.get("diagnostic_source_sha256")==null?null:row.get("diagnostic_source_sha256").toString();
        if(sourceHash!=null && !sourceHash.matches("[0-9a-f]{64}"))throw unavailable();
        String budgetPathHash=row.get("diagnostic_budget_path_sha256")==null?null:row.get("diagnostic_budget_path_sha256").toString();
        if(budgetPathHash!=null && !budgetPathHash.matches("[0-9a-f]{64}"))throw unavailable();
        var intent = json.read(row.get("operation_intent").toString(), Map.class);
        if (!Long.toString(model).equals(intent.get("modelId"))
            || !Long.toString(revision).equals(intent.get("modelRevision"))
            || !Long.toString(price).equals(intent.get("priceRevision"))
            || !key.checkId().equals(intent.get("checkId"))
            || !Long.toString(number(row, "expected_model_version")).equals(intent.get("baseVersion")))
            throw unavailable();
        return new Plan(operation, row.get("origin_command_id").toString(), number(row, "actor_id"),
            model, revision, price, number(row, "expected_model_version"), row.get("deployment_id").toString(),
            row.get("config_digest").toString(), row.get("effective_cost_digest").toString(), key,sourceHash,budgetPathHash,
            EnterpriseStore.instant(row.get("created_at")));
    }

    private static long number(Map<String,Object> row, String name) {
        return EnterpriseStore.number(row.get(name));
    }
    private static EnterpriseException unavailable() {
        return new EnterpriseException("NATIVE_DIAGNOSTIC_SOURCE_UNAVAILABLE",409,
            "原生诊断的原始候选、主体或费用身份尚未核清");
    }
}
