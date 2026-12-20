package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.integration.AiJson;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.format.DateTimeParseException;
import java.util.*;

/** Fixed-version catalog and configuration operations on the existing pinned management channel. */
public final class NativeCatalogApiAdapter {
    public record Deployment(String id, String group, String model, String credential, String businessModel,
                             boolean database, boolean blocked, String mode, String createdBy, String updatedAt,
                             String teamId, List<String> accessGroups) { }
    public record Health(String id, String status, String checkedAt) { }
    public record PriceSource(String source, boolean localOnly, String revision, String loadedAt, Long count) { }
    public record PriceReload(String revision, String timestamp, long modelsCount) { }
    public record Storage(boolean storedInDatabase, String source, boolean editable) { }
    public record RetrySettings(int defaultRetries, Map<String, Object> global, Map<String, Map<String, Object>> groups) { }
    public record Option(String value, String label) { }
    public record AddModelOptions(List<?> providers, Map<String, String> models, boolean teamByok,
                                  List<Option> teams, List<String> accessGroups) { }
    public record AddModelAdvanced(List<String> guardrails, List<String> tags, List<Option> vectorStores,
                                   boolean ptuCostAttribution) { }
    public record ConnectionTest(boolean success, String message, int nativeStatus) { }
    public record NativeDeployment(Deployment deployment, String endpoint, Long inputTokens, Long outputTokens,
                                   Boolean useChatCompletions, Map<String, Object> pricing, Map<String, Object> priceOverrides,
                                   Map<String, Object> effectivePricing, String providerOverride) { }
    private static final Set<String> PRICE_FIELDS = Set.of("input_cost_per_token", "output_cost_per_token",
        "cache_read_input_token_cost", "cache_creation_input_token_cost", "input_cost_per_token_batches",
        "output_cost_per_token_batches", "input_cost_per_second", "output_cost_per_second");

    private final LiteLlmAdminAdapter transport;
    private final AiJson json;

    public NativeCatalogApiAdapter(LiteLlmAdminAdapter transport, AiJson json) {
        this.transport = transport;
        this.json = json;
    }

    public List<?> providers() {
        var result = catalog("/public/providers/fields");
        if (result instanceof List<?> rows) return rows;
        throw unavailable("PROVIDER_FIELDS");
    }

    public Map<String, Object> modelCandidates() {
        return object(catalog("/public/litellm_model_cost_map?catalog_only=true"));
    }

    public AddModelOptions addModelOptions() {
        var providers = providers();
        var models = new LinkedHashMap<String, String>();
        modelCandidates().forEach((name, value) -> {
            if (value instanceof Map<?, ?> model && model.get("litellm_provider") instanceof String provider)
                models.put(name, provider);
        });
        boolean teamByok = "enterprise".equals(optionalCatalogObject("/health/license").get("license_type"));
        var teams = teamByok ? options(optionalCatalog("/team/list"), "team_id", "team_alias") : List.<Option>of();
        return new AddModelOptions(providers, models, teamByok, teams,
            names(optionalCatalogObject("/models?include_model_access_groups=True&only_model_access_groups=True").get("data"), "id"));
    }

    public AddModelAdvanced addModelAdvanced() {
        var guardrailResponse = optionalCatalog("/v2/guardrails/list");
        if (guardrailResponse == null) guardrailResponse = optionalCatalog("/guardrails/list");
        var guardrails = names(nullableObject(guardrailResponse).get("guardrails"), "guardrail_name");
        var tags = names(optionalCatalog("/tag/list"), "name");
        var vectorStores = options(optionalCatalogObject("/vector_store/list").get("data"), "vector_store_id", "vector_store_name");
        var settings = nullableObject(optionalCatalogObject("/get/ui_settings").get("values"));
        return new AddModelAdvanced(guardrails, tags, vectorStores, Boolean.TRUE.equals(settings.get("enable_ptu_cost_attribution")));
    }

