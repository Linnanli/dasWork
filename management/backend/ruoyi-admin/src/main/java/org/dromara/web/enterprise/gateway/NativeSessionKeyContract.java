package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.integration.AiJson;

import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** Session keys have their own contract; historical task/diagnostic keys retain their original meaning. */
public final class NativeSessionKeyContract {
    public static final String VERSION = "LITELLM_SESSION_V1";
    private static final List<String> ENDPOINTS = List.of("/responses", "/v1/responses", "/chat/completions", "/v1/chat/completions");

    private NativeSessionKeyContract() { }

    /** An authorization mutation of the original Key, never a new issuance or an expiry change. */
    public record AccessUpdate(Specification original, LiteLlmAdminAdapter.NativeKey key,
                               NativeV1Contracts.KeyBinding binding, List<String> routes) {
        public AccessUpdate {
            if (original == null || key == null || binding == null || key.expiresAt() == null
                || !original.alias().equals(key.alias()) || !original.binding().userId().equals(binding.userId())
                || binding.organizationVersion() < original.binding().organizationVersion()
                || binding.policyEpoch() < original.binding().policyEpoch()) throw AiJson.invalid();
            NativeModelAccessContract.fingerprint(key.fingerprint());
            routes = new Specification(original.sessionRef(), original.durationSeconds(), binding, routes).routes();
        }

        /** Strict readback target; the stored creation specification remains immutable. */
        public Specification target() {
            return new Specification(original.sessionRef(), original.durationSeconds(), binding, routes);
        }

        public Map<String, Object> updateBody() {
            var body = new LinkedHashMap<String, Object>();
            body.put("key", key.fingerprint());
            body.put("models", routes);
            body.put("blocked", routes.isEmpty());
            body.put("team_id", binding.teamId());
            body.put("organization_id", binding.organizationId());
            body.put("tags", binding.ancestorTags());
            body.put("metadata", target().metadata());
            // In pinned native /key/update, even duration=null clears expiry. Omit the field entirely.
            return Collections.unmodifiableMap(body);
        }
    }

    /** Duration is frozen from the original Java session, never read again from live configuration on retry. */
    public record Specification(String sessionRef, long durationSeconds, NativeV1Contracts.KeyBinding binding, List<String> routes) {
        public Specification {
            AiJson.uuid(sessionRef);
            if (durationSeconds <= 0 || binding == null || routes == null || routes.size() > 10_000) throw AiJson.invalid();
            routes.forEach(NativeModelAccessContract::route);
            routes = routes.stream().distinct().sorted().toList();
        }

        public String alias() { return "dw-session-" + sessionRef; }
        public List<String> endpoints() { return ENDPOINTS; }
        // An empty native models array means unrestricted access. Always pair it with native blocked=true.
        public boolean blocked() { return routes.isEmpty(); }

        public Map<String, Object> metadata() {
            return Map.of("dw_contract", VERSION, "dw_session_ref", sessionRef,
                "dw_organization_version", binding.organizationVersion(), "dw_policy_epoch", binding.policyEpoch(),
                "tags", binding.ancestorTags());
        }

        public Map<String, Object> generateBody() {
            var body = new LinkedHashMap<String, Object>();
            body.put("duration", durationSeconds + "s");
            body.put("key_alias", alias());
            body.put("models", routes);
            body.put("blocked", blocked());
            body.put("allowed_routes", endpoints());
            body.put("user_id", binding.userId());
            body.put("team_id", binding.teamId());
            body.put("organization_id", binding.organizationId());
            body.put("tags", binding.ancestorTags());
            body.put("metadata", metadata());
            body.put("auto_rotate", false);
            body.put("send_invite_email", false);
            return Collections.unmodifiableMap(body);
        }
    }
}
