package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseException;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;

/** The verified official text tariff. LiteLLM applies these rates and retains them in its spend logs. */
public final class DeepSeekFlashPricing {
    private static final String PROVIDER = "deepseek";
    private static final String MODEL = "deepseek-flash";
    private static final String QUALIFIED_MODEL = PROVIDER + "/" + MODEL;
    private static final String ENDPOINT = "https://api.deepseek.com";
    private static final String INPUT = "input_cost_per_token";
    private static final String OUTPUT = "output_cost_per_token";
    private static final String CACHE = "cache_read_input_token_cost";
    private static final String OFF_PEAK = "off_peak_pricing";
    private static final Set<String> CHAT_CALLS = Set.of("acompletion", "completion");
    private static final Map<String, Object> PEAK = Map.of(INPUT, new BigDecimal("0.000002"),
        OUTPUT, new BigDecimal("0.000008"), CACHE, new BigDecimal("0.00000004"));
    private static final Map<String, Object> PRICING = NativeCostSchema.normalize(Map.of(
        INPUT, PEAK.get(INPUT), OUTPUT, PEAK.get(OUTPUT), CACHE, PEAK.get(CACHE), OFF_PEAK, Map.of(
            INPUT, new BigDecimal("0.000001"), OUTPUT, new BigDecimal("0.000004"), CACHE, new BigDecimal("0.00000002"),
            "weekday_timezone", "Asia/Shanghai", "windows", List.of(
                Map.of("weekdays", List.of(1, 2, 3, 4, 5), "hours_utc", List.of("10:00-01:00", "04:00-06:00")),
                Map.of("weekdays", List.of(6, 7), "hours_utc", "00:00-00:00")))));
    // The fixed runtime supports weekday windows. The remaining 2026 dates contain no statutory holidays.
    // https://api-docs.deepseek.com/zh-cn/quick_start/pricing/
    private static final LocalDate VERIFIED_FROM = LocalDate.of(2026, 12, 4);
    private static final LocalDate CALENDAR_END = LocalDate.of(2027, 1, 1);

    private DeepSeekFlashPricing() { }

    public static boolean configuredTarget(Object model, Object endpoint, Object provider) {
        return officialModel(model, provider) && (ENDPOINT.equals(endpoint) || (ENDPOINT + "/").equals(endpoint));
    }

    private static boolean officialModel(Object model, Object provider) {
        return (provider == null || PROVIDER.equals(provider)) && QUALIFIED_MODEL.equals(model)
            || PROVIDER.equals(provider) && MODEL.equals(model);
    }

    public static void supplyRates(Map<String, Object> parameters, Map<String, Object> modelInfo) {
        PEAK.forEach((name, value) -> {
            if (!parameters.containsKey(name)) parameters.put(name, value);
        });
        modelInfo.putIfAbsent(OFF_PEAK, PRICING.get(OFF_PEAK));
    }

    public static boolean configuredRates(Map<String, Object> parameters, Map<String, Object> info, Instant at) {
        return PEAK.keySet().stream().allMatch(field -> equalRate(PEAK.get(field), parameters.get(field)))
            && matches(info, at);
    }

    public static void requireRates(Map<String, Object> parameters, Map<String, Object> info, Instant at) {
        if (!configuredRates(parameters, info, at)) throw new EnterpriseException("NATIVE_MODEL_COST_UNVERIFIED", 409,
            "DeepSeek Flash 的生效费项尚未核验为人民币，请保留官方输入、输出、缓存和分时费率");
    }

    static boolean intersects(Instant start, Instant end) {
        return start.isBefore(CALENDAR_END.atStartOfDay(NativeV1Contracts.ZONE).toInstant())
            && end.isAfter(VERIFIED_FROM.atStartOfDay(NativeV1Contracts.ZONE).toInstant());
    }

    static boolean recordedRate(Map<String, Object> row, Instant start) {
        if (!PROVIDER.equals(row.get("custom_llm_provider")) || !officialModel(row.get("model"), PROVIDER)
            || !(ENDPOINT + "/chat/completions").equals(row.get("api_base"))
            || !CHAT_CALLS.contains(Objects.toString(row.get("call_type"), ""))
            || !(row.get("metadata") instanceof Map<?, ?> metadata)
            || !(metadata.get("model_map_information") instanceof Map<?, ?> snapshot)
            || !(snapshot.get("model_map_value") instanceof Map<?, ?> pricing)
            || row.get("model_id") == null || !row.get("model_id").equals(pricing.get("key"))
            || !(metadata.get("cost_breakdown") instanceof Map<?, ?> breakdown)
            || !equalRate(BigDecimal.ZERO, breakdown.get("tool_usage_cost"))
            || !equalRate(breakdown.get("original_cost"), row.get("spend"))
            || !equalRate(breakdown.get("total_cost"), row.get("spend"))) return false;
        return matches(pricing, start);
    }

    private static boolean matches(Map<?, ?> info, Instant at) {
        var date = at.atZone(NativeV1Contracts.ZONE).toLocalDate();
        if (date.isBefore(VERIFIED_FROM) || !date.isBefore(CALENDAR_END)) return false;
        var effective = new HashMap<>(NativeCostSchema.pricingFields(info));
        if (equalRate(BigDecimal.ZERO, effective.get("cache_creation_input_token_cost"))) {
            effective.remove("cache_creation_input_token_cost");
        }
        try {
            if (effective.isEmpty()) return false;
            var observed = NativeCostSchema.normalize(effective);
            return PRICING.equals(observed);
        }
        catch (EnterpriseException invalid) { return false; }
    }

    private static boolean equalRate(Object expected, Object actual) {
        return expected instanceof Number from && actual instanceof Number to
            && new BigDecimal(from.toString()).compareTo(new BigDecimal(to.toString())) == 0;
    }
}
