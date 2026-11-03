package org.dromara.web.enterprise.execution;

import cn.dev33.satoken.annotation.SaIgnore;
import jakarta.servlet.http.HttpServletResponse;
import org.dromara.common.core.domain.R;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.gateway.DesktopCredentialReplacementService;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.web.bind.annotation.*;
import java.util.Set;
import static org.dromara.web.enterprise.execution.DesktopCredentialReplacementProof.*;

/** Original replacement operation reads; legacy writes remain closed after Desktop authentication. */
@SaIgnore
@RestController
@RequestMapping("/desktop/ai")
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class DesktopCredentialReplacementController {
    private final DesktopCredentialReplacementService replacement;private final EnterpriseSessions sessions;
    public DesktopCredentialReplacementController(DesktopCredentialReplacementService replacement,EnterpriseSessions sessions){this.replacement=replacement;this.sessions=sessions;}
    @PostMapping("/tasks/{taskId}/generations/{generation}/credential-replacement/challenges") public R<?> challenge(@PathVariable String taskId,@PathVariable String generation,@RequestBody String body){AiJson.query(Set.of());sessions.requireDesktop();throw retired();}
    @PostMapping("/tasks/{taskId}/generations/{generation}/credential-replacement") public R<?> prepare(@PathVariable String taskId,@PathVariable String generation,@RequestBody String body){AiJson.query(Set.of());sessions.requireDesktop();throw retired();}
    @GetMapping("/credential-replacements/{operationId}") public R<?> operation(@PathVariable String operationId){AiJson.query(Set.of());return R.ok(replacement.operation(operationId));}
    public record Signed(Intent intent,String challengeId,String signature){ }
    private static EnterpriseException retired(){return new EnterpriseException("LEGACY_EXECUTION_WRITE_RETIRED",410,"旧执行写入口已退出，请使用当前会话 Key");}
}
