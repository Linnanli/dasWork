package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseException;
import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;

class NativeSessionKeyContractTest {
    private static final NativeV1Contracts.KeyBinding BINDING = new NativeV1Contracts.KeyBinding(
        "dw-org", "dw-user", "dw-team", List.of("dw-root", "dw-parent", "dw-leaf"), 7, 8);

    @Test void accessUpdateChangesOnlyAuthorizationAndRetainsOriginalCreationFacts() {
        var original = new NativeSessionKeyContract.Specification(UUID.randomUUID().toString(), 86400, BINDING,
            List.of("dw-model-1-r1-p1", "dw-model-2-r1-p1"));
        var key = new LiteLlmAdminAdapter.NativeKey("a".repeat(64), original.alias(), java.time.Instant.parse("2026-11-01T00:00:05Z"));
        var binding = new NativeV1Contracts.KeyBinding("dw-org", "dw-user", "dw-new-team", List.of("dw-root", "dw-new-leaf"), 8, 9);
        var routes = new ArrayList<>(List.of("dw-model-2-r1-p1", "dw-model-2-r1-p1"));
        var update = new NativeSessionKeyContract.AccessUpdate(original, key, binding, routes);
        routes.clear();
        var body = update.updateBody();
        assertEquals(Set.of("key", "models", "allowed_routes", "object_permission", "blocked", "team_id", "organization_id", "tags", "metadata"), body.keySet());
        assertEquals(key.fingerprint(), body.get("key"));
        assertEquals(List.of("/responses", "/v1/responses"), body.get("allowed_routes"));
        assertEquals(List.of("all-team-models"), body.get("models"));
        assertEquals(binding.teamId(), body.get("team_id"));
        assertEquals(binding.ancestorTags(), body.get("tags"));
        assertEquals(update.target().metadata(), body.get("metadata"));
        assertEquals(false, body.get("blocked"));
        assertEquals(original.sessionRef(), update.target().sessionRef());
        assertEquals(original.durationSeconds(), update.target().durationSeconds());
        assertEquals(BINDING, original.binding());
        assertEquals(2, original.routes().size());
        assertThrows(UnsupportedOperationException.class, () -> body.put("duration", null));
        assertEquals(true, new NativeSessionKeyContract.AccessUpdate(original, key, binding, List.of()).updateBody().get("blocked"));
    }

    @Test void accessUpdateRejectsAnotherKeyOwnerAndRegressedCreationVersions() {
        var original = new NativeSessionKeyContract.Specification(UUID.randomUUID().toString(), 86400, BINDING, List.of());
        var key = new LiteLlmAdminAdapter.NativeKey("b".repeat(64), original.alias(), java.time.Instant.now());
        for (var binding : List.of(
            new NativeV1Contracts.KeyBinding("dw-org", "dw-other-user", "dw-team", BINDING.ancestorTags(), 7, 8),
            new NativeV1Contracts.KeyBinding("dw-org", "dw-user", "dw-team", BINDING.ancestorTags(), 6, 8),
            new NativeV1Contracts.KeyBinding("dw-org", "dw-user", "dw-team", BINDING.ancestorTags(), 7, 7))) {
            assertThrows(EnterpriseException.class, () -> new NativeSessionKeyContract.AccessUpdate(original, key, binding, List.of()));
        }
        assertThrows(EnterpriseException.class, () -> new NativeSessionKeyContract.AccessUpdate(original,
            new LiteLlmAdminAdapter.NativeKey(key.fingerprint(), "dw-session-" + UUID.randomUUID(), key.expiresAt()), BINDING, List.of()));
        assertThrows(EnterpriseException.class, () -> new NativeSessionKeyContract.AccessUpdate(original,
            new LiteLlmAdminAdapter.NativeKey("sk-plaintext", original.alias(), key.expiresAt()), BINDING, List.of()));
    }

    @Test void sessionContractSeparatesMultiModelKeyFromHistoricalTaskAndDoesNotAddRenewalOrTaskLimits() {
        var routes = new ArrayList<>(List.of("dw-model-42-r3-p2", "dw-model-1-r2-p1", "dw-model-42-r3-p2"));
        var spec = new NativeSessionKeyContract.Specification(UUID.randomUUID().toString(), 86400, BINDING, routes);
        routes.clear();
        var body = spec.generateBody();
        assertEquals(List.of("all-team-models"), body.get("models"));
        assertEquals("86400s", body.get("duration"));
        assertEquals(List.of("/responses", "/v1/responses"), body.get("allowed_routes"));
        assertEquals("dw-session-" + spec.sessionRef(), body.get("key_alias"));
        assertEquals("LITELLM_SESSION_V1", spec.metadata().get("dw_contract"));
        assertEquals(spec.sessionRef(), spec.metadata().get("dw_session_ref"));
        assertEquals(false, body.get("auto_rotate"));
        assertEquals(false, body.get("blocked"));
        assertEquals(BINDING.ancestorTags(), body.get("tags"));
        assertEquals(BINDING.userId(), body.get("user_id"));
        assertEquals(BINDING.teamId(), body.get("team_id"));
        assertEquals(BINDING.organizationId(), body.get("organization_id"));
        assertTrue(java.util.Collections.disjoint(body.keySet(), Set.of("expires", "max_budget", "budget_duration", "task_id")));
        assertThrows(UnsupportedOperationException.class, () -> spec.routes().clear());
    }

    @Test void zeroAuthorizationIsBlockedNativelyRatherThanBeingAnUnrestrictedEmptyList() {
        var spec = new NativeSessionKeyContract.Specification(UUID.randomUUID().toString(), 3600, BINDING, List.of());
        assertEquals(true, spec.generateBody().get("blocked"));
        assertEquals("3600s", spec.generateBody().get("duration"));
        for (String route : List.of("*", "", "all-proxy-models", "dw-model-1-r1-p0")) {
            assertThrows(EnterpriseException.class, () -> new NativeSessionKeyContract.Specification(spec.sessionRef(), 86400, BINDING, List.of(route)));
        }
        for (long seconds : new long[]{0, -1}) {
            assertThrows(EnterpriseException.class, () -> new NativeSessionKeyContract.Specification(spec.sessionRef(), seconds, BINDING, List.of()));
        }
    }
    @Test void stableRoutesCanReplaceHistoricalModelPermissionsOnTheSameKeyWithoutExtendingItsLifetime() {
        var original=new NativeSessionKeyContract.Specification(UUID.randomUUID().toString(),86400,BINDING,List.of("dw-model-42-r3-p2"));
        var key=new LiteLlmAdminAdapter.NativeKey("a".repeat(64),original.alias(),java.time.Instant.parse("2026-11-02T00:00:00Z"));
        var update=new NativeSessionKeyContract.AccessUpdate(original,key,BINDING,List.of("dw-model-42","dw-model-11-r1-p2"));
        assertEquals(key,update.key());assertEquals(original,update.original());
        assertEquals(List.of("all-team-models"),update.updateBody().get("models"));
        assertEquals(key.fingerprint(),update.updateBody().get("key"));
        assertTrue(java.util.Collections.disjoint(update.updateBody().keySet(),Set.of("duration","expires","new_key","max_budget")));
        assertEquals("86400s",update.target().generateBody().get("duration"));
        assertEquals(original.sessionRef(),update.target().sessionRef());
    }
}
