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

/** Native contract only; existing identity gates continue to require a normal administrator Web origin. */
@RestController
@SaIgnore
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
@RequestMapping("/enterprise/ai/models")
public final class NativeModelActivationController {
    private final EnterpriseSessions sessions;
    private final NativeModelActivationService activations;
    private final AiJson json;
    public NativeModelActivationController(EnterpriseSessions sessions,NativeModelActivationService activations,AiJson json) {
        this.sessions=sessions;this.activations=activations;this.json=json;
    }
    @PostMapping(value="/{id}/activate",headers="X-Daswork-AI-Contract=LITELLM_NATIVE_V1")
    public ResponseEntity<R<AiContracts.Accepted>> activate(@PathVariable String id,@RequestBody String body) {
        AiJson.query(Set.of());
        return ResponseEntity.accepted().body(R.ok(activations.activate(sessions.requireAiAdmin(),sessions.aiOriginReference(),id,
            json.read(body,NativeModelActivationService.Request.class))));
    }
    @PostMapping(value="/{id}/rollback",headers="X-Daswork-AI-Contract=LITELLM_NATIVE_V1")
    public ResponseEntity<R<AiContracts.Accepted>> rollback(@PathVariable String id,@RequestBody String body) {
        AiJson.query(Set.of());
        return ResponseEntity.accepted().body(R.ok(activations.rollback(sessions.requireAiAdmin(),sessions.aiOriginReference(),id,
            json.read(body,NativeModelActivationService.Request.class))));
    }
}
