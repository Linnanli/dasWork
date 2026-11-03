package org.dromara.web.enterprise.credential;

import cn.dev33.satoken.annotation.SaIgnore;
import org.dromara.common.core.domain.R;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.web.bind.annotation.*;
import java.util.Set;

@RestController @SaIgnore
@RequestMapping("/enterprise/ai/providers/{id}/credentials/deletion")
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class NativeProviderCredentialDeletionController {
    private final EnterpriseSessions sessions;private final NativeProviderCredentialDeletionService deletions;private final AiJson json;
    public NativeProviderCredentialDeletionController(EnterpriseSessions sessions,NativeProviderCredentialDeletionService deletions,AiJson json){this.sessions=sessions;this.deletions=deletions;this.json=json;}
    @DeleteMapping(headers="X-Daswork-AI-Contract=LITELLM_NATIVE_V1")
    public R<NativeProviderCredentialDeletionService.View> delete(@PathVariable String id,@RequestBody String body){
        AiJson.query(Set.of());var actor=sessions.requireAiAdmin();return R.ok(deletions.delete(actor,sessions.aiOriginReference(),id,json.read(body,NativeProviderCredentialDeletionService.Delete.class)));
    }
    @GetMapping(headers="X-Daswork-AI-Contract=LITELLM_NATIVE_V1")
    public R<NativeProviderCredentialDeletionService.View> current(@PathVariable String id,@RequestParam(required=false) String commandId){
        AiJson.query(Set.of("commandId"));return R.ok(deletions.current(sessions.requireAiAdmin(),id,commandId));
    }
}
