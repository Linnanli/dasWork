package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.gateway.*;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;

import java.time.Instant;
import java.util.*;
import java.util.function.Supplier;

/** Native catalog writes and Java's lifecycle for authorization references. */
@Service
@ConditionalOnProperty(name = {"enterprise.enabled", "enterprise.ai.native-management.enabled"}, havingValue = "true")
public class NativeCatalogManagement {
    private static final Set<String> PARAMS = Set.of("model", "custom_llm_provider", "api_base", "api_key", "litellm_credential_name", "rpm", "tpm",
        "timeout", "stream_timeout", "max_retries", "use_chat_completions_api", "input_cost_per_token", "output_cost_per_token",
        "cache_read_input_token_cost", "cache_creation_input_token_cost", "input_cost_per_second", "output_cost_per_second");
    private static final Set<String> MODEL_INFO = Set.of("id", "mode", "max_input_tokens", "max_output_tokens", "max_tokens",
        "base_model", "supports_function_calling", "supports_parallel_function_calling", "supports_vision",
        "input_cost_per_token", "output_cost_per_token", "cache_read_input_token_cost", "cache_creation_input_token_cost",
        "input_cost_per_second", "output_cost_per_second");
    private static final java.util.regex.Pattern CREDENTIAL_FIELD = java.util.regex.Pattern.compile("[A-Za-z][A-Za-z0-9_]{0,63}");
    private static final Set<String> PRICING_TARGET = Set.of("model", "api_base", "custom_llm_provider");
    private static final Set<String> FEDERATED_SECRET_REFERENCES = Set.of("anthropic_issuer_signing_key_ref",
        "anthropic_keycloak_client_secret_ref");
    private static final String ADD_MODEL_REASON = "模型与凭证：添加部署";
    public record Command(String reason, Map<String, Object> input) { }
    public record Delete(String reason) { }
    public record CancelRename(String reason, String destination) { }
    public record Batch(String reason, List<Map<String, Object>> deployments) { }
    public record Routing(String reason, boolean paused) { }
    public record ConnectionDraft(Map<String, Object> litellmParams, Map<String, Object> modelInfo) { }
    public record Failure(int index, String deployment, String code, int status, String message, Map<String, Object> details) { }
    public record BatchResult(List<String> completed, Failure failure) { }
    public record Row(String id, String group, String enterpriseGroupId, String upstream, String endpoint, String credential,
                      String source, boolean paused, String mode, Long inputTokens, Long outputTokens,
                      Boolean useChatCompletions, Map<String, Object> pricing, String currency, String pendingRename,
                      String provider, String createdBy, String updatedAt, String teamId, List<String> accessGroups) { }
    public record Credential(NativeCredentialApiAdapter.NamedObservation credential, List<String> deployments) { }

    private final EnterpriseStore store;
    private final AiJson json;
    private final NativeCatalogApiAdapter models;
    private final NativeCredentialApiAdapter credentials;
    private final NativeModelGroupRepository groups;
    private final CatalogWriteBoundary boundary;
    private final AiCatalogPolicy egress;
    private final ObjectProvider<NativeSessionAccessService> access;

    public NativeCatalogManagement(EnterpriseStore store, AiJson json, NativeCatalogApiAdapter models, NativeCredentialApiAdapter credentials,
                                   NativeModelGroupRepository groups, CatalogWriteBoundary boundary, AiCatalogPolicy egress,
                                   ObjectProvider<NativeSessionAccessService> access) {
        this.store = store;
        this.json = json;
        this.models = models;
        this.credentials = credentials;
        this.groups = groups;
        this.boundary = boundary;
        this.egress = egress;
        this.access = access;
    }

