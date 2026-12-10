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

/** Explicit admin readback for a previously claimed diagnostic Key. */
@RestController
@SaIgnore
@RequestMapping("/enterprise/ai/native-model-checks")
@ConditionalOnProperty(name = "enterprise.enabled", havingValue = "true")
public final class NativeModelCheckKeyRefreshController {
    private final EnterpriseSessions sessions;
    private final NativeModelCheckKeyRefreshService refresh;

    public NativeModelCheckKeyRefreshController(EnterpriseSessions sessions, NativeModelCheckKeyRefreshService refresh) {
        this.sessions = sessions;
        this.refresh = refresh;
    }

    @PostMapping(value = "/{operationId}/key:refresh", headers = "X-Daswork-AI-Contract=LITELLM_NATIVE_V1")
    public R<NativeModelCheckReadService.View> refresh(@PathVariable String operationId) {
        AiJson.query(Set.of());
        return R.ok(refresh.refresh(sessions.requireAiAdmin(), operationId));
    }
}
