package org.dromara.web.enterprise.governance;

import cn.dev33.satoken.annotation.SaIgnore;
import org.dromara.common.core.domain.R;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.web.bind.annotation.*;
import java.util.Set;
import static org.dromara.web.enterprise.governance.GovernanceLoadContracts.*;

/** Enterprise gate plus current Desktop/admin audience checks; no caller-selected actor or session is accepted. */
@RestController
@SaIgnore
@ConditionalOnProperty(name = "enterprise.enabled", havingValue = "true")
public class GovernanceLoadController {
    private final EnterpriseSessions sessions; private final GovernanceLoadCodec codec; private final GovernanceLoadService service;
    public GovernanceLoadController(EnterpriseSessions sessions, GovernanceLoadCodec codec, GovernanceLoadService service) { this.sessions = sessions; this.codec = codec; this.service = service; }
    @PostMapping("/desktop/ai/governance/load-reports")
    public R<Receipt> report(@RequestBody String body) { AiJson.query(Set.of()); var actor = sessions.requireDesktop(); return R.ok(service.report(actor, sessions.desktopOriginReference(), codec.read(body))); }
    @GetMapping("/enterprise/ai/governance/load-reports")
    public R<Reports> list(@RequestParam(defaultValue = "1") int page, @RequestParam(name = "pageSize", defaultValue = "20") int size) { AiJson.query(Set.of("page", "pageSize")); return R.ok(service.list(sessions.requireAiAdmin(), page, size)); }
}
