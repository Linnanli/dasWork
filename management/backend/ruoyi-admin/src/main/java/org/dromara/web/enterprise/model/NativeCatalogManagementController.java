package org.dromara.web.enterprise.model;

import cn.dev33.satoken.annotation.SaIgnore;
import org.dromara.common.core.domain.R;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.Map;

@RestController
@SaIgnore
@RequestMapping(value = "/enterprise/ai/catalog/native", headers = "X-Daswork-AI-Contract=LITELLM_NATIVE_V1")
@ConditionalOnProperty(name = "enterprise.enabled", havingValue = "true")
public class NativeCatalogManagementController {
    public record Status(NativeModelGroupRepository.Owner owner, boolean manageGateway, boolean hasMigration) { }

    private final EnterpriseSessions sessions;
    private final AiJson json;
    private final ObjectProvider<NativeCatalogManagement> catalog;
    private final ObjectProvider<NativeCatalogMigration> migration;
    private final NativeCatalogSettingsService settings;
    private final ModelGrantService grants;
    private final NativeModelGroupRepository groups;

    public NativeCatalogManagementController(EnterpriseSessions sessions, AiJson json, ObjectProvider<NativeCatalogManagement> catalog,
                                             ObjectProvider<NativeCatalogMigration> migration, NativeCatalogSettingsService settings,
                                             ModelGrantService grants, NativeModelGroupRepository groups) {
        this.sessions = sessions;
        this.json = json;
        this.catalog = catalog;
        this.migration = migration;
        this.settings = settings;
        this.grants = grants;
        this.groups = groups;
    }

    @GetMapping("/owner")
    public R<Status> owner() {
        sessions.requireAiAdmin();
        var ownership = groups.ownership();
        return R.ok(new Status(ownership.owner(), settings.ownsGateway() && migration.getIfAvailable() != null, ownership.hasMigration()));
    }

    @GetMapping("/migration")
    public R<?> preview() {
        var actor = sessions.requireAiAdmin();
        return R.ok(gateway(migration).preview(actor));
    }

    @PostMapping("/migration")
    public R<?> migrate(@RequestBody String body) {
        var actor = sessions.requireAiAdmin();
        return R.ok(Map.of("owner", gateway(migration).migrate(actor, json.read(body, NativeCatalogMigration.Confirm.class))));
    }

    @PostMapping("/migration/rollback")
    public R<?> rollback(@RequestBody String body) {
        var actor = sessions.requireAiAdmin();
        return R.ok(Map.of("owner", gateway(migration).rollback(actor, json.read(body, NativeCatalogMigration.Confirm.class))));
    }

    @GetMapping("/deployments")
    public R<?> deployments() {
        var actor = sessions.requireAiAdmin();
        return R.ok(Map.of("items", gateway(catalog).deployments(actor)));
    }

    @GetMapping("/add-model")
    public R<?> addModelOptions() {
        return R.ok(gateway(catalog).addModelOptions(sessions.requireAiAdmin()));
    }

    @GetMapping("/add-model/advanced")
    public R<?> addModelAdvanced() {
        return R.ok(gateway(catalog).addModelAdvanced(sessions.requireAiAdmin()));
    }

    @PostMapping("/deployments/test-connection")
    public R<?> testConnection(@RequestBody String body) {
        var actor = sessions.requireAiAdmin();
        return R.ok(gateway(catalog).testConnection(actor, json.read(body, NativeCatalogManagement.ConnectionDraft.class)));
    }

    @PostMapping("/deployments")
    public R<?> create(@RequestBody String body) {
        var actor = sessions.requireAiAdmin();
        return R.ok(gateway(catalog).create(actor, json.read(body, NativeCatalogManagement.Batch.class)));
    }

    @PatchMapping("/deployments/{id}")
    public R<Void> edit(@PathVariable String id, @RequestBody String body) {
        var actor = sessions.requireAiAdmin();
        gateway(catalog).edit(actor, id, json.read(body, NativeCatalogManagement.Command.class));
        return R.ok();
    }

