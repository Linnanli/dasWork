package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.gateway.NativeCatalogApiAdapter;
import org.dromara.web.enterprise.integration.AiContentHash;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;

import java.nio.charset.StandardCharsets;
import java.util.*;

/** Projects native settings and serializes writes to the single managed router. */
@Service
@ConditionalOnProperty(name = "enterprise.enabled", havingValue = "true")
public final class NativeCatalogSettingsService {
    private static final Set<String> RETRIES = Set.of("DefaultRetries", "TimeoutErrorRetries", "RateLimitErrorRetries",
        "InternalServerErrorRetries", "ServiceUnavailableErrorRetries", "BadRequestErrorRetries",
        "AuthenticationErrorRetries", "NotFoundErrorRetries", "ContentPolicyViolationErrorRetries");

    public record RetryView(String modelGroup, int deployments, int defaultRetries, boolean custom,
                            Map<String, Object> policy, Map<String, Object> global, String revision, boolean editable) { }
    public record RetryEdit(String revision, Boolean custom, Map<String, Integer> changes) { }
    public record PriceConfirmation(String revision) { }
    public record PriceView(NativeCatalogApiAdapter.PriceSource catalog, boolean canReload) { }
    public record StorageEdit(Boolean storedInDatabase) { }
    private record Scope(String group, int size, boolean editable) { }

    private final ObjectProvider<NativeCatalogApiAdapter> api;
    private final EnterpriseStore store;
    private final EnterpriseSessions sessions;
    private final AiJson json;
    private final boolean ownsGateway;
    private final CatalogWriteBoundary boundary;
    private final NativeModelGroupRepository groups;

    public NativeCatalogSettingsService(ObjectProvider<NativeCatalogApiAdapter> api, EnterpriseStore store,
        EnterpriseSessions sessions, AiJson json, CatalogWriteBoundary boundary, NativeModelGroupRepository groups,
        @Value("${enterprise.ai.native-management.exclusive-enterprise:false}") boolean ownsGateway) {
        this.api = api;
        this.store = store;
        this.sessions = sessions;
        this.json = json;
        this.ownsGateway = ownsGateway;
        this.boundary = boundary;
        this.groups = groups;
    }

    public boolean ownsGateway() { return ownsGateway; }

    public RetryView retry(EnterpriseActor actor, String deploymentId) {
        authorize(actor);
        var gateway = gateway();
        return retryView(scope(gateway, deploymentId), gateway.retrySettings());
    }

    public RetryView saveRetry(EnterpriseActor actor, String origin, String deploymentId, RetryEdit edit) {
        if (edit == null || edit.custom() == null || edit.revision() == null || edit.changes() == null
            || !RETRIES.containsAll(edit.changes().keySet()) || edit.changes().values().stream().anyMatch(v -> v != null && v < 0))
            throw AiJson.invalid();
        return boundary.write(() -> {
            authorizeWrite(actor, origin);
            var gateway = gateway();
            var scope = scope(gateway, deploymentId);
            if (!scope.editable()) throw forbidden();
            var settings = gateway.retrySettings();
            var before = retryView(scope, settings);
            if (!before.revision().equals(edit.revision())) throw changed();
            if (scope.group() == null && !edit.custom()) throw AiJson.invalid();
            var desired = new LinkedHashMap<>(policy(settings, scope.group()));
            edit.changes().forEach((name, count) -> {
                if (count == null) desired.remove(name);
                else desired.put(name, count);
            });
            boolean custom = scope.group() == null || edit.custom();
            if (before.custom() == custom && Objects.equals(policy(settings, scope.group()), desired)) return before;
            if (scope.group() == null) gateway.updateRetry("retry_policy", desired);
            else {
                var groups = new LinkedHashMap<>(settings.groups());
                if (custom) groups.put(scope.group(), desired);
                else groups.remove(scope.group());
                gateway.updateRetry("model_group_retry_policy", groups);
            }
            var observed = gateway.retrySettings();
            var after = retryView(scope, observed);
            if (after.custom() != custom || (custom && !canonical(policy(observed, scope.group())).equals(canonical(desired))))
                throw new EnterpriseException("NATIVE_RETRY_NOT_CONFIRMED", 503, "网关回读与请求不同，请重新读取实际策略");
            audit(actor, "AI_NATIVE_RETRY_UPDATE", scope.group() == null ? "GLOBAL" : scope.group(), json.map(before), json.map(after));
            authorize(actor);
            return after;
        });
    }

    private Scope scope(NativeCatalogApiAdapter gateway, String deploymentId) {
        if (deploymentId == null) {
            requireGateway();
            return new Scope(null, gateway.deployments().size(), true);
        }
        var all = gateway.deployments();
        var selected = all.stream().filter(row -> row.id().equals(deploymentId)).findFirst()
            .orElseThrow(() -> new EnterpriseException("NATIVE_DEPLOYMENT_NOT_FOUND", 404, "无法确定部署所在的模型组"));
        var group = all.stream().filter(row -> selected.group().equals(row.group())).toList();
        if (ownsGateway) return new Scope(selected.group(), group.size(), true);
        var owned = store.jdbc().queryForList("""
            select native_model_id::text from enterprise_ai_model where native_model_route=?
            union select route.deployment_id::text from enterprise_ai_native_model_revision route
                join enterprise_ai_model m on m.id=route.model_id and m.active_revision=route.model_revision
                    and m.active_price_revision=route.price_revision
                where route.route=?
            """, String.class, selected.group(), selected.group());
        if (!owned.contains(deploymentId)) throw forbidden();
        return new Scope(selected.group(), group.size(), false);
    }

