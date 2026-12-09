package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.EnterpriseStore;
import org.dromara.web.enterprise.integration.AiJson;

import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.function.BiFunction;

/** PG owns the only create claim and immutable native facts. External I/O never runs in these transactions. */
public final class NativeSessionKeyRepository {
    public record Association(NativeSessionKeyContract.Specification specification, Instant claimedAt,
                              LiteLlmAdminAdapter.NativeKey nativeKey, String deliveryHash) { }
    public record Claim(Association association, boolean send) { }

    private final EnterpriseStore store;
    private final EnterpriseSessions sessions;
    private final AiJson json;

    public NativeSessionKeyRepository(EnterpriseStore store, EnterpriseSessions sessions, AiJson json) {
        this.store = Objects.requireNonNull(store);
        this.sessions = Objects.requireNonNull(sessions);
        this.json = Objects.requireNonNull(json);
    }

    /** The planner is local D01/mapping work only and runs only for the first claim. */
    public Claim claim(EnterpriseSessions.DesktopOrigin origin,
                       BiFunction<EnterpriseSessions.DesktopOrigin, Long, NativeSessionKeyContract.Specification> planner) {
        return store.tx(() -> {
            var current = requireCurrent(origin);
            var existing = find(current.reference());
            if (existing.isPresent()) return new Claim(existing.get(), false);
            var spec = specification(current, planner);
            var inserted = store.jdbc().queryForList("insert into enterprise_ai_session_key(session_ref,specification) values(?::uuid,?::jsonb) returning *",
                current.reference(), json.write(spec));
            return new Claim(association(inserted.getFirst()), true);
        });
    }

    /** No creation claim is persisted until the Team and member have acknowledged their access. */
    Optional<NativeSessionKeyContract.Specification> planCreation(EnterpriseSessions.DesktopOrigin origin,
                       BiFunction<EnterpriseSessions.DesktopOrigin, Long, NativeSessionKeyContract.Specification> planner) {
        return store.tx(() -> {
            var current = requireCurrent(origin);
            return find(current.reference()).isPresent() ? Optional.empty() : Optional.of(specification(current, planner));
        });
    }

    private NativeSessionKeyContract.Specification specification(EnterpriseSessions.DesktopOrigin current,
                       BiFunction<EnterpriseSessions.DesktopOrigin, Long, NativeSessionKeyContract.Specification> planner) {
        var issued = store.jdbc().queryForObject("select issued_at from enterprise_ai_desktop_session where ref=?::uuid",
            Timestamp.class, current.reference()).toInstant();
        var duration = Duration.between(issued, current.expiresAt());
        var spec = Objects.requireNonNull(planner.apply(current, duration.getSeconds()));
        if (!current.reference().equals(spec.sessionRef()) || duration.getNano() != 0
            || duration.getSeconds() != spec.durationSeconds()) throw AiJson.invalid();
        return spec;
    }

    public Optional<Association> read(EnterpriseSessions.DesktopOrigin origin) {
        return store.tx(() -> { requireCurrent(origin); return find(origin.reference()); });
    }

    public void requireLive(EnterpriseSessions.DesktopOrigin origin) {
        store.tx(() -> { requireCurrent(origin); return null; });
    }

    /** The instance lock also orders D01 publication and authorization write claims. */
    public boolean commitDelivery(EnterpriseSessions.DesktopOrigin origin, Association expected,
                                  BiFunction<EnterpriseSessions.DesktopOrigin, Long, NativeSessionKeyContract.Specification> planner) {
        return store.tx(() -> {
            var current = requireCurrent(origin);
            var recorded = locked(current.reference());
            if (!Objects.equals(expected.nativeKey(), recorded.nativeKey())
                || recorded.deliveryHash() == null || !recorded.deliveryHash().equals(expected.deliveryHash())) throw conflict();
            var desired = planner.apply(current, recorded.specification().durationSeconds());
            var access = store.jdbc().queryForMap("""
                select access_applied,access_state from enterprise_ai_session_key where session_ref=?::uuid
                """, current.reference());
            if (access.get("access_state") != null && !"APPLIED".equals(access.get("access_state"))) return false;
            var applied = access.get("access_applied") == null ? recorded.specification() :
                json.read(access.get("access_applied").toString(), NativeSessionKeyContract.Specification.class);
            return applied.sameAccess(desired);
        });
    }