    public List<Row> deployments(EnterpriseActor actor) {
        requireNative(actor);
        var observed = models.nativeDeployments();
        Instant now = Instant.now();
        var refs = new HashMap<String, NativeModelGroupRepository.Group>();
        groups.current().forEach(group -> refs.put(group.name(), group));
        return observed.stream().map(row -> {
            var model = row.deployment();
            var group = refs.get(model.group());
            String id = group != null && "ACTIVE".equals(group.state()) && model.teamId() == null
                && group.deployments().contains(model.id()) ? Long.toString(group.id()) : null;
            String pendingRename = group != null && !group.sent() && model.id().equals(group.pendingDeployment()) ? group.pendingName() : null;
            return new Row(model.id(), model.group(), id, model.model(), disclosedEndpoint(row.endpoint()), model.credential(),
                model.database() ? "DB" : "CONFIG", model.blocked(), model.mode(), row.inputTokens(), row.outputTokens(),
                row.useChatCompletions(), row.pricing(), hasVerifiedRate(row, now) ? "CNY" : null, pendingRename,
                row.providerOverride(), model.createdBy(), model.updatedAt(), model.teamId(), model.accessGroups());
        }).toList();
    }

    public NativeCatalogApiAdapter.AddModelOptions addModelOptions(EnterpriseActor actor) {
        requireNative(actor);
        return models.addModelOptions();
    }

    public NativeCatalogApiAdapter.AddModelAdvanced addModelAdvanced(EnterpriseActor actor) {
        requireNative(actor);
        return models.addModelAdvanced();
    }

    public NativeCatalogApiAdapter.ConnectionTest testConnection(EnterpriseActor actor, ConnectionDraft draft) {
        requireNative(actor);
        var payload = new LinkedHashMap<String, Object>();
        payload.put("litellm_params", nativeParameters(object(draft.litellmParams())));
        var info = object(draft.modelInfo());
        rejectEnvironmentReferences(info);
        payload.put("model_info", info);
        if (info.get("mode") != null) payload.put("mode", info.get("mode"));
        return models.testConnection(payload);
    }

    public BatchResult create(EnterpriseActor actor, Batch input) {
        if (input.deployments() == null || input.deployments().isEmpty() || input.deployments().size() > 100) throw AiJson.invalid();
        String reason = input.reason() == null ? ADD_MODEL_REASON : input.reason();
        return write(actor, reason, () -> {
            var completed = new ArrayList<String>();
            for (int index = 0; index < input.deployments().size(); index++) {
                String id = null;
                try {
                    var payload = model(input.deployments().get(index), true, Map.of());
                    var info = new LinkedHashMap<>(object(payload.get("model_info")));
                    id = string(info.get("id"));
                    if (id == null) id = UUID.randomUUID().toString();
                    if (id.isBlank() || id.length() > 512 || id.codePoints().anyMatch(Character::isISOControl)) throw AiJson.invalid();
                    info.put("id", id);
                    payload.put("model_info", info);
                    checkPricing(payload, null);
                    var before = inventory();
                    refresh(before);
                    if (find(before, id).isPresent()) throw new EnterpriseException("NATIVE_DEPLOYMENT_ID_IN_USE", 409, "该部署已存在，请查询原部署");
                    requireReusableName(string(payload.get("model_name")), null);
                    beforeWrite(actor);
                    models.createDeployment(payload);
                    completed.add(id);
                    audit(actor, "AI_NATIVE_DEPLOYMENT_CREATE", "DEPLOYMENT", id, reason);
                    refresh(inventory());
                } catch (EnterpriseException failure) {
                    return new BatchResult(List.copyOf(completed), new Failure(index + 1,
                        id, failure.code(), failure.status(), failure.getMessage(), failure.details()));
                }
            }
            return new BatchResult(List.copyOf(completed), null);
        });
    }

    public void edit(EnterpriseActor actor, String id, Command input) {
        write(actor, input.reason(), () -> {
            var deployments = models.nativeDeployments();
            var observed = deployments.stream().filter(row -> id.equals(row.deployment().id())).findFirst().orElseThrow(NativeCatalogManagement::absent);
            var payload = model(input.input(), false, observed.priceOverrides());
            checkPricing(payload, observed);
            var inventory = deployments.stream().map(NativeCatalogApiAdapter.NativeDeployment::deployment).toList();
            var current = observed.deployment();
            String destination = payload.containsKey("model_name") ? string(payload.get("model_name")) : current.group();
            changeGroup(actor, input.reason(), inventory, current, destination, "AI_NATIVE_DEPLOYMENT_EDIT", () -> models.patchDeployment(id, payload));
            return null;
        });
    }

