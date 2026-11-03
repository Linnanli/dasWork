package org.dromara.web.enterprise.gateway;

import cn.dev33.satoken.annotation.SaIgnore;
import jakarta.servlet.http.HttpServletRequest;
import org.dromara.common.core.domain.R;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.web.bind.annotation.*;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.charset.*;
import java.util.*;

/** Explicit historical Desktop HTTP fixture, excluded from default Boot test scanning and production packaging. */
@org.springframework.boot.test.context.TestComponent
@SaIgnore @RestController @RequestMapping("/desktop/ai/native-request-holds")
@ConditionalOnProperty(name={"enterprise.enabled","enterprise.ai.gateway.enabled"},havingValue="true")
public final class HistoricalDesktopRequestHoldControllerFixture {
    public record Confirmation(int schemaVersion,String signature){@Override public String toString(){return "Confirmation[schemaVersion="+schemaVersion+"]";}}
    private final HistoricalDesktopRequestHoldServiceFixture service;private final AiJson json;
    public HistoricalDesktopRequestHoldControllerFixture(HistoricalDesktopRequestHoldServiceFixture service,AiJson json){this.service=service;this.json=json;}
    @GetMapping public R<Map<String,Object>> discover(@RequestParam Map<String,String> input,HttpServletRequest request){
        var fields=Set.of("taskId","generation","credentialId","bindingId","leaseId","executionInstanceId","nativeThreadId","nativeTurnId");
        AiJson.query(fields);
        if(!input.keySet().equals(fields)||request.getParameterMap().values().stream().anyMatch(values->values.length!=1))throw AiJson.invalid();
        return R.ok(service.discover(new GatewayRequestHoldStore.DiscoveryScope(input.get("taskId"),input.get("generation"),input.get("credentialId"),
            input.get("bindingId"),input.get("leaseId"),input.get("executionInstanceId"),input.get("nativeThreadId"),input.get("nativeTurnId"))));
    }
    @GetMapping("/{id}") public R<Map<String,Object>> get(@PathVariable String id){AiJson.query(Set.of());return R.ok(service.get(id));}
    @PostMapping(value="/{id}:confirm",consumes="application/json") public R<Map<String,Object>> confirm(@PathVariable String id,HttpServletRequest request) throws IOException {
        AiJson.query(Set.of());if(request.getContentLengthLong()>1024)throw oversized();byte[] body=request.getInputStream().readNBytes(1025);if(body.length>1024)throw oversized();
        String text;try{text=StandardCharsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT).onUnmappableCharacter(CodingErrorAction.REPORT).decode(ByteBuffer.wrap(body)).toString();}catch(CharacterCodingException failure){throw AiJson.invalid();}
        Confirmation input=json.read(text,Confirmation.class);
        if(input.schemaVersion()!=1||input.signature()==null||!input.signature().matches("[A-Za-z0-9+/]{86}=="))throw AiJson.invalid();
        return R.ok(service.confirm(id,input.signature()));
    }
    private static EnterpriseException oversized(){return new EnterpriseException("VALIDATION_ERROR",413,"签名确认信封超出大小限制");}
}
