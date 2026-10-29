package org.dromara.web.enterprise.execution;

import cn.dev33.satoken.annotation.SaIgnore;
import org.dromara.common.core.domain.R;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.web.bind.annotation.*;

import java.util.Set;

/** Admin-Web whitelist over existing task/admission records. No content or control routes. */
@SaIgnore
@RestController
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
@RequestMapping(value="/enterprise/ai/traces",headers="X-Daswork-AI-Contract=LITELLM_NATIVE_V1")
public final class AdminTaskTraceReadController {
    private final EnterpriseSessions sessions;
    private final AdminTaskTraceReadService reads;
    public AdminTaskTraceReadController(EnterpriseSessions sessions,AdminTaskTraceReadService reads) { this.sessions=sessions;this.reads=reads; }
    @GetMapping("/tasks/{taskId}") public R<?> task(@PathVariable String taskId) {
        AiJson.query(Set.of());return R.ok(reads.task(sessions.requireAiAdmin(),taskId));
    }
    @GetMapping("/tasks/{taskId}/generations") public R<?> generations(@PathVariable String taskId,
        @RequestParam(defaultValue="1") int page,@RequestParam(defaultValue="20") int pageSize) {
        AiJson.query(Set.of("page","pageSize"));return R.ok(reads.generations(sessions.requireAiAdmin(),taskId,page,pageSize));
    }
    @GetMapping("/tasks/{taskId}/requests") public R<?> requests(@PathVariable String taskId,
        @RequestParam(required=false) String generation,@RequestParam(defaultValue="1") int page,@RequestParam(defaultValue="20") int pageSize) {
        AiJson.query(Set.of("generation","page","pageSize"));return R.ok(reads.requests(sessions.requireAiAdmin(),taskId,generation,page,pageSize));
    }
    @GetMapping("/requests/{requestId}") public R<?> request(@PathVariable String requestId) {
        AiJson.query(Set.of());return R.ok(reads.request(sessions.requireAiAdmin(),requestId));
    }
}
