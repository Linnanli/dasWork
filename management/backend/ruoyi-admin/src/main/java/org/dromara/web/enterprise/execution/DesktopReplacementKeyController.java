package org.dromara.web.enterprise.execution;

import cn.dev33.satoken.annotation.SaIgnore;
import jakarta.servlet.http.HttpServletResponse;
import org.dromara.common.core.domain.R;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.gateway.DesktopReplacementKeyService;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.web.bind.annotation.*;
import java.util.Set;
import static org.dromara.web.enterprise.execution.DesktopReplacementKeyProof.*;

/** Original replacement operation reads; legacy writes remain closed after Desktop authentication. */
@SaIgnore
@RestController
@RequestMapping("/desktop/ai")
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class DesktopReplacementKeyController {
    private final DesktopReplacementKeyService keys;private final EnterpriseSessions sessions;
    public DesktopReplacementKeyController(DesktopReplacementKeyService keys,EnterpriseSessions sessions){this.keys=keys;this.sessions=sessions;}
    @PostMapping("/tasks/{taskId}/generations/{generation}/replacement-key/challenges") public R<?> challenge(@PathVariable String taskId,@PathVariable String generation,@RequestBody String body){AiJson.query(Set.of());sessions.requireDesktop();throw retired();}
    @PostMapping("/tasks/{taskId}/generations/{generation}/replacement-key:issue") public R<?> issue(@PathVariable String taskId,@PathVariable String generation,@RequestBody String body){AiJson.query(Set.of());sessions.requireDesktop();throw retired();}
    @PostMapping("/tasks/{taskId}/generations/{generation}/replacement-key:claim") public void claim(@PathVariable String taskId,@PathVariable String generation,@RequestBody String body,HttpServletResponse response){AiJson.query(Set.of());sessions.requireDesktop();throw retired();}
    @GetMapping("/replacement-key-operations/{operationId}") public R<?> operation(@PathVariable String operationId){AiJson.query(Set.of());return R.ok(keys.operation(operationId));}
    public record Signed(Intent intent,String challengeId,String signature){ }
    private static EnterpriseException retired(){return new EnterpriseException("LEGACY_EXECUTION_WRITE_RETIRED",410,"旧执行写入口已退出，请使用当前会话 Key");}
}
