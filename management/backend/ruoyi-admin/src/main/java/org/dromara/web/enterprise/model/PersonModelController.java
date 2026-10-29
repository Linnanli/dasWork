package org.dromara.web.enterprise.model;

import cn.dev33.satoken.annotation.SaIgnore;
import jakarta.servlet.http.HttpServletRequest;
import org.dromara.common.core.domain.R;
import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.gateway.NativeV1Contracts;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.web.bind.annotation.*;
import java.util.Collections;
import java.util.Set;

/** Read-only personnel route; A04 configuration endpoints remain enterprise-admin only. */
@RestController @SaIgnore
@RequestMapping("/enterprise/people")
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class PersonModelController {
    private final EnterpriseSessions sessions;private final PersonModelQueryService models;
    public PersonModelController(EnterpriseSessions sessions,PersonModelQueryService models){this.sessions=sessions;this.models=models;}
    @GetMapping("/{id}/models") public R<PersonModelContracts.View> models(@PathVariable String id,HttpServletRequest request) {
        var headers=Collections.list(request.getHeaders("X-Daswork-AI-Contract"));
        if(headers.size()!=1||!NativeV1Contracts.VERSION.equals(headers.getFirst()))
            throw new EnterpriseException("AI_CONTRACT_REQUIRED",400,"此查询需要明确的原生接口版本");
        AiJson.query(Set.of());
        return R.ok(models.read(sessions.requireActor(),id));
    }
}
