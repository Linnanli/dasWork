package org.dromara.web.enterprise.governance;

import cn.dev33.satoken.annotation.SaIgnore;
import jakarta.servlet.http.HttpServletResponse;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.common.core.domain.R;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.web.bind.annotation.*;
import java.util.Set;

/** Read-only measured ranges for current Web AI administrators; this endpoint cannot configure or qualify a runtime. */
@RestController
@SaIgnore
@ConditionalOnProperty(name = "enterprise.enabled", havingValue = "true")
public class GovernanceExecutionLimitsController {
    private final EnterpriseSessions sessions;
    private final GovernanceExecutionLimitsService service;
    public GovernanceExecutionLimitsController(EnterpriseSessions sessions, GovernanceExecutionLimitsService service) { this.sessions = sessions; this.service = service; }
    @GetMapping("/enterprise/ai/governance/execution-limits")
    public R<GovernanceExecutionLimits.View> current() {
        AiJson.query(Set.of()); return R.ok(service.current(sessions.requireAiAdmin()));
    }
    @RequestMapping(value = "/enterprise/ai/governance/execution-limits", method = {RequestMethod.POST, RequestMethod.PUT, RequestMethod.PATCH, RequestMethod.DELETE})
    public void rejectWrite(HttpServletResponse response) {
        response.setHeader("Allow", "GET, HEAD, OPTIONS");
        throw new EnterpriseException("METHOD_NOT_ALLOWED", 405, "执行限额范围仅支持读取");
    }
}
