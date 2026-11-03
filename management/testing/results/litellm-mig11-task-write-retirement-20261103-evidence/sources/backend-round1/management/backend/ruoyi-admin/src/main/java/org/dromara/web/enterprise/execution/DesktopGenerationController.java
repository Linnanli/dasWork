package org.dromara.web.enterprise.execution;

import cn.dev33.satoken.annotation.SaIgnore;
import org.dromara.common.core.domain.R;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.web.bind.annotation.*;
import java.util.*;
import static org.dromara.web.enterprise.execution.DesktopGenerationProof.*;

/** Cancelled signed generation creation stays closed after Desktop identity verification. */
@SaIgnore
@RestController
@RequestMapping("/desktop/ai/tasks/{taskId}/generations")
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class DesktopGenerationController {
    private final org.dromara.web.enterprise.EnterpriseSessions sessions;
    public DesktopGenerationController(org.dromara.web.enterprise.EnterpriseSessions sessions){this.sessions=sessions;}
    @PostMapping("/challenges") public R<Map<String,Object>> challenge(@PathVariable String taskId,@RequestBody String body){AiJson.query(Set.of());sessions.requireDesktop();throw retired();}
    @PostMapping public R<Map<String,Object>> create(@PathVariable String taskId,@RequestBody String body){AiJson.query(Set.of());sessions.requireDesktop();throw retired();}
    private static org.dromara.web.enterprise.EnterpriseException retired(){return new org.dromara.web.enterprise.EnterpriseException("LEGACY_EXECUTION_WRITE_RETIRED",410,"旧任务凭据与请求准入已停止写入，请更新客户端使用当前会话链路");}
    public record Create(int schemaVersion,String operationId,String taskId,String expectedVersion,String executionInstanceId,String nativeThreadId,
        String contextMode,String resumeFromGeneration,Selection selection,String challengeId,String signature,String executionMode) { }
}
