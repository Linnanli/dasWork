package org.dromara.web.enterprise.gateway;

import cn.dev33.satoken.annotation.SaIgnore;
import jakarta.servlet.http.HttpServletRequest;
import org.dromara.common.core.domain.R;
import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.web.bind.annotation.*;

import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.charset.*;
import java.util.*;

/** Existing grant subject scope; no caller-selected Key, binding, model list, expiry or retry sender. */
@SaIgnore @RestController @RequestMapping("/enterprise/ai/grants")
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class NativeSessionAccessController {
    private final EnterpriseSessions sessions;private final ObjectProvider<NativeSessionAccessService> services;private final AiJson json;
    public NativeSessionAccessController(EnterpriseSessions sessions,ObjectProvider<NativeSessionAccessService> services,AiJson json){
        this.sessions=sessions;this.services=services;this.json=json;
    }
    @GetMapping("/{type}/{id}/session-sync")
    public R<NativeSessionAccessRepository.View> view(@PathVariable String type,@PathVariable String id,HttpServletRequest request){
        contract(request);return R.ok(service().view(sessions.requireAiAdmin(),type,id));
    }
    @PostMapping(value="/{type}/{id}/session-sync:reconcile",consumes="application/json")
    public R<NativeSessionAccessRepository.View> reconcile(@PathVariable String type,@PathVariable String id,HttpServletRequest request) throws IOException {
        contract(request);var actor=sessions.requireAiAdmin();
        if(request.getContentLengthLong()>512)throw AiJson.invalid();byte[] input=request.getInputStream().readNBytes(513);
        if(input.length>512)throw AiJson.invalid();
        try{json.read(StandardCharsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT).onUnmappableCharacter(CodingErrorAction.REPORT)
            .decode(ByteBuffer.wrap(input)).toString(),Empty.class);}
        catch(CharacterCodingException invalid){throw AiJson.invalid();}
        return R.ok(service().reconcile(actor,type,id));
    }
    private void contract(HttpServletRequest request){
        if(!Collections.list(request.getHeaders("X-Daswork-AI-Contract")).equals(List.of(NativeSessionKeyContract.VERSION)))
            throw new EnterpriseException("AI_CONTRACT_REQUIRED",400,"此操作需要明确的会话 Key 接口版本");
        AiJson.query(Set.of());
    }
    private NativeSessionAccessService service(){var service=services.getIfAvailable();if(service==null)throw new EnterpriseException("SESSION_ACCESS_UNAVAILABLE",503,"会话 Key 授权同步未配置");return service;}
    private record Empty() { }
}
