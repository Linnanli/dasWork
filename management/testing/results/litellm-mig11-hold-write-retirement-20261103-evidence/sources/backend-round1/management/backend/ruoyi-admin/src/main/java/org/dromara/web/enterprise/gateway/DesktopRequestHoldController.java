package org.dromara.web.enterprise.gateway;

import cn.dev33.satoken.annotation.SaIgnore;
import jakarta.servlet.http.HttpServletRequest;
import org.dromara.common.core.domain.R;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.web.bind.annotation.*;
import java.util.*;

/** Desktop original history and discovery; old per-request confirmation remains closed. */
@SaIgnore @RestController @RequestMapping("/desktop/ai/native-request-holds")
@ConditionalOnProperty(name={"enterprise.enabled","enterprise.ai.gateway.enabled"},havingValue="true")
public final class DesktopRequestHoldController {
    public record Confirmation(int schemaVersion,String signature){@Override public String toString(){return "Confirmation[schemaVersion="+schemaVersion+"]";}}
    private final DesktopRequestHoldService service;private final org.dromara.web.enterprise.EnterpriseSessions sessions;
    public DesktopRequestHoldController(DesktopRequestHoldService service,org.dromara.web.enterprise.EnterpriseSessions sessions){this.service=service;this.sessions=sessions;}
    @GetMapping public R<Map<String,Object>> discover(@RequestParam Map<String,String> input,HttpServletRequest request){
        var fields=Set.of("taskId","generation","credentialId","bindingId","leaseId","executionInstanceId","nativeThreadId","nativeTurnId");
        AiJson.query(fields);
        if(!input.keySet().equals(fields)||request.getParameterMap().values().stream().anyMatch(values->values.length!=1))throw AiJson.invalid();
        return R.ok(service.discover(new GatewayRequestHoldStore.DiscoveryScope(input.get("taskId"),input.get("generation"),input.get("credentialId"),
            input.get("bindingId"),input.get("leaseId"),input.get("executionInstanceId"),input.get("nativeThreadId"),input.get("nativeTurnId"))));
    }
    @GetMapping("/{id}") public R<Map<String,Object>> get(@PathVariable String id){AiJson.query(Set.of());return R.ok(service.get(id));}
    @PostMapping(value="/{id}:confirm",consumes="application/json") public R<Map<String,Object>> confirm(@PathVariable String id,HttpServletRequest request) {
        AiJson.query(Set.of());sessions.requireDesktop();throw new EnterpriseException("LEGACY_EXECUTION_WRITE_RETIRED",410,"旧任务凭据与请求准入已停止写入，请更新客户端使用当前会话链路");
    }
}
