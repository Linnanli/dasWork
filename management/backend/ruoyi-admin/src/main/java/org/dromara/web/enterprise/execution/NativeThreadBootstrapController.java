package org.dromara.web.enterprise.execution;

import cn.dev33.satoken.annotation.SaIgnore;
import jakarta.servlet.http.HttpServletRequest;
import org.dromara.common.core.domain.R;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.web.bind.annotation.*;
import java.util.*;

/** Fixed read contract for Main only; no caller URL, command, model or credential is accepted. */
@SaIgnore @RestController @RequestMapping("/desktop/ai/native-bootstrap-config")
@ConditionalOnProperty(name={"enterprise.enabled","enterprise.ai.gateway.enabled"},havingValue="true")
public final class NativeThreadBootstrapController {
    private final NativeThreadBootstrapService service;
    public NativeThreadBootstrapController(NativeThreadBootstrapService service){this.service=service;}
    @GetMapping public R<Map<String,Object>> current(@RequestParam Map<String,String> input,HttpServletRequest request){
        if("3".equals(input.get("schemaVersion"))){
            var fields=Set.of("schemaVersion","creationOperationId","clientTaskId");AiJson.query(fields);
            if(!input.keySet().equals(fields)||request.getParameterMap().values().stream().anyMatch(values->values.length!=1))throw AiJson.invalid();
            return R.ok(service.currentSession(new NativeThreadBootstrapService.SessionInput(input.get("creationOperationId"),input.get("clientTaskId"))));
        }
        var fields=Set.of("schemaVersion","creationOperationId","clientTaskId","executionInstanceId");AiJson.query(fields);
        if(!input.keySet().equals(fields)||!Set.of("1","2").contains(input.get("schemaVersion"))
            ||request.getParameterMap().values().stream().anyMatch(values->values.length!=1))throw AiJson.invalid();
        return R.ok(service.current(new NativeThreadBootstrapService.Input(Integer.parseInt(input.get("schemaVersion")),input.get("creationOperationId"),input.get("clientTaskId"),input.get("executionInstanceId"))));
    }
}