    public void delete(EnterpriseActor actor, String id, Delete input) {
        write(actor, input.reason(), () -> {
            var inventory = inventory();
            var current = find(inventory, id).orElseThrow(NativeCatalogManagement::absent);
            changeGroup(actor, input.reason(), inventory, current, null, "AI_NATIVE_DEPLOYMENT_DELETE", () -> models.deleteDeployment(id));
            return null;
        });
    }

    public void cancelRename(EnterpriseActor actor, String id, CancelRename input) {
        write(actor, input.reason(), () -> store.tx(() -> {
            store.lockInstance();
            store.requireCurrentActor(actor);
            var group = groups.current().stream().filter(ref -> "DRAINING".equals(ref.state()) && !ref.sent()
                && ref.pendingName() != null && ref.pendingName().equals(input.destination()) && id.equals(ref.pendingDeployment()))
                .findFirst().orElseThrow(() -> new EnterpriseException("NATIVE_RENAME_CANCEL_NOT_ALLOWED", 409, "该改名已发送或已结束，请刷新部署状态"));
            groups.finish(group, group.name(), group.deployments());
            groups.publish();
            store.audit(actor, "AI_NATIVE_DEPLOYMENT_RENAME_CANCEL", "DEPLOYMENT", id, Map.of(), Map.of(), input.reason());
            return null;
        }));
    }

    public void routing(EnterpriseActor actor, String id, Routing input) {
        write(actor, input.reason(), () -> {
            if (!input.paused()) {
                var row = models.nativeDeployments().stream().filter(item -> id.equals(item.deployment().id()))
                    .findFirst().orElseThrow(NativeCatalogManagement::absent);
                if (DeepSeekFlashPricing.configuredTarget(row.deployment().model(), row.endpoint(), row.providerOverride()))
                    DeepSeekFlashPricing.requireRates(row.priceOverrides(), row.effectivePricing(), Instant.now());
            }
            beforeWrite(actor);
            models.changeRouting(id, input.paused());
            audit(actor, input.paused() ? "AI_NATIVE_DEPLOYMENT_PAUSE" : "AI_NATIVE_DEPLOYMENT_RESUME", "DEPLOYMENT", id, input.reason());
            return null;
        });
    }

    public List<NativeCatalogApiAdapter.Health> latestHealth(EnterpriseActor actor) {
        requireNative(actor);
        return models.latestHealth();
    }

    public Map<String, Object> check(EnterpriseActor actor, String id) {
        requireNative(actor);
        return models.checkDeployment(id);
    }

    public List<Credential> credentials(EnterpriseActor actor) {
        requireNative(actor);
        var references = new HashMap<String, List<String>>();
        for (var row : inventory()) {
            if (row.credential() != null) references.computeIfAbsent(row.credential(), key -> new ArrayList<>()).add(row.id());
        }
        references.values().forEach(Collections::sort);
        return credentials.listNamed().stream()
            .map(item -> new Credential(item, references.getOrDefault(item.name(), List.of()))).toList();
    }

    public Credential credential(EnterpriseActor actor, String name) {
        requireNative(actor);
        var observed = credentials.inspectNamed(name).orElseThrow(NativeCatalogManagement::absent);
        return credential(observed, inventory());
    }

    private static Credential credential(NativeCredentialApiAdapter.NamedObservation item, List<NativeCatalogApiAdapter.Deployment> deployments) {
        return new Credential(item, deployments.stream().filter(row -> item.name().equals(row.credential()))
            .map(NativeCatalogApiAdapter.Deployment::id).sorted().toList());
    }

