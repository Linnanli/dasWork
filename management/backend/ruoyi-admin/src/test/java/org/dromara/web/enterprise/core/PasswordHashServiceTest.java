package org.dromara.web.enterprise.core;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.PasswordHashService;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import java.nio.charset.StandardCharsets;
import java.util.HashSet;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

@Tag("dev")
class PasswordHashServiceTest {

    private final PasswordHashService service = new PasswordHashService();

    @Test
    void hashesFullUtf8PasswordBeyondTheBcryptBoundary() {
        String prefix = "纸".repeat(24);
        assertEquals(72, prefix.getBytes(StandardCharsets.UTF_8).length);
        String password = prefix + "正确尾部🙂";
        String encoded = service.hash(password);
        assertTrue(encoded.startsWith("$argon2id$v=19$m=65536,t=3,p=1$"));
        assertTrue(service.matches(password, encoded));
        assertFalse(service.matches(prefix + "错误尾部🙂", encoded));
        assertNotEquals(encoded, service.hash(password));
    }

    @Test
    void countsUnicodeCodePointsAndAllowsTheDeclaredBoundaries() {
        String minimum = "🙂abcdefghijklmn";
        String maximum = "界".repeat(127) + "🙂";
        assertEquals(15, minimum.codePointCount(0, minimum.length()));
        assertEquals(128, maximum.codePointCount(0, maximum.length()));
        assertDoesNotThrow(() -> service.validatePersonal(minimum, "worker", "员工"));
        assertDoesNotThrow(() -> service.validatePersonal(maximum, "worker", "员工"));
        assertThrows(EnterpriseException.class,
            () -> service.validatePersonal("🙂abcdefghijklm", "worker", "员工"));
        assertThrows(EnterpriseException.class,
            () -> service.validatePersonal(maximum + "字", "worker", "员工"));
        assertTrue(service.matches(maximum, service.hash(maximum)));
    }

    @Test
    void hashes128EmojiWithoutTruncation() {
        String password = "🙂".repeat(127) + "🦉";
        String hash = service.hash(password);
        assertEquals(256, password.length());
        assertTrue(service.matches(password, hash));
        assertFalse(service.matches("🙂".repeat(128), hash));
    }

    @Test
    void preservesWhitespaceAndUnicodeNormalization() {
        String password = "  cloud river lunar  ";
        assertDoesNotThrow(() -> service.validatePersonal(password, "worker", "员工"));
        String hash = service.hash(password);
        assertTrue(service.matches(password, hash));
        assertFalse(service.matches(password.trim(), hash));
        assertFalse(service.matches("  cloud  river lunar  ", hash));

        String composed = "café over the river";
        String decomposed = "cafe\u0301 over the river";
        String composedHash = service.hash(composed);
        assertFalse(service.matches(decomposed, composedHash));
    }

    @Test
    void rejectsMalformedSurrogatesInsteadOfReplacingUtf8Input() {
        assertThrows(EnterpriseException.class, () -> service.hash("abcdefghijklmn\uD800"));
        assertThrows(EnterpriseException.class, () -> service.hash("abcdefghijklmn\uDC00"));
        assertFalse(service.matches("abcdefghijklmn\uD800", "invalid"));
    }

    @Test
    void rejectsWeakPasswordsAndIdentityOnlyDecorationsWithoutCompositionRules() {
        for (String password : Set.of("password123456789", "Welcome!!!!20262026", "123456789012345",
            "abcdabcdabcdabcd", "               ", "              a", "correct horse battery staple",
            "Alice!!!!!20262026", "alice-password-2026", "张三！！！！！！！！！！！！！2026")) {
            assertThrows(EnterpriseException.class,
                () -> service.validatePersonal(password, "alice", "张三"), password);
        }
        assertDoesNotThrow(() -> service.validatePersonal("violet river glass lantern", "alice", "张三"));
        assertDoesNotThrow(() -> service.validatePersonal("Alice has a violet river", "alice", "张三"));
    }

    @Test
    void rejectsUnsupportedTamperedAndNonCanonicalHashes() {
        String password = "violet river glass lantern";
        String hash = service.hash(password);
        assertFalse(service.matches(password, hash.replace("m=65536", "m=999999999")));
        assertFalse(service.matches(password, hash.replace("v=19", "v=16")));
        assertFalse(service.matches(password, hash + "\n"));
        assertFalse(service.matches(password, hash + "="));
        assertFalse(service.matches(password, "$2a$12$legacy.bcrypt"));
        assertFalse(service.matches(password, null));
        assertFalse(service.matches(null, hash));
        char last = hash.charAt(hash.length() - 1);
        String changed = hash.substring(0, hash.length() - 1) + (last == 'A' ? 'E' : 'A');
        assertFalse(service.matches(password, changed));
        // A 32-byte unpadded digest has two unused low bits in its final character.
        String alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
        int lastIndex = alphabet.indexOf(last);
        String nonCanonical = hash.substring(0, hash.length() - 1) + alphabet.charAt(lastIndex + 1);
        assertFalse(service.matches(password, nonCanonical));
    }

    @Test
    void generatesIndependentTwentyCharacterInitialCredentials() {
        Set<String> values = new HashSet<>();
        for (int i = 0; i < 100; i++) {
            String password = service.randomPassword();
            assertEquals(20, password.length());
            assertTrue(password.matches("[A-Za-z2-9_-]{20}"));
            assertTrue(values.add(password));
            assertDoesNotThrow(() -> service.validatePersonal(password, "worker", "员工"));
        }
    }

    @Test
    void verifiesHighEntropySecretDigestsWithExactInput() {
        String secret = service.randomPassword();
        String digest = service.hashSecret(secret);
        assertTrue(digest.matches("sha256:[0-9a-f]{64}"));
        assertTrue(service.verifySecret(secret, digest));
        assertFalse(service.verifySecret(secret + " ", digest));
        assertFalse(service.verifySecret(service.randomPassword(), digest));
        assertFalse(service.verifySecret(secret, digest.toUpperCase()));
        assertFalse(service.verifySecret(secret, "sha256:" + "x".repeat(64)));
        assertFalse(service.verifySecret(secret, null));
        assertFalse(service.verifySecret(null, digest));
        assertThrows(EnterpriseException.class, () -> service.hashSecret(""));
    }
}
