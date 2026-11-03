package org.dromara.web.enterprise.gateway;

import cn.dev33.satoken.annotation.SaIgnore;
import jakarta.servlet.http.HttpServletRequest;
import org.dromara.common.core.domain.R;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.web.bind.annotation.*;
import java.util.Set;

@SaIgnore @RestController
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
@RequestMapping(value="/enterprise/ai/usage/departments",headers="X-Daswork-AI-Contract=LITELLM_NATIVE_DEPARTMENT_USAGE_V1")
public final class NativeDepartmentUsageController {
    private final EnterpriseSessions sessions;private final NativeDepartmentUsageReadService reads;
    public NativeDepartmentUsageController(EnterpriseSessions sessions,NativeDepartmentUsageReadService reads){this.sessions=sessions;this.reads=reads;}
    @GetMapping("/{departmentId}") public R<NativeDepartmentUsageContracts.View> read(HttpServletRequest request,
        @PathVariable String departmentId,@RequestParam String startDate,@RequestParam String endDate){
        AiJson.query(Set.of("startDate","endDate"));
        if(request.getParameterMap().values().stream().anyMatch(v->v.length!=1))throw AiJson.invalid();
        return R.ok(reads.read(sessions.requireActor(),AiJson.version(departmentId,false),new NativeUsageContracts.Range(startDate,endDate)));
    }
}
