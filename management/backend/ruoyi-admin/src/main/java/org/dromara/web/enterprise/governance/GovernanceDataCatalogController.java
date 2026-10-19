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

/** Current Web AI administrators only; no write, file-path, customer body or Desktop authority endpoint. */
@RestController
@SaIgnore
@ConditionalOnProperty(name = "enterprise.enabled", havingValue = "true")
public class GovernanceDataCatalogController {
    private final EnterpriseSessions sessions;
    private final GovernanceDataCatalogService service;
    public GovernanceDataCatalogController(EnterpriseSessions sessions, GovernanceDataCatalogService service) { this.sessions = sessions; this.service = service; }
    @GetMapping("/enterprise/ai/governance/data-catalog")
    public R<GovernanceDataCatalog.View> current() {
        AiJson.query(Set.of()); return R.ok(service.current(sessions.requireAiAdmin()));
    }
    @RequestMapping(value = "/enterprise/ai/governance/data-catalog", method = {RequestMethod.POST, RequestMethod.PUT, RequestMethod.PATCH, RequestMethod.DELETE})
    public void rejectWrite(HttpServletResponse response) {
        response.setHeader("Allow", "GET, HEAD, OPTIONS");
        throw new EnterpriseException("METHOD_NOT_ALLOWED", 405, "目录仅支持读取");
    }
}
