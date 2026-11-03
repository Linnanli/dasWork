package org.dromara.web.enterprise.model;

import cn.dev33.satoken.annotation.SaIgnore;
import org.dromara.common.core.domain.R;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.web.bind.annotation.*;
import java.util.Set;

/** Provider enable is an authenticated business action, independent from activating its models. */
@RestController
@RequestMapping("/enterprise/ai/providers/{id}")
@SaIgnore
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public class NativeProviderActivationController {
    private final EnterpriseSessions sessions;private final NativeProviderActivationService service;private final AiJson json;
    public NativeProviderActivationController(EnterpriseSessions sessions,NativeProviderActivationService service,AiJson json){this.sessions=sessions;this.service=service;this.json=json;}
    @PostMapping(value="/enable",headers="X-Daswork-AI-Contract=LITELLM_NATIVE_V1")
    public R<NativeProviderActivationService.View> enable(@PathVariable String id,@RequestBody String body){
        AiJson.query(Set.of());var actor=sessions.requireAiAdmin();return R.ok(service.enable(actor,sessions.aiOriginReference(),id,json.read(body,NativeProviderActivationService.Enable.class)));
    }
}
