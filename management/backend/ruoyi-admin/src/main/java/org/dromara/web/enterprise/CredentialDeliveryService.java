package org.dromara.web.enterprise;

import jakarta.annotation.PreDestroy;
import org.dromara.common.json.utils.JsonUtils;
import org.redisson.Redisson;
import org.redisson.api.RBucket;
import org.redisson.api.RedissonClient;
import org.redisson.client.codec.StringCodec;
import org.redisson.config.Config;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import javax.crypto.Cipher;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.time.Duration;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.TimeUnit;

/** One-use encrypted delivery copy; database stores metadata only. */
@Service
@ConditionalOnProperty(name = "enterprise.enabled", havingValue = "true")
public class CredentialDeliveryService {
    private final EnterpriseStore store;
    private final PasswordHashService passwords;
    private final SecretKeySpec key;
    private final Config redisConfig;
    private volatile RedissonClient redis;
    private final SecureRandom random = new SecureRandom();

    public CredentialDeliveryService(EnterpriseStore store, PasswordHashService passwords,
        @Value("${enterprise.delivery.encryption-key}") String encryptionKey,
        @Value("${enterprise.delivery.redis.host}") String host,
        @Value("${enterprise.delivery.redis.port:6379}") int port,
        @Value("${enterprise.delivery.redis.password}") String password,
        @Value("${enterprise.delivery.redis.database:0}") int database) {
        this.store = store; this.passwords = passwords;
        byte[] bytes;
        try { bytes = Base64.getDecoder().decode(encryptionKey); }
        catch (IllegalArgumentException failure) { throw new IllegalStateException("交付加密密钥必须为 base64 32 字节", failure); }
        if (bytes.length != 32) throw new IllegalStateException("交付加密密钥必须为 32 字节");
        this.key = new SecretKeySpec(bytes, "AES");
        redisConfig = new Config();
        redisConfig.setCodec(StringCodec.INSTANCE);
        redisConfig.useSingleServer().setAddress("redis://" + host + ":" + port)
            .setPassword(password).setDatabase(database).setConnectionMinimumIdleSize(1)
            .setConnectionPoolSize(4).setTimeout(3000).setRetryAttempts(0);
    }

    public Map<String, Object> issue(EnterpriseActor actor, long userId, String kind) {
        actor.requireEnterpriseAdmin();
        return store.tx(() -> {
            store.lockInstance(); store.requireCurrentActor(actor);
            Map<String, Object> user = store.user(userId);
            String effectiveKind = kind;
            if ("INITIAL".equals(kind)) {
                if ("ACTIVE".equals(user.get("account_status")) && "RECOVERY".equals(user.get("credential_kind"))) effectiveKind = "RECOVERY";
                else if (!"PENDING".equals(user.get("account_status"))) throw new EnterpriseException("INVALID_ACCOUNT_STATE", "仅待设置密码账号可生成初始密码");
            } else if ("RESET".equals(kind)) {
                if (!"ACTIVE".equals(user.get("account_status"))) throw new EnterpriseException("INVALID_ACCOUNT_STATE", "仅已启用账号可生成重置码");
            } else throw new EnterpriseException("VALIDATION_ERROR", "凭据种类无效");
            return generate(actor, user, effectiveKind);
        });
    }

    public Map<String, Object> issueRecovery(EnterpriseActor operator, long userId) {
        return store.tx(() -> {
            store.lockInstance();
            Map<String, Object> user = store.user(userId);
            if (!EnterpriseActor.ADMIN.equals(user.get("role_key")) || "DISABLED".equals(user.get("account_status"))) {
                throw new EnterpriseException("RECOVERY_NOT_ALLOWED", "只能恢复已有且未禁用的企业管理员");
            }
            return generate(operator, user, "RECOVERY");
        });
    }

