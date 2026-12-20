package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.time.Clock;
import java.time.Instant;
import java.util.Arrays;
import java.util.Objects;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.BiFunction;

/** Session-only issuance and repeated delivery. It never grants a model request or creates a replacement Key. */
public final class NativeSessionKeyService {
    private static final Logger LOG = LoggerFactory.getLogger(NativeSessionKeyService.class);
    public enum State { READY, PENDING, UNAVAILABLE, EXPIRED }
    public record Status(String contract, State state, Instant expiresAt, String reasonCode) { }

    private final NativeSessionKeyRepository repository;
    private final NativeV1AdminAdapter api;
    private final GatewayCredentialDeliveryStore copies;
    private final BiFunction<EnterpriseSessions.DesktopOrigin, Long, NativeSessionKeyContract.Specification> planner;
    private final NativeSessionAccessService access;
    private final Clock clock;

    public NativeSessionKeyService(NativeSessionKeyRepository repository, NativeV1AdminAdapter api,
                                   GatewayCredentialDeliveryStore copies,
                                   BiFunction<EnterpriseSessions.DesktopOrigin, Long, NativeSessionKeyContract.Specification> planner,
                                   NativeSessionAccessService access, Clock clock) {
        this.repository = Objects.requireNonNull(repository);
        this.api = Objects.requireNonNull(api);
        this.copies = Objects.requireNonNull(copies);
        this.planner = Objects.requireNonNull(planner);
        this.access = Objects.requireNonNull(access);
        this.clock = Objects.requireNonNull(clock);
    }

    /** Consumer runs only after the authorization commit. Its temporary char[] is erased on return, including on failure. */
    public Status deliver(EnterpriseSessions.DesktopOrigin origin, LiteLlmAdminAdapter.KeyConsumer consumer) {
        external(); Objects.requireNonNull(consumer);
        var creation = repository.planCreation(origin, planner);
        if (creation.isPresent()) {
            try {
                access.prepareCreation(origin, creation.get());
            } catch (EnterpriseException failure) {
                logFailure(origin, "PREPARE_MEMBER_ACCESS", failure);
                return status(State.PENDING, null, failure.code());
            }
        }
        NativeSessionKeyRepository.Claim claim;
        try {
            claim = repository.claim(origin, (current, duration) -> {
                var fresh = planner.apply(current, duration);
                if (creation.isEmpty() || !creation.get().equals(fresh))
                    throw new EnterpriseException("SESSION_KEY_ACCESS_PENDING", 409, "会话 Key 签发前授权已改变");
                return fresh;
            });
        } catch (EnterpriseException failure) {
            if (!"SESSION_KEY_ACCESS_PENDING".equals(failure.code())) throw failure;
            return status(State.PENDING, null, failure.code());
        }
        String failureCode = null;
        if (claim.send()) {
            var checkpoint = new AtomicReference<>("CREATE_NATIVE_KEY");
            try {
                api.generateSession(claim.association().specification(), (metadata, material) -> {
                    checkpoint.set("RECORD_NATIVE_KEY");
                    var nativeKey = repository.observe(origin.reference(), metadata).nativeKey();
                    repository.requireLive(origin);
                    checkpoint.set("PREPARE_DELIVERY");
                    var prepared = copies.prepareSession(context(origin, nativeKey), material);
                    checkpoint.set("RESERVE_DELIVERY");
                    repository.reserveDelivery(origin, nativeKey, prepared.ciphertextHash());
                    checkpoint.set("PUBLISH_DELIVERY");
                    copies.publishSession(prepared);
                });
            } catch (EnterpriseException failure) {
                if (failure.status() == 401 || failure.status() == 403) throw failure;
                logFailure(origin, checkpoint.get(), failure);
                failureCode = failure.code();
            }
        }
        var association = repository.read(origin).orElseThrow(NativeSessionKeyService::missing);
        if (association.nativeKey() == null) {
            // An absent alias cannot prove that a claimed request is no longer in flight. Never resend it.
            try {
                var found = api.lookupSession(association.specification());
                if (found.isPresent()) association = repository.observe(origin.reference(), found.get());
            } catch (EnterpriseException failure) {
                logFailure(origin, "LOOKUP_ORIGINAL_KEY", failure);
                failureCode = failure.code();
            }
            repository.requireLive(origin);
        }
        if (association.nativeKey() == null)
            return status(State.PENDING, null, failureCode == null ? "SESSION_KEY_CREATE_RESULT_UNKNOWN" : failureCode);
        return readKnown(origin, association, consumer, claim.send());
    }

