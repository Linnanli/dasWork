package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.EnterpriseActor;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.EnterpriseStore;
import org.dromara.web.enterprise.gateway.LiteLlmAdminAdapter;
import org.dromara.web.enterprise.gateway.NativeDiagnosticKeyContract;
import org.dromara.web.enterprise.gateway.NativeDiagnosticSubjectResolver;
import org.dromara.web.enterprise.gateway.NativeV1Contracts;
import org.dromara.web.enterprise.integration.AiContracts;
import org.dromara.web.enterprise.integration.AiJson;
import org.dromara.web.enterprise.integration.AiOperationService;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import static org.dromara.web.enterprise.model.NativeModelCatalogContracts.*;

/** Explicit finite diagnostic acceptance. Native reads precede the atomic command/intent/outbox commit. */
@Service
@ConditionalOnProperty(name = "enterprise.enabled", havingValue = "true")
public final class NativeModelCheckCommandService {
    public record Request(String contractVersion, NativeV1Contracts.ExecutionBackend executionBackend,
                          String commandId, String reason, String expectedVersion, String modelRevision,
                          String priceRevision, String expiresAt, String maxBudgetCny) { }
    private static final String COMMAND = "AI_NATIVE_MODEL_CHECK";
    private final EnterpriseStore store;
    private final EnterpriseSessions sessions;
    private final AiJson json;
    private final NativeModelCatalogService catalog;
    private final NativeModelDiagnosticPreflightService preflight;
    private final List<NativeDiagnosticSubjectResolver> subjects;
    private final AiOperationService operations;
    private final NativeModelCheckIntentRepository intents;
    private final NativeModelQualificationCostSource costs;
    private final NativeModelQualificationConfigurationSource configuration;

    public NativeModelCheckCommandService(EnterpriseStore store, EnterpriseSessions sessions, AiJson json,
                                          NativeModelCatalogService catalog, NativeModelDiagnosticPreflightService preflight,
                                          List<NativeDiagnosticSubjectResolver> subjects, AiOperationService operations,
                                          NativeModelCheckIntentRepository intents,NativeModelQualificationCostSource costs,NativeModelQualificationConfigurationSource configuration) {
        this.store = store; this.sessions = sessions; this.json = json; this.catalog = catalog;
        this.preflight = preflight; this.subjects = List.copyOf(subjects); this.operations = operations; this.intents = intents;
        this.costs=costs;
        this.configuration=configuration;
    }

