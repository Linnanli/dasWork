package org.dromara.web.enterprise.gateway;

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

/** Selected-task Key diagnostics for current enterprise Web administrators only. No credential action is exposed. */
@RestController
@SaIgnore
@RequestMapping("/enterprise/ai/tasks/{taskId}/execution-keys")
@ConditionalOnProperty(name = "enterprise.enabled", havingValue = "true")
public final class NativeTaskKeyDiagnosticController {
    private final EnterpriseSessions sessions;
    private final NativeTaskKeyDiagnosticService diagnostics;
    public NativeTaskKeyDiagnosticController(EnterpriseSessions sessions, NativeTaskKeyDiagnosticService diagnostics) {
        this.sessions = sessions;
        this.diagnostics = diagnostics;
    }
    @GetMapping(headers = "X-Daswork-AI-Contract=LITELLM_NATIVE_V1")
    public R<AiContracts.Page<NativeTaskKeyDiagnosticService.Summary>> list(@PathVariable String taskId,
        @RequestParam(required = false) String generation, @RequestParam(defaultValue = "1") int page,
        @RequestParam(defaultValue = "20") int pageSize) {
        AiJson.query(Set.of("generation", "page", "pageSize"));
        return R.ok(diagnostics.list(sessions.requireAiAdmin(), taskId, generation, page, pageSize));
    }
    @GetMapping(value = "/{credentialId}", headers = "X-Daswork-AI-Contract=LITELLM_NATIVE_V1")
    public R<NativeTaskKeyDiagnosticService.View> read(@PathVariable String taskId, @PathVariable String credentialId) {
        AiJson.query(Set.of());
        return R.ok(diagnostics.read(sessions.requireAiAdmin(), taskId, credentialId));
    }
}