    public ConnectionTest testConnection(Map<String, Object> draft) {
        var result = transport.exchange("POST", "/health/test_connection", json.write(draft));
        try {
            if (result.status() == 200) {
                var response = transport.decode(result.body());
                if ("success".equals(response.get("status"))) return new ConnectionTest(true, "连接测试成功", 200);
                var error = nullableObject(response.get("result")).get("error");
                return new ConnectionTest(false, "Timeout exceeded".equals(error) ? "上游连接超时" : "上游模型连接失败", 200);
            }
            String message = switch (result.status()) {
                case 400, 422 -> "LiteLLM 拒绝测试参数，请检查模型、认证和模式";
                case 401, 403 -> "LiteLLM 拒绝发起连接测试";
                case 404 -> "LiteLLM 未找到测试所需的模型或凭证";
                default -> "LiteLLM 未完成连接测试";
            };
            return new ConnectionTest(false, message, result.status());
        } finally {
            Arrays.fill(result.body(), (byte) 0);
        }
    }

    /** The projection enumerates only fields needed for identity, scope and display. */
    public List<Deployment> deployments() {
        return nativeDeployments().stream().map(NativeDeployment::deployment).toList();
    }

    public List<NativeDeployment> nativeDeployments() {
        var inventory = new LinkedHashMap<String, NativeDeployment>();
        for (int page = 1; page <= 100; page++) {
            var result = object(catalog("/v2/model/info?size=100&page=" + page));
            if (!(result.get("data") instanceof List<?> rows)) throw unavailable("DEPLOYMENT_LIST");
            rows.stream().map(NativeCatalogApiAdapter::deployment).forEach(row -> inventory.put(row.deployment().id(), row));
            if (number(result, "total_pages") <= page) return List.copyOf(inventory.values());
        }
        throw unavailable("DEPLOYMENT_LIST");
    }

    public void pause(String deploymentId, boolean paused) {
        var id = deploymentId;
        pathComponent(id);
        var result = exchange("POST", paused ? "/model/block" : "/model/unblock", Map.of("model_id", id), "MODEL_ROUTING_STATE");
        if (!id.equals(result.get("model_id")) || !Boolean.valueOf(paused).equals(result.get("blocked")))
            throw unavailable("MODEL_ROUTING_STATE");
    }

    public void changeRouting(String id, boolean paused) {
        pathComponent(id);
        mutate("POST", paused ? "/model/block" : "/model/unblock", Map.of("model_id", id), "MODEL_ROUTING_STATE");
    }

    public Set<String> visibleGroups(String teamId) {
        var path = "/v1/models?return_wildcard_routes=false" + (teamId == null ? ""
            : "&team_id=" + pathComponent(teamId));
        var response = object(catalog(path));
        if (!(response.get("data") instanceof List<?> rows)) throw unavailable("MODEL_LIST");
        var routes = new HashSet<String>();
        for (Object row : rows) routes.add(requiredText(object(row), "id"));
        return Set.copyOf(routes);
    }

    public void createDeployment(Map<String, Object> input) { mutate("POST", "/model/new", input, "MODEL_CREATE"); }

    public void patchDeployment(String id, Map<String, Object> input) {
        mutate("PATCH", "/model/" + pathComponent(id) + "/update", input, "MODEL_EDIT");
    }

    public void deleteDeployment(String id) { mutate("POST", "/model/delete", Map.of("id", id), "MODEL_DELETE"); }

    /** Read stored results only. Older group-only records cannot identify a particular deployment. */
    public List<Health> latestHealth() {
        var latest = object(object(catalog("/health/latest")).get("latest_health_checks"));
        var checks = new ArrayList<Health>();
        latest.forEach((key, value) -> {
            var row = object(value);
            String status = text(row, "status");
            String checkedAt = text(row, "checked_at");
            if (!key.equals(text(row, "model_id")) || checkedAt == null
                || !("healthy".equals(status) || "unhealthy".equals(status))) return;
            try {
                checks.add(new Health(key, status, Instant.parse(checkedAt).toString()));
            } catch (DateTimeParseException invalidTime) {
                throw unavailable("HEALTH_LATEST_TIMESTAMP");
            }
        });
        return List.copyOf(checks);
    }

    public Map<String, Object> checkDeployment(String id) {
        var response = transport.catalog("/health?model_id=" + pathComponent(id));
        String error = NativeModelHealthApiAdapter.endpointFailure(transport, response, id);
        return error == null ? Map.of("healthy", 1, "unhealthy", 0)
            : Map.of("healthy", 0, "unhealthy", 1, "errorCode", error);
    }

    private static String pathComponent(String value) {
        if (value == null || value.isBlank() || value.length() > 512 || value.codePoints().anyMatch(Character::isISOControl))
            throw AiJson.invalid();
        return java.net.URLEncoder.encode(value, java.nio.charset.StandardCharsets.UTF_8).replace("+", "%20");
    }

