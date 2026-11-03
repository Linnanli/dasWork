package org.dromara.web.enterprise.credential;

import cn.dev33.satoken.annotation.SaIgnore;
import org.dromara.common.core.domain.R;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.integration.AiContracts.Accepted;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import java.util.Set;

/** Native credential endpoints require the explicit versioned contract. */
@RestController @SaIgnore
@RequestMapping("/enterprise/ai")
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class NativeProviderCredentialController {
    private final NativeProviderCredentialService credentials;private final NativeProviderCredentialQueryService queries;
    private final EnterpriseSessions sessions;private final AiJson json;
    public NativeProviderCredentialController(NativeProviderCredentialService credentials,NativeProviderCredentialQueryService queries,EnterpriseSessions sessions,AiJson json){
        this.credentials=credentials;this.queries=queries;this.sessions=sessions;this.json=json;
    }
    @GetMapping(value="/providers/{id}/credential-versions",headers="X-Daswork-AI-Contract=LITELLM_NATIVE_V1")
    public R<org.dromara.web.enterprise.integration.AiContracts.Page<NativeProviderCredentialContracts.VersionView>> versions(
        @PathVariable String id,@RequestParam(defaultValue="1") int page,@RequestParam(defaultValue="20") int pageSize){
        AiJson.query(Set.of("page","pageSize"));return R.ok(queries.list(sessions.requireAiAdmin(),id,page,pageSize));
    }
    @PutMapping(value="/providers/{id}/credentials",headers="X-Daswork-AI-Contract=LITELLM_NATIVE_V1")
    public R<NativeProviderCredentialContracts.Saved> save(@PathVariable String id,@RequestBody String body){
        AiJson.query(Set.of());var actor=sessions.requireAiAdmin();
        try(var request=json.read(body,NativeProviderCredentialContracts.Save.class)){
            return R.ok(credentials.save(actor,sessions.aiOriginReference(),id,request));
        }
    }
    @GetMapping(value="/providers/{id}/credentials",headers="X-Daswork-AI-Contract=LITELLM_NATIVE_V1")
    public R<NativeProviderCredentialContracts.Current> current(@PathVariable String id){
        AiJson.query(Set.of());return R.ok(credentials.current(sessions.requireAiAdmin(),id));
    }
    @PostMapping(value="/providers/{id}/credentials:replace",headers="X-Daswork-AI-Contract=LITELLM_NATIVE_V1")
    public ResponseEntity<R<Accepted>> replace(@PathVariable String id,@RequestBody String body){
        AiJson.query(Set.of());sessions.requireAiAdmin();throw legacyWriteClosed();
    }
    @PostMapping(value="/operations/{id}/credentials:resubmit",headers="X-Daswork-AI-Contract=LITELLM_NATIVE_V1")
    public ResponseEntity<R<Accepted>> resubmit(@PathVariable String id,@RequestBody String body){
        AiJson.query(Set.of());sessions.requireAiAdmin();throw legacyWriteClosed();
    }
    private static EnterpriseException legacyWriteClosed(){return new EnterpriseException("LEGACY_CREDENTIAL_WRITE_CLOSED",410,
        "旧凭据登记及同值恢复入口已关闭，请使用凭据保存；历史结果仍可查询");}
}
