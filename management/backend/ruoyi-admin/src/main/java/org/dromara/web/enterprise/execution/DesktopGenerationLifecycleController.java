package org.dromara.web.enterprise.execution;

import cn.dev33.satoken.annotation.SaIgnore;
import org.dromara.common.core.domain.R;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.web.bind.annotation.*;
import java.nio.charset.StandardCharsets;
import java.util.Set;
import static org.dromara.web.enterprise.execution.DesktopGenerationLifecycleProof.*;

/** Business-signed denial and Main-reported result; no model request, Key material or settlement authority. */
@SaIgnore
@RestController
@RequestMapping("/desktop/ai")
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class DesktopGenerationLifecycleController {
    private final DesktopGenerationLifecycleService lifecycle;private final AiJson json;
    public DesktopGenerationLifecycleController(DesktopGenerationLifecycleService lifecycle,AiJson json){this.lifecycle=lifecycle;this.json=json;}
    @PostMapping("/tasks/{taskId}/generations/{generation}/lifecycle/challenges") public R<?> challenge(@PathVariable String taskId,@PathVariable String generation,@RequestBody String body){var input=read(body,Intent.class);same(taskId,generation,input);return R.ok(lifecycle.challenge(input));}
    @PostMapping("/tasks/{taskId}/generations/{generation}/lifecycle") public R<?> record(@PathVariable String taskId,@PathVariable String generation,@RequestBody String body){var input=read(body,Signed.class);same(taskId,generation,input.intent());return R.ok(lifecycle.record(input.intent(),input.challengeId(),input.signature()));}
    @GetMapping("/generation-lifecycle-operations/{operationId}") public R<?> operation(@PathVariable String operationId){AiJson.query(Set.of());return R.ok(lifecycle.operation(operationId));}
    private <T>T read(String body,Class<T> type){AiJson.query(Set.of());if(body.getBytes(StandardCharsets.UTF_8).length>16384)throw AiJson.invalid();return json.read(body,type);}
    private static void same(String task,String generation,Intent raw){var input=normalize(raw);if(!AiJson.uuid(task).toString().equals(input.taskId())||!generation.equals(input.generation()))throw AiJson.invalid();}
    public record Signed(Intent intent,String challengeId,String signature){ }
}