    @DeleteMapping("/deployments/{id}")
    public R<Void> delete(@PathVariable String id, @RequestBody String body) {
        var actor = sessions.requireAiAdmin();
        gateway(catalog).delete(actor, id, json.read(body, NativeCatalogManagement.Delete.class));
        return R.ok();
    }

    @PutMapping("/deployments/{id}/routing")
    public R<Void> pause(@PathVariable String id, @RequestBody String body) {
        var actor = sessions.requireAiAdmin();
        gateway(catalog).routing(actor, id, json.read(body, NativeCatalogManagement.Routing.class));
        return R.ok();
    }

    @DeleteMapping("/deployments/{id}/pending-rename")
    public R<Void> cancelRename(@PathVariable String id, @RequestBody String body) {
        var actor = sessions.requireAiAdmin();
        gateway(catalog).cancelRename(actor, id, json.read(body, NativeCatalogManagement.CancelRename.class));
        return R.ok();
    }

    @GetMapping("/health/latest")
    public R<?> latestHealth() {
        return R.ok(gateway(catalog).latestHealth(sessions.requireAiAdmin()));
    }

    @PostMapping("/deployments/{id}/health")
    public R<?> health(@PathVariable String id) {
        var actor = sessions.requireAiAdmin();
        return R.ok(gateway(catalog).check(actor, id));
    }

    @GetMapping("/deployments/{id}/retry-settings")
    public R<?> retry(@PathVariable String id) { return R.ok(settings.retry(sessions.requireAiAdmin(), id)); }

    @PutMapping("/deployments/{id}/retry-settings")
    public R<?> saveRetry(@PathVariable String id, @RequestBody String body) {
        return R.ok(settings.saveRetry(sessions.requireAiAdmin(), sessions.aiOriginReference(), id,
            json.read(body, NativeCatalogSettingsService.RetryEdit.class)));
    }

    @GetMapping("/credentials")
    public R<?> credentials() {
        var actor = sessions.requireAiAdmin();
        return R.ok(Map.of("items", gateway(catalog).credentials(actor)));
    }

    @GetMapping("/credentials/observation")
    public R<?> credential(@RequestParam String name) {
        var actor = sessions.requireAiAdmin();
        return R.ok(gateway(catalog).credential(actor, name));
    }

    @PostMapping("/credentials")
    public R<Void> createCredential(@RequestBody String body) {
        var actor = sessions.requireAiAdmin();
        gateway(catalog).saveCredential(actor, null, json.read(body, NativeCatalogManagement.Command.class));
        return R.ok();
    }

    @PatchMapping("/credentials")
    public R<Void> editCredential(@RequestParam String name, @RequestBody String body) {
        var actor = sessions.requireAiAdmin();
        gateway(catalog).saveCredential(actor, name, json.read(body, NativeCatalogManagement.Command.class));
        return R.ok();
    }

    @DeleteMapping("/credentials")
    public R<Void> deleteCredential(@RequestParam String name, @RequestBody String body) {
        var actor = sessions.requireAiAdmin();
        gateway(catalog).deleteCredential(actor, name, json.read(body, NativeCatalogManagement.Delete.class));
        return R.ok();
    }

    @GetMapping("/grants/{type}/{id}")
    public R<ModelGrantService.GrantView> grant(@PathVariable String type, @PathVariable String id) {
        return R.ok(grants.nativeGrant(sessions.requireAiAdmin(), type, id));
    }

    @PutMapping("/grants/{type}/{id}")
    public ResponseEntity<R<ModelGrantService.GrantView>> saveGrant(@PathVariable String type, @PathVariable String id, @RequestBody String body) {
        var saved = grants.saveNativeGrant(sessions.requireAiAdmin(), sessions.aiOriginReference(), type, id,
            json.read(body, ModelGrantService.GrantEdit.class));
        return ResponseEntity.status(saved.operationId() == null ? 200 : 202).body(R.ok(saved));
    }

    private static <T> T gateway(ObjectProvider<T> provider) {
        var service = provider.getIfAvailable();
        if (service == null) throw new EnterpriseException("NATIVE_MANAGEMENT_UNAVAILABLE", 503, "原生管理通道尚未配置");
        return service;
    }
}