    private RetryView retryView(Scope scope, NativeCatalogApiAdapter.RetrySettings settings) {
        var actual = policy(settings, scope.group());
        boolean custom = scope.group() == null || settings.groups().containsKey(scope.group());
        var identity = List.of(Objects.toString(scope.group(), ""), custom, canonical(actual));
        String revision = AiContentHash.sha256(json.write(identity).getBytes(StandardCharsets.UTF_8));
        return new RetryView(scope.group(), scope.size(), settings.defaultRetries(), custom, visible(actual),
            visible(settings.global()), revision, scope.editable());
    }

    private static Map<String, Object> policy(NativeCatalogApiAdapter.RetrySettings settings, String group) {
        return group == null ? settings.global() : settings.groups().getOrDefault(group, Map.of());
    }

    private static Map<String, Object> canonical(Map<String, Object> values) {
        var selected = new TreeMap<String, Object>();
        values.forEach((key, value) -> { if (value != null) selected.put(key, value); });
        return selected;
    }

    private static Map<String, Object> visible(Map<String, Object> values) {
        var selected = canonical(values);
        selected.keySet().retainAll(RETRIES);
        return selected;
    }

    public PriceView prices(EnterpriseActor actor) {
        authorize(actor);
        var source = gateway().priceSource();
        return new PriceView(source, ownsGateway && local(source));
    }

    public NativeCatalogApiAdapter.PriceReload reload(EnterpriseActor actor, String origin, PriceConfirmation confirmation) {
        requireGateway();
        if (confirmation == null || confirmation.revision() == null) throw AiJson.invalid();
        return boundary.write(() -> {
            authorizeWrite(actor, origin);
            var gateway = gateway();
            var source = gateway.priceSource();
            if (!local(source)) throw new EnterpriseException("NATIVE_PRICE_SOURCE_NOT_LOCAL", 409, "当前网关未配置强制使用本地价格目录");
            if (!source.revision().equals(confirmation.revision())) throw changed();
            var result = gateway.reloadPrices();
            audit(actor, "AI_NATIVE_PRICE_RELOAD", "CURRENT_GATEWAY", json.map(source), json.map(result));
            authorize(actor);
            return result;
        });
    }

    public NativeCatalogApiAdapter.Storage storage(EnterpriseActor actor) {
        authorize(actor);
        var observed = gateway().modelStorage();
        return new NativeCatalogApiAdapter.Storage(observed.storedInDatabase(), observed.source(), ownsGateway && observed.editable());
    }

    public NativeCatalogApiAdapter.Storage updateStorage(EnterpriseActor actor, String origin, StorageEdit edit) {
        requireGateway();
        if (edit == null || edit.storedInDatabase() == null) throw AiJson.invalid();
        return boundary.write(() -> {
            authorizeWrite(actor, origin);
            var before = storage(actor);
            if (!before.editable()) throw new EnterpriseException("NATIVE_STORAGE_FIXED", 409, "此设置由网关部署管理");
            gateway().updateModelStorage(edit.storedInDatabase());
            var after = storage(actor);
            audit(actor, "AI_NATIVE_MODEL_STORAGE_UPDATE", "CURRENT_GATEWAY", json.map(before), json.map(after));
            return after;
        });
    }

    private static boolean local(NativeCatalogApiAdapter.PriceSource source) {
        return source.localOnly() && "local".equals(source.source());
    }

    private void audit(EnterpriseActor actor, String action, String target, Map<String, Object> before, Map<String, Object> after) {
        store.tx(() -> {
            store.audit(actor, action, "NATIVE_CATALOG", target, before, after, "模型与凭证管理");
            return null;
        });
    }

    private void authorize(EnterpriseActor actor) {
        actor.requireAiAdmin();
        store.requireCurrentActor(actor);
    }

    private void authorizeWrite(EnterpriseActor actor, String origin) {
        authorize(actor);
        if (groups.owner() == NativeModelGroupRepository.Owner.FREEZING)
            throw new EnterpriseException("CATALOG_MIGRATION_IN_PROGRESS", 409, "请等待模型目录迁移完成");
        sessions.requireAiOrigin(actor.userId(), actor.authVersion(), origin);
    }

    private void requireGateway() {
        if (!ownsGateway) throw forbidden();
    }

    private static EnterpriseException forbidden() {
        return new EnterpriseException("GATEWAY_ADMIN_REQUIRED", 403, "此操作需要整网关管理权限");
    }

    private NativeCatalogApiAdapter gateway() {
        var adapter = api.getIfAvailable();
        if (adapter == null) throw new EnterpriseException("NATIVE_MANAGEMENT_UNAVAILABLE", 503, "原生管理通道尚未配置");
        return adapter;
    }

    private static EnterpriseException changed() {
        return new EnterpriseException("NATIVE_CATALOG_SETTINGS_CHANGED", 409, "网关配置已变化，请重新读取后提交");
    }
}
