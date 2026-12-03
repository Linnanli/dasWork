package org.dromara.web.enterprise.integration;

import cn.dev33.satoken.annotation.SaIgnore;
import org.dromara.common.core.domain.R;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.model.ProviderConfigurationService;
import org.dromara.web.enterprise.model.ModelCatalogService;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import static org.dromara.web.enterprise.integration.AiContracts.*;

/** A04 operation/preview surface; strict write DTO decoding is confined to these endpoints. */
@RestController
@RequestMapping("/enterprise/ai")
@SaIgnore
@ConditionalOnProperty(name = "enterprise.enabled", havingValue = "true")
public class AiIntegrationController {
    private final EnterpriseSessions sessions;
    private final AiOperationService operations;
    private final AiImpactService impacts;
    private final AiJson json;
    private final ProviderConfigurationService providers;
    private final ModelCatalogService models;
    public AiIntegrationController(EnterpriseSessions sessions, AiOperationService operations, AiImpactService impacts, AiJson json,
                                   ProviderConfigurationService providers, ModelCatalogService models) {
        this.sessions = sessions; this.operations = operations; this.impacts = impacts; this.json = json;
        this.providers = providers; this.models = models;
    }
    @PostMapping("/impacts:preview")
    public R<ImpactPreview> preview(@RequestBody String body) {
        AiJson.query(java.util.Set.of());
        PreviewRequest request = json.read(body, PreviewRequest.class);
        var actor = sessions.requireAiAdmin();
        var action = request.action();
        if (action == null || action == ImpactAction.GRANT_SET || action == ImpactAction.BUDGET_ADJUST) throw AiJson.invalid();
        if (action != ImpactAction.DEFAULT_SET) {
            throw new EnterpriseException("LEGACY_AI_IMPACT_RETIRED", 410, "旧模型与凭证操作已退役");
        }
        return R.ok(impacts.preview(actor, request));
    }
    @GetMapping("/impact-previews/{id}/items")
    public R<Page<ImpactItem>> items(@PathVariable String id, @RequestParam(defaultValue = "1") int page,
        @RequestParam(defaultValue = "20") int pageSize, @RequestParam(required = false) ImpactType type) {
        AiJson.query(java.util.Set.of("page", "pageSize", "type"));
        return R.ok(impacts.items(sessions.requireAiAdmin(), id, page, pageSize, type));
    }
    @GetMapping("/operations/{id}")
    public R<OperationView> operation(@PathVariable String id) {
        AiJson.query(java.util.Set.of()); return R.ok(operations.get(sessions.requireAiAdmin(), id));
    }
    @GetMapping("/models/{id}/operations")
    public R<Page<OperationView>> modelOperations(@PathVariable String id, @RequestParam(defaultValue = "1") int page,
        @RequestParam(defaultValue = "20") int pageSize, @RequestParam(required = false) State state, @RequestParam(required = false) Kind kind) {
        AiJson.query(java.util.Set.of("page", "pageSize", "state", "kind"));
        var actor=sessions.requireAiAdmin(); models.get(actor,id,null,null);
        return R.ok(operations.list(actor, TargetType.MODEL, id, state, kind, page, pageSize));
    }
    @GetMapping("/providers/{id}/operations")
    public R<Page<OperationView>> providerOperations(@PathVariable String id, @RequestParam(defaultValue = "1") int page,
        @RequestParam(defaultValue = "20") int pageSize, @RequestParam(required = false) State state, @RequestParam(required = false) Kind kind) {
        AiJson.query(java.util.Set.of("page", "pageSize", "state", "kind"));
        var actor=sessions.requireAiAdmin(); providers.get(actor,id);
        return R.ok(operations.list(actor, TargetType.PROVIDER, id, state, kind, page, pageSize));
    }
    @PostMapping("/operations/{id}/recover")
    public ResponseEntity<R<Accepted>> recover(@PathVariable String id, @RequestBody String body) {
        AiJson.query(java.util.Set.of());
        return ResponseEntity.status(202).body(R.ok(operations.recover(sessions.requireAiAdmin(), id, json.read(body, RecoveryRequest.class))));
    }
    @PostMapping("/operations/{id}/cancel")
    public ResponseEntity<R<Accepted>> cancel(@PathVariable String id, @RequestBody String body) {
        AiJson.query(java.util.Set.of());
        return ResponseEntity.status(202).body(R.ok(operations.cancel(sessions.requireAiAdmin(), id, json.read(body, CancelRequest.class))));
    }
}
