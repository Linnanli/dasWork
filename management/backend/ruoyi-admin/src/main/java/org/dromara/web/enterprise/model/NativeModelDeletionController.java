package org.dromara.web.enterprise.model;

import cn.dev33.satoken.annotation.SaIgnore;
import org.dromara.common.core.domain.R;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.web.bind.annotation.*;
import java.util.Set;

@RestController @SaIgnore
@RequestMapping("/enterprise/ai/models/{id}/configuration/deletion")
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class NativeModelDeletionController {
    private final EnterpriseSessions sessions;private final NativeModelDeletionService deletions;private final AiJson json;
    public NativeModelDeletionController(EnterpriseSessions sessions,NativeModelDeletionService deletions,AiJson json){this.sessions=sessions;this.deletions=deletions;this.json=json;}
    @DeleteMapping(headers="X-Daswork-AI-Contract=LITELLM_NATIVE_V1")
    public R<NativeModelDeletionService.View> delete(@PathVariable String id,@RequestBody String body){
        AiJson.query(Set.of());var actor=sessions.requireAiAdmin();return R.ok(deletions.delete(actor,sessions.aiOriginReference(),id,json.read(body,NativeModelDeletionService.Delete.class)));
    }
    @GetMapping(headers="X-Daswork-AI-Contract=LITELLM_NATIVE_V1")
    public R<NativeModelDeletionService.View> current(@PathVariable String id,@RequestParam(required=false) String commandId){
        AiJson.query(Set.of("commandId"));return R.ok(deletions.current(sessions.requireAiAdmin(),id,commandId));
    }
}
