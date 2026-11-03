package org.dromara.web.enterprise.execution;

import cn.dev33.satoken.annotation.SaIgnore;
import org.dromara.common.core.domain.R;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.web.bind.annotation.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import static org.dromara.web.enterprise.execution.DesktopGenerationProof.*;

/** Main's current signed intent only. This entry cannot create credentials or dispatch a model request. */
@SaIgnore
@org.springframework.boot.test.context.TestComponent
@RestController
@RequestMapping("/desktop/ai/tasks/{taskId}/generations")
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class HistoricalDesktopGenerationControllerFixture {
    private final HistoricalDesktopGenerationServiceFixture generations;private final AiJson json;
    public HistoricalDesktopGenerationControllerFixture(HistoricalDesktopGenerationServiceFixture generations,AiJson json){this.generations=generations;this.json=json;}
    @PostMapping("/challenges") public R<Map<String,Object>> challenge(@PathVariable String taskId,@RequestBody String body) {
        var input=read(body,Intent.class);sameTask(taskId,input.taskId());return R.ok(generations.challenge(input));
    }
    @PostMapping public R<Map<String,Object>> create(@PathVariable String taskId,@RequestBody String body) {
        var input=read(body,Create.class);sameTask(taskId,input.taskId());return R.ok(generations.create(new Intent(input.schemaVersion(),input.operationId(),input.taskId(),input.expectedVersion(),input.executionInstanceId(),input.nativeThreadId(),input.contextMode(),input.resumeFromGeneration(),input.selection(),input.executionMode()),input.challengeId(),input.signature()));
    }
    private <T>T read(String body,Class<T> type){AiJson.query(Set.of());if(body.getBytes(StandardCharsets.UTF_8).length>16384)throw AiJson.invalid();return json.read(body,type);}
    private static void sameTask(String path,String body){if(!AiJson.uuid(path).equals(AiJson.uuid(body)))throw AiJson.invalid();}
    public record Create(int schemaVersion,String operationId,String taskId,String expectedVersion,String executionInstanceId,String nativeThreadId,
        String contextMode,String resumeFromGeneration,Selection selection,String challengeId,String signature,String executionMode) { }
}
