package org.dromara.web.enterprise.execution;

import cn.dev33.satoken.annotation.SaIgnore;
import org.dromara.common.core.domain.R;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.web.bind.annotation.*;
import java.nio.charset.StandardCharsets;
import java.util.Set;
import static org.dromara.web.enterprise.execution.DesktopGenerationClosureProof.*;

/** Versioned business generation closure; no model request, Key material, money or next-generation grant. */
@SaIgnore
@RestController
@RequestMapping("/desktop/ai")
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class DesktopGenerationClosureController {
    private final DesktopGenerationClosureService closure;private final AiJson json;
    public DesktopGenerationClosureController(DesktopGenerationClosureService closure,AiJson json){this.closure=closure;this.json=json;}
    @PostMapping("/tasks/{taskId}/generations/{generation}/closure/challenges") public R<?> challenge(@PathVariable String taskId,@PathVariable String generation,@RequestBody String body){var input=read(body,Intent.class);same(taskId,generation,input);return R.ok(closure.challenge(input));}
    @PostMapping("/tasks/{taskId}/generations/{generation}/closure") public R<?> record(@PathVariable String taskId,@PathVariable String generation,@RequestBody String body){var input=read(body,Signed.class);same(taskId,generation,input.intent());return R.ok(closure.record(input.intent(),input.challengeId(),input.signature()));}
    @GetMapping("/generation-closure-operations/{operationId}") public R<?> operation(@PathVariable String operationId){AiJson.query(Set.of());return R.ok(closure.operation(operationId));}
    private <T>T read(String body,Class<T> type){AiJson.query(Set.of());if(body.getBytes(StandardCharsets.UTF_8).length>16384)throw AiJson.invalid();return json.read(body,type);}
    private static void same(String task,String generation,Intent raw){var input=normalize(raw);if(!AiJson.uuid(task).toString().equals(input.taskId())||!generation.equals(input.generation()))throw AiJson.invalid();}
    public record Signed(Intent intent,String challengeId,String signature){ }
}
