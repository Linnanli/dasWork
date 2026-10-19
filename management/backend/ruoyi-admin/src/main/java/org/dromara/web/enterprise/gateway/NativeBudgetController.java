package org.dromara.web.enterprise.gateway;

import cn.dev33.satoken.annotation.SaIgnore;
import jakarta.servlet.http.HttpServletRequest;
import org.dromara.common.core.domain.R;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.web.bind.annotation.*;
import java.util.Set;

/** Explicit method/header boundary; other A04 endpoints retain enterprise-admin authority. */
@RestController @SaIgnore
@RequestMapping(value="/enterprise/ai/budgets",headers="X-Daswork-AI-Contract=LITELLM_NATIVE_V1")
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class NativeBudgetController {
    private final EnterpriseSessions sessions;private final NativeBudgetQueryService budgets;
    public NativeBudgetController(EnterpriseSessions sessions,NativeBudgetQueryService budgets){this.sessions=sessions;this.budgets=budgets;}
    @GetMapping("/effective") public R<NativeBudgetContracts.View> effective(HttpServletRequest request,
        @RequestParam NativeBudgetContracts.SubjectType subjectType,@RequestParam String subjectId){
        var actor=sessions.requireActor();actor.requireAiBudgetRead();
        var parameters=request.getParameterMap();
        if(parameters.keySet().stream().anyMatch(Set.of("period","startDate","endDate")::contains))
            throw new EnterpriseException("UNSUPPORTED_FILTER",422,"\u9884\u7b97\u53ea\u652f\u6301\u67e5\u8be2\u5f53\u524d\u5468\u671f");
        AiJson.query(Set.of("subjectType","subjectId"));
        if(parameters.values().stream().anyMatch(values->values.length!=1))throw AiJson.invalid();
        return R.ok(budgets.read(actor,subjectType,AiJson.version(subjectId,false)));
    }
}
