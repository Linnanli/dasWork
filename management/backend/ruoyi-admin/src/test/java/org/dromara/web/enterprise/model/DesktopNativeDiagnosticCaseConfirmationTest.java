package org.dromara.web.enterprise.model;

import cn.hutool.extra.spring.SpringUtil;
import jakarta.servlet.FilterChain;
import org.dromara.web.enterprise.EnterpriseActor;
import org.dromara.web.enterprise.EnterpriseAuthService;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseGateFilter;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.EnterpriseStore;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.support.DefaultListableBeanFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import tools.jackson.databind.json.JsonMapper;

import java.nio.charset.StandardCharsets;
import java.security.KeyPairGenerator;
import java.security.Signature;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Supplier;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class DesktopNativeDiagnosticCaseConfirmationTest {
    @BeforeAll static void beans() {
        var factory = new DefaultListableBeanFactory();
        factory.registerSingleton("jsonMapper", JsonMapper.builder().build());
        new SpringUtil().postProcessBeanFactory(factory);
    }

    private final EnterpriseStore store = mock(EnterpriseStore.class);
    private final EnterpriseSessions sessions = mock(EnterpriseSessions.class);
    private final JdbcTemplate jdbc = mock(JdbcTemplate.class);
    private final DesktopNativeDiagnosticCaseConfirmationService service =
        new DesktopNativeDiagnosticCaseConfirmationService(store, sessions);
    private final EnterpriseActor actor = new EnterpriseActor(17, "admin", EnterpriseActor.ADMIN,
        EnterpriseActor.NORMAL, 4, EnterpriseActor.DESKTOP);
    private final String reference = UUID.randomUUID().toString();
    private final String instance = UUID.randomUUID().toString();
    private final String holdId = UUID.randomUUID().toString();
    private final String operation = UUID.randomUUID().toString();

    private void live() {
        var origin = new EnterpriseSessions.DesktopOrigin(reference, UUID.randomUUID().toString(),
            actor.userId(), actor.authVersion(), EnterpriseActor.NORMAL, Instant.now().plusSeconds(60));
        when(sessions.requireDesktop()).thenReturn(actor);
        when(sessions.desktopOriginReference()).thenReturn(reference);
        when(sessions.requireDesktopOrigin(actor.userId(), actor.authVersion(), reference)).thenReturn(origin);
        when(sessions.requireDesktopOriginCommit(actor.userId(), actor.authVersion(), reference)).thenReturn(origin);
        when(store.jdbc()).thenReturn(jdbc);
        doAnswer(call -> ((Supplier<?>) call.getArgument(0)).get()).when(store).tx(any());
    }

    private NativeModelCheckRequestHoldStore.Hold hold() {
        return new NativeModelCheckRequestHoldStore.Hold(holdId, operation, "service", "gateway",
            UUID.randomUUID().toString(), "a".repeat(64), "thread", "turn", "b".repeat(64),
            Instant.parse("2026-10-18T12:00:00Z"), Instant.parse("2026-10-18T12:00:08Z"));
    }

    private Map<String, Object> holdRow(NativeModelCheckRequestHoldStore.Hold hold) {
        var row = new LinkedHashMap<String, Object>();
        row.put("id", UUID.fromString(hold.id()));
        row.put("operation_id", UUID.fromString(hold.operationId()));
        row.put("service_id", hold.serviceId());
        row.put("gateway_id", hold.gatewayId());
        row.put("logical_request_id", UUID.fromString(hold.logicalRequestId()));
        row.put("authenticated_key_fingerprint", hold.authenticatedKeyFingerprint());
        row.put("native_thread_id", hold.nativeThreadId());
        row.put("native_turn_id", hold.nativeTurnId());
        row.put("request_digest", hold.requestDigest());
        row.put("observed_at", Timestamp.from(hold.observedAt()));
        row.put("expires_at", Timestamp.from(hold.expiresAt()));
        return row;
    }

    @Test void signedOriginalCaseCanBeRecordedOnlyAsMetadata() throws Exception {
        live();
        var hold = hold();
        var pair = KeyPairGenerator.getInstance("Ed25519").generateKeyPair();
        String publicKey = Base64.getEncoder().encodeToString(pair.getPublic().getEncoded());
        when(jdbc.queryForList(contains("from enterprise_ai_native_model_check_request_hold h"),
            eq(holdId), eq(17L), eq(4L))).thenReturn(List.of(holdRow(hold)));
        when(jdbc.queryForList(contains("from enterprise_ai_execution_instance"), eq(instance), eq(reference)))
            .thenReturn(List.of(Map.of("public_key", publicKey)));
        var signed = Signature.getInstance("Ed25519");
        signed.initSign(pair.getPrivate());
        signed.update(NativeDiagnosticCaseConfirmationProof.payload(hold, "chinese", instance, reference));
        String signature = Base64.getEncoder().encodeToString(signed.sign());
        var result = new LinkedHashMap<String, Object>();
        result.put("operation_id", UUID.fromString(operation));
        result.put("case_id", "chinese");
        result.put("hold_id", UUID.fromString(holdId));
        result.put("execution_instance_id", UUID.fromString(instance));
        result.put("signature_hash", org.dromara.web.enterprise.execution.ExecutionProof.hash(
            signature.getBytes(StandardCharsets.US_ASCII)));
        result.put("confirmed_at", Timestamp.from(Instant.now()));
        when(jdbc.queryForMap(contains("from enterprise_ai_native_model_check_case_confirmation"), anyString()))
            .thenAnswer(call -> {
                var actual = new LinkedHashMap<>(result);
                actual.put("id", UUID.fromString(call.getArgument(1)));
                return actual;
            });
        var confirmed = service.confirm(holdId, "chinese", instance, signature);
        assertEquals("NATIVE_DIAGNOSTIC_CASE_CONFIRMATION_V1", confirmed.profile());
        assertEquals(holdId, confirmed.holdId());
        assertEquals("chinese", confirmed.caseId());
        assertEquals(result.get("signature_hash"), confirmed.signatureHash());
        verify(jdbc).update(contains("insert into enterprise_ai_native_model_check_case_confirmation"),
            eq(confirmed.id()), eq(operation), eq("chinese"), eq(holdId), eq(instance), eq(reference),
            eq(17L), eq(4L), eq(confirmed.signatureHash()));
        assertFalse(confirmed.toString().contains("maySend"));
    }

    @Test void wrongSignatureAndNonAdministratorNeverInsert() throws Exception {
        live();
        var hold = hold();
        var pair = KeyPairGenerator.getInstance("Ed25519").generateKeyPair();
        when(jdbc.queryForList(contains("from enterprise_ai_native_model_check_request_hold h"),
            eq(holdId), eq(17L), eq(4L))).thenReturn(List.of(holdRow(hold)));
        when(jdbc.queryForList(contains("from enterprise_ai_execution_instance"), eq(instance), eq(reference)))
            .thenReturn(List.of(Map.of("public_key", Base64.getEncoder().encodeToString(pair.getPublic().getEncoded()))));
        String invalid = Base64.getEncoder().encodeToString(new byte[64]);
        assertEquals("INSTANCE_PROOF_INVALID", assertThrows(EnterpriseException.class,
            () -> service.confirm(holdId, "chinese", instance, invalid)).code());
        when(sessions.requireDesktop()).thenReturn(new EnterpriseActor(17, "employee", EnterpriseActor.EMPLOYEE,
            EnterpriseActor.NORMAL, 4, EnterpriseActor.DESKTOP));
        assertEquals("NATIVE_DIAGNOSTIC_CASE_UNAVAILABLE", assertThrows(EnterpriseException.class,
            () -> service.confirm(holdId, "chinese", instance, invalid)).code());
        verify(jdbc, never()).update(contains("case_confirmation"), any(Object[].class));
    }

    @Test void desktopGateRetiresNewConfirmationButKeepsOriginalRead() throws Exception {
        var auth = mock(EnterpriseAuthService.class);
        var filter = new EnterpriseGateFilter(auth, sessions);
        var chain = mock(FilterChain.class);
        when(sessions.resolve(any())).thenReturn(actor);
        var post = new MockHttpServletRequest("POST", NativeDiagnosticCaseConfirmationProof.path(holdId));
        post.setServletPath(NativeDiagnosticCaseConfirmationProof.path(holdId));
        var postResponse = new MockHttpServletResponse();
        filter.doFilter(post, postResponse, chain);
        assertEquals(410, postResponse.getStatus());
        verifyNoInteractions(chain);
        var get = new MockHttpServletRequest("GET", "/desktop/ai/native-diagnostic-holds/" + holdId + "/confirmation");
        get.setServletPath("/desktop/ai/native-diagnostic-holds/" + holdId + "/confirmation");
        var getResponse = new MockHttpServletResponse();
        filter.doFilter(get, getResponse, chain);
        verify(chain).doFilter(get, getResponse);
        var denied = new MockHttpServletRequest("POST", "/desktop/ai/native-diagnostic-holds/" + holdId + "/confirmation");
        denied.setServletPath("/desktop/ai/native-diagnostic-holds/" + holdId + "/confirmation");
        var deniedResponse = new MockHttpServletResponse();
        filter.doFilter(denied, deniedResponse, chain);
        assertEquals(403, deniedResponse.getStatus());
    }
}
