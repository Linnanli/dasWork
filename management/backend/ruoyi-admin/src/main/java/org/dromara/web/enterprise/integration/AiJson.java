package org.dromara.web.enterprise.integration;

import org.dromara.web.enterprise.EnterpriseException;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;
import tools.jackson.core.StreamReadFeature;
import tools.jackson.databind.DeserializationFeature;
import tools.jackson.databind.cfg.CoercionAction;
import tools.jackson.databind.cfg.CoercionInputShape;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.type.LogicalType;

import java.util.Map;
import java.util.UUID;

/** Scoped strict decoding; W02's mapper and input rules are unchanged. Parser errors never escape. */
@Component
@ConditionalOnProperty(name = "enterprise.enabled", havingValue = "true")
public final class AiJson {
    private final JsonMapper json;
    public AiJson(JsonMapper applicationJson) {
        this.json = applicationJson.rebuild()
            .enable(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES, DeserializationFeature.FAIL_ON_TRAILING_TOKENS)
            .enable(StreamReadFeature.STRICT_DUPLICATE_DETECTION)
            .disable(DeserializationFeature.ACCEPT_FLOAT_AS_INT)
            .withCoercionConfig(LogicalType.Textual, config -> {
                for (var shape : new CoercionInputShape[] {CoercionInputShape.Integer, CoercionInputShape.Float, CoercionInputShape.Boolean})
                    config.setCoercion(shape, CoercionAction.Fail);
            })
            .withCoercionConfig(LogicalType.Integer, config -> config.setCoercion(CoercionInputShape.String, CoercionAction.Fail))
            .withCoercionConfig(LogicalType.Boolean, config -> config.setCoercion(CoercionInputShape.String, CoercionAction.Fail))
            .build();
    }
    public <T> T read(String input, Class<T> type) {
        try {
            T value = json.readValue(input, type);
            if (value == null) throw invalid();
            return value;
        } catch (RuntimeException ignored) { throw invalid(); }
    }
    public String write(Object value) { return json.writeValueAsString(value); }
    @SuppressWarnings("unchecked")
    public Map<String, Object> map(Object value) { return json.convertValue(value, Map.class); }
    public static UUID uuid(String value) {
        try {
            UUID id = UUID.fromString(value);
            if (!id.toString().equalsIgnoreCase(value)) throw invalid();
            return id;
        } catch (RuntimeException ignored) { throw invalid(); }
    }
    public static long version(String value, boolean zeroAllowed) {
        if (value == null || !value.matches(zeroAllowed ? "0|[1-9][0-9]{0,18}" : "[1-9][0-9]{0,18}")) throw invalid();
        try { return Long.parseLong(value); } catch (NumberFormatException ignored) { throw invalid(); }
    }
    public static void page(int page, int size) {
        if (page < 1 || !java.util.Set.of(20, 50, 100).contains(size) || (long) (page - 1) * size > Integer.MAX_VALUE) throw invalid();
    }
    public static void query(java.util.Set<String> fields) {
        if (!fields.containsAll(org.dromara.common.core.utils.ServletUtils.getRequest().getParameterMap().keySet())) throw invalid();
    }
    public static EnterpriseException invalid() { return new EnterpriseException("VALIDATION_ERROR", 400, "请求字段或格式无效"); }
}
