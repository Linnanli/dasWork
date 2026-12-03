package org.dromara.web.enterprise.model;

import cn.dev33.satoken.annotation.SaIgnore;
import org.dromara.common.core.domain.R;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.web.bind.annotation.*;
import java.util.Set;
import static org.dromara.web.enterprise.model.AiCatalogContracts.*;
import static org.dromara.web.enterprise.integration.AiContracts.Page;

/** Historical provider configuration revisions. */
@RestController
@RequestMapping("/enterprise/ai")
@SaIgnore
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public class AiCatalogController {
    private final EnterpriseSessions sessions; private final ProviderConfigurationService providers;
    public AiCatalogController(EnterpriseSessions sessions,ProviderConfigurationService providers){
        this.sessions=sessions;this.providers=providers;
    }
    @GetMapping("/providers/{id}/config-revisions")
    public R<Page<ProviderConfigView>> configs(@PathVariable String id,@RequestParam(defaultValue="1") int page,@RequestParam(defaultValue="20") int pageSize){
        AiJson.query(Set.of("page","pageSize"));return R.ok(providers.configs(sessions.requireAiAdmin(),id,page,pageSize));
    }
}
