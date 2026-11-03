package org.dromara.web.enterprise.execution;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.gateway.GatewayCredentialOwnership;
import org.junit.jupiter.api.*;
import org.springframework.jdbc.core.JdbcTemplate;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.function.Supplier;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

/** Session bootstrap is a current non-secret observation, never old execution-instance qualification. */
class NativeSessionThreadBootstrapServiceTest {
    private final EnterpriseStore store=mock(EnterpriseStore.class);
    private final EnterpriseSessions sessions=mock(EnterpriseSessions.class);
    private final ExecutionInstanceService instances=mock(ExecutionInstanceService.class);
    private final GatewayCredentialOwnership ownership=mock(GatewayCredentialOwnership.class);
    private final JdbcTemplate jdbc=mock(JdbcTemplate.class);
    private final Instant now=Instant.parse("2026-10-31T00:00:00Z");
    private final String reference=UUID.randomUUID().toString(),enterprise=UUID.randomUUID().toString();
    private final NativeThreadBootstrapService.SessionInput input=new NativeThreadBootstrapService.SessionInput(UUID.randomUUID().toString(),UUID.randomUUID().toString());
    private final EnterpriseSessions.DesktopOrigin origin=new EnterpriseSessions.DesktopOrigin(reference,enterprise,42,3,EnterpriseActor.NORMAL,now.plusSeconds(86400));
    private final AtomicBoolean transaction=new AtomicBoolean();
    @BeforeEach void setup(){
        when(store.jdbc()).thenReturn(jdbc);
        when(store.tx(any())).thenAnswer(call->{
            assertFalse(transaction.getAndSet(true));
            try{return call.<Supplier<?>>getArgument(0).get();}finally{transaction.set(false);}
        });
        when(sessions.requireDesktop()).thenReturn(new EnterpriseActor(42,"fixture",EnterpriseActor.EMPLOYEE,EnterpriseActor.NORMAL,3,EnterpriseActor.DESKTOP));
        when(sessions.desktopOriginReference()).thenReturn(reference);
        when(sessions.readDesktopOrigin(42,3,reference)).thenAnswer(call->{assertFalse(transaction.get());return origin;});
        when(sessions.readDesktopOriginCommit(42,3,reference)).thenAnswer(call->{assertTrue(transaction.get());return origin;});
        when(ownership.bootstrapGatewayCommit()).thenAnswer(call->{assertTrue(transaction.get());return new GatewayCredentialOwnership.BootstrapGateway("session-service","session-gateway");});
        when(jdbc.queryForObject("select clock_timestamp()",Timestamp.class)).thenReturn(Timestamp.from(now));
    }
    @Test void derivesOwnerFromTheLiveSessionAndRechecksAtReadWithoutRequestsProofsOrKeys(){
        var result=service(NativeThreadBootstrapService.SESSION_ADMISSION).currentSession(input);
        assertEquals(3,result.get("schemaVersion"));assertEquals(NativeThreadBootstrapService.SESSION_PROFILE,result.get("profile"));
        assertEquals("LITELLM_SESSION_V1",result.get("credentialContract"));assertEquals(NativeThreadBootstrapService.SESSION_ADMISSION,result.get("requestAdmissionProfile"));
        assertEquals(enterprise,result.get("enterpriseId"));assertEquals("42",result.get("subjectId"));assertEquals("3",result.get("authVersion"));
        assertEquals(reference,result.get("sessionRef"));assertEquals(origin.expiresAt().toString(),result.get("sessionExpiresAt"));
        assertEquals(input.creationOperationId(),result.get("creationOperationId"));assertEquals(input.clientTaskId(),result.get("clientTaskId"));
        assertEquals(now.plusSeconds(60).toString(),result.get("expiresAt"));assertEquals(false,result.get("executionAuthorized"));
        for(String field:List.of("executionInstanceId","proofKeyFingerprint","key","models","taskId","generationId","maySend"))assertFalse(result.containsKey(field));
        assertThrows(UnsupportedOperationException.class,()->result.put("key","caller"));
        var order=inOrder(sessions,ownership);order.verify(sessions).requireDesktop();order.verify(sessions).desktopOriginReference();
        order.verify(sessions).readDesktopOrigin(42,3,reference);order.verify(sessions).readDesktopOriginCommit(42,3,reference);order.verify(ownership).bootstrapGatewayCommit();
        verifyNoInteractions(instances);verify(store,never()).lockInstance();
        verify(jdbc).queryForObject("select clock_timestamp()",Timestamp.class);verifyNoMoreInteractions(jdbc);
    }
    @Test void profileMismatchRejectsBothDirectionsInsteadOfFallingBack(){
        for(String profile:List.of("NATIVE_REQUEST_HOLD_STORE_V1","NATIVE_REQUEST_ATOMIC_ADMISSION_V2"))
            assertEquals("NATIVE_BOOTSTRAP_CONFIG_UNAVAILABLE",assertThrows(EnterpriseException.class,()->service(profile).currentSession(input)).code());
        for(int version:List.of(1,2))assertEquals("NATIVE_BOOTSTRAP_CONFIG_UNAVAILABLE",assertThrows(EnterpriseException.class,()->
            service(NativeThreadBootstrapService.SESSION_ADMISSION).current(new NativeThreadBootstrapService.Input(version,input.creationOperationId(),input.clientTaskId(),UUID.randomUUID().toString()))).code());
        verifyNoInteractions(sessions,instances,ownership,jdbc);
    }
    @Test void accountRevocationAndExpiryCannotBeOverriddenByTheEarlierLiveRead(){
        var source=service(NativeThreadBootstrapService.SESSION_ADMISSION);
        doThrow(new EnterpriseException("UNAUTHORIZED",401,"fixture-revoked")).when(sessions).readDesktopOriginCommit(42,3,reference);
        assertEquals("UNAUTHORIZED",assertThrows(EnterpriseException.class,()->source.currentSession(input)).code());
        verifyNoInteractions(ownership,jdbc,instances);
        doReturn(new EnterpriseSessions.DesktopOrigin(reference,enterprise,42,3,EnterpriseActor.NORMAL,now.plusSeconds(12))).when(sessions).readDesktopOriginCommit(42,3,reference);
        assertEquals(now.plusSeconds(12).toString(),source.currentSession(input).get("expiresAt"));
        doReturn(new EnterpriseSessions.DesktopOrigin(reference,enterprise,42,3,EnterpriseActor.NORMAL,now)).when(sessions).readDesktopOriginCommit(42,3,reference);
        assertEquals("NATIVE_BOOTSTRAP_CONFIG_UNAVAILABLE",assertThrows(EnterpriseException.class,()->source.currentSession(input)).code());
        assertEquals("NATIVE_BOOTSTRAP_CONFIG_UNAVAILABLE",assertThrows(EnterpriseException.class,()->new NativeThreadBootstrapService(store,sessions,instances,ownership,"http://untrusted.invalid/v1",NativeThreadBootstrapService.SESSION_ADMISSION).currentSession(input)).code());
    }
    private NativeThreadBootstrapService service(String profile){return new NativeThreadBootstrapService(store,sessions,instances,ownership,"https://inference.fixture.invalid/v1",profile);}
}
