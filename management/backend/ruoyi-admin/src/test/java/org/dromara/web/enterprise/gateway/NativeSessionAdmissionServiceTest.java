package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.*;
import org.junit.jupiter.api.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.dao.DataAccessResourceFailureException;
import org.redisson.client.RedisConnectionException;

import java.time.Instant;
import java.util.*;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.function.Supplier;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class NativeSessionAdmissionServiceTest {
    private final EnterpriseStore store = mock(EnterpriseStore.class);
    private final EnterpriseSessions sessions = mock(EnterpriseSessions.class);
    private final GatewayServiceIdentity identities = mock(GatewayServiceIdentity.class);
    private final GatewayServiceIdentity.Principal principal = mock(GatewayServiceIdentity.Principal.class);
    private final JdbcTemplate jdbc = mock(JdbcTemplate.class);
    private final NativeSessionAdmissionService service = new NativeSessionAdmissionService(store, sessions, identities);
    private final String reference = UUID.randomUUID().toString(), fingerprint = "a".repeat(64), requestId = UUID.randomUUID().toString();
    private final EnterpriseSessions.DesktopOrigin origin = new EnterpriseSessions.DesktopOrigin(reference, "enterprise", 2, 3, EnterpriseActor.NORMAL, Instant.now().plusSeconds(86400));
    private final AtomicBoolean transaction = new AtomicBoolean();
    @BeforeEach void setup() {
        when(store.jdbc()).thenReturn(jdbc);
        when(store.tx(any())).thenAnswer(call -> {
            assertFalse(transaction.getAndSet(true));
            try { return call.<Supplier<?>>getArgument(0).get(); }
            finally { transaction.set(false); }
        });
        when(jdbc.queryForList(anyString(), eq(fingerprint))).thenReturn(List.of(Map.of("ref", reference, "actor_id", 2L, "auth_version", 3L)));
        when(sessions.readDesktopOrigin(2, 3, reference)).thenAnswer(call -> { assertFalse(transaction.get()); return origin; });
        when(sessions.readDesktopOriginCommit(2, 3, reference)).thenAnswer(call -> { assertTrue(transaction.get()); return origin; });
    }
    @Test void checksLiveSessionOutsidePgThenRechecksMutableAuthorityWithoutWritingRequests() {
        var result = service.check(principal, fingerprint, requestId);
        assertEquals(NativeSessionAdmissionService.CONTRACT, result.contract()); assertEquals(requestId, result.requestId());
        var order = inOrder(identities, sessions);
        order.verify(identities).require(principal); order.verify(sessions).readDesktopOrigin(2, 3, reference);
        order.verify(identities).require(principal); order.verify(sessions).readDesktopOriginCommit(2, 3, reference);
        verify(jdbc).queryForList(anyString(), eq(fingerprint)); verifyNoMoreInteractions(jdbc);
    }
    @Test void revocationAfterTheLiveReadCannotBeOverriddenByTheEarlierObservation() {
        doThrow(new EnterpriseException("UNAUTHORIZED", 401, "fixture-revoked")).when(sessions).readDesktopOriginCommit(2, 3, reference);
        assertEquals("UNAUTHORIZED", assertThrows(EnterpriseException.class, () -> service.check(principal, fingerprint, requestId)).code());
        clearInvocations(identities, sessions);
        doNothing().doThrow(new EnterpriseException("SERVICE_IDENTITY_UNTRUSTED", 401, "fixture-service-revoked")).when(identities).require(principal);
        assertEquals("SERVICE_IDENTITY_UNTRUSTED", assertThrows(EnterpriseException.class, () -> service.check(principal, fingerprint, requestId)).code());
        verify(sessions, never()).readDesktopOriginCommit(anyLong(), anyLong(), anyString());
    }
    @Test void unknownKeyAndUnavailableAuthoritiesNeverReturnAnObservation() {
        when(jdbc.queryForList(anyString(), eq(fingerprint))).thenReturn(List.of());
        assertEquals("SESSION_KEY_NOT_ACTIVE", assertThrows(EnterpriseException.class, () -> service.check(principal, fingerprint, requestId)).code());
        verifyNoInteractions(sessions);
        when(jdbc.queryForList(anyString(), eq(fingerprint))).thenThrow(new DataAccessResourceFailureException("fixture-pg-unavailable"));
        assertThrows(DataAccessResourceFailureException.class, () -> service.check(principal, fingerprint, requestId));
        doReturn(List.of(Map.of("ref", reference, "actor_id", 2L, "auth_version", 3L))).when(jdbc).queryForList(anyString(), eq(fingerprint));
        doThrow(new RedisConnectionException("fixture-redis-unavailable")).when(sessions).readDesktopOrigin(2, 3, reference);
        assertThrows(RedisConnectionException.class, () -> service.check(principal, fingerprint, requestId));
        verify(sessions, never()).readDesktopOriginCommit(anyLong(), anyLong(), anyString());
    }
}