    public void saveCredential(EnterpriseActor actor, String name, Command input) {
        String reason = name == null && input.reason() == null ? ADD_MODEL_REASON + " / 新建凭证" : input.reason();
        write(actor, reason, () -> {
            var payload = credential(input.input(), name == null);
            beforeWrite(actor);
            if (name == null) credentials.createNativeNamed(payload);
            else credentials.patchNativeNamed(name, payload);
            audit(actor, "AI_NATIVE_NAMED_CREDENTIAL_SAVE", "CREDENTIAL", name == null ? string(payload.get("credential_name")) : name, reason);
            return null;
        });
    }

    public void deleteCredential(EnterpriseActor actor, String name, Delete input) {
        write(actor, input.reason(), () -> {
            beforeWrite(actor);
            credentials.deleteNativeNamed(name);
            audit(actor, "AI_NATIVE_NAMED_CREDENTIAL_DELETE", "CREDENTIAL", name, input.reason());
            return null;
        });
    }

    void observe() {
        if (groups.nativeOwner()) boundary.observe(() -> {
            if (groups.nativeOwner()) refresh(inventory());
        });
    }

    private void changeGroup(EnterpriseActor actor, String reason, List<NativeCatalogApiAdapter.Deployment> inventory,
                             NativeCatalogApiAdapter.Deployment model, String destination, String action, Runnable send) {
        refresh(inventory);
        String old = model.group();
        var group = groups.current().stream().filter(ref -> ref.name().equals(old) && ref.deployments().contains(model.id())).findFirst().orElse(null);
        boolean rename = destination != null && !old.equals(destination);
        boolean deleteLast = destination == null && group != null && group.deployments().size() == 1;
        if (rename) requireReusableName(destination, group == null ? null : group.name());
        boolean prepare = group != null && model.database() && (rename || deleteLast);
        if (prepare) prepareGroup(group, model.id(), destination);
        beforeWrite(actor);
        if (prepare) store.tx(() -> { store.lockInstance(); store.requireCurrentActor(actor); groups.markSent(group, true); return null; });
        try {
            send.run();
        } catch (EnterpriseException failure) {
            if (prepare && ("NATIVE_REQUEST_NOT_SENT".equals(failure.code()) || validationRejection(failure))) {
                store.tx(() -> {
                    store.lockInstance();
                    if (validationRejection(failure)) {
                        groups.finish(group, group.name(), group.deployments());
                        groups.publish();
                    } else groups.markSent(group, false);
                    return null;
                });
            }
            throw failure;
        }
        audit(actor, action, "DEPLOYMENT", model.id(), reason);
        refresh(inventory());
    }

    private void prepareGroup(NativeModelGroupRepository.Group group, String deployment, String destination) {
        if ("ACTIVE".equals(group.state())) store.tx(() -> {
            store.lockInstance();
            groups.begin(group, deployment, destination);
            return null;
        });
        if (group.sent() || (group.pendingDeployment() != null && (!group.pendingDeployment().equals(deployment)
            || !Objects.equals(group.pendingName(), destination)))) throw unknown(group.name());
        var sessionAccess = access.getIfAvailable();
        boolean drained = sessionAccess != null && (destination == null
            ? sessionAccess.currentPermissionsVerified() : sessionAccess.groupPermissionsDrained(group.name()));
        if (!drained)
            throw new EnterpriseException("NATIVE_GROUP_DRAINING", 409, "模型组正在核对现有会话权限，请稍后继续同一操作", Map.of("modelGroup", group.name()));
    }

    private void requireReusableName(String name, String source) {
        if (name == null) return;
        if (groups.current().stream().anyMatch(ref -> "DRAINING".equals(ref.state()) && (ref.name().equals(name)
            || name.equals(ref.pendingName()) && !ref.name().equals(source)))) throw unknown(name);
        boolean retired = Boolean.TRUE.equals(store.jdbc().queryForObject("""
            select exists(select 1 from enterprise_ai_model_group_ref r where r.name=? and r.state='RETIRED')
                and not exists(select 1 from enterprise_ai_model_group_ref r where r.name=? and r.state='ACTIVE')
            """, Boolean.class, name, name));
        var sessionAccess = access.getIfAvailable();
        if (retired && (sessionAccess == null || !sessionAccess.groupPermissionsDrained(name)))
            throw new EnterpriseException("NATIVE_GROUP_DRAINING", 409, "正在清理同名历史模型组的会话权限", Map.of("modelGroup", name));
    }

