package org.dromara.web.enterprise.command;

import org.dromara.web.enterprise.EnterpriseException;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;
import tools.jackson.databind.json.JsonMapper;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.util.*;

/** Immutable, purpose-specific command key ring. History is verified with its original stamp. */
@Component
@ConditionalOnProperty(name = "enterprise.enabled", havingValue = "true")
public final class CommandDigest {
    public static final String ALGORITHM = "HMAC_SHA256";
    public static final String LEGACY = "LEGACY_JSON_V1";
    public static final String CURRENT = "COMMAND_JSON_V1";
    private final JsonMapper json;
    private final String currentKeyId;
    private final Map<String, byte[]> keys;
    private final boolean configurationValid;

    /** Entries are keyId:base64(raw key bytes), comma separated; never inferred from JWT configuration. */
    public CommandDigest(JsonMapper json,
                         @Value("${enterprise.command.current-key-id:}") String currentKeyId,
                         @Value("${enterprise.command.keys:}") String entries) {
        this.json = json;
        this.currentKeyId = currentKeyId;
        Map<String, byte[]> parsed = new HashMap<>();
        boolean valid = true;
        try {
            if (!entries.isBlank()) {
                for (String entry : entries.split(",", -1)) {
                    String[] parts = entry.split(":", -1);
                    if (parts.length != 2 || !validId(parts[0])) throw new IllegalArgumentException();
                    byte[] key = Base64.getDecoder().decode(parts[1]);
                    if (key.length < 32 || parsed.putIfAbsent(parts[0], key) != null) throw new IllegalArgumentException();
                }
            }
        } catch (IllegalArgumentException failure) {
            // Keep the application and authorized receipt reads available; reject unverifiable writes safely.
            parsed.clear();
            valid = false;
        }
        this.keys = Map.copyOf(parsed);
        this.configurationValid = valid;
    }

    /** Selects the current write stamp only when no prior command or claim exists. */
    public Stamp create(String type, String target, Map<String, Object> input) {
        if (!validId(currentKeyId)) throw unavailable();
        return new Stamp(hash(type, target, input, currentKeyId, ALGORITHM, CURRENT), currentKeyId, ALGORITHM, CURRENT);
    }

    /** Verifies history without consulting the current write key. */
    public void verify(String type, String target, Map<String, Object> input, Stamp stamp) {
        requireVerifiable(stamp);
        String actual = hash(type, target, input, stamp.keyId(), stamp.algorithm(), stamp.canonicalVersion());
        if (!MessageDigest.isEqual(HexFormat.of().parseHex(actual), HexFormat.of().parseHex(stamp.hash()))) throw conflict();
    }

    /** Checks history before a dedicated secret endpoint performs any external staging I/O. */
    public void requireVerifiable(Stamp stamp) {
        if (stamp == null || stamp.hash() == null || !stamp.hash().matches("[0-9a-f]{64}")
            || !configurationValid || !validId(stamp.keyId()) || !keys.containsKey(stamp.keyId())
            || !ALGORITHM.equals(stamp.algorithm()) || !Set.of(LEGACY, CURRENT).contains(Objects.toString(stamp.canonicalVersion(), "")))
            throw unavailable();
    }

    /** Exact legacy JSON bytes; current rules normalize only contract-declared sets. */
    public byte[] canonicalBytes(String type, String target, Map<String, Object> input, String version) {
        if (!Set.of(LEGACY, CURRENT).contains(Objects.toString(version, ""))) throw unavailable();
        Set<String> sets = LEGACY.equals(version) ? Set.of() : switch (type) {
            case "AI_DEFAULT_GRANT_SET", "AI_SUBJECT_GRANT_SET" -> Set.of("/input/allowModelIds", "/input/denyModelIds");
            case "AI_CREDENTIAL_DELETE" -> Set.of("/input/fieldNames");
            default -> Set.of();
        };
        return json.writeValueAsString(canonical(Map.of("type", type, "target", target, "input", input), "", sets))
            .getBytes(StandardCharsets.UTF_8);
    }

    private Object canonical(Object value, String path, Set<String> sets) {
        if (value instanceof Map<?, ?> map) {
            SortedMap<String, Object> ordered = new TreeMap<>();
            map.forEach((key, item) -> ordered.put(String.valueOf(key), canonical(item, path + "/" + key, sets)));
            return ordered;
        }
        if (value instanceof List<?> list) {
            List<Object> ordered = list.stream().map(item -> canonical(item, path + "/*", sets)).toList();
            if (sets.contains(path)) {
                SortedMap<String, Object> unique = new TreeMap<>();
                ordered.forEach(item -> unique.put(json.writeValueAsString(item), item));
                return List.copyOf(unique.values());
            }
            return ordered;
        }
        return value;
    }

    private String hash(String type, String target, Map<String, Object> input, String keyId, String algorithm, String version) {
        if (!configurationValid || !validId(keyId) || !ALGORITHM.equals(algorithm) || !keys.containsKey(keyId)) throw unavailable();
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(keys.get(keyId), "HmacSHA256"));
            return HexFormat.of().formatHex(mac.doFinal(canonicalBytes(type, target, input, version)));
        } catch (GeneralSecurityException failure) {
            throw unavailable();
        }
    }

    private static boolean validId(String id) { return id != null && id.matches("[A-Za-z0-9._-]{1,64}"); }

    /** Safe errors never contain configuration, a request, or a stored digest. */
    public static EnterpriseException unavailable() {
        return new EnterpriseException("COMMAND_VERIFICATION_UNAVAILABLE", 503, "操作摘要暂时无法核对，请保留原编号并联系部署负责人");
    }

    public static EnterpriseException conflict() {
        return new EnterpriseException("COMMAND_CONFLICT", 409, "该操作编号已用于另一项操作");
    }

    /** Persisted verification identity; all fields are copied unchanged from claim to receipt. */
    public record Stamp(String hash, String keyId, String algorithm, String canonicalVersion) {
        public static Stamp from(Map<String, Object> row) {
            return new Stamp((String) row.get("request_hash"), (String) row.get("command_hash_key_id"),
                (String) row.get("hash_algorithm"), (String) row.get("canonical_version"));
        }
    }
}
