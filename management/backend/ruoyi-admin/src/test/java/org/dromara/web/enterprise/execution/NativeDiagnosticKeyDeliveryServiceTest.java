package org.dromara.web.enterprise.execution;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.gateway.NativeDiagnosticKeyDeliveryStore;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.nio.charset.StandardCharsets;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.Signature;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.Supplier;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class NativeDiagnosticKeyDeliveryServiceTest {
    private final EnterpriseStore store = mock(EnterpriseStore.class);
    private final EnterpriseSessions sessions = mock(EnterpriseSessions.class);
    private final JdbcTemplate jdbc = mock(JdbcTemplate.class);
    private final NativeDiagnosticKeyDeliveryStore copies = mock(NativeDiagnosticKeyDeliveryStore.class);
    private final NativeDiagnosticKeyDeliveryService service = new NativeDiagnosticKeyDeliveryService(store, sessions, copies);
    private final EnterpriseActor actor = new EnterpriseActor(17, "admin", EnterpriseActor.ADMIN,
        EnterpriseActor.NORMAL, 4, EnterpriseActor.DESKTOP);
    private final String operation = UUID.randomUUID().toString(), check = UUID.randomUUID().toString();
    private final String instance = UUID.randomUUID().toString(), session = UUID.randomUUID().toString();
    private final char[] material = "sk-abcdefghijklmnopqrstuvwxyz0123456789".toCharArray();
    private final String fingerprint = ExecutionProof.hash(new String(material).getBytes(StandardCharsets.US_ASCII));
    private final Instant expiry = Instant.now().plusSeconds(25), nativeExpiry = Instant.now().plusSeconds(100);
    private final AtomicReference<String> state = new AtomicReference<>("AVAILABLE");
    private final Object transaction = new Object();
    private KeyPair pair;

    @BeforeEach void setup() throws Exception {
        pair = KeyPairGenerator.getInstance("Ed25519").generateKeyPair();
        when(store.jdbc()).thenReturn(jdbc);
        doAnswer(call -> {
            synchronized (transaction) {
                TransactionSynchronizationManager.setActualTransactionActive(true);
                try { return ((Supplier<?>) call.getArgument(0)).get(); }
                finally { TransactionSynchronizationManager.setActualTransactionActive(false); }
            }
        }).when(store).tx(any());
        when(sessions.requireDesktop()).thenReturn(actor);
        when(sessions.desktopOriginReference()).thenReturn(session);
        var origin = new EnterpriseSessions.DesktopOrigin(session, UUID.randomUUID().toString(), 17, 4,
            EnterpriseActor.NORMAL, nativeExpiry.plusSeconds(100));
        when(sessions.requireDesktopOrigin(17, 4, session)).thenReturn(origin);
        when(sessions.requireDesktopOriginCommit(17, 4, session)).thenReturn(origin);
        when(jdbc.queryForList(contains("select public_key"), eq(instance), eq(session))).thenReturn(
            List.of(Map.of("public_key", Base64.getEncoder().encodeToString(pair.getPublic().getEncoded()))));
        when(jdbc.queryForList(contains("select d.*"), eq(operation), eq(17L), eq(4L)))
            .thenAnswer(call -> List.of(Map.of("check_id", check, "fingerprint", fingerprint,
                "expires_at", Timestamp.from(expiry), "native_expires_at", Timestamp.from(nativeExpiry),
                "state", state.get(), "ciphertext_hash", "b".repeat(64))));
        when(jdbc.update(contains("set state='CLAIMING'"), eq(session), eq(instance), anyString(), eq(operation)))
            .thenAnswer(call -> state.compareAndSet("AVAILABLE", "CLAIMING") ? 1 : 0);
        when(jdbc.update(contains("set state='CLAIMED'"), eq(operation), eq(session), eq(instance), anyString()))
            .thenAnswer(call -> state.compareAndSet("CLAIMING", "CLAIMED") ? 1 : 0);
        when(copies.take(any(), eq("b".repeat(64)))).thenAnswer(call -> {
            assertFalse(TransactionSynchronizationManager.isActualTransactionActive());
            assertEquals("CLAIMING", state.get());
            return material;
        });
    }

    private NativeDiagnosticKeyDeliveryService.Delivery delivery() {
        return new NativeDiagnosticKeyDeliveryService.Delivery(1, NativeDiagnosticKeyDeliveryService.PROFILE,
            operation, check, fingerprint, expiry.toString(), nativeExpiry.toString(), "AVAILABLE");
    }

    private NativeDiagnosticKeyDeliveryService.Claim claim() throws Exception {
        String nonce = UUID.randomUUID().toString();
        Signature signer = Signature.getInstance("Ed25519");
        signer.initSign(pair.getPrivate());
        signer.update(NativeDiagnosticKeyClaimProof.payload(delivery(), instance, session, nonce));
        return new NativeDiagnosticKeyDeliveryService.Claim(1, instance, nonce,
            Base64.getEncoder().encodeToString(signer.sign()));
    }

    @Test void originalSignedClaimCommitsBeforeOutputAndClearsMaterial() throws Exception {
        var signed = claim();
        AtomicInteger outputs = new AtomicInteger();
        service.claim(operation, signed, (metadata, key) -> {
            assertFalse(TransactionSynchronizationManager.isActualTransactionActive());
            assertEquals("CLAIMED", state.get());
            assertEquals(fingerprint, metadata.fingerprint());
            assertEquals("dw-diagnostic-" + check, metadata.alias());
            assertEquals('s', key[0]);
            outputs.incrementAndGet();
        });
        assertEquals(1, outputs.get());
        assertArrayEquals(new char[material.length], material);
        assertThrows(EnterpriseException.class, () -> service.claim(operation, signed, (m, k) -> fail()));
        verify(copies, times(1)).take(any(), anyString());
        assertEquals("CLAIMED", service.current(operation, instance).state());
    }

    @Test void differentSignedNonceNeverConsumesOriginalCopy() throws Exception {
        var signed = claim();
        var substituted = new NativeDiagnosticKeyDeliveryService.Claim(1, instance, UUID.randomUUID().toString(), signed.signature());
        assertEquals("INSTANCE_PROOF_INVALID", assertThrows(EnterpriseException.class,
            () -> service.claim(operation, substituted, (m, k) -> fail())).code());
        assertEquals("AVAILABLE", state.get());
        verifyNoInteractions(copies);
    }

    @Test void revokedAuthorityAfterGetDelClearsMaterialAndCannotRetry() throws Exception {
        var signed = claim();
        doNothing().doThrow(new EnterpriseException("FORBIDDEN", 403, "revoked"))
            .when(store).requireCurrentActor(actor);
        assertThrows(EnterpriseException.class, () -> service.claim(operation, signed, (m, k) -> fail()));
        assertEquals("CLAIMING", state.get());
        assertArrayEquals(new char[material.length], material);
        assertThrows(EnterpriseException.class, () -> service.claim(operation, signed, (m, k) -> fail()));
        verify(copies, times(1)).take(any(), anyString());
    }

    @Test void lostOutputKeepsClaimedTombstoneAndClearsMaterial() throws Exception {
        var signed = claim();
        assertThrows(IllegalStateException.class, () -> service.claim(operation, signed, (m, k) -> {
            throw new IllegalStateException("response lost");
        }));
        assertEquals("CLAIMED", state.get());
        assertArrayEquals(new char[material.length], material);
        assertThrows(EnterpriseException.class, () -> service.claim(operation, signed, (m, k) -> fail()));
        verify(copies, times(1)).take(any(), anyString());
    }

    @Test void simultaneousClaimsDeliverOnce() throws Exception {
        var first = claim(); var second = claim();
        AtomicInteger outputs = new AtomicInteger();
        try (var pool = Executors.newFixedThreadPool(2)) {
            var tasks = List.of(first, second).stream().map(signed -> pool.submit(() -> {
                try { service.claim(operation, signed, (m, k) -> outputs.incrementAndGet()); return true; }
                catch (EnterpriseException rejected) { return false; }
            })).toList();
            int accepted = 0;
            for (var task : tasks) if (task.get(5, TimeUnit.SECONDS)) accepted++;
            assertEquals(1, accepted);
        }
        assertEquals(1, outputs.get());
        verify(copies, times(1)).take(any(), anyString());
    }

    @Test void redisLossLeavesCommittedClaimingAndNeverAttemptsAnotherTake() throws Exception {
        var signed = claim();
        when(copies.take(any(), anyString())).thenThrow(new EnterpriseException("LOST", 410, "lost"));
        assertThrows(EnterpriseException.class, () -> service.claim(operation, signed, (m, k) -> fail()));
        assertEquals("CLAIMING", state.get());
        assertThrows(EnterpriseException.class, () -> service.claim(operation, signed, (m, k) -> fail()));
        verify(copies, times(1)).take(any(), anyString());
    }

    @Test void otherInstanceCannotReadOrClaimOriginalDelivery() throws Exception {
        String other = UUID.randomUUID().toString();
        assertThrows(EnterpriseException.class, () -> service.current(operation, other));
        var signed = claim();
        assertThrows(EnterpriseException.class, () -> service.claim(operation,
            new NativeDiagnosticKeyDeliveryService.Claim(1, other, signed.claimNonce(), signed.signature()), (m, k) -> fail()));
        verifyNoInteractions(copies);
    }
}
