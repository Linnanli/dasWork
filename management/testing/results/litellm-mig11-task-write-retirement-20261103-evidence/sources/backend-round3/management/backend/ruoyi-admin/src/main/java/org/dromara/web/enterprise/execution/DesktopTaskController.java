package org.dromara.web.enterprise.execution;

import cn.dev33.satoken.annotation.SaIgnore;
import org.dromara.common.core.domain.R;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.web.bind.annotation.*;
import java.util.*;
import static org.dromara.web.enterprise.execution.DesktopTaskProof.Intent;

/** Original Desktop task reads; cancelled signed task creation stays closed. */
@SaIgnore
@RestController
@RequestMapping("/desktop/ai")
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class DesktopTaskController {
    private final DesktopTaskService tasks;private final DesktopGenerationService generations;private final org.dromara.web.enterprise.EnterpriseSessions sessions;
    public DesktopTaskController(DesktopTaskService tasks,DesktopGenerationService generations,org.dromara.web.enterprise.EnterpriseSessions sessions){this.tasks=tasks;this.generations=generations;this.sessions=sessions;}
    @PostMapping("/tasks/challenges") public R<Map<String,Object>> challenge(@RequestBody String body){AiJson.query(Set.of());sessions.requireDesktop();throw retired();}
    @PostMapping("/tasks") public R<Map<String,Object>> create(@RequestBody String body){AiJson.query(Set.of());sessions.requireDesktop();throw retired();}
    @GetMapping("/tasks/{id}") public R<Map<String,Object>> task(@PathVariable String id){AiJson.query(Set.of());return R.ok(tasks.task(id));}
    @GetMapping("/tasks/{id}/execution-deadline") public R<Map<String,Object>> executionDeadline(@PathVariable String id){AiJson.query(Set.of());return R.ok(tasks.executionDeadline(id));}
    @GetMapping("/operations/{id}") public R<Map<String,Object>> operation(@PathVariable String id){
        AiJson.query(Set.of());
        try {return R.ok(tasks.operation(id));}
        catch(org.dromara.web.enterprise.EnterpriseException failure){if(!"TASK_NOT_FOUND".equals(failure.code()))throw failure;return R.ok(generations.operation(id));}
    }
    public record Create(int schemaVersion,String operationId,String executionInstanceId,String clientTaskId,String nativeThreadId,String challengeId,String signature){ }
    private static org.dromara.web.enterprise.EnterpriseException retired(){return new org.dromara.web.enterprise.EnterpriseException("LEGACY_EXECUTION_WRITE_RETIRED",410,"旧任务凭据与请求准入已停止写入，请更新客户端使用当前会话链路");}
}
