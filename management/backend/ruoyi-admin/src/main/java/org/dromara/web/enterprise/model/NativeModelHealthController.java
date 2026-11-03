package org.dromara.web.enterprise.model;

import cn.dev33.satoken.annotation.SaIgnore;
import org.dromara.common.core.domain.R;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.web.bind.annotation.*;
import java.util.Set;

/** Only normal Web administrators can send or observe this business-scoped check. */
@RestController @SaIgnore
@RequestMapping("/enterprise/ai/models/{id}/configuration/health")
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class NativeModelHealthController {
    private final EnterpriseSessions sessions;private final NativeModelHealthService service;private final AiJson json;
    public NativeModelHealthController(EnterpriseSessions sessions,NativeModelHealthService service,AiJson json){this.sessions=sessions;this.service=service;this.json=json;}
    @PostMapping(headers="X-Daswork-AI-Contract=LITELLM_NATIVE_V1")
    public R<NativeModelHealthService.View> check(@PathVariable String id,@RequestBody String body){
        AiJson.query(Set.of());var actor=sessions.requireAiAdmin();
        return R.ok(service.check(actor,sessions.aiOriginReference(),id,json.read(body,NativeModelHealthService.Check.class)));
    }
    @GetMapping(headers="X-Daswork-AI-Contract=LITELLM_NATIVE_V1")
    public R<NativeModelHealthService.View> current(@PathVariable String id,@RequestParam(required=false) String commandId){
        AiJson.query(Set.of("commandId"));return R.ok(service.current(sessions.requireAiAdmin(),id,commandId));
    }
}