    private void refresh(List<NativeCatalogApiAdapter.Deployment> inventory) {
        var observed = NativeCatalogMigration.globalGroups(inventory);
        var visible = new TreeMap<>(observed);
        var current = groups.current();
        var retired = groups.retiredNames();
        var nativeById = new HashMap<String, NativeCatalogApiAdapter.Deployment>();
        inventory.forEach(row -> nativeById.put(row.id(), row));
        var currentNames = new HashSet<String>();
        current.forEach(ref -> currentNames.add(ref.name()));
        var reusable = new HashSet<String>();
        var sessionAccess = access.getIfAvailable();
        if (sessionAccess != null) for (String name : observed.keySet()) {
            if (retired.contains(name) && !currentNames.contains(name) && sessionAccess.groupPermissionsDrained(name)) reusable.add(name);
        }
        store.tx(() -> {
            store.lockInstance();
            boolean changed = false;
            for (var group : current) {
                Set<String> actual = observed.getOrDefault(group.name(), Set.of());
                if ("DRAINING".equals(group.state())) {
                    if (!group.sent()) { visible.remove(group.name()); continue; }
                    String destination = group.pendingName();
                    var nativeDeployment = nativeById.get(group.pendingDeployment());
                    var moved = destination == null ? Set.<String>of() : observed.getOrDefault(destination, Set.of());
                    if (destination == null ? nativeDeployment != null : nativeDeployment == null || !destination.equals(nativeDeployment.group())) {
                        visible.remove(group.name());
                        continue;
                    }
                    if (!Collections.disjoint(actual, group.deployments())) {
                        groups.finish(group, group.name(), actual);
                        visible.remove(group.name());
                    } else if (actual.isEmpty() && moved.equals(Set.of(group.pendingDeployment())) && !currentNames.contains(destination)
                        && (!retired.contains(destination) || reusable.contains(destination))) {
                        groups.finish(group, destination, moved);
                        visible.remove(destination);
                    } else {
                        groups.finish(group, group.name(), Set.of());
                        visible.remove(group.name());
                    }
                    changed = true;
                } else if (!Collections.disjoint(actual, group.deployments())) {
                    groups.updateDeployments(group, actual);
                    visible.remove(group.name());
                } else {
                    // A name observed without any previous deployment is a new identity. Existing grants never follow it.
                    visible.remove(group.name());
                    groups.finish(group, group.name(), Set.of());
                    changed = true;
                }
            }
            for (var group : visible.entrySet()) {
                if (retired.contains(group.getKey()) && !reusable.contains(group.getKey())) continue;
                groups.insert(group.getKey(), group.getValue());
                changed = true;
            }
            if (changed) groups.publish();
            return null;
        });
    }

    private List<NativeCatalogApiAdapter.Deployment> inventory() { return models.deployments(); }

    private static Optional<NativeCatalogApiAdapter.Deployment> find(List<NativeCatalogApiAdapter.Deployment> rows, String id) {
        return rows.stream().filter(row -> row.id().equals(id)).findFirst();
    }

    private <T> T write(EnterpriseActor actor, String reason, Supplier<T> action) {
        EnterpriseStore.requireReason(reason);
        requireNative(actor);
        return boundary.write(() -> { requireNative(actor); return action.get(); });
    }

    private void requireNative(EnterpriseActor actor) {
        actor.requireAiAdmin();
        store.requireCurrentActor(actor);
        if (!groups.nativeOwner()) throw new EnterpriseException("NATIVE_CATALOG_NOT_ACTIVE", 409, "请先核对并切换模型和凭证目录");
    }

