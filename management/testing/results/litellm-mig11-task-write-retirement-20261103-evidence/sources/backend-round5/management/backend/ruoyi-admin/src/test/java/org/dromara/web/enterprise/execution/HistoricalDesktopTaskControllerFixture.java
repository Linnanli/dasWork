package org.dromara.web.enterprise.execution;

import cn.dev33.satoken.annotation.SaIgnore;
import org.dromara.common.core.domain.R;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.web.bind.annotation.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import static org.dromara.web.enterprise.execution.DesktopTaskProof.Intent;

/** Main-only signed task metadata. The gate does not open generation, binding or model endpoints. */
@SaIgnore
@org.springframework.boot.test.context.TestComponent
@RestController
@RequestMapping("/desktop/ai")
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class HistoricalDesktopTaskControllerFixture {
    private final HistoricalDesktopTaskServiceFixture tasks;private final HistoricalDesktopGenerationServiceFixture generations;private final AiJson json;
    public HistoricalDesktopTaskControllerFixture(HistoricalDesktopTaskServiceFixture tasks,HistoricalDesktopGenerationServiceFixture generations,AiJson json){this.tasks=tasks;this.generations=generations;this.json=json;}
    @PostMapping("/tasks/challenges") public R<Map<String,Object>> challenge(@RequestBody String body){return R.ok(tasks.challenge(read(body,Intent.class)));}
    @PostMapping("/tasks") public R<Map<String,Object>> create(@RequestBody String body){var input=read(body,Create.class);return R.ok(tasks.create(new Intent(input.schemaVersion(),input.operationId(),input.executionInstanceId(),input.clientTaskId(),input.nativeThreadId()),input.challengeId(),input.signature()));}
    @GetMapping("/tasks/{id}") public R<Map<String,Object>> task(@PathVariable String id){AiJson.query(Set.of());return R.ok(tasks.task(id));}
    @GetMapping("/tasks/{id}/execution-deadline") public R<Map<String,Object>> executionDeadline(@PathVariable String id){AiJson.query(Set.of());return R.ok(tasks.executionDeadline(id));}
    @GetMapping("/operations/{id}") public R<Map<String,Object>> operation(@PathVariable String id){
        AiJson.query(Set.of());
        try {return R.ok(tasks.operation(id));}
        catch(org.dromara.web.enterprise.EnterpriseException failure){if(!"TASK_NOT_FOUND".equals(failure.code()))throw failure;return R.ok(generations.operation(id));}
    }
    private <T>T read(String body,Class<T> type){AiJson.query(Set.of());if(body.getBytes(StandardCharsets.UTF_8).length>8192)throw AiJson.invalid();return json.read(body,type);}
    public record Create(int schemaVersion,String operationId,String executionInstanceId,String clientTaskId,String nativeThreadId,String challengeId,String signature){ }
}