    private static NativeDeployment deployment(Object row) {
        var model = object(row);
        var params = object(model.get("litellm_params"));
        var info = object(model.get("model_info"));
        String id = text(info, "id"), group = text(model, "model_name");
        if (id == null || group == null) throw unavailable("DEPLOYMENT_LIST");
        var identity = new Deployment(id, group, text(params, "model"), text(params, "litellm_credential_name"),
            NativeV1Contracts.VERSION.equals(info.get("dw_contract")) ? text(info, "dw_model_id") : null,
            Boolean.TRUE.equals(info.get("db_model")), Boolean.TRUE.equals(info.get("blocked")) || Boolean.TRUE.equals(model.get("blocked")),
            text(info, "mode"), text(info, "created_by"), text(info, "updated_at"), text(info, "team_id"),
            info.get("access_groups") instanceof List<?> groups
                ? groups.stream().filter(String.class::isInstance).map(String.class::cast).toList() : List.of());
        var prices = new TreeMap<String, Object>();
        var overrides = NativeCostSchema.pricingFields(params);
        var effective = new LinkedHashMap<>(overrides);
        effective.putAll(NativeCostSchema.pricingFields(info));
        for (String field : PRICE_FIELDS) {
            Object number = info.getOrDefault(field, params.get(field));
            if (number instanceof Number value && Double.isFinite(value.doubleValue()))
                prices.put(field, new BigDecimal(value.toString()).stripTrailingZeros().toPlainString());
        }
        return new NativeDeployment(identity, text(params, "api_base"), positiveCount(info.get("max_input_tokens")),
            positiveCount(info.get("max_output_tokens")), params.get("use_chat_completions_api") instanceof Boolean bridge ? bridge : null,
            Map.copyOf(prices), Map.copyOf(overrides), Map.copyOf(effective),
            text(params, "custom_llm_provider"));
    }

    private static Long positiveCount(Object value) {
        return value instanceof Number count && count.longValue() > 0 && count.longValue() <= 9_007_199_254_740_991L
            ? count.longValue() : null;
    }

    private void mutate(String method, String path, Object body, String checkpoint) {
        // LiteLLM matches numeric weekdays. The browser mapper quotes BigDecimal values.
        var response = transport.exchangeForWrite(method, path, NativeProtocolJson.write(body), checkpoint);
        try {
            if (response.status() >= 200 && response.status() < 300) return;
            if (response.status() == 422) {
                var classified = NativeWriteOutcome.failure(transport, response, path);
                if ("NATIVE_WRITE_REJECTED_BEFORE_COMMIT".equals(classified.code())) throw classified;
            }
            if (response.status() >= 400 && response.status() < 500) throw new EnterpriseException("NATIVE_CATALOG_REJECTED",
                response.status(), "网关拒绝部署操作", Map.of("nativeStatus", response.status(), "checkpoint", checkpoint));
            throw new EnterpriseException("NATIVE_RESULT_UNKNOWN", 503, "部署操作结果待核对", Map.of("checkpoint", checkpoint));
        } finally { Arrays.fill(response.body(), (byte) 0); }
    }

    public RetrySettings retrySettings() {
        var router = object(exchange("GET", "/get/config/callbacks", null, "RETRY_READ").get("router_settings"));
        var global = nullableObject(router.get("retry_policy"));
        var groups = new LinkedHashMap<String, Map<String, Object>>();
        nullableObject(router.get("model_group_retry_policy")).forEach((group, policy) -> groups.put(group, nullableObject(policy)));
        return new RetrySettings(Math.toIntExact(number(router, "num_retries")), global, Map.copyOf(groups));
    }

    public void updateRetry(String field, Object value) {
        if (!Set.of("retry_policy", "model_group_retry_policy").contains(field)) throw AiJson.invalid();
        var result = exchange("POST", "/config/update", Map.of("router_settings", Map.of(field, value)), "RETRY_WRITE");
        if (!"Config updated successfully".equals(result.get("message"))) throw unavailable("RETRY_WRITE");
    }

    public PriceSource priceSource() {
        var row = exchange("GET", "/model/cost_map/source", null, "PRICE_READ");
        return new PriceSource(requiredText(row, "source"), Boolean.TRUE.equals(row.get("is_env_forced")),
            requiredText(row, "source_revision"), text(row, "loaded_at"), number(row, "model_count"));
    }