    /** Record facts even if logout raced the network call. Cleanup must not lose the original native identity. */
    public Association observe(String sessionRef, LiteLlmAdminAdapter.NativeKey key) {
        return store.tx(() -> {
            var existing = locked(sessionRef);
            if (key == null || key.fingerprint() == null || !key.fingerprint().matches("[0-9a-f]{64}")
                || key.expiresAt() == null || !existing.specification().alias().equals(key.alias())) throw conflict();
            var identity = NativeSessionKeyContract.persistedIdentity(key);
            if (existing.nativeKey() != null) {
                if (!existing.nativeKey().equals(identity)) throw conflict();
                return existing;
            }
            var updated = store.jdbc().queryForList("update enterprise_ai_session_key set native_fingerprint=?,native_expires_at=? where session_ref=?::uuid returning *",
                identity.fingerprint(), Timestamp.from(identity.expiresAt()), sessionRef);
            return association(updated.getFirst());
        });
    }

    /** Reserve one encrypted envelope before Redis publication; a lost publication reply never changes its deadline. */
    public void reserveDelivery(EnterpriseSessions.DesktopOrigin origin, LiteLlmAdminAdapter.NativeKey key, String hash) {
        if (hash == null || !hash.matches("[0-9a-f]{64}")) throw AiJson.invalid();
        store.tx(() -> {
            requireCurrent(origin);
            var existing = locked(origin.reference());
            if (!key.equals(existing.nativeKey()) || existing.deliveryHash() != null) throw conflict();
            store.jdbc().update("update enterprise_ai_session_key set delivery_hash=? where session_ref=?::uuid", hash, origin.reference());
            return null;
        });
    }

    private EnterpriseSessions.DesktopOrigin requireCurrent(EnterpriseSessions.DesktopOrigin origin) {
        if (origin == null) throw AiJson.invalid();
        var current = sessions.requireDesktopOriginCommit(origin.userId(), origin.authVersion(), origin.reference());
        if (!origin.equals(current)) throw conflict();
        return current;
    }

    private Association locked(String reference) {
        return store.jdbc().queryForList("select * from enterprise_ai_session_key where session_ref=?::uuid for update", reference)
            .stream().findFirst().map(this::association).orElseThrow(NativeSessionKeyRepository::conflict);
    }

    private Optional<Association> find(String reference) {
        var rows = store.jdbc().queryForList("select * from enterprise_ai_session_key where session_ref=?::uuid", reference);
        return rows.stream().findFirst().map(this::association);
    }

    /** Internal orchestration already owns the short business transaction; no live-session delivery authority is granted. */
    Association associationInTransaction(String reference) {
        if (!org.springframework.transaction.support.TransactionSynchronizationManager.isActualTransactionActive()) throw conflict();
        return find(reference).orElseThrow(NativeSessionKeyRepository::conflict);
    }

    Association association(Map<String, Object> row) {
        var spec = json.read(row.get("specification").toString(), NativeSessionKeyContract.Specification.class);
        var nativeKey = row.get("native_fingerprint") == null ? null : new LiteLlmAdminAdapter.NativeKey(
            row.get("native_fingerprint").toString(), spec.alias(), EnterpriseStore.instant(row.get("native_expires_at")));
        return new Association(spec, EnterpriseStore.instant(row.get("claimed_at")), nativeKey, (String) row.get("delivery_hash"));
    }

    private static EnterpriseException conflict() {
        return new EnterpriseException("SESSION_KEY_ASSOCIATION_CONFLICT", 409, "会话 Key 原关联或期限无法核对");
    }
}
