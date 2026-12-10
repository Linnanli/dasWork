package org.dromara.web.enterprise.gateway;

import cn.hutool.extra.spring.SpringUtil;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.integration.AiJson;
import org.dromara.web.enterprise.model.NativeModelCheckRequestHoldController;
import org.dromara.web.enterprise.model.NativeModelCheckRequestHoldStore;
import org.dromara.web.enterprise.model.NativeModelCheckGatewayClaimService;
import org.dromara.web.enterprise.model.NativeModelCheckCallJournal;
import org.dromara.web.enterprise.model.DesktopNativeDiagnosticCaseConfirmationService;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.support.DefaultListableBeanFactory;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;
import tools.jackson.databind.json.JsonMapper;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.List;
import java.util.Set;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

/** Envelope and route tests; the principal is attached explicitly, with physical TLS covered separately. */
class NativeModelCheckRequestHoldControllerTest {
    private static final JsonMapper MAPPER = JsonMapper.builder().build();
    private final AiJson json = new AiJson(MAPPER);
    private NativeModelCheckRequestHoldStore holds;
    private NativeModelCheckGatewayClaimService claims;
    private NativeModelCheckRequestHoldController controller;
    private GatewayServiceIdentity.Principal principal;
    private NativeModelCheckRequestHoldStore.Hold original;

    @BeforeAll static void beans() {
        var factory = new DefaultListableBeanFactory();
        factory.registerSingleton("jsonMapper", MAPPER);
        new SpringUtil().postProcessBeanFactory(factory);
    }

    @BeforeEach void setup() {
        holds = mock(NativeModelCheckRequestHoldStore.class);
        claims = mock(NativeModelCheckGatewayClaimService.class);
        controller = new NativeModelCheckRequestHoldController(holds, claims, json);
        principal = mock(GatewayServiceIdentity.Principal.class);
        original = new NativeModelCheckRequestHoldStore.Hold(
            UUID.randomUUID().toString(), UUID.randomUUID().toString(), "service", "gateway",
            UUID.randomUUID().toString(), "a".repeat(64), "thread", "turn", "b".repeat(64),
            Instant.parse("2026-10-18T05:00:00Z"), Instant.parse("2026-10-18T05:00:08Z"));
    }

    @AfterEach void clear() { RequestContextHolder.resetRequestAttributes(); }

