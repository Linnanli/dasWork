package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.integration.AiJson;
import org.redisson.api.RedissonClient;
import org.redisson.client.codec.StringCodec;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import javax.crypto.Cipher;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.time.Duration;
import java.time.Instant;
import java.util.Arrays;
import java.util.Base64;

/** One short-lived, encrypted copy of a newly generated diagnostic Key. PG must own its one-use claim. */
public final class NativeDiagnosticKeyDeliveryStore {
    public record Context(String operationId, String checkId, String fingerprint, Instant expiresAt) {
        public Context {
            if (operationId == null || !AiJson.uuid(operationId).toString().equals(operationId)
                || checkId == null || !AiJson.uuid(checkId).toString().equals(checkId)
                || fingerprint == null || !fingerprint.matches("[0-9a-f]{64}") || expiresAt == null)
                throw AiJson.invalid();
        }

        byte[] aad() {
            return ("DW_NATIVE_DIAGNOSTIC_DELIVERY_V1\n" + operationId + "\n" + checkId + "\n"
                + fingerprint + "\n" + expiresAt + "\n").getBytes(StandardCharsets.US_ASCII);
        }
    }

    private final RedissonClient redis;
    private final SecretKeySpec key;
    private final SecureRandom random = new SecureRandom();

    /** Encrypted memory only. PG reserves its hash before any Redis write; never serialize this object. */
    public static final class Prepared {
        private final Context context;
        private final String encoded;
        private Prepared(Context context, String encoded) { this.context = context; this.encoded = encoded; }
        public String ciphertextHash() {
            return org.dromara.web.enterprise.integration.AiContentHash.sha256(encoded.getBytes(StandardCharsets.US_ASCII));
        }
        @Override public String toString() { return "Prepared[encrypted diagnostic delivery]"; }
    }

    public NativeDiagnosticKeyDeliveryStore(RedissonClient redis, byte[] encryptionKey) {
        if (redis == null || encryptionKey == null || encryptionKey.length != 32) throw AiJson.invalid();
        this.redis = redis;
        this.key = new SecretKeySpec(encryptionKey, "AES");
    }

    /** A native generation callback may publish once; failure cannot be retried with a new Key. */
    public String publish(Context context, char[] material) {
        Prepared prepared = prepare(context, material);
        publish(prepared);
        return prepared.ciphertextHash();
    }

    public Prepared prepare(Context context, char[] material) {
        external();
        if (context == null) throw AiJson.invalid();
        byte[] plaintext = bytes(material), nonce = new byte[12];
        random.nextBytes(nonce);
        try {
            Duration remaining = Duration.between(Instant.now(), context.expiresAt());
            if (remaining.isNegative() || remaining.isZero() || remaining.compareTo(Duration.ofSeconds(30)) > 0
                || !org.dromara.web.enterprise.integration.AiContentHash.sha256(plaintext).equals(context.fingerprint())) throw unavailable();
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, key, new GCMParameterSpec(128, nonce));
            cipher.updateAAD(context.aad());
            byte[] encrypted = cipher.doFinal(plaintext);
            byte[] envelope = new byte[1 + nonce.length + encrypted.length];
            envelope[0] = 1;
            System.arraycopy(nonce, 0, envelope, 1, nonce.length);
            System.arraycopy(encrypted, 0, envelope, 13, encrypted.length);
            return new Prepared(context, Base64.getEncoder().encodeToString(envelope));
        } catch (EnterpriseException failure) {
            throw failure;
        } catch (Exception failure) {
            throw unavailable();
        } finally {
            Arrays.fill(plaintext, (byte) 0);
        }
    }

    /** PG must have committed this exact ciphertext hash before publishing. A failed write is never republished. */
    public void publish(Prepared prepared) {
        external();
        if (prepared == null) throw AiJson.invalid();
        try {
            Duration remaining = Duration.between(Instant.now(), prepared.context.expiresAt());
            if (remaining.isNegative() || remaining.isZero() || remaining.compareTo(Duration.ofSeconds(30)) > 0
                || !redis.<String>getBucket(name(prepared.context.operationId()), StringCodec.INSTANCE)
                    .setIfAbsent(prepared.encoded, remaining)) throw unavailable();
        } catch (EnterpriseException failure) { throw failure; }
        catch (Exception failure) { throw unavailable(); }
    }

    /** Call only after PG commits CLAIMING. GETDEL destroys the only copy even if verification fails. */
    public char[] take(Context context, String ciphertextHash) {
        external();
        if (context == null || ciphertextHash == null || !ciphertextHash.matches("[0-9a-f]{64}"))
            throw AiJson.invalid();
        byte[] plaintext = null;
        char[] material = null;
        boolean returned = false;
        try {
            String encoded = redis.<String>getBucket(name(context.operationId()), StringCodec.INSTANCE).getAndDelete();
            if (encoded == null || encoded.length() > 1600
                || !org.dromara.web.enterprise.integration.AiContentHash.sha256(encoded.getBytes(StandardCharsets.US_ASCII)).equals(ciphertextHash))
                throw unavailable();
            byte[] envelope = Base64.getDecoder().decode(encoded);
            if (envelope.length < 32 || envelope[0] != 1) throw unavailable();
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, key,
                new GCMParameterSpec(128, Arrays.copyOfRange(envelope, 1, 13)));
            cipher.updateAAD(context.aad());
            plaintext = cipher.doFinal(envelope, 13, envelope.length - 13);
            if (!context.expiresAt().isAfter(Instant.now())
                || !org.dromara.web.enterprise.integration.AiContentHash.sha256(plaintext).equals(context.fingerprint())) throw unavailable();
            material = new char[plaintext.length];
            for (int index = 0; index < plaintext.length; index++) material[index] = (char) (plaintext[index] & 255);
            byte[] checked = bytes(material);
            Arrays.fill(checked, (byte) 0);
            returned = true;
            return material;
        } catch (EnterpriseException failure) {
            throw failure;
        } catch (Exception failure) {
            throw unavailable();
        } finally {
            if (plaintext != null) Arrays.fill(plaintext, (byte) 0);
            if (material != null && !returned) Arrays.fill(material, '\0');
        }
    }

    public void delete(String operationId) {
        external();
        if (operationId == null || !AiJson.uuid(operationId).toString().equals(operationId))
            throw AiJson.invalid();
        try {
            redis.getBucket(name(operationId), StringCodec.INSTANCE).delete();
        } catch (Exception failure) {
            throw unavailable();
        }
    }

    static String name(String operationId) {
        return "enterprise:ai-native-diagnostic-delivery:" + operationId;
    }

    private static byte[] bytes(char[] material) {
        if (material == null || material.length < 19 || material.length > 259
            || material[0] != 's' || material[1] != 'k' || material[2] != '-') throw unavailable();
        byte[] result = new byte[material.length];
        for (int index = 0; index < material.length; index++) {
            char value = material[index];
            if (value > 127 || !(value >= 'a' && value <= 'z' || value >= 'A' && value <= 'Z'
                || value >= '0' && value <= '9' || value == '_' || value == '-')) {
                Arrays.fill(result, (byte) 0);
                throw unavailable();
            }
            result[index] = (byte) value;
        }
        return result;
    }

    private static void external() {
        if (TransactionSynchronizationManager.isActualTransactionActive())
            throw new IllegalStateException("Diagnostic delivery I/O must stay outside PG transactions");
    }

    private static EnterpriseException unavailable() {
        return new EnterpriseException("NATIVE_DIAGNOSTIC_DELIVERY_UNAVAILABLE", 410,
            "诊断 Key 一次性交付已消费、丢失或无法核验");
    }
}