    public PriceReload reloadPrices() {
        var row = exchange("POST", "/reload/model_cost_map", null, "PRICE_RELOAD");
        if (!"success".equals(row.get("status"))) throw unavailable("PRICE_RELOAD");
        return new PriceReload(requiredText(row, "source_revision"), requiredText(row, "timestamp"), number(row, "models_count"));
    }

    public Storage modelStorage() {
        var result = catalog("/config/list?config_type=general_settings");
        if (result instanceof List<?> rows) {
            for (Object item : rows) {
                var row = object(item);
                if (!"store_model_in_db".equals(row.get("field_name"))) continue;
                Object value = row.get("field_value");
                if (value == null) value = row.get("field_default_value");
                if (value instanceof Boolean stored && row.get("editable") instanceof Boolean editable)
                    return new Storage(stored, requiredText(row, "source"), editable);
            }
        }
        throw unavailable("STORAGE_READ");
    }

    public void updateModelStorage(boolean stored) {
        exchange("POST", "/config/field/update", Map.of("field_name", "store_model_in_db", "field_value", stored,
            "config_type", "general_settings"), "STORAGE_WRITE");
    }

    private Object catalog(String path) {
        LiteLlmAdminAdapter.Response result;
        try {
            result = transport.catalog(path);
        } catch (EnterpriseException failure) {
            throw unavailable("CATALOG_READ");
        }
        return decode(result, "CATALOG_READ");
    }

    /** Native optional catalogs can be unavailable under the current license. */
    private Object optionalCatalog(String path) {
        var result = transport.catalog(path);
        if (result.status() == 403 || result.status() == 404) {
            Arrays.fill(result.body(), (byte) 0);
            return null;
        }
        return decode(result, "CATALOG_READ");
    }

    private Map<String, Object> optionalCatalogObject(String path) {
        return nullableObject(optionalCatalog(path));
    }

    private static List<Option> options(Object rows, String key, String label) {
        if (!(rows instanceof List<?> list)) return List.of();
        return list.stream().filter(Map.class::isInstance).map(row -> (Map<?, ?>) row)
            .filter(row -> row.get(key) instanceof String)
            .map(row -> new Option((String) row.get(key), row.get(label) instanceof String name && !name.isBlank()
                ? name : (String) row.get(key))).distinct().toList();
    }

    private static List<String> names(Object rows, String key) {
        return options(rows, key, key).stream().map(Option::value).toList();
    }

    private Map<String, Object> exchange(String method, String path, Object body, String checkpoint) {
        LiteLlmAdminAdapter.Response result;
        try {
            result = transport.exchange(method, path, body == null ? null : json.write(body));
        } catch (EnterpriseException failure) {
            throw unavailable(checkpoint);
        }
        return object(decode(result, checkpoint));
    }

    private Object decode(LiteLlmAdminAdapter.Response result, String checkpoint) {
        try {
            if (result.status() >= 400 && result.status() < 500)
                throw new EnterpriseException("NATIVE_CATALOG_REJECTED", 409, "网关拒绝该操作",
                    Map.of("checkpoint", checkpoint, "nativeStatus", result.status()));
            if (result.status() != 200) throw unavailable(checkpoint);
            return transport.decodeValue(result.body());
        } finally {
            Arrays.fill(result.body(), (byte) 0);
        }
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> object(Object value) {
        if (value instanceof Map<?, ?> row) return (Map<String, Object>) row;
        throw unavailable("NATIVE_RESPONSE");
    }

    private static Map<String, Object> nullableObject(Object value) {
        return value == null ? Map.of() : object(value);
    }

    private static String text(Map<String, Object> row, String field) {
        return row.get(field) instanceof String value ? value : null;
    }

    private static String requiredText(Map<String, Object> row, String field) {
        var value = text(row, field);
        if (value == null) throw unavailable("NATIVE_RESPONSE");
        return value;
    }

    private static long number(Map<String, Object> row, String field) {
        if (row.get(field) instanceof Integer || row.get(field) instanceof Long) return ((Number) row.get(field)).longValue();
        throw unavailable("NATIVE_RESPONSE");
    }

    private static EnterpriseException unavailable(String checkpoint) {
        return new EnterpriseException("NATIVE_CATALOG_UNCONFIRMED", 503, "无法确认网关操作结果，请重新读取当前状态",
            Map.of("checkpoint", checkpoint));
    }
}
