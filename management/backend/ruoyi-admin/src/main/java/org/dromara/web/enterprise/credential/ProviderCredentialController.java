package org.dromara.web.enterprise.credential;

import cn.dev33.satoken.annotation.SaIgnore;
import org.dromara.common.core.domain.R;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import java.util.Set;
import static org.dromara.web.enterprise.credential.ProviderCredentialContracts.*;
import static org.dromara.web.enterprise.integration.AiContracts.*;

/** Strict dedicated secret input. Enterprise request logging excludes bodies; no generic @Log capture is attached. */
@RestController
@RequestMapping("/enterprise/ai/providers")
@SaIgnore
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public class ProviderCredentialController {
    private final ProviderCredentialService credentials;
    private final EnterpriseSessions sessions;
    private final AiJson json;
    public ProviderCredentialController(ProviderCredentialService credentials,EnterpriseSessions sessions,AiJson json) {
        this.credentials=credentials;this.sessions=sessions;this.json=json;
    }
    @GetMapping(value="/{id}/credential-versions",headers="!X-Daswork-AI-Contract")
    public R<Page<CredentialMetadataRepository.VersionView>> versions(@PathVariable String id,
        @RequestParam(defaultValue="1") int page,@RequestParam(defaultValue="20") int pageSize) {
        AiJson.query(Set.of("page","pageSize"));return R.ok(credentials.list(sessions.requireAiAdmin(),id,page,pageSize));
    }
    @PostMapping(value="/{id}/credentials:replace",headers="!X-Daswork-AI-Contract")
    public ResponseEntity<?> replace(@PathVariable String id,@RequestBody String body) {
        AiJson.query(Set.of());var actor=sessions.requireAiAdmin();Replace request=json.read(body,Replace.class);
        ReplaceOutcome result=credentials.replace(actor,sessions.aiOriginReference(),id,request);
        return result.accepted()==null?ResponseEntity.ok(R.ok(result.unchanged())):ResponseEntity.status(202).body(R.ok(result.accepted()));
    }
    @PostMapping(value="/{id}/credentials:delete",headers="!X-Daswork-AI-Contract")
    public ResponseEntity<R<Accepted>> delete(@PathVariable String id,@RequestBody String body) {
        AiJson.query(Set.of());var actor=sessions.requireAiAdmin();Delete request=json.read(body,Delete.class);
        return ResponseEntity.status(202).body(R.ok(credentials.delete(actor,sessions.aiOriginReference(),id,request)));
    }
}
