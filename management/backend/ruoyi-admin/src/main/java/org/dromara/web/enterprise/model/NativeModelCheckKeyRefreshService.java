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

/** Reads an already claimed diagnostic Key from native /key/list; never issues or deletes one. */
@Service
@ConditionalOnProperty(name = "enterprise.enabled", havingValue = "true")
public final class NativeModelCheckKeyRefreshService {
    private final EnterpriseSessions sessions;
    private final NativeModelCheckReadService checks;
    private final NativeModelCheckKeyJournal keys;
    private final ObjectProvider<NativeV1AdminAdapter> nativeAdmin;

    public NativeModelCheckKeyRefreshService(EnterpriseSessions sessions, NativeModelCheckReadService checks,
                                             NativeModelCheckKeyJournal keys,
                                             ObjectProvider<NativeV1AdminAdapter> nativeAdmin) {
        this.sessions = sessions;
        this.checks = checks;
        this.keys = keys;
        this.nativeAdmin = nativeAdmin;
    }

    public NativeModelCheckReadService.View refresh(EnterpriseActor actor, String rawOperationId) {
        String operationId = AiJson.uuid(rawOperationId).toString();
        actor.requireAiAdmin();
        checks.read(actor, operationId);
        var journal = keys.get(operationId);
        if (journal.claimedAt() == null) throw new EnterpriseException("NATIVE_DIAGNOSTIC_KEY_NOT_CLAIMED", 409,
            "诊断 Key 尚未占用签发机会");
        var admin = nativeAdmin.getIfAvailable();
        if (admin == null) throw new EnterpriseException("NATIVE_MANAGEMENT_NOT_READY", 503,
            "原生管理读取尚未配置");
        String sessionRef = sessions.aiOriginReference();
        Optional<NativeV1AdminAdapter.DiagnosticKeyObservation> observation;
        try {
            observation = admin.observeDiagnostic(journal.original().diagnosticKey());
        } catch (RuntimeException nativeFailure) {
            keys.observeUnknownAsAdmin(requireSameAdmin(actor, sessionRef), sessionRef, operationId);
            return checks.read(actor, operationId);
        }
        keys.observeAsAdmin(requireSameAdmin(actor, sessionRef), sessionRef, operationId, observation);
        return checks.read(actor, operationId);
    }

    private EnterpriseActor requireSameAdmin(EnterpriseActor actor, String sessionRef) {
        var current = sessions.requireAiAdmin();
        if (!actor.equals(current)) throw new EnterpriseException("FORBIDDEN", 403,
            "诊断 Key 查回期间管理员会话已变更");
        var origin = sessions.requireAiOrigin(actor.userId(), actor.authVersion(), sessionRef);
        if (!actor.equals(origin)) throw new EnterpriseException("FORBIDDEN", 403,
            "诊断 Key 查回期间管理员会话已变更");
        return origin;
    }
}
