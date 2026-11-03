package org.dromara.web.enterprise.model;

import cn.dev33.satoken.annotation.SaIgnore;
import org.dromara.common.core.domain.R;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.web.bind.annotation.*;
import java.util.Set;

@RestController @SaIgnore
@RequestMapping("/enterprise/ai/models/{id}/configuration/enable")
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class NativeCurrentModelActivationController {
    private final EnterpriseSessions sessions;private final NativeCurrentModelActivationService service;private final AiJson json;
    public NativeCurrentModelActivationController(EnterpriseSessions sessions,NativeCurrentModelActivationService service,AiJson json){this.sessions=sessions;this.service=service;this.json=json;}
    @PostMapping(headers="X-Daswork-AI-Contract=LITELLM_NATIVE_V1")
    public R<NativeCurrentModelActivationService.View> enable(@PathVariable String id,@RequestBody String body){
        AiJson.query(Set.of());var actor=sessions.requireAiAdmin();return R.ok(service.enable(actor,sessions.aiOriginReference(),id,json.read(body,NativeCurrentModelActivationService.Enable.class)));
    }
    @GetMapping(headers="X-Daswork-AI-Contract=LITELLM_NATIVE_V1")
    public R<NativeCurrentModelActivationService.View> current(@PathVariable String id,@RequestParam String commandId){
        AiJson.query(Set.of("commandId"));return R.ok(service.current(sessions.requireAiAdmin(),id,commandId));
    }
}
