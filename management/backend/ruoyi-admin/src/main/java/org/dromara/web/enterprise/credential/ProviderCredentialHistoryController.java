package org.dromara.web.enterprise.credential;

import cn.dev33.satoken.annotation.SaIgnore;
import org.dromara.common.core.domain.R;
import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.AiJson;
import org.dromara.web.enterprise.model.ProviderConfigurationService;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.web.bind.annotation.*;
import java.util.Set;
import static org.dromara.web.enterprise.integration.AiContracts.*;

/** Read-only historical metadata. Native credentials use the explicit native contract. */
@RestController
@RequestMapping("/enterprise/ai/providers")
@SaIgnore
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public class ProviderCredentialHistoryController {
    private final EnterpriseStore store;
    private final EnterpriseSessions sessions;
    private final ProviderConfigurationService providers;
    private final CredentialMetadataRepository metadata;
    public ProviderCredentialHistoryController(EnterpriseStore store,EnterpriseSessions sessions,
        ProviderConfigurationService providers,CredentialMetadataRepository metadata) {
        this.store=store;this.sessions=sessions;this.providers=providers;this.metadata=metadata;
    }
    @GetMapping(value="/{id}/credential-versions",headers="!X-Daswork-AI-Contract")
    public R<Page<CredentialMetadataRepository.VersionView>> versions(@PathVariable String id,
        @RequestParam(defaultValue="1") int page,@RequestParam(defaultValue="20") int pageSize) {
        AiJson.query(Set.of("page","pageSize"));long provider=AiJson.version(id,false);AiJson.page(page,pageSize);
        var actor=sessions.requireAiAdmin();
        return R.ok(store.tx(()-> {
            store.lockInstance();store.requireCurrentActor(actor);providers.view(provider);
            return metadata.list(provider,page,pageSize);
        }));
    }
}
