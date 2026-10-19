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

/** Explicit AI-admin native spend readback; no model call, Key write or qualification action. */
@RestController
@SaIgnore
@RequestMapping("/enterprise/ai/native-model-checks")
@ConditionalOnProperty(name = "enterprise.enabled", havingValue = "true")
public final class NativeModelCheckSpendLogReadController {
    private final EnterpriseSessions sessions;
    private final NativeModelCheckSpendLogReadService spend;

    public NativeModelCheckSpendLogReadController(EnterpriseSessions sessions,
                                                  NativeModelCheckSpendLogReadService spend) {
        this.sessions = sessions;
        this.spend = spend;
    }

    @PostMapping(value = "/{operationId}/calls/{caseId}/spend:refresh",
                 headers = "X-Daswork-AI-Contract=LITELLM_NATIVE_V1")
    public R<NativeModelCheckSpendLogReadService.Observation> refresh(@PathVariable String operationId,
                                                                       @PathVariable String caseId) {
        AiJson.query(Set.of());
        return R.ok(spend.refresh(sessions.requireAiAdmin(), operationId, caseId));
    }
}
