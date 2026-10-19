package org.dromara.web.enterprise.model;

import cn.dev33.satoken.annotation.SaIgnore;
import org.dromara.common.core.domain.R;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.Set;

/** Admin-only, fingerprint-bound diagnostic Key cleanup. */
@RestController
@SaIgnore
@RequestMapping("/enterprise/ai/native-model-checks")
@ConditionalOnProperty(name = "enterprise.enabled", havingValue = "true")
public final class NativeModelCheckKeyCleanupController {
    private final EnterpriseSessions sessions;
    private final NativeModelCheckKeyCleanupService cleanup;

    public NativeModelCheckKeyCleanupController(EnterpriseSessions sessions, NativeModelCheckKeyCleanupService cleanup) {
        this.sessions = sessions;
        this.cleanup = cleanup;
    }

    @PostMapping(value = "/{operationId}/key:cleanup", headers = "X-Daswork-AI-Contract=LITELLM_NATIVE_V1")
    public R<NativeModelCheckReadService.View> cleanup(@PathVariable String operationId) {
        AiJson.query(Set.of());
        return R.ok(cleanup.cleanup(sessions.requireAiAdmin(), operationId));
    }
}
