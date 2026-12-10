package org.dromara.web.enterprise.model;

import cn.hutool.extra.spring.SpringUtil;
import org.dromara.web.enterprise.EnterpriseActor;
import org.dromara.web.enterprise.EnterpriseAuthService;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseGateFilter;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.EnterpriseStore;
import org.dromara.web.enterprise.integration.AiJson;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.support.DefaultListableBeanFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Supplier;
import jakarta.servlet.FilterChain;
import tools.jackson.databind.json.JsonMapper;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

/** Read-only discovery tests; live TLS/PG provenance and true Main turn are separate integration gates. */
class DesktopNativeModelCheckHoldTest {
    @BeforeAll static void beans() {
        var factory = new DefaultListableBeanFactory();
        factory.registerSingleton("jsonMapper", JsonMapper.builder().build());
        new SpringUtil().postProcessBeanFactory(factory);
    }

    private final EnterpriseStore store = mock(EnterpriseStore.class);
    private final EnterpriseSessions sessions = mock(EnterpriseSessions.class);
    private final JdbcTemplate jdbc = mock(JdbcTemplate.class);
    private final DesktopNativeModelCheckHoldService service = new DesktopNativeModelCheckHoldService(store, sessions);
    private final EnterpriseActor actor = new EnterpriseActor(17, "admin", EnterpriseActor.ADMIN,
        EnterpriseActor.NORMAL, 4, EnterpriseActor.DESKTOP);
    private final String operation = UUID.randomUUID().toString();
    private final String originReference = UUID.randomUUID().toString();

    @AfterEach void clear() { RequestContextHolder.resetRequestAttributes(); }

    private void live() {
        var origin = new EnterpriseSessions.DesktopOrigin(originReference, UUID.randomUUID().toString(),
            actor.userId(), actor.authVersion(), EnterpriseActor.NORMAL, Instant.now().plusSeconds(60));
        when(sessions.requireDesktop()).thenReturn(actor);
        when(sessions.desktopOriginReference()).thenReturn(originReference);
        when(sessions.requireDesktopOrigin(actor.userId(), actor.authVersion(), originReference)).thenReturn(origin);
        when(sessions.requireDesktopOriginCommit(actor.userId(), actor.authVersion(), originReference)).thenReturn(origin);
        when(store.jdbc()).thenReturn(jdbc);
        doAnswer(call -> ((Supplier<?>) call.getArgument(0)).get()).when(store).tx(any());
    }

    private Map<String, Object> row() {
        var row = new LinkedHashMap<String, Object>();
        row.put("id", UUID.randomUUID());
        row.put("operation_id", UUID.fromString(operation));
        row.put("service_id", "service");
        row.put("gateway_id", "gateway");
        row.put("logical_request_id", UUID.randomUUID());
        row.put("authenticated_key_fingerprint", "a".repeat(64));
        row.put("native_thread_id", "thread");
        row.put("native_turn_id", "turn");
        row.put("request_digest", "b".repeat(64));
        row.put("observed_at", Timestamp.from(Instant.now()));
        row.put("expires_at", Timestamp.from(Instant.now().plusSeconds(8)));
        return row;
    }

    @Test void currentAdministratorDiscoversOneOriginalObservationWithoutSendGrant() {
        live();
        when(jdbc.queryForList(anyString(), eq(operation), eq("thread"), eq("turn"), eq(17L), eq(4L)))
            .thenReturn(List.of(row()));
        var found = service.discover(operation, "thread", "turn");
        assertEquals("NATIVE_DIAGNOSTIC_HOLD_DISCOVERY_V1", found.profile());
        assertEquals(1, found.holds().size());
        assertEquals(operation, found.holds().getFirst().get("operationId"));
        assertEquals("NATIVE_DIAGNOSTIC_REQUEST_OBSERVATION_V1", found.holds().getFirst().get("profile"));
        assertFalse(found.holds().getFirst().containsKey("maySend"));
        verify(sessions).requireDesktopOriginCommit(17L, 4L, originReference);
        verify(store).requireCurrentActor(actor);
        var sql = org.mockito.ArgumentCaptor.forClass(String.class);
        verify(jdbc).queryForList(sql.capture(), eq(operation), eq("thread"), eq("turn"), eq(17L), eq(4L));
        for (String guard : List.of("o.actor_id=?", "o.actor_auth_version=?", "o.state='RUNNING'",
            "o.phase='CHECKING'", "not o.cancel_requested", "h.expires_at>clock_timestamp()",
            "g.state='LIVE'", "c.logical_request_id=h.logical_request_id", "limit 2"))
            assertTrue(sql.getValue().contains(guard), guard);
    }

