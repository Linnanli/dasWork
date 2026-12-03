package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.EnterpriseActor;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseStore;
import org.dromara.web.enterprise.gateway.NativeCatalogApiAdapter;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;

import java.util.*;

/** The gateway supplies the provider form and candidate catalog. This service applies the enterprise rollout and egress policy. */
@Service
@ConditionalOnProperty(name = "enterprise.enabled", havingValue = "true")
public final class NativeProviderCatalogService {
    public static final String COMPATIBLE = "OpenAI_Compatible";
    public static final String DEEPSEEK = "Deepseek";
    private static final Map<String, String> OPEN = Map.of(COMPATIBLE, "openai", DEEPSEEK, "deepseek");
    private static final Map<String, String> NAMES = Map.of(COMPATIBLE, "OpenAI 兼容端点", DEEPSEEK, "深度求索");
    // LiteLLM 1.109.1 DeepSeek chat fallback when no explicit API base is supplied.
    private static final String DEEPSEEK_ENDPOINT = "https://api.deepseek.com/beta";

    public record Field(String key, String label, String inputType, boolean required, String placeholder, Object defaultValue) { }
    public record Candidate(String id, String mode, Long maxInputTokens, Long maxOutputTokens) { }
    public record Provider(String id, String name, String nativeName, String slug, boolean available, String reason,
                           String endpoint, String modelPlaceholder, List<Field> fields, List<Candidate> models) { }

    private final EnterpriseStore store;
    private final ObjectProvider<NativeCatalogApiAdapter> api;
    private final AiCatalogPolicy policy;

    public NativeProviderCatalogService(EnterpriseStore store, ObjectProvider<NativeCatalogApiAdapter> api, AiCatalogPolicy policy) {
        this.store = store;
        this.api = api;
        this.policy = policy;
    }

    public List<Provider> list(EnterpriseActor actor) {
        actor.requireAiAdmin();
        store.requireCurrentActor(actor);
        var gateway = gateway();
        var providers = gateway.providers();
        var models = gateway.modelCandidates();
        return providers.stream().map(value -> provider(value, models))
            .sorted(Comparator.comparing(Provider::available).reversed().thenComparing(Provider::nativeName, String.CASE_INSENSITIVE_ORDER))
            .toList();
    }

    private Provider provider(Object value, Map<String, Object> models) {
        if (!(value instanceof Map<?, ?> row) || !(row.get("credential_fields") instanceof List<?> nativeFields))
            throw new EnterpriseException("NATIVE_PROVIDER_CATALOG_INVALID", 503, "网关供应商目录结构无法识别");
        String id = text(row, "provider"), slug = text(row, "litellm_provider"), nativeName = text(row, "provider_display_name");
        if (id == null || nativeName == null)
            throw new EnterpriseException("NATIVE_PROVIDER_CATALOG_INVALID", 503, "网关供应商目录结构无法识别");
        boolean verified = OPEN.containsKey(id) && Objects.equals(slug, OPEN.get(id));
        String endpoint = DEEPSEEK.equals(id) ? DEEPSEEK_ENDPOINT : null;
        boolean available = verified && (endpoint == null ? policy.hasProviderHosts() : policy.allowsEndpoint(endpoint));
        String reason = available ? null : verified ? "当前网关尚未配置此供应商的出口" : "当前批次尚未验证此供应商";
        var fields = nativeFields.stream().map(raw -> {
            if (!(raw instanceof Map<?, ?> field) || text(field, "key") == null || text(field, "label") == null)
                throw new EnterpriseException("NATIVE_PROVIDER_CATALOG_INVALID", 503, "网关认证字段结构无法识别");
            return new Field(text(field, "key"), text(field, "label"), text(field, "field_type"),
                Boolean.TRUE.equals(field.get("required")), text(field, "placeholder"), field.get("default_value"));
        }).toList();
        // The fixed Dashboard requests a custom model ID for OpenAI-compatible endpoints.
        var candidates = verified && !COMPATIBLE.equals(id) ? models.entrySet().stream()
            .filter(entry -> entry.getValue() instanceof Map<?, ?> model && providerMatches(slug, text(model, "litellm_provider")))
            .map(entry -> {
                var model = (Map<?, ?>) entry.getValue();
                return new Candidate(entry.getKey(), text(model, "mode"), integer(model.get("max_input_tokens")), integer(model.get("max_output_tokens")));
            }).toList() : List.<Candidate>of();
        return new Provider(id, NAMES.getOrDefault(id, nativeName), nativeName, slug, available, reason,
            endpoint, text(row, "default_model_placeholder"), fields, candidates);
    }

    private static boolean providerMatches(String slug, String value) {
        if (value == null) return false;
        // These subproviders have their own entries in the fixed Dashboard.
        return value.equals(slug) || ((value.startsWith(slug + "_") || value.startsWith(slug + "-"))
            && !Set.of("bedrock_mantle", "meta_llama").contains(value));
    }

    public String endpoint(String provider, String requested) {
        slug(provider);
        var value = DEEPSEEK.equals(provider) && (requested == null || requested.isBlank()) ? DEEPSEEK_ENDPOINT : requested;
        return policy.endpoint(value);
    }

    public static String upstream(String provider, String model) {
        String slug = slug(provider);
        String value = AiCatalogPolicy.text(model, 1, 256);
        if (!value.matches("[A-Za-z0-9][A-Za-z0-9._/-]*") || value.endsWith("/")) throw AiJson.invalid();
        return value.startsWith(slug + "/") ? value : slug + "/" + value;
    }

    public static String slug(String provider) {
        var slug = provider == null ? null : OPEN.get(provider);
        if (slug == null) throw new EnterpriseException("NATIVE_PROVIDER_NOT_AVAILABLE", 422, "此供应商尚未在当前批次开放");
        return slug;
    }

    private NativeCatalogApiAdapter gateway() {
        var result = api.getIfAvailable();
        if (result == null) throw new EnterpriseException("NATIVE_MANAGEMENT_UNAVAILABLE", 503, "原生管理通道尚未配置");
        return result;
    }

    private static String text(Map<?, ?> row, String key) {
        return row.get(key) instanceof String value ? value : null;
    }

    private static Long integer(Object value) {
        return value instanceof Integer || value instanceof Long ? ((Number) value).longValue() : null;
    }
}