    public AiContracts.Accepted start(EnterpriseActor actor, String origin, String modelId, Request request) {
        actor.requireAiAdmin();
        long model = AiJson.version(modelId, false);
        if (request == null) throw AiJson.invalid();
        requireVersion(request.contractVersion(), request.executionBackend());
        String command = AiJson.uuid(request.commandId()).toString();
        EnterpriseStore.requireReason(request.reason());
        long expected = AiJson.version(request.expectedVersion(), false);
        long revision = AiJson.version(request.modelRevision(), false), price = AiJson.version(request.priceRevision(), false);
        Instant expires = Instant.parse(AiCatalogPolicy.utc(request.expiresAt()));
        if (request.maxBudgetCny() == null || !request.maxBudgetCny().matches("(?:0|[1-9][0-9]{0,5})(?:\\.[0-9]{1,2})?")) throw AiJson.invalid();
        BigDecimal budget = new BigDecimal(request.maxBudgetCny());
        if (budget.signum() <= 0) throw AiJson.invalid();
        sessions.requireAiOrigin(actor.userId(), actor.authVersion(), origin);
        Map<String,Object> payload = json.map(request);
        var prior = store.preflightCommand(actor, command, COMMAND, modelId, payload);
        // A replay never rechecks the candidate, renews its deadline or creates another Key.
        if (prior.isPresent()) return json.read(json.write(prior.get()), AiContracts.Accepted.class);
        requireDeadline(expires);
        var inspection = preflight.inspectForCommand(actor, modelId, request.priceRevision());
        var inspected = inspection==null?null:inspection.view();
        requireReady(inspected, modelId, request.modelRevision(), request.priceRevision());
        if (subjects.size() != 1 || !subjects.getFirst().configured()) throw unavailable();
        var subject = subjects.getFirst().resolve();
        if (subject == null || subject.maxCheckBudgetCny() == null || budget.compareTo(subject.maxCheckBudgetCny()) > 0
            || inspected.diagnosticSubject() == null
            || !"CURRENT_SOURCE".equals(inspected.diagnosticSubject().state())
            || !subject.sourceSha256().equals(inspected.diagnosticSubject().sourceSha256())
            || !subject.budgetPathSha256().equals(inspected.diagnosticSubject().budgetPathSha256())) throw unavailable();
        var result = store.command(actor, command, COMMAND, modelId, payload, () -> {
            requireReady(inspected, modelId, request.modelRevision(), request.priceRevision());
            requireDeadline(expires);
            sessions.requireAiOriginCommit(actor.userId(), actor.authVersion(), origin);
            preflight.requireCurrentSourcesCommit(actor,inspection);
            if(inspection.currencySource()!=null && expires.isAfter(inspection.currencySource().validUntil()))
                throw NativeCnyPriceSource.unavailable();
            subjects.getFirst().requireCurrentSnapshot(subject);
            var currentPrice = catalog.getPrice(actor, modelId, request.priceRevision());
            var currentRevision = catalog.getRevision(actor, modelId, request.modelRevision());
            if (!request.modelRevision().equals(currentPrice.modelRevision())
                || !inspected.configDigest().equals(currentRevision.configDigest())
                || !inspected.effectiveCostDigest().equals(currentPrice.effectiveCostDigest())
                || currentRevision.retiredAt() != null) throw unavailable();
            String operation = UUID.randomUUID().toString(), check = UUID.randomUUID().toString();
            var key = new NativeDiagnosticKeyContract.Specification(check, "dw-model-" + model + "-r" + revision + "-p" + price,
                LiteLlmAdminAdapter.Protocol.RESPONSES, subject.binding(), NativeModelDiagnosticSuite.ID,
                NativeModelDiagnosticSuite.VERSION, NativeModelDiagnosticSuite.maxCalls(), expires, budget);
            var intent = new AiOperationService.Intent(currentRevision.providerId(), modelId, request.modelRevision(),
                request.priceRevision(), currentRevision.credentialVersion(), currentRevision.providerConfigVersion(),
                List.of(), check, request.expectedVersion());
            var accepted = operations.acceptNativeCheck(actor, origin, command, modelId, intent, request.reason(), operation);
            intents.register(actor, operation, model, revision, price, expected, key, subject);
            costs.recordCommit(operation,inspection);
            configuration.recordCommit(operation,inspection);
            return json.map(accepted);
        });
        return json.read(json.write(result), AiContracts.Accepted.class);
    }

    private static void requireReady(DiagnosticPreflight value, String model, String revision, String price) {
        if (value == null || !NativeV1Contracts.VERSION.equals(value.contractVersion())
            || value.executionBackend() != NativeV1Contracts.ExecutionBackend.LITELLM_DB_API
            || !model.equals(value.modelId()) || !revision.equals(value.modelRevision()) || !price.equals(value.priceRevision())
            || value.configDigest() == null || !value.configDigest().matches("[0-9a-f]{64}")
            || value.effectiveCostDigest() == null || !value.effectiveCostDigest().matches("[0-9a-f]{64}")) throw unavailable();
        if (!"READY".equals(value.state()) || value.blockedReasons() == null || !value.blockedReasons().isEmpty())
            throw new EnterpriseException("NATIVE_DIAGNOSTIC_PREFLIGHT_BLOCKED", 422, "候选诊断前置条件尚未核清",
                Map.of("blockedReasons", value.blockedReasons() == null ? List.of("NATIVE_DIAGNOSTIC_SOURCE_UNAVAILABLE") : value.blockedReasons()));
        Instant checked;
        try { checked = Instant.parse(value.checkedAt()); } catch (RuntimeException invalid) { throw unavailable(); }
        Instant now = Instant.now();
        if (checked.isAfter(now) || checked.isBefore(now.minusSeconds(10))) throw unavailable();
    }

    private static void requireDeadline(Instant expires) {
        Instant now = Instant.now();
        if (!expires.isAfter(now.plusSeconds(30)) || expires.isAfter(now.plusSeconds(300)))
            throw new EnterpriseException("NATIVE_DIAGNOSTIC_DEADLINE_INVALID", 422, "诊断期限须在当前时间 30 秒至 5 分钟内");
    }

    private static EnterpriseException unavailable() {
        return new EnterpriseException("NATIVE_DIAGNOSTIC_SOURCE_UNAVAILABLE", 409, "候选、诊断主体或前置核对结果已变化");
    }
}
