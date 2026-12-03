package org.dromara.web.enterprise.credential;

import cn.dev33.satoken.annotation.SaIgnore;
import org.dromara.common.core.domain.R;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.web.bind.annotation.*;
import java.util.Set;

@RestController @SaIgnore
@RequestMapping("/enterprise/ai")
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class NativeProviderCredentialController {
    private final NativeProviderCredentialQueryService queries;
    private final EnterpriseSessions sessions;

    public NativeProviderCredentialController(NativeProviderCredentialQueryService queries, EnterpriseSessions sessions) {
        this.queries = queries;
        this.sessions = sessions;
    }

    @GetMapping(value="/providers/{id}/credential-versions",headers="X-Daswork-AI-Contract=LITELLM_NATIVE_V1")
    public R<org.dromara.web.enterprise.integration.AiContracts.Page<NativeProviderCredentialContracts.VersionView>> versions(
        @PathVariable String id,@RequestParam(defaultValue="1") int page,@RequestParam(defaultValue="20") int pageSize){
        AiJson.query(Set.of("page","pageSize"));return R.ok(queries.list(sessions.requireAiAdmin(),id,page,pageSize));
    }
}