    @Test void missingOrAmbiguousObservationCannotBeChosenByMain() {
        live();
        when(jdbc.queryForList(anyString(), eq(operation), eq("thread"), eq("turn"), eq(17L), eq(4L)))
            .thenReturn(List.of(), List.of(row(), row()));
        assertTrue(service.discover(operation, "thread", "turn").holds().isEmpty());
        assertEquals("NATIVE_DIAGNOSTIC_HOLD_UNAVAILABLE",
            assertThrows(EnterpriseException.class, () -> service.discover(operation, "thread", "turn")).code());
    }

    @Test void nonAdminAndMalformedTurnFailBeforeDatabaseRead() {
        when(sessions.requireDesktop()).thenReturn(new EnterpriseActor(17, "employee", EnterpriseActor.EMPLOYEE,
            EnterpriseActor.NORMAL, 4, EnterpriseActor.DESKTOP));
        assertEquals("NATIVE_DIAGNOSTIC_HOLD_UNAVAILABLE",
            assertThrows(EnterpriseException.class, () -> service.discover(operation, "thread", "turn")).code());
        assertEquals("VALIDATION_ERROR",
            assertThrows(EnterpriseException.class, () -> service.discover(operation, "bad thread", "turn")).code());
        verifyNoInteractions(jdbc);
    }

    @Test void controllerRequiresExactlyOneOfEachOriginalScopeParameter() {
        var controller = new DesktopNativeModelCheckHoldController(service);
        var request = new MockHttpServletRequest("GET", "/desktop/ai/native-diagnostic-holds");
        request.addParameter("operationId", operation);
        request.addParameter("nativeThreadId", "thread");
        request.addParameter("nativeTurnId", "turn");
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(request));
        assertThrows(EnterpriseException.class, () -> controller.discover(
            Map.of("operationId", operation, "nativeThreadId", "thread"), request));
        request.addParameter("nativeTurnId", "turn-again");
        assertThrows(EnterpriseException.class, () -> controller.discover(
            Map.of("operationId", operation, "nativeThreadId", "thread", "nativeTurnId", "turn"), request));
        var extended = new MockHttpServletRequest("GET", "/desktop/ai/native-diagnostic-holds");
        extended.addParameter("operationId", operation);
        extended.addParameter("nativeThreadId", "thread");
        extended.addParameter("nativeTurnId", "turn");
        extended.addParameter("maySend", "true");
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(extended));
        assertEquals("VALIDATION_ERROR", assertThrows(EnterpriseException.class,
            () -> controller.discover(Map.of("operationId", operation, "nativeThreadId", "thread",
                "nativeTurnId", "turn", "maySend", "true"), extended)).code());
        verifyNoInteractions(jdbc);
    }

    @Test void desktopGateAllowsOnlyTheExactDiagnosticReadRoute() throws Exception {
        var auth = mock(EnterpriseAuthService.class);
        var filter = new EnterpriseGateFilter(auth, sessions);
        var chain = mock(FilterChain.class);
        when(sessions.resolve(any())).thenReturn(actor);
        var read = new MockHttpServletRequest("GET", "/desktop/ai/native-diagnostic-holds");
        read.setServletPath("/desktop/ai/native-diagnostic-holds");
        var readResponse = new MockHttpServletResponse();
        filter.doFilter(read, readResponse, chain);
        verify(chain).doFilter(read, readResponse);
        var write = new MockHttpServletRequest("POST", "/desktop/ai/native-diagnostic-holds");
        write.setServletPath("/desktop/ai/native-diagnostic-holds");
        var writeResponse = new MockHttpServletResponse();
        filter.doFilter(write, writeResponse, chain);
        assertEquals(403, writeResponse.getStatus());
        verifyNoMoreInteractions(chain);
    }
}