    private MockHttpServletRequest request(String body, boolean authenticated) {
        var request = new MockHttpServletRequest();
        request.setContent(body.getBytes(StandardCharsets.UTF_8));
        if (authenticated) new GatewayServiceIdentity(null).attach(request, principal);
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(request));
        return request;
    }

    private String observation() throws Exception {
        return json.write(new NativeModelCheckRequestHoldController.Observation(1,
            original.authenticatedKeyFingerprint(), original.logicalRequestId(),
            original.nativeThreadId(), original.nativeTurnId(), original.requestDigest()));
    }

    @Test void forwardedHeadersCannotReplaceTheAttachedGatewayPrincipal() throws Exception {
        var request = request(observation(), false);
        request.addHeader("Authorization", "Bearer forged");
        request.addHeader("X-SSL-Client-Verify", "SUCCESS");
        assertEquals("SERVICE_IDENTITY_UNTRUSTED",
            assertThrows(EnterpriseException.class, () -> controller.observe(request)).code());
        verifyNoInteractions(holds);
    }

    @Test void observationRejectsExtendedOrMalformedEnvelopes() throws Exception {
        String valid = observation();
        for (String field : List.of("credentialId", "body", "maySend", "checkId")) {
            var request = request(valid.substring(0, valid.length() - 1) + ",\"" + field + "\":\"forged\"}", true);
            assertThrows(EnterpriseException.class, () -> controller.observe(request));
        }
        for (String body : List.of("{\"schemaVersion\":1,\"schemaVersion\":1}",
            "{\"schemaVersion\":2}", "{\"schemaVersion\":\"1\"}", "null", "x".repeat(2049))) {
            assertThrows(EnterpriseException.class, () -> controller.observe(request(body, true)));
        }
        var malformed = request("", true);
        malformed.setContent(new byte[] {(byte) 0xc3, 0x28});
        assertThrows(EnterpriseException.class, () -> controller.observe(malformed));
        verifyNoInteractions(holds);
    }

    @Test void originalObservationOnlyReturnsMetadataAndCannotGrantASend() throws Exception {
        var input = new NativeModelCheckRequestHoldController.Observation(1,
            original.authenticatedKeyFingerprint(), original.logicalRequestId(),
            original.nativeThreadId(), original.nativeTurnId(), original.requestDigest());
        when(holds.observe(principal, input.authenticatedKeyFingerprint(), input.logicalRequestId(),
            input.nativeThreadId(), input.nativeTurnId(), input.requestDigest())).thenReturn(original);
        var response = controller.observe(request(observation(), true)).getData();
        assertEquals(original.id(), response.get("id"));
        assertEquals(original.operationId(), response.get("operationId"));
        assertEquals(original.requestDigest(), response.get("requestDigest"));
        assertEquals(Set.of("schemaVersion", "profile", "id", "operationId", "serviceId", "gatewayId",
            "logicalRequestId", "authenticatedKeyFingerprint", "nativeThreadId", "nativeTurnId",
            "requestDigest", "observedAt", "expiresAt"), response.keySet());
        assertFalse(response.containsKey("maySend"));
        verify(holds).observe(principal, input.authenticatedKeyFingerprint(), input.logicalRequestId(),
            input.nativeThreadId(), input.nativeTurnId(), input.requestDigest());
        verifyNoMoreInteractions(holds);
    }

    @Test void readbackRequiresOriginalScopeAndNeverReturnsSendPermission() {
        when(holds.get(principal, original.id())).thenReturn(original);
        var response = controller.get(original.id(), request("", true)).getData();
        assertEquals(original.id(), response.get("id"));
        assertFalse(response.containsKey("maySend"));
        var query = request("", true);
        query.addParameter("claim", "true");
        assertThrows(EnterpriseException.class, () -> controller.get(original.id(), query));
        assertThrows(EnterpriseException.class, () -> controller.get(original.id(), request("", false)));
        verify(holds).get(principal, original.id());
        verifyNoMoreInteractions(holds);
    }

    @Test void confirmationDiscoveryIsReadOnlyAndClaimRequiresOriginalGatewayIdentity() throws Exception {
        var confirmation = new DesktopNativeDiagnosticCaseConfirmationService.Confirmation(1,
            "NATIVE_DIAGNOSTIC_CASE_CONFIRMATION_V1", UUID.randomUUID().toString(),
            original.operationId(), "chinese", original.id(), UUID.randomUUID().toString(),
            "c".repeat(64), "2026-10-18T05:00:02Z");
        var source = new NativeModelCheckGatewayClaimService.Original(original, confirmation);
        when(claims.discover(principal, original.id())).thenReturn(source);
        var discovered = controller.confirmation(original.id(), request("", true)).getData();
        assertEquals(confirmation, discovered.get("confirmation"));
        assertFalse(discovered.containsKey("maySend"));
        var callRequest = new NativeModelCheckCallJournal.Request(original.operationId(), "chinese",
            original.logicalRequestId(), original.nativeThreadId(), original.nativeTurnId(),
            original.authenticatedKeyFingerprint(), original.requestDigest());
        var entry = new NativeModelCheckCallJournal.Entry(UUID.randomUUID().toString(), callRequest,
            1, Instant.parse("2026-10-18T05:00:03Z"));
        when(claims.claim(principal, original.id())).thenReturn(new NativeModelCheckGatewayClaimService.Claim(source, entry));
        var claimed = controller.claim(original.id(), request("{\"schemaVersion\":1}", true)).getData();
        assertEquals(true, claimed.get("maySend"));
        assertEquals(entry.id(), claimed.get("claimId"));
        assertEquals(original.id(), ((java.util.Map<?, ?>) claimed.get("original")).get("id"));
        assertThrows(EnterpriseException.class,
            () -> controller.claim(original.id(), request("{\"schemaVersion\":2}", true)));
        assertThrows(EnterpriseException.class,
            () -> controller.claim(original.id(), request("{\"schemaVersion\":1}", false)));
        verify(claims).discover(principal, original.id());
        verify(claims).claim(principal, original.id());
        verifyNoMoreInteractions(claims);
    }
}
