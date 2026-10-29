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

/** Separate versioned history, leaving the existing subject synchronization DTO unchanged. */
@RestController @SaIgnore @RequestMapping("/enterprise/ai/grants/native-sync/authentication-failures")
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class NativeModelPermissionFailureReadController {
    private final EnterpriseSessions sessions;private final NativeModelPermissionFailureReadService reads;
    public NativeModelPermissionFailureReadController(EnterpriseSessions sessions,NativeModelPermissionFailureReadService reads){this.sessions=sessions;this.reads=reads;}
    @GetMapping
    public R<NativeModelPermissionFailureReadService.View> read(@RequestParam(defaultValue="1") int page,@RequestParam(defaultValue="20") int pageSize,HttpServletRequest request){
        var headers=Collections.list(request.getHeaders("X-Daswork-AI-Contract"));
        if(headers.size()!=1||!NativeV1Contracts.VERSION.equals(headers.getFirst()))throw new EnterpriseException("AI_CONTRACT_REQUIRED",400,"此查询需要明确的原生接口版本");
        AiJson.query(Set.of("page","pageSize"));return R.ok(reads.read(sessions.requireAiAdmin(),page,pageSize));
    }
}
