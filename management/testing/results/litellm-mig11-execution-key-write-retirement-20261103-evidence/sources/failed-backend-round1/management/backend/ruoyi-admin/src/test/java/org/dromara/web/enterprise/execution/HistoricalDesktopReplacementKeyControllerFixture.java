package org.dromara.web.enterprise.execution;

import cn.dev33.satoken.annotation.SaIgnore;
import jakarta.servlet.http.HttpServletResponse;
import org.dromara.common.core.domain.R;
import org.dromara.web.enterprise.gateway.HistoricalDesktopReplacementKeyServiceFixture;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.web.bind.annotation.*;
import java.nio.charset.StandardCharsets;
import java.io.IOException;
import java.util.Set;
import static org.dromara.web.enterprise.execution.DesktopReplacementKeyProof.*;

/** Main-only candidate control; material is written only inside the irreversible one-use callback. */
@SaIgnore
@org.springframework.boot.test.context.TestComponent
@RestController
@RequestMapping("/desktop/ai")
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class HistoricalDesktopReplacementKeyControllerFixture {
    private final HistoricalDesktopReplacementKeyServiceFixture keys;private final AiJson json;
    public HistoricalDesktopReplacementKeyControllerFixture(HistoricalDesktopReplacementKeyServiceFixture keys,AiJson json){this.keys=keys;this.json=json;}
    @PostMapping("/tasks/{taskId}/generations/{generation}/replacement-key/challenges") public R<?> challenge(@PathVariable String taskId,@PathVariable String generation,@RequestBody String body){var input=read(body,Intent.class);same(taskId,generation,input);return R.ok(keys.challenge(input));}
    @PostMapping("/tasks/{taskId}/generations/{generation}/replacement-key:issue") public R<?> issue(@PathVariable String taskId,@PathVariable String generation,@RequestBody String body){var input=read(body,Signed.class);same(taskId,generation,input.intent());return R.ok(keys.issue(input.intent(),input.challengeId(),input.signature()));}
    @PostMapping("/tasks/{taskId}/generations/{generation}/replacement-key:claim") public void claim(@PathVariable String taskId,@PathVariable String generation,@RequestBody String body,HttpServletResponse response){
        var input=read(body,Signed.class);same(taskId,generation,input.intent());response.setHeader("Cache-Control","no-store");response.setHeader("Pragma","no-cache");response.setHeader("X-Content-Type-Options","nosniff");
        keys.claim(input.intent(),input.challengeId(),input.signature(),(metadata,key)->{
            try{response.setContentType("application/json");HistoricalDesktopCredentialControllerFixture.writeClaim(json,response.getOutputStream(),input.intent().operationId(),metadata,key);}
            catch(IOException failure){throw new IllegalStateException("One-use replacement output unavailable");}
        });
    }
    @GetMapping("/replacement-key-operations/{operationId}") public R<?> operation(@PathVariable String operationId){AiJson.query(Set.of());return R.ok(keys.operation(operationId));}
    private <T>T read(String body,Class<T> type){AiJson.query(Set.of());if(body.getBytes(StandardCharsets.UTF_8).length>16384)throw AiJson.invalid();return json.read(body,type);}
    private static void same(String task,String generation,Intent raw){var input=normalize(raw);if(!AiJson.uuid(task).toString().equals(input.taskId())||!generation.equals(input.generation()))throw AiJson.invalid();}
    public record Signed(Intent intent,String challengeId,String signature){ }
}
