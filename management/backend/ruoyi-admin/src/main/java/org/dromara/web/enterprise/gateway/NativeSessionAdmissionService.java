package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.EnterpriseStore;
import org.dromara.web.enterprise.integration.AiJson;

import java.time.Instant;
import java.util.Objects;

/** A current session observation, with no request registration, task counter or reusable send permission. */
public final class NativeSessionAdmissionService {
    public static final String CONTRACT = "LITELLM_SESSION_ADMISSION_V1";
    public record Observation(String contract, String requestId, Instant checkedAt) { }
    private record Owner(String reference, long userId, long authVersion) { }
    private final EnterpriseStore store;
    private final EnterpriseSessions sessions;
    private final GatewayServiceIdentity identities;

    public NativeSessionAdmissionService(EnterpriseStore store, EnterpriseSessions sessions, GatewayServiceIdentity identities) {
        this.store = store; this.sessions = sessions; this.identities = identities;
    }

    public Observation check(GatewayServiceIdentity.Principal principal, String fingerprint, String requestId) {
        if (fingerprint == null || !fingerprint.matches("[0-9a-f]{64}")) throw AiJson.invalid();
        AiJson.uuid(requestId);
        var owner = store.tx(() -> {
            identities.require(principal);
            // V050 makes the observed native fingerprint and its session association immutable.
            var rows = store.jdbc().queryForList("""
                select s.ref::text,s.actor_id,s.auth_version from enterprise_ai_session_key k
                join enterprise_ai_desktop_session s on s.ref=k.session_ref where k.native_fingerprint=?
                """, fingerprint);
            if (rows.size() != 1) throw rejected();
            var row = rows.getFirst();
            return new Owner(row.get("ref").toString(), EnterpriseStore.number(row.get("actor_id")), EnterpriseStore.number(row.get("auth_version")));
        });
        // Live Sa-Token/Redis I/O must finish outside any PG transaction or lock.
        var live = sessions.readDesktopOrigin(owner.userId(), owner.authVersion(), owner.reference());
        return store.tx(() -> {
            identities.require(principal);
            // Recheck mutable PG authority after the external session read. This is an observation,
            // not a business write or a durable execution grant, so no global instance lock is needed.
            var current = sessions.readDesktopOriginCommit(owner.userId(), owner.authVersion(), owner.reference());
            if (!Objects.equals(live, current)) throw rejected();
            return new Observation(CONTRACT, requestId, Instant.now());
        });
    }

    private static EnterpriseException rejected() {
        return new EnterpriseException("SESSION_KEY_NOT_ACTIVE", 403, "会话 Key 不属于可用的正常桌面会话");
    }
}
