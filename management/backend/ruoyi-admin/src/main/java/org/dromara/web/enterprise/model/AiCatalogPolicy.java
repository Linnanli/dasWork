package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

import java.math.BigDecimal;
import java.net.URI;
import java.time.Instant;
import java.util.*;
import static org.dromara.web.enterprise.model.AiCatalogContracts.*;

/** The implemented draft schema. Online protocol, pricing and runtime qualification remain separate gates. */
@Component
@ConditionalOnProperty(name="enterprise.enabled", havingValue="true")
public class AiCatalogPolicy {
    public static final String PROTOCOL = "OPENAI_CHAT_COMPLETIONS_V1";
    public static final String PRICING = "TOKEN_LIMIT_V1";
    public static final List<String> PRICE_CODES = List.of("INPUT_TOKENS", "OUTPUT_TOKENS", "CACHE_READ_TOKENS");
    private final Set<String> hosts;
    private final String settlementCurrency;
    public AiCatalogPolicy(@Value("${enterprise.ai.allowed-provider-hosts:}") String allowedHosts,
                           @Value("${enterprise.ai.settlement-currency:}") String settlementCurrency) {
        this.hosts = new HashSet<>();
        for (String host : allowedHosts.split(",")) if (!host.isBlank()) {
            String normalized = host.strip().toLowerCase(Locale.ROOT);
            // No wildcard, IP address, port or CIDR grants in this draft implementation.
            if (!normalized.matches("[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+")
                || normalized.matches("[0-9.]+") || normalized.endsWith(".localhost") || normalized.endsWith(".local"))
                throw new IllegalArgumentException("AI Provider 出口白名单配置无效");
            hosts.add(normalized);
        }
        this.settlementCurrency = settlementCurrency;
        if (!settlementCurrency.isEmpty() && !Set.of("CNY", "USD", "EUR", "GBP", "JPY").contains(settlementCurrency))
            throw new IllegalArgumentException("AI 结算币种配置无效");
    }
    public ProtocolProfile profile(String id) {
        if (!PROTOCOL.equals(id)) throw new EnterpriseException("PROTOCOL_NOT_SUPPORTED", 400, "协议尚未支持");
        return new ProtocolProfile(PROTOCOL, "1", "OpenAI Chat Completions 草稿", "DRAFT_ONLY", List.of(new CredentialField("apiKey", true)),
            List.of("TEXT"), List.of("STREAMING", "TOOLS", "MULTI_TURN"), Integer.MAX_VALUE, Integer.MAX_VALUE);
    }
    public String endpoint(String input) {
        URI uri = https(input, false);
        if (hosts.isEmpty()) throw new EnterpriseException("PROVIDER_EGRESS_NOT_CONFIGURED", 503, "尚未配置 Provider 出口白名单");
        if (!hosts.contains(uri.getHost().toLowerCase(Locale.ROOT))) throw new EnterpriseException("ENDPOINT_NOT_ALLOWED", 400, "Provider 地址未获准");
        return uri.normalize().toASCIIString();
    }
    private static URI https(String input, boolean source) {
        if (input == null || input.isBlank() || input.length() > 2048 || input.codePoints().anyMatch(Character::isISOControl)) throw AiJson.invalid();
        try {
            URI uri = new URI(input);
            if (!"https".equals(uri.getScheme()) || uri.getHost() == null || uri.getRawUserInfo() != null || uri.getRawFragment() != null
                || (!source && uri.getRawQuery() != null) || (uri.getPort() != -1 && uri.getPort() != 443)) throw AiJson.invalid();
            if (uri.getPath() != null && uri.getPath().codePoints().anyMatch(Character::isISOControl)) throw AiJson.invalid();
            if (source && uri.getRawQuery() != null) {
                for (String parameter : uri.getRawQuery().split("&")) {
                    String name = java.net.URLDecoder.decode(parameter.split("=", 2)[0], java.nio.charset.StandardCharsets.UTF_8).toLowerCase(Locale.ROOT);
                    if (Set.of("apikey", "api_key", "api-key", "key", "token", "access_token", "secret", "password", "authorization").contains(name)) throw AiJson.invalid();
                }
            }
            return uri;
        } catch (java.net.URISyntaxException failure) { throw AiJson.invalid(); }
    }
    public static String sourceUrl(String value) { return value == null ? null : https(value, true).toASCIIString(); }
    public static String text(String value, int min, int max) {
        if (value == null) throw AiJson.invalid();
        String result = value.strip();
        if (result.length() < min || result.length() > max || result.codePoints().anyMatch(Character::isISOControl)) throw AiJson.invalid();
        return result;
    }
    public static String description(String value) { return value == null ? "" : text(value, 0, 500); }
    public static String sourceText(String value) {
        if (value == null || value.isBlank() || value.length() > 8000
            || value.codePoints().anyMatch(c -> Character.isISOControl(c) && c != '\n' && c != '\r' && c != '\t')) throw AiJson.invalid();
        return value;
    }
    public static String search(String value) { return value == null ? "" : text(value, 0, 128); }
    public static String literalLike(String value) { return "%" + value.replace("!", "!!").replace("%", "!%").replace("_", "!_") + "%"; }
    public static String utc(String value) {
        try {
            if (value == null || !value.endsWith("Z")) throw AiJson.invalid();
            return Instant.parse(value).toString();
        } catch (java.time.DateTimeException failure) { throw AiJson.invalid(); }
    }
    public static String price(String value) {
        if (value == null || !value.matches("(?:0|[1-9][0-9]{0,19})(?:\\.[0-9]{1,18})?")) throw AiJson.invalid();
        BigDecimal decimal = new BigDecimal(value);
        if (decimal.precision() > 38 || decimal.scale() > 18) throw AiJson.invalid();
        return value;
    }
    public static List<String> selections(List<String> values, List<String> allowed) {
        if (values == null || values.size() > allowed.size() || values.stream().anyMatch(Objects::isNull)
            || new HashSet<>(values).size() != values.size() || !allowed.containsAll(values)) throw AiJson.invalid();
        return values.stream().sorted().toList();
    }
    public List<String> priceMissing(CreatePrice request) {
        if (request.currency() == null || !Set.of("CNY", "USD", "EUR", "GBP", "JPY").contains(request.currency())
            || request.items() == null || request.items().size() > PRICE_CODES.size() || request.sourceRefs() == null
            || request.sourceRefs().isEmpty() || request.sourceRefs().size() > 20 || !"PRICE_V1".equals(request.roundingProfile())) throw AiJson.invalid();
        Set<String> codes = new HashSet<>();
        for (PriceItem item : request.items()) {
            if (item == null || !PRICE_CODES.contains(item.code()) || !codes.add(item.code()) || item.applicability() == null
                || !"TOKEN".equals(item.unit()) || item.unitSize() == null || item.unitSize() != 1_000_000L) throw AiJson.invalid();
            if (item.applicability() == Applicability.APPLICABLE) {
                price(item.unitPrice()); if (item.notApplicableReason() != null) throw AiJson.invalid();
            } else if (item.unitPrice() != null) throw AiJson.invalid();
            else text(item.notApplicableReason(), 1, 8000);
        }
        List<String> missing = new ArrayList<>();
        for (String code : PRICE_CODES) if (!codes.contains(code)) missing.add("items." + code);
        if (settlementCurrency.isEmpty()) missing.add("settlementCurrency");
        else if (!settlementCurrency.equals(request.currency())) missing.add("settlementCurrencyPrice");
        if (request.upperBoundProfileId() == null && request.upperBoundProfileVersion() == null) missing.add("upperBoundProfileId");
        else if (!PRICING.equals(request.upperBoundProfileId()) || !"1".equals(request.upperBoundProfileVersion())) throw AiJson.invalid();
        utc(request.effectiveAt());
        return List.copyOf(missing);
    }
    public Capabilities capabilities() {
        return capabilities(false);
    }
    /** Storage readiness is probed outside PG transactions by the integration surface. */
    public Capabilities capabilities(boolean credentialReady) {
        List<String> blocked = new ArrayList<>(List.of("CHECK_EXECUTOR_NOT_CONNECTED", "DEPLOYMENT_COORDINATOR_NOT_CONNECTED"));
        if (!credentialReady) blocked.add("SECRET_STORE_UNAVAILABLE");
        if (hosts.isEmpty()) blocked.add("PROVIDER_EGRESS_NOT_CONFIGURED");
        if (settlementCurrency.isEmpty()) blocked.add("SETTLEMENT_CURRENCY_NOT_CONFIGURED");
        return new Capabilities(List.of(profile(PROTOCOL)), List.of(new CredentialField("apiKey", true)), profile(PROTOCOL).capabilities(),
            List.of(new PricingProfile(PRICING, "1", PRICE_CODES, "TOKEN", 1_000_000L,
                "INPUT_EXCLUDES_CACHE_READ_V1", "PRICE_V1", "DRAFT_ONLY")), List.of(),
            new Limits(80, 500, 2048, 64, 80, 256, 8000, 3, 20, List.of(20, 50, 100)),
            new Readiness("CONFIGURATION_ONLY", !hosts.isEmpty(), credentialReady, false, false, List.copyOf(blocked)));
    }
}
