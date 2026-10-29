package org.dromara.web.enterprise.gateway;

import cn.dev33.satoken.annotation.SaIgnore;
import jakarta.servlet.http.HttpServletRequest;
import org.dromara.common.core.domain.R;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.web.bind.annotation.*;
import java.io.IOException;
import java.util.Set;

/** Signed operator metadata only; never enrolls routes, trust keys or Docker access. */
@RestController @SaIgnore @ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
@RequestMapping("/enterprise/ai/native-fleet/direct-ingresses")
public final class NativeDirectIngressController {
    private final EnterpriseSessions sessions;
    private final NativeDirectIngressService service;
    public NativeDirectIngressController(EnterpriseSessions sessions,NativeDirectIngressService service){this.sessions=sessions;this.service=service;}
    @PostMapping(consumes="application/octet-stream",headers="X-Daswork-AI-Contract=LITELLM_NATIVE_V1")
    public R<NativeDirectIngress.Receipt> ingest(HttpServletRequest request,
        @RequestHeader("X-Daswork-Fleet-Collector") String collector,@RequestHeader("X-Daswork-Fleet-Signature") String signature) throws IOException {
        AiJson.query(Set.of());var actor=sessions.requireAiAdmin();
        NativeFleetCodec.require(request.getContentLengthLong()<=NativeDirectIngress.MAX_BYTES);
        return R.ok(service.ingest(actor,collector,signature,request.getInputStream().readNBytes(NativeDirectIngress.MAX_BYTES+1)));
    }
    @GetMapping(value="/{id}",headers="X-Daswork-AI-Contract=LITELLM_NATIVE_V1")
    public R<NativeDirectIngress.Receipt> get(@PathVariable String id){AiJson.query(Set.of());return R.ok(service.get(sessions.requireAiAdmin(),id));}
}