    private Map<String, Object> generate(EnterpriseActor actor, Map<String, Object> user, String kind) {
        long userId = EnterpriseStore.number(user.get("user_id"));
        long generation = EnterpriseStore.number(user.get("credential_generation")) + 1;
        String credential = "RESET".equals(kind) ? randomCode() : passwords.randomPassword();
        String hash = "RESET".equals(kind) ? passwords.hashSecret(credential) : passwords.hash(credential);
        Instant expires = Instant.now().plus("RESET".equals(kind) ? Duration.ofMinutes(30) : Duration.ofHours(72));
        String id = UUID.randomUUID().toString();
        invalidate(userId);
        store.jdbc().update("""
            update sys_user set password='',credential_hash=?,credential_kind=?,credential_generation=?,credential_expires_at=?,
              auth_version=auth_version+1,version=version+1,update_by=?,update_time=now() where user_id=?
            """, hash, kind, generation, java.sql.Timestamp.from(expires), actor.userId(), userId);
        store.jdbc().update("""
            insert into enterprise_delivery(id,user_id,generation,kind,expires_at,created_by,created_at)
            values (?,?,?,?,?,?,now())
            """, id, userId, generation, kind, java.sql.Timestamp.from(expires), actor.userId());
        Map<String, Object> item = Map.of("userId", String.valueOf(userId), "login", user.get("user_name"), "credential", credential, "kind", kind);
        Map<String, Object> payload = Map.of("deliveryId", id, "expiresAt", expires.toString(), "items", List.of(item));
        bucket(id).set(encrypt(id, JsonUtils.toJsonString(payload)), Duration.between(Instant.now(), expires));
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override public void afterCompletion(int status) {
                if (status != STATUS_COMMITTED) {
                    try { bucket(id).delete(); } catch (RuntimeException ignored) { /* metadata rollback prevents access; TTL bounds orphan copy */ }
                }
            }
        });
        return Map.of("deliveryId", id, "expiresAt", expires.toString(), "kind", kind,
            "version", EnterpriseStore.number(user.get("version")) + 1);
    }

    public Map<String, Object> claim(EnterpriseActor actor, String deliveryId) {
        actor.requireEnterpriseAdmin();
        return claimInternal(actor, deliveryId, false);
    }

    public Map<String, Object> claimRecovery(EnterpriseActor operator, String deliveryId) {
        return claimInternal(operator, deliveryId, true);
    }

    private Map<String, Object> claimInternal(EnterpriseActor actor, String id, boolean localRecovery) {
        return store.tx(() -> {
            store.lockInstance();
            if (!localRecovery) store.requireCurrentActor(actor);
            Map<String, Object> delivery = load(id, true);
            if (localRecovery && (!"RECOVERY".equals(delivery.get("kind")) || EnterpriseStore.number(delivery.get("created_by")) != actor.userId())) {
                throw new EnterpriseException("FORBIDDEN", 403, "不可领取该恢复凭据");
            }
            requireAvailable(delivery);
            String encoded = bucket(id).get();
            if (encoded == null) throw new EnterpriseException("DELIVERY_UNAVAILABLE", 410, "交付副本已丢失，请显式重新生成凭据");
            Map<String, Object> result = EnterpriseStore.jsonMap(decrypt(id, encoded));
            // Consume the copy before responding; losing the response never authorizes reading it again.
            if (!bucket(id).compareAndSet(encoded, null)) throw new EnterpriseException("DELIVERY_ALREADY_CLAIMED", 409, "凭据已被领取");
            store.jdbc().update("update enterprise_delivery set claimed_at=now() where id=?", id);
            Map<String, Object> after = store.personSnapshot(EnterpriseStore.number(delivery.get("user_id")));
            after.put("deliveryId", id); after.put("kind", delivery.get("kind")); after.put("deliveryState", "CLAIMED");
            store.audit(actor, "CLAIM_CREDENTIAL", "PERSON", delivery.get("user_id"), Map.of(),
                after, "一次性凭据交付");
            return result;
        });
    }

    public Map<String, Object> status(EnterpriseActor actor, String id) {
        actor.requireEnterpriseAdmin();
        return store.tx(() -> {
            store.lockInstance(); store.requireCurrentActor(actor);
            Map<String, Object> row = load(id, false);
            String state = row.get("invalidated_at") != null ? "INVALIDATED" : row.get("claimed_at") != null ? "CLAIMED"
                : Instant.now().isBefore(EnterpriseStore.instant(row.get("expires_at"))) ? "AVAILABLE" : "EXPIRED";
            if ("AVAILABLE".equals(state)) {
                Map<String, Object> user = store.user(EnterpriseStore.number(row.get("user_id")));
                if ("DISABLED".equals(user.get("account_status"))
                    || EnterpriseStore.number(row.get("generation")) != EnterpriseStore.number(user.get("credential_generation"))
                    || !Objects.equals(row.get("kind"), user.get("credential_kind"))) state = "INVALIDATED";
                else if (!bucket(id).isExists()) state = "UNAVAILABLE";
            }
            return Map.of("deliveryId", id, "kind", row.get("kind"), "expiresAt", EnterpriseStore.instant(row.get("expires_at")).toString(), "state", state);
        });
    }

    public void invalidate(long userId) {
        List<String> ids = store.jdbc().queryForList("select id from enterprise_delivery where user_id=? and claimed_at is null and invalidated_at is null", String.class, userId);
        store.jdbc().update("update enterprise_delivery set invalidated_at=now() where user_id=? and invalidated_at is null", userId);
        // Delete only after commit: a rolled-back generation must not destroy the still-valid older delivery.
        if (!ids.isEmpty()) TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override public void afterCommit() { ids.forEach(id -> { try { bucket(id).delete(); } catch (RuntimeException ignored) { } }); }
        });
    }

    private Map<String, Object> load(String id, boolean lock) {
        if (id == null || !id.matches("[A-Za-z0-9-]{8,128}")) throw new EnterpriseException("NOT_FOUND", 404, "交付结果不存在");
        List<Map<String, Object>> rows = store.jdbc().queryForList("select * from enterprise_delivery where id=?" + (lock ? " for update" : ""), id);
        if (rows.isEmpty()) throw new EnterpriseException("NOT_FOUND", 404, "交付结果不存在");
        return rows.getFirst();
    }

    private void requireAvailable(Map<String, Object> row) {
        Map<String, Object> user = store.user(EnterpriseStore.number(row.get("user_id")));
        if (row.get("claimed_at") != null || row.get("invalidated_at") != null
            || !Instant.now().isBefore(EnterpriseStore.instant(row.get("expires_at")))
            || "DISABLED".equals(user.get("account_status"))
            || EnterpriseStore.number(row.get("generation")) != EnterpriseStore.number(user.get("credential_generation"))
            || !Objects.equals(row.get("kind"), user.get("credential_kind"))) {
            throw new EnterpriseException("DELIVERY_UNAVAILABLE", 410, "凭据已领取、失效或过期，请显式重新生成");
        }
    }

    private String randomCode() {
        byte[] bytes = new byte[24]; random.nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    private String encrypt(String id, String value) {
        try {
            byte[] nonce = new byte[12]; random.nextBytes(nonce);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, key, new GCMParameterSpec(128, nonce));
            cipher.updateAAD(id.getBytes(StandardCharsets.UTF_8));
            byte[] encrypted = cipher.doFinal(value.getBytes(StandardCharsets.UTF_8));
            byte[] output = new byte[nonce.length + encrypted.length];
            System.arraycopy(nonce, 0, output, 0, nonce.length); System.arraycopy(encrypted, 0, output, nonce.length, encrypted.length);
            return Base64.getEncoder().encodeToString(output);
        } catch (java.security.GeneralSecurityException failure) { throw new IllegalStateException("凭据交付加密不可用", failure); }
    }

    private String decrypt(String id, String value) {
        try {
            byte[] bytes = Base64.getDecoder().decode(value);
            if (bytes.length < 29) throw new IllegalArgumentException("invalid envelope");
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(128, Arrays.copyOf(bytes, 12)));
            cipher.updateAAD(id.getBytes(StandardCharsets.UTF_8));
            return new String(cipher.doFinal(bytes, 12, bytes.length - 12), StandardCharsets.UTF_8);
        } catch (java.security.GeneralSecurityException | IllegalArgumentException failure) {
            throw new EnterpriseException("DELIVERY_UNAVAILABLE", 410, "交付副本无法核验，请显式重新生成凭据");
        }
    }

    private RBucket<String> bucket(String id) { return client().getBucket("enterprise:delivery:" + id, StringCodec.INSTANCE); }
    private RedissonClient client() {
        if (redis == null) synchronized (this) { if (redis == null) redis = Redisson.create(redisConfig); }
        return redis;
    }
    @PreDestroy public void shutdown() { if (redis != null) redis.shutdown(0, 2, TimeUnit.SECONDS); }
}
