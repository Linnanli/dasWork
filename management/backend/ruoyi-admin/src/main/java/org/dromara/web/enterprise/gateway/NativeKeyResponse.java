package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.integration.AiJson;

import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.Map;

/** Bounded Main-only response writer. Native material never becomes a logged DTO or an immutable Java String. */
public final class NativeKeyResponse {
    private NativeKeyResponse() { }
    public static void write(AiJson json, OutputStream output, Map<String, Object> fields, char[] key) throws IOException {
        writeMaterial(output, "{\"code\":200,\"msg\":\"OK\",\"data\":" + objectPrefix(json, fields), key, "\"}}");
    }
    /** Login identity fields retain their original shape; only the nested Main credential contains native material. */
    public static void writeLogin(AiJson json, OutputStream output, Map<String, Object> login,
                                  Map<String, Object> credential, char[] key) throws IOException {
        writeMaterial(output, "{\"code\":200,\"msg\":\"OK\",\"data\":" + objectPrefix(json, login)
            + ",\"modelCredential\":" + objectPrefix(json, credential), key, "\"}}}");
    }
    private static String objectPrefix(AiJson json, Map<String, Object> fields) {
        String safe = json.write(fields);
        return safe.substring(0, safe.length() - 1);
    }
    private static void writeMaterial(OutputStream output, String prefix, char[] key, String suffix) throws IOException {
        if (key == null || key.length < 19 || key.length > 259 || key[0] != 's' || key[1] != 'k' || key[2] != '-') throw AiJson.invalid();
        byte[] material = new byte[key.length];
        try {
            for (int i = 0; i < key.length; i++) {
                char value = key[i];
                if (!(value >= 'a' && value <= 'z' || value >= 'A' && value <= 'Z' || value >= '0' && value <= '9' || value == '-' || value == '_')) throw AiJson.invalid();
                material[i] = (byte) value;
            }
            output.write(prefix.getBytes(StandardCharsets.UTF_8));
            output.write(",\"key\":\"".getBytes(StandardCharsets.US_ASCII)); output.write(material);
            output.write(suffix.getBytes(StandardCharsets.US_ASCII)); output.flush();
        } finally { Arrays.fill(material, (byte) 0); }
    }
}