    private void beforeWrite(EnterpriseActor actor) {
        store.tx(() -> {
            store.lockInstance();
            store.requireCurrentActor(actor);
            store.jdbc().update("""
                update enterprise_ai_control_state set catalog_migration=jsonb_set(catalog_migration,'{edited}','true')
                where instance_id=1 and catalog_owner='LITELLM' and catalog_migration is not null
                  and catalog_migration->>'edited' is distinct from 'true'
                """);
            return null;
        });
    }

    private void audit(EnterpriseActor actor, String action, String type, String id, String reason) {
        store.tx(() -> { store.audit(actor, action, type, id, Map.of(), Map.of(), reason); return null; });
    }

    private Map<String, Object> model(Map<String, Object> submitted, boolean create, Map<String, Object> currentPrices) {
        var payload = fields(submitted, Set.of("model_name", "litellm_params", "model_info", "price_edit"));
        if (payload.containsKey("litellm_params")) {
            var params = object(payload.get("litellm_params"));
            payload.put("litellm_params", create ? nativeParameters(params) : providerFields(params, PARAMS));
        }
        if (payload.containsKey("model_info")) {
            var info = object(payload.get("model_info"));
            if (create) rejectEnvironmentReferences(info);
            else {
                if (info.containsKey("id")) throw AiJson.invalid();
                info = providerFields(info, MODEL_INFO);
            }
            payload.put("model_info", info);
        }
        if (payload.containsKey("model_name")) string(payload.get("model_name"));
        if (payload.containsKey("price_edit")) {
            var prices = NativeModelPricing.resolve(json.read(json.write(payload.remove("price_edit")), NativeModelPricing.Edit.class), currentPrices);
            if (!prices.parameters().isEmpty()) {
                var params = new LinkedHashMap<>(object(payload.get("litellm_params")));
                params.putAll(prices.parameters());
                payload.put("litellm_params", params);
            }
            if (!prices.modelInfo().isEmpty()) {
                var info = new LinkedHashMap<>(object(payload.get("model_info")));
                info.putAll(prices.modelInfo());
                payload.put("model_info", info);
            }
        }
        return payload;
    }

    private static boolean hasVerifiedRate(NativeCatalogApiAdapter.NativeDeployment row, Instant now) {
        return DeepSeekFlashPricing.configuredTarget(row.deployment().model(), row.endpoint(), row.providerOverride())
            && DeepSeekFlashPricing.configuredRates(row.priceOverrides(), row.effectivePricing(), now);
    }

    private static void checkPricing(Map<String, Object> payload, NativeCatalogApiAdapter.NativeDeployment current) {
        var params = new LinkedHashMap<>(object(payload.get("litellm_params")));
        Object model = params.getOrDefault("model", current == null ? null : current.deployment().model());
        Object endpoint = params.getOrDefault("api_base", current == null ? null : current.endpoint());
        Object provider = params.getOrDefault("custom_llm_provider", current == null ? null : current.providerOverride());
        if (!DeepSeekFlashPricing.configuredTarget(model, endpoint, provider)) return;
        var info = new LinkedHashMap<>(object(payload.get("model_info")));
        if (current == null) {
            DeepSeekFlashPricing.supplyRates(params, info);
            payload.put("litellm_params", params);
            payload.put("model_info", info);
        } else if (params.keySet().stream().noneMatch(name -> PRICING_TARGET.contains(name) || NativeCostSchema.fields().contains(name))
                && info.keySet().stream().noneMatch(NativeCostSchema.fields()::contains)) {
            return;
        }
        var explicit = new LinkedHashMap<String, Object>();
        var effective = new LinkedHashMap<String, Object>();
        if (current != null) {
            explicit.putAll(current.priceOverrides());
            effective.putAll(current.effectivePricing());
        }
        explicit.putAll(params);
        effective.putAll(params);
        effective.putAll(info);
        DeepSeekFlashPricing.requireRates(explicit, effective, Instant.now());
    }

