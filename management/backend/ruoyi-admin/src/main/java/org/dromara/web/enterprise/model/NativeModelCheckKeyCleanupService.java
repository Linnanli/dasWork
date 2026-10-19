package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.EnterpriseActor;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.gateway.NativeV1AdminAdapter;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;

import java.util.Optional;

/**
 * Explicit admin cleanup. The first delete POST consumes a durable claim. Later requests only
 * observe the original alias; an ambiguous or still-present Key remains UNKNOWN.
 */
@Service
@ConditionalOnProperty(name = "enterprise.enabled", havingValue = "true")
public final class NativeModelCheckKeyCleanupService {
    private final EnterpriseSessions sessions;
    private final NativeModelCheckReadService checks;
    private final NativeModelCheckKeyJournal keys;
    private final NativeModelCheckKeyCleanupJournal cleanup;
    private final ObjectProvider<NativeV1AdminAdapter> nativeAdmin;

    public NativeModelCheckKeyCleanupService(EnterpriseSessions sessions, NativeModelCheckReadService checks,
                                             NativeModelCheckKeyJournal keys,
                                             NativeModelCheckKeyCleanupJournal cleanup,
                                             ObjectProvider<NativeV1AdminAdapter> nativeAdmin) {
        this.sessions = sessions;
        this.checks = checks;
        this.keys = keys;
        this.cleanup = cleanup;
        this.nativeAdmin = nativeAdmin;
    }

    public NativeModelCheckReadService.View cleanup(EnterpriseActor actor, String rawOperationId) {
        String operationId = AiJson.uuid(rawOperationId).toString();
        actor.requireAiAdmin();
        checks.read(actor, operationId);
        var journal = keys.get(operationId);
        if (journal.claimedAt() == null) return checks.read(actor, operationId);
        var admin = nativeAdmin.getIfAvailable();
        if (admin == null) throw new EnterpriseException("NATIVE_MANAGEMENT_NOT_READY", 503,
            "原生管理读取尚未配置");
        String sessionRef = sessions.aiOriginReference();
        var specification = journal.original().diagnosticKey();
        Optional<NativeV1AdminAdapter.DiagnosticKeyObservation> observed;
        try {
            observed = admin.observeDiagnostic(specification);
        } catch (RuntimeException failure) {
            keys.observeUnknownAsAdmin(requireSameAdmin(actor, sessionRef), sessionRef, operationId);
            return checks.read(actor, operationId);
        }
        keys.observeAsAdmin(requireSameAdmin(actor, sessionRef), sessionRef, operationId, observed);
        if (observed.isEmpty()) return checks.read(actor, operationId);
        var acknowledgement = journal.acknowledgement();
        if (acknowledgement == null
            || !acknowledgement.fingerprint().equals(observed.get().key().fingerprint())
            || cleanup.claimedAt(operationId) != null) return checks.read(actor, operationId);
        if (!cleanup.claim(requireSameAdmin(actor, sessionRef), sessionRef, operationId,
            acknowledgement.fingerprint())) return checks.read(actor, operationId);
        boolean deleted;
        try {
            deleted = admin.deleteDiagnostic(specification, acknowledgement.fingerprint());
        } catch (RuntimeException failure) {
            // A lost response can follow a successful delete. Never issue another POST.
            keys.observeUnknownAsAdmin(requireSameAdmin(actor, sessionRef), sessionRef, operationId);
            return checks.read(actor, operationId);
        }
        if (deleted) keys.observeAsAdmin(requireSameAdmin(actor, sessionRef), sessionRef, operationId, Optional.empty());
        else keys.observeUnknownAsAdmin(requireSameAdmin(actor, sessionRef), sessionRef, operationId);
        return checks.read(actor, operationId);
    }

    private EnterpriseActor requireSameAdmin(EnterpriseActor actor, String sessionRef) {
        var current = sessions.requireAiAdmin();
        if (!actor.equals(current)) throw forbidden();
        var origin = sessions.requireAiOrigin(actor.userId(), actor.authVersion(), sessionRef);
        if (!actor.equals(origin)) throw forbidden();
        return origin;
    }

    private static EnterpriseException forbidden() {
        return new EnterpriseException("FORBIDDEN", 403, "诊断 Key 清理期间管理员会话已变更");
    }
}
