package org.dromara.web.enterprise.gateway;

import cn.dev33.satoken.annotation.SaIgnore;
import jakarta.servlet.http.HttpServletRequest;
import org.dromara.common.core.domain.R;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.web.bind.annotation.*;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.EnterpriseException;
import java.util.*;

/** Desktop history/discovery only; the old per-request proof write remains explicitly closed. */
@SaIgnore @RestController @RequestMapping("/desktop/ai/native-request-registrations")
@ConditionalOnProperty(name={"enterprise.enabled","enterprise.ai.gateway.enabled"},havingValue="true")
public final class DesktopRequestRegistrationController {
    public record Proof(int schemaVersion,String profile,String signature){@Override public String toString(){return "Proof[schemaVersion="+schemaVersion+"]";}}
    private final NativeRequestRegistrationStore registrations;private final EnterpriseSessions sessions;
    public DesktopRequestRegistrationController(NativeRequestRegistrationStore registrations,EnterpriseSessions sessions){this.registrations=registrations;this.sessions=sessions;}
    @GetMapping public R<Map<String,Object>> discover(@RequestParam Map<String,String> input,HttpServletRequest request){
        var required=Set.of("taskId","generation","credentialId","bindingId","leaseId","executionInstanceId","nativeThreadId","nativeTurnId");
        var allowed=new HashSet<>(required);allowed.add("additionalCredentialIds");AiJson.query(allowed);
        if(!(input.keySet().equals(required)||input.keySet().equals(allowed))||request.getParameterMap().values().stream().anyMatch(values->values.length!=1))throw AiJson.invalid();
        var scope=new GatewayRequestHoldStore.DiscoveryScope(input.get("taskId"),input.get("generation"),input.get("credentialId"),
            input.get("bindingId"),input.get("leaseId"),input.get("executionInstanceId"),input.get("nativeThreadId"),input.get("nativeTurnId"));
        if(!input.containsKey("additionalCredentialIds"))return R.ok(NativeRequestProtocol.discovery(registrations.desktopDiscover(scope)));
        var additional=Arrays.asList(input.get("additionalCredentialIds").split(",",-1));
        if(additional.size()>15||additional.stream().map(AiJson::uuid).anyMatch(id->id.equals(AiJson.uuid(scope.credentialId())))||additional.stream().map(AiJson::uuid).distinct().count()!=additional.size())throw AiJson.invalid();
        additional.forEach(AiJson::uuid);
        return R.ok(NativeRequestProtocol.discovery(registrations.desktopDiscover(scope,additional)));
    }
    @GetMapping("/{id}") public R<Map<String,Object>> get(@PathVariable String id){
        AiJson.query(Set.of());return R.ok(NativeRequestProtocol.snapshot(registrations.desktopGet(AiJson.uuid(id).toString())));
    }
    @PostMapping(value="/{id}:prove",consumes="application/json") public R<Map<String,Object>> prove(@PathVariable String id,HttpServletRequest request) {
        AiJson.query(Set.of());sessions.requireDesktop();
        throw new EnterpriseException("LEGACY_EXECUTION_WRITE_RETIRED",410,"旧任务凭据与请求准入已停止写入，请更新客户端使用当前会话链路");
    }
}
