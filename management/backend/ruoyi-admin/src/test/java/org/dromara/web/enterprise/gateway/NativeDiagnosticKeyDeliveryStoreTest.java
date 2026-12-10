package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseException;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.redisson.api.RBucket;
import org.redisson.api.RedissonClient;
import org.redisson.client.codec.StringCodec;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.Arrays;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicReference;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class NativeDiagnosticKeyDeliveryStoreTest {
    @AfterEach void clearTransaction() {
        TransactionSynchronizationManager.setActualTransactionActive(false);
    }

    @SuppressWarnings("unchecked")
    private static Fixture fixture() {
        RedissonClient redis = mock(RedissonClient.class);
        RBucket<String> bucket = mock(RBucket.class);
        AtomicReference<String> held = new AtomicReference<>();
        when(redis.<String>getBucket(anyString(), eq(StringCodec.INSTANCE))).thenReturn(bucket);
        when(bucket.setIfAbsent(anyString(), any(Duration.class))).thenAnswer(call ->
            held.compareAndSet(null, call.getArgument(0)));
        when(bucket.getAndDelete()).thenAnswer(call -> held.getAndSet(null));
        return new Fixture(new NativeDiagnosticKeyDeliveryStore(redis, new byte[32]), held);
    }

    private record Fixture(NativeDiagnosticKeyDeliveryStore store, AtomicReference<String> held) { }

    private static NativeDiagnosticKeyDeliveryStore.Context context(char[] material) {
        String fingerprint = org.dromara.web.enterprise.integration.AiContentHash.sha256(new String(material).getBytes(StandardCharsets.US_ASCII));
        return new NativeDiagnosticKeyDeliveryStore.Context(UUID.randomUUID().toString(),
            UUID.randomUUID().toString(), fingerprint, Instant.now().plusSeconds(25));
    }

    @Test void encryptedCopyIsBoundToOriginalOperationAndConsumedOnce() {
        var fixture = fixture();
        char[] material = "sk-abcdefghijklmnopqrstuvwxyz0123456789".toCharArray();
        var original = context(material);
        String ciphertextHash = fixture.store().publish(original, material);
        assertFalse(fixture.held().get().contains("sk-"));
        assertThrows(EnterpriseException.class, () -> fixture.store().publish(original, material));
        char[] received = fixture.store().take(original, ciphertextHash);
        try {
            assertArrayEquals(material, received);
            assertNull(fixture.held().get());
            assertThrows(EnterpriseException.class, () -> fixture.store().take(original, ciphertextHash));
        } finally {
            Arrays.fill(received, '\0');
            Arrays.fill(material, '\0');
        }
    }

    @Test void mismatchedContextDestroysCopyWithoutReplayingMaterial() {
        var fixture = fixture();
        char[] material = "sk-abcdefghijklmnopqrstuvwxyz0123456789".toCharArray();
        try {
            var original = context(material);
            String ciphertextHash = fixture.store().publish(original, material);
            var other = new NativeDiagnosticKeyDeliveryStore.Context(original.operationId(),
                UUID.randomUUID().toString(), original.fingerprint(), original.expiresAt());
            assertThrows(EnterpriseException.class, () -> fixture.store().take(other, ciphertextHash));
            assertNull(fixture.held().get());
            assertThrows(EnterpriseException.class, () -> fixture.store().take(original, ciphertextHash));
        } finally {
            Arrays.fill(material, '\0');
        }
    }

    @Test void publicationRequiresExactFingerprintAndNoActivePgTransaction() {
        var fixture = fixture();
        char[] material = "sk-abcdefghijklmnopqrstuvwxyz0123456789".toCharArray();
        try {
            var original = context(material);
            var mismatched = new NativeDiagnosticKeyDeliveryStore.Context(original.operationId(),
                original.checkId(), "f".repeat(64), original.expiresAt());
            assertThrows(EnterpriseException.class, () -> fixture.store().publish(mismatched, material));
            assertNull(fixture.held().get());
            TransactionSynchronizationManager.setActualTransactionActive(true);
            assertThrows(IllegalStateException.class, () -> fixture.store().publish(original, material));
            assertNull(fixture.held().get());
        } finally {
            Arrays.fill(material, '\0');
        }
    }

    @Test void preparingCiphertextDoesNotPublishBeforeThePgReservation() {
        var fixture = fixture();
        char[] material = "sk-abcdefghijklmnopqrstuvwxyz0123456789".toCharArray();
        try {
            var original = context(material);
            var prepared = fixture.store().prepare(original, material);
            assertNull(fixture.held().get());
            assertFalse(prepared.toString().contains("sk-"));
            fixture.store().publish(prepared);
            char[] received = fixture.store().take(original, prepared.ciphertextHash());
            try { assertArrayEquals(material, received); }
            finally { Arrays.fill(received, '\0'); }
        } finally { Arrays.fill(material, '\0'); }
    }
}
