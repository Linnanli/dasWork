package org.dromara.web.enterprise.execution;

import cn.dev33.satoken.annotation.SaIgnore;
import org.dromara.common.core.domain.R;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.web.bind.annotation.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import static org.dromara.web.enterprise.execution.DesktopCredentialCleanupProof.*;

/** Current Desktop owner cleanup, with distinct signed intent and historical metadata-only recovery. */
@SaIgnore
@RestController
@RequestMapping("/desktop/ai")
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class DesktopCredentialCleanupController {
    private final DesktopCredentialCleanupService cleanup;private final AiJson json;
    public DesktopCredentialCleanupController(DesktopCredentialCleanupService cleanup,AiJson json){this.cleanup=cleanup;this.json=json;}
    @PostMapping("/tasks/{taskId}/credential-cleanup-challenges") public R<Map<String,Object>> challenge(@PathVariable String taskId,@RequestBody String body){var input=normalize(read(body,Intent.class));sameTask(taskId,input.taskId());return R.ok(cleanup.challenge(input));}
    @PostMapping("/tasks/{taskId}/credentials:revoke") public R<Map<String,Object>> revoke(@PathVariable String taskId,@RequestBody String body){var value=read(body,Create.class);var input=normalize(new Intent(value.schemaVersion(),value.operationId(),value.taskId(),value.executionInstanceId(),value.credentialOperationId()));sameTask(taskId,input.taskId());return R.ok(cleanup.revoke(input,value.challengeId(),value.signature()));}
    @GetMapping("/credential-cleanups/{id}") public R<Map<String,Object>> operation(@PathVariable String id){AiJson.query(Set.of());return R.ok(cleanup.operation(id));}
    private <T>T read(String body,Class<T> type){AiJson.query(Set.of());if(body.getBytes(StandardCharsets.UTF_8).length>8192)throw AiJson.invalid();return json.read(body,type);}
    private static void sameTask(String path,String body){if(!AiJson.uuid(path).equals(AiJson.uuid(body)))throw AiJson.invalid();}
    public record Create(int schemaVersion,String operationId,String taskId,String executionInstanceId,String credentialOperationId,String challengeId,String signature) { }
}
