package org.dromara.web.enterprise.model;

import cn.dev33.satoken.annotation.SaIgnore;
import org.dromara.common.core.domain.R;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.integration.AiContracts;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.Set;

/** Original, redacted operation facts; the endpoint has no diagnostic execution action. */
@RestController
@SaIgnore
@RequestMapping("/enterprise/ai/native-model-checks")
@ConditionalOnProperty(name = "enterprise.enabled", havingValue = "true")
public final class NativeModelCheckReadController {
    private final EnterpriseSessions sessions;
    private final NativeModelCheckReadService checks;

    public NativeModelCheckReadController(EnterpriseSessions sessions, NativeModelCheckReadService checks) {
        this.sessions = sessions;
        this.checks = checks;
    }

    @GetMapping(value = "/{operationId}", headers = "X-Daswork-AI-Contract=LITELLM_NATIVE_V1")
    public R<NativeModelCheckReadService.View> get(@PathVariable String operationId) {
        AiJson.query(Set.of());
        return R.ok(checks.read(sessions.requireAiAdmin(), operationId));
    }

    @GetMapping(value = "/{operationId}/execution-key", headers = "X-Daswork-AI-Contract=LITELLM_NATIVE_V1")
    public R<NativeModelCheckKeyDiagnostic.View> executionKey(@PathVariable String operationId) {
        AiJson.query(Set.of());
        return R.ok(checks.executionKey(sessions.requireAiAdmin(), operationId));
    }

    @GetMapping(value = "/by-check-id/{checkId}", headers = "X-Daswork-AI-Contract=LITELLM_NATIVE_V1")
    public R<NativeModelCheckReadService.View> byCheckId(@PathVariable String checkId) {
        AiJson.query(Set.of());
        return R.ok(checks.byCheckId(sessions.requireAiAdmin(), checkId));
    }

    @GetMapping(value = "/by-model/{modelId}", headers = "X-Daswork-AI-Contract=LITELLM_NATIVE_V1")
    public R<AiContracts.Page<NativeModelCheckReadService.View>> list(@PathVariable String modelId,
                                                                        @RequestParam(defaultValue = "1") int page,
                                                                        @RequestParam(defaultValue = "20") int pageSize) {
        AiJson.query(Set.of("page", "pageSize"));
        return R.ok(checks.list(sessions.requireAiAdmin(), modelId, page, pageSize));
    }
}
