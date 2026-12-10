package org.dromara.web.enterprise;

import org.bouncycastle.crypto.generators.Argon2BytesGenerator;
import org.bouncycastle.crypto.params.Argon2Parameters;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.util.Arrays;
import java.util.Base64;
import java.util.HexFormat;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Passwords are hashed without trimming, normalization or UTF-8 truncation.
 * Secret digests are only for cryptographically random, high-entropy credentials.
 */
@Service
@ConditionalOnProperty(name = "enterprise.enabled", havingValue = "true")
public class PasswordHashService {

    private static final int MIN_LENGTH = 15;
    private static final int MAX_LENGTH = 128;
    private static final int SALT_LENGTH = 16;
    private static final int HASH_LENGTH = 32;
    private static final String PREFIX = "$argon2id$v=19$m=65536,t=3,p=1$";
    private static final Pattern ENCODED_HASH = Pattern.compile(
        "\\A\\$argon2id\\$v=19\\$m=65536,t=3,p=1\\$([A-Za-z0-9+/]{22})\\$([A-Za-z0-9+/]{43})\\z");
    private static final String SECRET_PREFIX = "sha256:";
    private static final Pattern SECRET_HASH = Pattern.compile("\\Asha256:([0-9a-f]{64})\\z");
    private static final String RANDOM_ALPHABET =
        "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789-_";
    private static final Set<String> COMMON_PASSWORDS = Set.of(
        "password", "passwordpassword", "passw0rd", "administrator", "adminadmin",
        "qwerty", "qwertyuiop", "qwertyuiopasdfgh", "asdfghjkl", "zxcvbnm",
        "letmein", "letmeinletmein", "welcome", "welcomehome", "changeme",
        "changemechangeme", "iloveyou", "iloveyouiloveyou", "dragon", "monkey",
        "trustnoone", "sunshine", "football", "abc", "abcd", "abcdef",
        "abcdefghijklmno", "correcthorsebatterystaple", "daswork", "dascowork", "ruoyi",
        "123456789012345", "12345678901234567890", "0123456789012345",
        "123456789abcdef", "password123456789", "password1234567890");
    private static final Set<String> IDENTITY_DECORATIONS = Set.of(
        "password", "admin", "welcome", "daswork", "dascowork");
    private static final Base64.Encoder BASE64 = Base64.getEncoder().withoutPadding();
    private static final Base64.Decoder BASE64_DECODER = Base64.getDecoder();

    private final SecureRandom random = new SecureRandom();

    /** Hashes a 15–128 Unicode code point password with a fresh salt. */
    public String hash(String password) {
        validateLength(password);
        byte[] salt = new byte[SALT_LENGTH];
        random.nextBytes(salt);
        byte[] result = derive(password, salt);
        try {
            return PREFIX + BASE64.encodeToString(salt) + "$" + BASE64.encodeToString(result);
        } finally {
            Arrays.fill(salt, (byte) 0);
            Arrays.fill(result, (byte) 0);
        }
    }

    /** Invalid, non-canonical or unsupported stored hashes fail closed. */
    public boolean matches(String password, String encodedHash) {
        if (!hasValidLength(password) || encodedHash == null || encodedHash.length() != 97) {
            return false;
        }
        Matcher matcher = ENCODED_HASH.matcher(encodedHash);
        if (!matcher.matches()) {
            return false;
        }
        byte[] salt = decodeCanonical(matcher.group(1), SALT_LENGTH);
        byte[] expected = decodeCanonical(matcher.group(2), HASH_LENGTH);
        if (salt == null || expected == null) {
            return false;
        }
        byte[] actual = derive(password, salt);
        try {
            return MessageDigest.isEqual(expected, actual);
        } finally {
            Arrays.fill(salt, (byte) 0);
            Arrays.fill(expected, (byte) 0);
            Arrays.fill(actual, (byte) 0);
        }
    }

    /** Local common-password and identity-guess checks; no composition requirements. */
    public void validatePersonal(String password, String account, String displayName) {
        validateLength(password);
        String compact = comparisonKey(password, false);
        String letters = comparisonKey(password, true);
        if (COMMON_PASSWORDS.contains(compact) || COMMON_PASSWORDS.contains(letters)
            || isShortRepetition(password.strip()) || isIdentityGuess(compact, letters, account)
            || isIdentityGuess(compact, letters, displayName)) {
            throw new EnterpriseException("WEAK_PASSWORD", 400, "密码过于常见或容易猜测，请选择其他密码");
        }
    }

    /** A 20-character credential with more than 110 bits of random entropy. */
    public String randomPassword() {
        StringBuilder password = new StringBuilder(20);
        for (int i = 0; i < 20; i++) {
            password.append(RANDOM_ALPHABET.charAt(random.nextInt(RANDOM_ALPHABET.length())));
        }
        return password.toString();
    }