    /** Read-only status checks the original copy, never creates a Key and never returns its material. */
    public Status status(EnterpriseSessions.DesktopOrigin origin) {
        return useExisting(origin, (metadata, material) -> { });
    }

    Status useExisting(EnterpriseSessions.DesktopOrigin origin, LiteLlmAdminAdapter.KeyConsumer consumer) {
        external();
        var association = repository.read(origin);
        if (association.isEmpty()) return status(State.UNAVAILABLE, null, "SESSION_KEY_NOT_CREATED");
        if (association.get().nativeKey() == null) return status(State.PENDING, null, "SESSION_KEY_CREATE_RESULT_UNKNOWN");
        return readKnown(origin, association.get(), consumer, false);
    }

    private Status readKnown(EnterpriseSessions.DesktopOrigin origin, NativeSessionKeyRepository.Association association,
                             LiteLlmAdminAdapter.KeyConsumer consumer, boolean originalCreate) {
        var metadata = association.nativeKey();
        if (!metadata.expiresAt().isAfter(clock.instant())) return status(State.EXPIRED, metadata.expiresAt(), "SESSION_KEY_EXPIRED");
        if (association.deliveryHash() == null) return status(State.UNAVAILABLE, metadata.expiresAt(), "SESSION_KEY_SECRET_UNAVAILABLE");
        char[] material;
        try { material = copies.readSession(context(origin, metadata), association.deliveryHash()); }
        catch (EnterpriseException unavailable) {
            logFailure(origin, "READ_DELIVERY", unavailable);
            repository.requireLive(origin);
            return status(State.UNAVAILABLE, metadata.expiresAt(), unavailable.code());
        }
        try {
            boolean authorized;
            try {
                authorized = repository.commitDelivery(origin, association, planner);
                if (!authorized && originalCreate) {
                    access.completeLateCreation(origin);
                    authorized = repository.commitDelivery(origin, association, planner);
                }
            } catch (EnterpriseException failure) {
                if (failure.status() == 401 || failure.status() == 403) throw failure;
                logFailure(origin, "COMMIT_DELIVERY", failure);
                return status(State.PENDING, metadata.expiresAt(), failure.code());
            }
            if (!authorized) return status(State.PENDING, metadata.expiresAt(), "SESSION_KEY_ACCESS_PENDING");
            if (!metadata.expiresAt().isAfter(clock.instant())) return status(State.EXPIRED, metadata.expiresAt(), "SESSION_KEY_EXPIRED");
            consumer.accept(metadata, material);
            return status(State.READY, metadata.expiresAt(), null);
        } finally { Arrays.fill(material, '\0'); }
    }

    private static GatewayCredentialDeliveryStore.SessionContext context(EnterpriseSessions.DesktopOrigin origin, LiteLlmAdminAdapter.NativeKey key) {
        return new GatewayCredentialDeliveryStore.SessionContext(origin.reference(), key.fingerprint(), key.expiresAt(), origin.expiresAt());
    }
    private static Status status(State state, Instant expires, String reason) {
        return new Status(NativeSessionKeyContract.VERSION, state, expires, reason);
    }
    private static void logFailure(EnterpriseSessions.DesktopOrigin origin, String checkpoint, EnterpriseException failure) {
        LOG.warn("Session Key checkpoint={} sessionRef={} code={}", checkpoint, origin.reference(), failure.code());
    }
    private static EnterpriseException missing() {
        return new EnterpriseException("SESSION_KEY_ASSOCIATION_CONFLICT", 409, "会话 Key 原关联无法核对");
    }
    private static void external() {
        if (TransactionSynchronizationManager.isActualTransactionActive())
            throw new IllegalStateException("Session Key orchestration must run outside PG transactions");
    }
}
