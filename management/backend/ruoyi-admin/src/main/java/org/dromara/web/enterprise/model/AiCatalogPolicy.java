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
    private final String settlementCurrency;
    public AiCatalogPolicy(@Value("${enterprise.ai.settlement-currency:}") String settlementCurrency) {
        this.settlementCurrency = settlementCurrency;
        if (!settlementCurrency.isEmpty() && !Set.of("CNY", "USD", "EUR", "GBP", "JPY").contains(settlementCurrency))
            throw new IllegalArgumentException("AI 结算币种配置无效");
    }
    public ProtocolProfile profile(String id) {
        if (!PROTOCOL.equals(id)) throw new EnterpriseException("PROTOCOL_NOT_SUPPORTED", 400, "协议尚未支持");
        return new ProtocolProfile(PROTOCOL, "1", "OpenAI Chat Completions 草稿", "DRAFT_ONLY", List.of(new CredentialField("apiKey", true)),
            List.of("TEXT"), List.of("STREAMING", "TOOLS", "MULTI_TURN"), Integer.MAX_VALUE, Integer.MAX_VALUE);
    }
    public static String endpoint(String input) {
        URI uri = https(input, false);
        String host = uri.getHost().toLowerCase(Locale.ROOT);
        if (!host.contains(".") || host.endsWith(".") || host.contains(":") || host.matches("[0-9.]+")
            || host.endsWith(".localhost") || host.endsWith(".local")) throw AiJson.invalid();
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
    public Capabilities capabilities() {
        // Configuration input readiness is separate from native execution qualification.
        List<String> blocked = new ArrayList<>(List.of("ONLINE_QUALIFICATION_NOT_CONNECTED"));
        if (settlementCurrency.isEmpty()) blocked.add("SETTLEMENT_CURRENCY_NOT_CONFIGURED");
        return new Capabilities(List.of(profile(PROTOCOL)), List.of(new CredentialField("apiKey", true)), profile(PROTOCOL).capabilities(),
            List.of(),
            new Limits(80, 500, 2048, 64, 80, 256, 8000, 3, 20, List.of(20, 50, 100)),
            new Readiness("CONFIGURATION_ONLY", !settlementCurrency.isEmpty(), false, false, false, List.copyOf(blocked)));
    }
}
