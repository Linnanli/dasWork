package org.dromara.web.enterprise.execution;

import cn.dev33.satoken.annotation.SaIgnore;
import org.dromara.common.core.domain.R;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.web.bind.annotation.*;
import java.nio.charset.StandardCharsets;
import java.util.*;

/** Main-only instance proof endpoints; normal Desktop audience is enforced before any request body is processed. */
@SaIgnore
@RestController
@RequestMapping("/desktop/ai/instances")
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class ExecutionInstanceController {
    private final ExecutionInstanceService instances;private final AiJson json;
    public ExecutionInstanceController(ExecutionInstanceService instances,AiJson json){this.instances=instances;this.json=json;}
    @PostMapping("/challenges")
    public R<Map<String,Object>> challenge(@RequestBody String body){var input=read(body,Challenge.class);return R.ok(instances.challenge(input.requestId(),input.publicKey()));}
    @PostMapping("/registrations")
    public R<Map<String,Object>> register(@RequestBody String body){var input=read(body,Registration.class);return R.ok(instances.register(input.challengeId(),input.signature()));}
    @GetMapping("/{id}")
    public R<Map<String,Object>> get(@PathVariable String id){AiJson.query(Set.of());return R.ok(instances.get(id));}
    private <T>T read(String body,Class<T> type){AiJson.query(Set.of());if(body.getBytes(StandardCharsets.UTF_8).length>8192)throw AiJson.invalid();T input=json.read(body,type);int version=input instanceof Challenge c?c.schemaVersion():((Registration)input).schemaVersion();if(version!=1)throw AiJson.invalid();return input;}
    public record Challenge(int schemaVersion,String requestId,String publicKey){ }
    public record Registration(int schemaVersion,String challengeId,String signature){ }
}
