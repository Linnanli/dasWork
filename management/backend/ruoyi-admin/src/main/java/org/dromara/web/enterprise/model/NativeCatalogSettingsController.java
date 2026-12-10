package org.dromara.web.enterprise.model;

import cn.dev33.satoken.annotation.SaIgnore;
import org.dromara.common.core.domain.R;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.web.bind.annotation.*;

import java.util.Set;

@RestController
@SaIgnore
@RequestMapping(value = "/enterprise/ai/catalog", headers = "X-Daswork-AI-Contract=LITELLM_NATIVE_V1")
@ConditionalOnProperty(name = "enterprise.enabled", havingValue = "true")
public final class NativeCatalogSettingsController {
    private final EnterpriseSessions sessions;
    private final AiJson json;
    private final NativeProviderCatalogService providers;
    private final NativeCatalogSettingsService settings;
    private final NativeModelConfigurationService configurations;

    public NativeCatalogSettingsController(EnterpriseSessions sessions, AiJson json,
        NativeProviderCatalogService providers, NativeCatalogSettingsService settings, NativeModelConfigurationService configurations) {
        this.sessions = sessions;
        this.json = json;
        this.providers = providers;
        this.settings = settings;
        this.configurations = configurations;
    }

    @GetMapping("/providers")
    public R<?> providers() {
        AiJson.query(Set.of());
        return R.ok(providers.list(sessions.requireAiAdmin()));
    }

    @GetMapping("/pricing-schema")
    public R<?> pricingSchema() {
        AiJson.query(Set.of());
        return R.ok(configurations.pricingSchema(sessions.requireAiAdmin()));
    }

    @GetMapping("/permissions")
    public R<?> permissions() {
        AiJson.query(Set.of());
        sessions.requireAiAdmin();
        return R.ok(java.util.Map.of("manageGateway", settings.ownsGateway()));
    }

    @GetMapping("/retry-settings")
    public R<?> globalRetry() {
        AiJson.query(Set.of());
        return R.ok(settings.retry(sessions.requireAiAdmin(), null));
    }

    @PutMapping("/retry-settings")
    public R<?> saveGlobalRetry(@RequestBody String body) {
        AiJson.query(Set.of());
        return R.ok(settings.saveRetry(sessions.requireAiAdmin(), sessions.aiOriginReference(), null,
            json.read(body, NativeCatalogSettingsService.RetryEdit.class)));
    }

    @GetMapping("/prices/source")
    public R<?> prices() {
        AiJson.query(Set.of());
        return R.ok(settings.prices(sessions.requireAiAdmin()));
    }

    @PostMapping("/prices/reload")
    public R<?> reload(@RequestBody String body) {
        AiJson.query(Set.of());
        return R.ok(settings.reload(sessions.requireAiAdmin(), sessions.aiOriginReference(),
            json.read(body, NativeCatalogSettingsService.PriceConfirmation.class)));
    }

    @GetMapping("/model-storage")
    public R<?> storage() {
        AiJson.query(Set.of());
        return R.ok(settings.storage(sessions.requireAiAdmin()));
    }

    @PutMapping("/model-storage")
    public R<?> updateStorage(@RequestBody String body) {
        AiJson.query(Set.of());
        return R.ok(settings.updateStorage(sessions.requireAiAdmin(), sessions.aiOriginReference(),
            json.read(body, NativeCatalogSettingsService.StorageEdit.class)));
    }
}
