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

/** Binary signed metadata input. Paths, trust enrollment, credentials and Docker access are absent from this API. */
@RestController @SaIgnore @ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
@RequestMapping("/enterprise/ai/native-fleet")
public final class NativeFleetController {
    private final EnterpriseSessions sessions;private final NativeFleetService service;
    public NativeFleetController(EnterpriseSessions sessions,NativeFleetService service){this.sessions=sessions;this.service=service;}
    @PostMapping(value="/observations",consumes="application/octet-stream",headers="X-Daswork-AI-Contract=LITELLM_NATIVE_V1")
    public R<NativeFleetContracts.Receipt> ingest(HttpServletRequest request,
        @RequestHeader("X-Daswork-Fleet-Collector") String collector,@RequestHeader("X-Daswork-Fleet-Signature") String signature) throws IOException {
        AiJson.query(Set.of());var actor=sessions.requireAiAdmin();
        NativeFleetCodec.require(request.getContentLengthLong()<=NativeFleetCodec.MAX_SNAPSHOT);
        byte[] raw=request.getInputStream().readNBytes(NativeFleetCodec.MAX_SNAPSHOT+1);
        return R.ok(service.ingest(actor,collector,signature,raw));
    }
    @GetMapping(value="/observations/{id}",headers="X-Daswork-AI-Contract=LITELLM_NATIVE_V1")
    public R<NativeFleetContracts.Receipt> get(@PathVariable String id){AiJson.query(Set.of());return R.ok(service.get(sessions.requireAiAdmin(),id));}
    @GetMapping(value="/current",headers="X-Daswork-AI-Contract=LITELLM_NATIVE_V1")
    public R<NativeFleetContracts.Current> current(){AiJson.query(Set.of());return R.ok(service.current(sessions.requireAiAdmin()));}
}
