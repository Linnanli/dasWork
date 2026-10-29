package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.gateway.NativeV1AdminAdapter;
import org.dromara.web.enterprise.integration.AiOperationHandler;
import org.dromara.web.enterprise.integration.AiOperationService;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;

/** Revokes only the original acknowledged diagnostic Key; ambiguous delete results are observed, never resent. */
@Service
@ConditionalOnProperty(name = "enterprise.enabled", havingValue = "true")
public final class NativeModelCheckKeyCleanupWorker {
    public enum Outcome { NOT_REQUIRED, CONFIRMED, UNKNOWN }
    private final NativeModelCheckKeyJournal keys;
    private final NativeModelCheckKeyCleanupJournal cleanup;
    private final ObjectProvider<NativeV1AdminAdapter> nativeAdmin;

    public NativeModelCheckKeyCleanupWorker(NativeModelCheckKeyJournal keys,
                                            NativeModelCheckKeyCleanupJournal cleanup,
                                            ObjectProvider<NativeV1AdminAdapter> nativeAdmin) {
        this.keys = keys; this.cleanup = cleanup; this.nativeAdmin = nativeAdmin;
    }

    /** Caller must first close call authority; the PG claim independently verifies this and the current lease. */
    public Outcome cleanup(AiOperationService.Work work, AiOperationHandler.LeaseControl lease) {
        lease.requireCurrent();
        String operationId = work.operation().id();
        var original = keys.get(operationId);
        if (original.claimedAt() == null) return Outcome.NOT_REQUIRED;
        var admin = nativeAdmin.getIfAvailable();
        if (admin == null) return Outcome.UNKNOWN;
        var specification = original.original().diagnosticKey();
        try {
            var observed = admin.observeDiagnostic(specification);
            lease.requireCurrent();
            keys.observe(operationId, observed);
            // A missing alias without an original ACK cannot rule out a late generation result.
            if (original.acknowledgement() == null) return Outcome.UNKNOWN;
            if (observed.isEmpty()) return Outcome.CONFIRMED;
            String fingerprint = original.acknowledgement().fingerprint();
            if (!fingerprint.equals(observed.get().key().fingerprint())
                || !original.acknowledgement().nativeExpiresAt().equals(observed.get().key().expiresAt()))
                return Outcome.UNKNOWN;
            if (!cleanup.claim(work, lease, fingerprint)) return Outcome.UNKNOWN;
            lease.requireCurrent();
            // The immutable claim remains consumed if the process dies or this response is lost.
            boolean deleted = admin.deleteDiagnostic(specification, fingerprint);
            lease.requireCurrent();
            if (deleted) {
                keys.observe(operationId, java.util.Optional.empty());
                return Outcome.CONFIRMED;
            }
        } catch (RuntimeException uncertain) {
            // Lease loss must reach the outer worker; it cannot be recorded as a successful cleanup.
            lease.requireCurrent();
        }
        keys.observeUnknown(operationId);
        return Outcome.UNKNOWN;
    }
}
