package org.dromara.web.enterprise.model;

import cn.dev33.satoken.annotation.SaIgnore;
import org.dromara.common.core.domain.R;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.integration.AiContracts;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.Set;

/** Native opt-in check command; the response carries only the durable original operation identity. */
@RestController
@SaIgnore
@RequestMapping("/enterprise/ai/models")
@ConditionalOnProperty(name = "enterprise.enabled", havingValue = "true")
public final class NativeModelCheckCommandController {
    private final EnterpriseSessions sessions;
    private final NativeModelCheckCommandService checks;
    private final AiJson json;

    public NativeModelCheckCommandController(EnterpriseSessions sessions, NativeModelCheckCommandService checks, AiJson json) {
        this.sessions = sessions; this.checks = checks; this.json = json;
    }

    @PostMapping(value = "/{modelId}/checks", headers = "X-Daswork-AI-Contract=LITELLM_NATIVE_V1")
    public ResponseEntity<R<AiContracts.Accepted>> start(@PathVariable String modelId, @RequestBody String body) {
        AiJson.query(Set.of());
        var actor = sessions.requireAiAdmin();
        return ResponseEntity.status(202).body(R.ok(checks.start(actor, sessions.aiOriginReference(), modelId,
            json.read(body, NativeModelCheckCommandService.Request.class))));
    }
}
