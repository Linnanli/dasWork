package org.dromara.web.enterprise.model;

import cn.dev33.satoken.annotation.SaIgnore;
import org.dromara.common.core.domain.R;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.web.bind.annotation.*;
import java.util.Set;

@RestController @SaIgnore
@RequestMapping("/enterprise/ai/models/{id}/configuration/qualification")
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class NativeCurrentModelQualificationController {
    private final EnterpriseSessions sessions;private final NativeCurrentModelQualificationService service;
    public NativeCurrentModelQualificationController(EnterpriseSessions sessions,NativeCurrentModelQualificationService service){this.sessions=sessions;this.service=service;}
    @GetMapping(headers="X-Daswork-AI-Contract=LITELLM_NATIVE_V1")
    public R<NativeCurrentModelQualificationService.View> current(@PathVariable String id){
        AiJson.query(Set.of());return R.ok(service.current(sessions.requireAiAdmin(),id));
    }
}
