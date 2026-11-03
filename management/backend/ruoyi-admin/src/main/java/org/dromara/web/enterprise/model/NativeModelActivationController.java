package org.dromara.web.enterprise.model;

import cn.dev33.satoken.annotation.SaIgnore;
import org.dromara.common.core.domain.R;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.EnterpriseException;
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
    public NativeModelActivationController(EnterpriseSessions sessions) { this.sessions=sessions; }
    @PostMapping(value="/{id}/activate",headers="X-Daswork-AI-Contract=LITELLM_NATIVE_V1")
    public ResponseEntity<R<AiContracts.Accepted>> activate(@PathVariable String id,@RequestBody String body) {
        AiJson.query(Set.of());
        sessions.requireAiAdmin();throw legacyWriteClosed();
    }
    @PostMapping(value="/{id}/rollback",headers="X-Daswork-AI-Contract=LITELLM_NATIVE_V1")
    public ResponseEntity<R<AiContracts.Accepted>> rollback(@PathVariable String id,@RequestBody String body) {
        AiJson.query(Set.of());
        sessions.requireAiAdmin();throw legacyWriteClosed();
    }
    private static EnterpriseException legacyWriteClosed() {
        return new EnterpriseException("LEGACY_MODEL_ACTIVATION_RETIRED",410,"历史报告激活与回退已停止，请使用当前配置启用入口");
    }
}
