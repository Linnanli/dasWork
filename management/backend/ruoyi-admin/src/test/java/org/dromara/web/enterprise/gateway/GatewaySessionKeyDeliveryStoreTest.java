package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.integration.AiContentHash;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.redisson.api.RBucket;
import org.redisson.api.RedissonClient;
import org.redisson.client.codec.StringCodec;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Arrays;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicReference;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class GatewaySessionKeyDeliveryStoreTest {
    private static final char[] MATERIAL = "sk-fixture_session_material_0123456789".toCharArray();
    private static final String HASH = AiContentHash.sha256(new String(MATERIAL).getBytes(StandardCharsets.US_ASCII));
    @AfterEach void clearTransaction() { TransactionSynchronizationManager.setActualTransactionActive(false); }

    private record Fixture(GatewayCredentialDeliveryStore store, RBucket<String> bucket, AtomicReference<String> held,
                           AtomicReference<Duration> ttl) { }
    @SuppressWarnings("unchecked") private static Fixture fixture() {
        var redis = mock(RedissonClient.class);
        RBucket<String> bucket = mock(RBucket.class);
        var held = new AtomicReference<String>();
        var ttl = new AtomicReference<Duration>();
        when(redis.<String>getBucket(anyString(), eq(StringCodec.INSTANCE))).thenReturn(bucket);
        when(bucket.setIfAbsent(anyString(), any(Duration.class))).thenAnswer(call -> {
            if (!held.compareAndSet(null, call.getArgument(0))) return false;
            ttl.set(call.getArgument(1)); return true;
        });
        when(bucket.get()).thenAnswer(call -> held.get());
        when(bucket.getAndDelete()).thenAnswer(call -> held.getAndSet(null));
        doAnswer(call -> {held.set(call.getArgument(0));ttl.set(call.getArgument(1));return null;}).when(bucket).set(anyString(),any(Duration.class));
        when(bucket.delete()).thenAnswer(call -> held.getAndSet(null)!=null);
        return new Fixture(new GatewayCredentialDeliveryStore(redis, new byte[32]), bucket, held, ttl);
    }
    private static GatewayCredentialDeliveryStore.SessionContext context(Instant nativeExpiry, Instant javaExpiry) {
        return new GatewayCredentialDeliveryStore.SessionContext(UUID.randomUUID().toString(), HASH, nativeExpiry, javaExpiry);
    }

    @Test void repeatedReadsUseTheOriginalEncryptedCopyWithoutExtendingTtl() {
        var f = fixture(); var now = Instant.now(); var c = context(now.plusSeconds(86405), now.plusSeconds(86400));
        var prepared = f.store().prepareSession(c, MATERIAL);
        assertNull(f.held().get()); assertFalse(prepared.toString().contains("sk-"));
        f.store().publishSession(prepared);
        assertFalse(f.held().get().contains("sk-"));
        assertTrue(f.ttl().get().compareTo(Duration.ofSeconds(86400)) <= 0);
        var originalTtl = f.ttl().get();
        for (int i = 0; i < 2; i++) {
            char[] copy = f.store().readSession(c, prepared.ciphertextHash());
            try { assertArrayEquals(MATERIAL, copy); }
            finally { Arrays.fill(copy, '\0'); }
        }
        assertEquals(originalTtl, f.ttl().get());
        verify(f.bucket(), times(1)).setIfAbsent(anyString(), any(Duration.class));
        verify(f.bucket(), never()).getAndDelete();
        assertThrows(EnterpriseException.class, () -> f.store().publishSession(prepared));
        assertEquals(originalTtl, f.ttl().get());
    }

    @Test void nativeEarlierDeadlineBoundsTheCopyAndBothDeadlinesAuthenticateItsContents() {
        var f = fixture(); var now = Instant.now(); var c = context(now.plusSeconds(90), now.plusSeconds(3600));
        var prepared = f.store().prepareSession(c, MATERIAL); f.store().publishSession(prepared);
        assertTrue(f.ttl().get().compareTo(Duration.ofSeconds(90)) <= 0);
        var changedSession = new GatewayCredentialDeliveryStore.SessionContext(UUID.randomUUID().toString(), HASH, c.nativeExpiresAt(), c.sessionExpiresAt());
        var changedNativeExpiry = new GatewayCredentialDeliveryStore.SessionContext(c.sessionRef(), HASH, c.nativeExpiresAt().plusSeconds(1), c.sessionExpiresAt());
        var changedJavaExpiry = new GatewayCredentialDeliveryStore.SessionContext(c.sessionRef(), HASH, c.nativeExpiresAt(), c.sessionExpiresAt().plusSeconds(1));
        for (var changed : new GatewayCredentialDeliveryStore.SessionContext[]{changedSession, changedNativeExpiry, changedJavaExpiry})
            assertThrows(EnterpriseException.class, () -> f.store().readSession(changed, prepared.ciphertextHash()));
        assertNotNull(f.held().get());
    }

    @Test void missingTamperedExpiredOrMismatchedCopiesCannotYieldMaterial() {
        var f = fixture(); var c = context(Instant.now().plusSeconds(3600), Instant.now().plusSeconds(3600));
        var prepared = f.store().prepareSession(c, MATERIAL); f.store().publishSession(prepared);
        assertThrows(EnterpriseException.class, () -> f.store().readSession(c, "f".repeat(64)));
        f.held().set("corrupted"); assertThrows(EnterpriseException.class, () -> f.store().readSession(c, prepared.ciphertextHash()));
        f.held().set(null); assertThrows(EnterpriseException.class, () -> f.store().readSession(c, prepared.ciphertextHash()));
        var expired = context(Instant.now().minusSeconds(1), Instant.now().plusSeconds(3600));
        assertThrows(EnterpriseException.class, () -> f.store().prepareSession(expired, MATERIAL));
        var wrongHash = new GatewayCredentialDeliveryStore.SessionContext(c.sessionRef(), "f".repeat(64), c.nativeExpiresAt(), c.sessionExpiresAt());
        assertThrows(EnterpriseException.class, () -> f.store().prepareSession(wrongHash, MATERIAL));
    }

    @Test void externalIoCannotBeHiddenInsideAPgTransaction() {
        var f = fixture(); var c = context(Instant.now().plusSeconds(3600), Instant.now().plusSeconds(3600));
        var prepared = f.store().prepareSession(c, MATERIAL);
        TransactionSynchronizationManager.setActualTransactionActive(true);
        assertThrows(IllegalStateException.class, () -> f.store().prepareSession(c, MATERIAL));
        assertThrows(IllegalStateException.class, () -> f.store().publishSession(prepared));
        assertThrows(IllegalStateException.class, () -> f.store().readSession(c, prepared.ciphertextHash()));
        assertThrows(IllegalStateException.class, () -> f.store().revokeSession(c.sessionRef(), c.expiresAt()));
        verifyNoInteractions(f.bucket());
    }

    @Test void revocationExcludesExistingAndLatePublishedCopiesUntilOriginalDeadline() {
        for(boolean published:new boolean[]{false,true}){
            var f=fixture();var c=context(Instant.now().plusSeconds(90),Instant.now().plusSeconds(3600));
            var prepared=f.store().prepareSession(c,MATERIAL);if(published)f.store().publishSession(prepared);
            f.store().revokeSession(c.sessionRef(),c.expiresAt());assertEquals("REVOKED",f.held().get());
            assertTrue(f.ttl().get().compareTo(Duration.ofSeconds(90))<=0);
            assertThrows(EnterpriseException.class,()->f.store().readSession(c,prepared.ciphertextHash()));
            assertThrows(EnterpriseException.class,()->f.store().publishSession(prepared));assertEquals("REVOKED",f.held().get());
        }
    }

    @Test void expiredRevocationRemovesTheCopyWithoutExtendingStorage(){
        var f=fixture();f.held().set("old-envelope");f.store().revokeSession(UUID.randomUUID().toString(),Instant.now().minusSeconds(1));
        assertNull(f.held().get());verify(f.bucket(),never()).set(anyString(),any(Duration.class));
    }

    @Test void historicalTaskCopiesStillUseShortOneTimeConsumption() {
        var f = fixture();
        Instant storedExpiry = Instant.now().plusSeconds(25).truncatedTo(ChronoUnit.MICROS);
        var c = new GatewayCredentialDeliveryStore.Context(UUID.randomUUID().toString(), UUID.randomUUID().toString(),
            UUID.randomUUID().toString(), UUID.randomUUID().toString(), HASH, storedExpiry.plusNanos(999));
        String hash = f.store().publish(c, MATERIAL);
        var persisted = new GatewayCredentialDeliveryStore.Context(
            c.deliveryId(), c.credentialId(), c.sessionRef(), c.executionInstanceId(), HASH, storedExpiry);
        assertEquals(storedExpiry, c.expiresAt());
        char[] copy = f.store().take(persisted, hash);
        try { assertArrayEquals(MATERIAL, copy); assertNull(f.held().get()); }
        finally { Arrays.fill(copy, '\0'); }
        assertThrows(EnterpriseException.class, () -> f.store().take(c, hash));
        var tooLong = new GatewayCredentialDeliveryStore.Context(c.deliveryId(), c.credentialId(), c.sessionRef(), c.executionInstanceId(), HASH, Instant.now().plusSeconds(100));
        assertThrows(EnterpriseException.class, () -> f.store().publish(tooLong, MATERIAL));
    }
}
