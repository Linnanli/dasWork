package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.execution.NativeDiagnosticKeyDeliveryService;
import org.dromara.web.enterprise.gateway.NativeV1AdminAdapter;
import org.dromara.web.enterprise.gateway.NativeV1Contracts;
import org.dromara.web.enterprise.integration.AiContracts;
import org.dromara.web.enterprise.integration.AiOperationHandler;
import org.dromara.web.enterprise.integration.AiOperationService;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionSynchronizationManager;

/** Original generation callback owns material publication; subsequent work may only observe the original Key. */
@Service
@ConditionalOnProperty(name = "enterprise.enabled", havingValue = "true")
public final class NativeModelCheckKeyIssuanceService {
    private final NativeModelCheckKeyJournal keys;
    private final ObjectProvider<NativeV1AdminAdapter> nativeAdmin;
    private final ObjectProvider<NativeDiagnosticKeyDeliveryService> deliveries;

    public NativeModelCheckKeyIssuanceService(NativeModelCheckKeyJournal keys,
                                              ObjectProvider<NativeV1AdminAdapter> nativeAdmin,
                                              ObjectProvider<NativeDiagnosticKeyDeliveryService> deliveries) {
        this.keys = keys;
        this.nativeAdmin = nativeAdmin;
        this.deliveries = deliveries;
    }

    /** The caller owns operation scheduling. This service neither accepts checks nor grants production qualification. */
    public NativeModelCheckKeyJournal.Journal issue(AiOperationService.Work work,
                                                   AiOperationHandler.LeaseControl lease) {
        if (TransactionSynchronizationManager.isActualTransactionActive())
            throw new IllegalStateException("诊断 Key 签发必须独立提交");
        if (work == null || lease == null || work.operation() == null
            || work.operation().kind() != AiContracts.Kind.MODEL_CHECK
            || work.operation().executionBackend() != NativeV1Contracts.ExecutionBackend.LITELLM_DB_API)
            throw unavailable();
        lease.requireCurrent();
        String operationId = work.operation().id();
        var original = keys.get(operationId);
        if (!operationId.equals(original.original().operationId())) throw unavailable();
        var admin = nativeAdmin.getIfAvailable();
        if (admin == null) throw unavailable();
        if (original.claimedAt() == null) {
            if (work.operation().cancelRequested()) return original;
            if (work.operation().state() != AiContracts.State.RUNNING
                || work.operation().phase() != AiContracts.Phase.CHECK_DEPLOYING) throw unavailable();
            // Check both dependencies before consuming the single native generation opportunity.
            var delivery = deliveries.getIfAvailable();
            if (delivery == null) throw unavailable();
            var claimed = keys.claim(work, lease);
            if (claimed.isPresent()) {
                lease.requireCurrent();
                var claim = claimed.get();
                try {
                    admin.generateDiagnostic(claim.specification(), (metadata, material) -> {
                        // A late ACK remains a fact, even if cancellation or a newer lease closes publication.
                        keys.acknowledge(claim, metadata);
                        lease.requireCurrent();
                        var observed = admin.observeDiagnostic(claim.specification());
                        if (observed.isEmpty() || !metadata.equals(observed.get().key())) throw unavailable();
                        keys.observe(operationId, observed);
                        lease.requireCurrent();
                        delivery.publish(operationId, material);
                    });
                } catch (RuntimeException uncertain) {
                    // Lost generate/ACK/publication results never authorize another POST or another material copy.
                    keys.observeUnknown(operationId);
                }
            }
        }
        lease.requireCurrent();
        var retained = keys.get(operationId);
        if (retained.claimedAt() != null) {
            try {
                keys.observe(operationId, admin.observeDiagnostic(retained.original().diagnosticKey()));
            } catch (RuntimeException uncertain) {
                keys.observeUnknown(operationId);
            }
        }
        lease.requireCurrent();
        return keys.get(operationId);
    }

    private static EnterpriseException unavailable() {
        return new EnterpriseException("NATIVE_DIAGNOSTIC_ISSUANCE_UNAVAILABLE", 409,
            "诊断 Key 的原操作、签发通道或交付通道尚未就绪");
    }
}
