package org.dromara.web.enterprise.execution;

import cn.dev33.satoken.annotation.SaIgnore;
import jakarta.servlet.http.HttpServletResponse;
import org.dromara.common.core.domain.R;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.web.bind.annotation.*;
import java.util.*;
import java.io.IOException;
import java.io.OutputStream;
import org.dromara.web.enterprise.gateway.LiteLlmAdminAdapter;

/** Original task credential reads; retired writes deny after Desktop authentication. */
@SaIgnore
@RestController
@RequestMapping("/desktop/ai")
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class DesktopCredentialController {
    private final DesktopCredentialService credentials;private final EnterpriseSessions sessions;
    public DesktopCredentialController(DesktopCredentialService credentials,EnterpriseSessions sessions){this.credentials=credentials;this.sessions=sessions;}
    @PostMapping("/tasks/{taskId}/credential-challenges") public R<?> challenge(@PathVariable String taskId,@RequestBody String body){AiJson.query(Set.of());sessions.requireDesktop();throw retired();}
    @PostMapping("/tasks/{taskId}/credentials:issue") public R<?> issue(@PathVariable String taskId,@RequestBody String body){AiJson.query(Set.of());sessions.requireDesktop();throw retired();}
    @PostMapping("/tasks/{taskId}/credentials:claim") public void claim(@PathVariable String taskId,@RequestBody String body,HttpServletResponse response){AiJson.query(Set.of());sessions.requireDesktop();throw retired();}
    /** Shared original diagnostic-delivery formatter; retired task POSTs never call it. */
    static void writeClaim(AiJson json,OutputStream output,String operationId,LiteLlmAdminAdapter.NativeKey metadata,char[] key) throws IOException {
        org.dromara.web.enterprise.gateway.NativeKeyResponse.write(json,output,
            Map.of("schemaVersion",1,"operationId",operationId,"fingerprint",metadata.fingerprint(),"expiresAt",metadata.expiresAt().toString(),"executionAuthorized",false),key);
    }
    @GetMapping("/credential-operations/{id}") public R<Map<String,Object>> operation(@PathVariable String id){AiJson.query(Set.of());return R.ok(credentials.operation(id));}
    public record Create(int schemaVersion,String operationId,String taskId,String expectedVersion,String executionInstanceId,String preparationOperationId,String action,String challengeId,String signature) { }
    private static EnterpriseException retired(){return new EnterpriseException("LEGACY_EXECUTION_WRITE_RETIRED",410,"旧执行写入口已退出，请使用当前会话 Key");}
}