    /** Never use this fast digest for personal passwords. */
    public String hashSecret(String secret) {
        if (secret == null || secret.isEmpty() || secret.length() > 1024 || !isWellFormed(secret)) {
            throw new EnterpriseException("INVALID_SECRET", 400, "凭据格式无效");
        }
        byte[] digest = digestSecret(secret);
        try {
            return SECRET_PREFIX + HexFormat.of().formatHex(digest);
        } finally {
            Arrays.fill(digest, (byte) 0);
        }
    }

    public boolean verifySecret(String secret, String encodedHash) {
        if (secret == null || secret.isEmpty() || secret.length() > 1024 || !isWellFormed(secret)
            || encodedHash == null || encodedHash.length() != 71) {
            return false;
        }
        Matcher matcher = SECRET_HASH.matcher(encodedHash);
        if (!matcher.matches()) {
            return false;
        }
        byte[] expected = HexFormat.of().parseHex(matcher.group(1));
        byte[] actual = digestSecret(secret);
        try {
            return MessageDigest.isEqual(expected, actual);
        } finally {
            Arrays.fill(expected, (byte) 0);
            Arrays.fill(actual, (byte) 0);
        }
    }

    private static byte[] derive(String password, byte[] salt) {
        Argon2Parameters parameters = new Argon2Parameters.Builder(Argon2Parameters.ARGON2_id)
            .withVersion(Argon2Parameters.ARGON2_VERSION_13)
            .withMemoryAsKB(65536)
            .withIterations(3)
            .withParallelism(1)
            .withSalt(salt)
            .build();
        byte[] input = password.getBytes(StandardCharsets.UTF_8);
        byte[] result = new byte[HASH_LENGTH];
        try {
            Argon2BytesGenerator generator = new Argon2BytesGenerator();
            generator.init(parameters);
            generator.generateBytes(input, result);
            return result;
        } finally {
            Arrays.fill(input, (byte) 0);
            parameters.clear();
        }
    }

    private static byte[] decodeCanonical(String value, int length) {
        try {
            byte[] decoded = BASE64_DECODER.decode(value);
            if (decoded.length == length && BASE64.encodeToString(decoded).equals(value)) {
                return decoded;
            }
            Arrays.fill(decoded, (byte) 0);
            return null;
        } catch (IllegalArgumentException invalidBase64) {
            return null;
        }
    }

    private static void validateLength(String password) {
        if (!hasValidLength(password)) {
            throw new EnterpriseException("PASSWORD_LENGTH", 400, "密码须为 15–128 个字符");
        }
    }

    private static boolean hasValidLength(String password) {
        if (password == null || password.length() > MAX_LENGTH * 2 || !isWellFormed(password)) {
            return false;
        }
        int length = password.codePointCount(0, password.length());
        return length >= MIN_LENGTH && length <= MAX_LENGTH;
    }

    private static boolean isWellFormed(String value) {
        for (int i = 0; i < value.length(); i++) {
            char character = value.charAt(i);
            if (Character.isHighSurrogate(character)) {
                if (++i >= value.length() || !Character.isLowSurrogate(value.charAt(i))) {
                    return false;
                }
            } else if (Character.isLowSurrogate(character)) {
                return false;
            }
        }
        return true;
    }

    private static String comparisonKey(String value, boolean lettersOnly) {
        StringBuilder result = new StringBuilder();
        value.toLowerCase(Locale.ROOT).codePoints()
            .filter(lettersOnly ? Character::isLetter : Character::isLetterOrDigit)
            .forEach(result::appendCodePoint);
        return result.toString();
    }

    private static boolean isIdentityGuess(String compact, String letters, String identity) {
        if (identity == null || identity.isBlank()) {
            return false;
        }
        String key = comparisonKey(identity, true);
        String candidate = letters;
        if (key.isEmpty()) {
            key = comparisonKey(identity, false);
            candidate = compact;
        }
        if (key.isEmpty()) {
            return false;
        }
        if (candidate.equals(key) || candidate.equals(key + key)) {
            return true;
        }
        for (String decoration : IDENTITY_DECORATIONS) {
            if (candidate.equals(key + decoration) || candidate.equals(decoration + key)) {
                return true;
            }
        }
        return false;
    }

    private static boolean isShortRepetition(String password) {
        int[] characters = password.codePoints().toArray();
        for (int period = 1; period <= 4; period++) {
            boolean repeats = true;
            for (int i = period; i < characters.length; i++) {
                if (characters[i] != characters[i % period]) {
                    repeats = false;
                    break;
                }
            }
            if (repeats) {
                return true;
            }
        }
        return false;
    }

    private static byte[] digestSecret(String secret) {
        byte[] input = secret.getBytes(StandardCharsets.UTF_8);
        try {
            return MessageDigest.getInstance("SHA-256").digest(input);
        } catch (NoSuchAlgorithmException unavailable) {
            throw new IllegalStateException("SHA-256 is unavailable", unavailable);
        } finally {
            Arrays.fill(input, (byte) 0);
        }
    }
}