    private Map<String, Object> credential(Map<String, Object> submitted, boolean create) {
        var payload = fields(submitted, create ? Set.of("credential_name", "display_name", "credential_info", "credential_values", "model_id")
            : Set.of("display_name", "credential_info", "credential_values", "credential_values_to_delete"));
        if (create) NativeCredentialApiAdapter.stableName(string(payload.get("credential_name")));
        if (payload.containsKey("credential_info")) payload.put("credential_info",
            providerFields(object(payload.get("credential_info")), Set.of("custom_llm_provider")));
        var values = object(payload.get("credential_values"));
        if (payload.containsKey("credential_values")) {
            if (values.keySet().stream().anyMatch(key -> !CREDENTIAL_FIELD.matcher(key).matches())) throw AiJson.invalid();
            payload.put("credential_values", nativeParameters(values));
        }
        if (payload.containsKey("credential_values_to_delete") && (!(payload.get("credential_values_to_delete") instanceof List<?> deleted)
            || deleted.stream().anyMatch(key -> !(key instanceof String field) || !CREDENTIAL_FIELD.matcher(field).matches()
                || values.containsKey(field)))) throw AiJson.invalid();
        return payload;
    }

    private Map<String, Object> nativeParameters(Map<String, Object> submitted) {
        submitted.forEach((name, value) -> {
            if (!FEDERATED_SECRET_REFERENCES.contains(name) || !(value instanceof String)) rejectEnvironmentReferences(value);
        });
        var result = new LinkedHashMap<>(submitted);
        for (String key : List.of("api_base", "token_exchange_endpoint", "anthropic_keycloak_token_url")) {
            if (result.get(key) != null) result.put(key, egress.endpoint(string(result.get(key))));
        }
        return result;
    }

    private static void rejectEnvironmentReferences(Object value) {
        if (value instanceof String text && text.startsWith("os.environ/")) throw AiJson.invalid();
        if (value instanceof Map<?, ?> map) map.values().forEach(NativeCatalogManagement::rejectEnvironmentReferences);
        if (value instanceof List<?> list) list.forEach(NativeCatalogManagement::rejectEnvironmentReferences);
    }

    private Map<String, Object> providerFields(Map<String, Object> submitted, Set<String> permitted) {
        var result = fields(submitted, permitted);
        for (Object value : result.values()) {
            if (value != null && !(value instanceof String || value instanceof Number || value instanceof Boolean)) throw AiJson.invalid();
            if (value instanceof String text && (text.startsWith("os.environ/") || text.codePoints().anyMatch(Character::isISOControl))) throw AiJson.invalid();
        }
        if (result.get("api_base") != null) result.put("api_base", egress.endpoint(string(result.get("api_base"))));
        return result;
    }

    private String disclosedEndpoint(String endpoint) {
        try { return endpoint == null ? null : egress.endpoint(endpoint); }
        catch (EnterpriseException invalid) { return null; }
    }

    private static Map<String, Object> fields(Map<String, Object> submitted, Set<String> keys) {
        if (submitted == null || !keys.containsAll(submitted.keySet())) throw AiJson.invalid();
        return new LinkedHashMap<>(submitted);
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> object(Object value) {
        if (value == null) return Map.of();
        if (!(value instanceof Map<?, ?> item)) throw AiJson.invalid();
        return (Map<String, Object>) item;
    }

    private static String string(Object value) {
        if (value == null) return null;
        if (!(value instanceof String text)) throw AiJson.invalid();
        return text;
    }

    private static boolean validationRejection(EnterpriseException failure) { return "NATIVE_WRITE_REJECTED_BEFORE_COMMIT".equals(failure.code()); }
    private static EnterpriseException absent() { return new EnterpriseException("NOT_FOUND", 404, "网关对象不存在"); }
    private static EnterpriseException unknown(String group) {
        return new EnterpriseException("NATIVE_GROUP_RESULT_UNKNOWN", 409, "模型组有尚待网关确认的变更", Map.of("modelGroup", group));
    }
}
