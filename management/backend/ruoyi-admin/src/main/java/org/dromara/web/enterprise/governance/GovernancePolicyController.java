package org.dromara.web.enterprise.governance;

import cn.dev33.satoken.annotation.SaIgnore;
import org.dromara.common.core.domain.R;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.integration.AiJson;
import org.dromara.web.enterprise.integration.AiContracts.Page;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.web.bind.annotation.*;
import java.util.Set;
import static org.dromara.web.enterprise.governance.GovernanceContracts.*;

/** Enterprise-gate authenticated, current Web-admin authoring routes; Desktop receives read-only current targets. */
@RestController
@SaIgnore
@ConditionalOnProperty(name = "enterprise.enabled", havingValue = "true")
public class GovernancePolicyController {
    private final EnterpriseSessions sessions;
    private final AiJson json;
    private final GovernancePolicyService service;

    public GovernancePolicyController(EnterpriseSessions sessions, AiJson json, GovernancePolicyService service) {
        this.sessions = sessions; this.json = json; this.service = service;
    }
    @GetMapping("/enterprise/ai/governance/policies")
    public R<Page<Draft>> list(@RequestParam(defaultValue = "1") int page, @RequestParam(name = "pageSize", defaultValue = "20") int size) {
        AiJson.query(Set.of("page", "pageSize")); return R.ok(service.list(sessions.requireAiAdmin(), page, size));
    }
    @GetMapping("/enterprise/ai/governance/policy-catalog")
    public R<Page<CatalogEntry>> catalog(@RequestParam(required = false) String search,
        @RequestParam(required = false) String scopeType, @RequestParam(required = false) String scopeId,
        @RequestParam(defaultValue = "CURRENT") String status, @RequestParam(defaultValue = "1") int page,
        @RequestParam(defaultValue = "20") int pageSize) {
        uniqueQuery(Set.of("search", "scopeType", "scopeId", "status", "page", "pageSize"));
        return R.ok(service.catalog(sessions.requireAiAdmin(), search, scopeType, scopeId, status, page, pageSize));
    }
    @GetMapping("/enterprise/ai/governance/policies/{id}")
    public R<Draft> get(@PathVariable String id) { AiJson.query(Set.of()); return R.ok(service.get(sessions.requireAiAdmin(), id)); }
    @PostMapping("/enterprise/ai/governance/policies")
    public R<Draft> create(@RequestBody String body) { AiJson.query(Set.of()); return R.ok(service.create(sessions.requireAiAdmin(), body(body, CreateDraft.class))); }
    @PutMapping("/enterprise/ai/governance/policies/{id}")
    public R<Draft> save(@PathVariable String id, @RequestBody String body) { AiJson.query(Set.of()); return R.ok(service.save(sessions.requireAiAdmin(), id, body(body, SaveDraft.class))); }
    @PostMapping("/enterprise/ai/governance/policies/{id}/validations")
    public R<Validation> validate(@PathVariable String id, @RequestBody String body) { AiJson.query(Set.of()); return R.ok(service.validate(sessions.requireAiAdmin(), id, body(body, ValidateDraft.class))); }
    @GetMapping("/enterprise/ai/governance/policies/{id}/validations/{validationId}")
    public R<Validation> validation(@PathVariable String id, @PathVariable String validationId) { AiJson.query(Set.of()); return R.ok(service.validation(sessions.requireAiAdmin(), id, validationId)); }
    @PostMapping("/enterprise/ai/governance/policies/{id}/preview")
    public R<Preview> preview(@PathVariable String id, @RequestBody String body) { AiJson.query(Set.of()); return R.ok(service.preview(sessions.requireAiAdmin(), id, body(body, PreviewDraft.class))); }
    @PostMapping("/enterprise/ai/governance/policies/{id}/publications")
    public R<Published> publish(@PathVariable String id, @RequestBody String body) { AiJson.query(Set.of()); return R.ok(service.publish(sessions.requireAiAdmin(), id, body(body, PublishDraft.class))); }
    @GetMapping("/enterprise/ai/governance/policies/{id}/publications")
    public R<Page<Published>> history(@PathVariable String id, @RequestParam(defaultValue = "1") int page, @RequestParam(name = "pageSize", defaultValue = "20") int size) {
        AiJson.query(Set.of("page", "pageSize")); return R.ok(service.history(sessions.requireAiAdmin(), id, page, size));
    }
    @GetMapping("/enterprise/ai/governance/policies/{id}/publications/{revision}")
    public R<Published> publication(@PathVariable String id, @PathVariable String revision) {
        uniqueQuery(Set.of()); return R.ok(service.publication(sessions.requireAiAdmin(), id, revision));
    }
    @RequestMapping(value = {"/enterprise/ai/governance/policy-catalog", "/enterprise/ai/governance/policies/{id}/publications/{revision}"},
        method = {RequestMethod.POST, RequestMethod.PUT, RequestMethod.PATCH, RequestMethod.DELETE})
    public void rejectCatalogWrite(jakarta.servlet.http.HttpServletResponse response) {
        response.setHeader("Allow", "GET, HEAD, OPTIONS");
        throw new org.dromara.web.enterprise.EnterpriseException("METHOD_NOT_ALLOWED", 405, "策略目录及历史版本仅支持读取");
    }
    @PostMapping("/enterprise/ai/governance/policies/{id}/copy-version")
    public R<Draft> copy(@PathVariable String id, @RequestBody String body) { AiJson.query(Set.of()); return R.ok(service.copyVersion(sessions.requireAiAdmin(), id, body(body, CopyVersion.class))); }
    @GetMapping("/desktop/ai/governance/current")
    public R<CurrentTargets> current() { AiJson.query(Set.of()); var actor = sessions.requireDesktop(); return R.ok(service.current(actor, sessions.desktopOriginReference())); }

    private <T> T body(String body, Class<T> type) { if (body.length() > 600_000) throw AiJson.invalid(); return json.read(body, type); }
    private static void uniqueQuery(Set<String> fields) {
        AiJson.query(fields);
        if (org.dromara.common.core.utils.ServletUtils.getRequest().getParameterMap().values().stream().anyMatch(values -> values.length != 1)) throw AiJson.invalid();
    }
}
