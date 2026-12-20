package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.integration.AiJson;

import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** Session keys have their own contract; historical task/diagnostic keys retain their original meaning. */
public final class NativeSessionKeyContract {
    public static final String VERSION = "LITELLM_SESSION_V1";
    private static final List<String> ENDPOINTS = List.of("/responses", "/v1/responses");
    static final List<String> INHERITED_MODELS = List.of("all-team-models");

    private NativeSessionKeyContract() { }

    static List<String> normalize(List<String> ids) {
        if (ids == null) return List.of();
        return ids.stream().map(id -> AiJson.uuid(id).toString()).distinct().sorted().toList();
    }

    static List<String> allowedRoutes(List<String> ids) {
        if (ids.isEmpty()) return ENDPOINTS;
        var routes = new java.util.ArrayList<>(ENDPOINTS);
        routes.add("/mcp");
        routes.add("/v1/mcp/user-credentials");
        for (var id : ids) {
            routes.add("/v1/mcp/server/oauth/" + id + "/token");
            routes.add("/v1/mcp/server/" + id + "/oauth-user-credential");
        }
        return List.copyOf(routes);
    }

    /** An authorization mutation of the original Key, never a new issuance or an expiry change. */
    public record AccessUpdate(Specification original, LiteLlmAdminAdapter.NativeKey key,
                               NativeV1Contracts.KeyBinding binding, List<String> routes, List<String> mcpServers) {
        public AccessUpdate(Specification original, LiteLlmAdminAdapter.NativeKey key,
                            NativeV1Contracts.KeyBinding binding, List<String> routes) {
            this(original, key, binding, routes, null);
        }
        public AccessUpdate {
            if (original == null || key == null || binding == null || key.expiresAt() == null
                || !original.alias().equals(key.alias()) || !original.binding().userId().equals(binding.userId())
                || binding.organizationVersion() < original.binding().organizationVersion()
                || binding.policyEpoch() < original.binding().policyEpoch()) throw AiJson.invalid();
            NativeModelAccessContract.fingerprint(key.fingerprint());
            var desired = new Specification(original.sessionRef(), original.durationSeconds(), binding, routes, mcpServers);
            routes = desired.routes();
            mcpServers = desired.mcpServers();
        }

        /** Strict readback target; the stored creation specification remains immutable. */
        public Specification target() {
            return new Specification(original.sessionRef(), original.durationSeconds(), binding, routes, mcpServers);
        }

        public Map<String, Object> updateBody() {
            var body = new LinkedHashMap<String, Object>();
            body.put("key", key.fingerprint());
            body.put("models", INHERITED_MODELS);
            body.put("allowed_routes", target().endpoints());
            // Explicit denial clears an earlier in-place grant even for a legacy creation specification.
            body.put("object_permission", Map.of("mcp_servers", mcpServers.isEmpty() ? List.of("no-mcp-servers") : mcpServers));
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
    public record Specification(String sessionRef, long durationSeconds, NativeV1Contracts.KeyBinding binding, List<String> routes,
                                List<String> mcpServers) {
        public Specification(String sessionRef, long durationSeconds, NativeV1Contracts.KeyBinding binding, List<String> routes) {
            this(sessionRef, durationSeconds, binding, routes, List.of());
        }
        public Specification {
            AiJson.uuid(sessionRef);
            if (durationSeconds <= 0 || binding == null || routes == null || routes.size() > 10_000) throw AiJson.invalid();
            // V1 rows written before managed connectors have no mcpServers field.
            mcpServers = normalize(mcpServers);
            routes.forEach(NativeModelAccessContract::route);
            routes = routes.stream().distinct().sorted().toList();
        }

        public String alias() { return "dw-session-" + sessionRef; }
        public List<String> endpoints() { return allowedRoutes(mcpServers); }
        // A missing or empty member model list falls back to the Team, so zero access requires blocked=true.
        public boolean blocked() { return routes.isEmpty(); }

        /** An unrelated D01 publication may change versions while leaving this employee's authorization intact. */
        boolean sameAccess(Specification desired) {
            return sameBinding(desired) && routes.equals(desired.routes) && mcpServers.equals(desired.mcpServers);
        }

        boolean sameBinding(Specification desired) {
            return sessionRef.equals(desired.sessionRef) && durationSeconds == desired.durationSeconds
                && binding.organizationId().equals(desired.binding.organizationId())
                && binding.userId().equals(desired.binding.userId())
                && binding.teamId().equals(desired.binding.teamId())
                && binding.ancestorTags().equals(desired.binding.ancestorTags());
        }

        public Map<String, Object> metadata() {
            return Map.of("dw_contract", VERSION, "dw_session_ref", sessionRef,
                "dw_organization_version", binding.organizationVersion(), "dw_policy_epoch", binding.policyEpoch(),
                "tags", binding.ancestorTags());
        }

        public Map<String, Object> generateBody() {
            var body = new LinkedHashMap<String, Object>();
            body.put("duration", durationSeconds + "s");
            body.put("key_alias", alias());
            body.put("models", INHERITED_MODELS);
            body.put("blocked", blocked());
            body.put("allowed_routes", endpoints());
            if (!mcpServers.isEmpty()) body.put("object_permission", Map.of("mcp_servers", mcpServers));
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
