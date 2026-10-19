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

/** Signed operator input and redacted receipt only; no Docker or worker control endpoint. */
@RestController @SaIgnore @ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
@RequestMapping("/enterprise/ai/native-fleet/process-censuses")
public final class NativeProcessCensusController {
    private final EnterpriseSessions sessions;private final NativeProcessCensusService service;
    public NativeProcessCensusController(EnterpriseSessions sessions,NativeProcessCensusService service){this.sessions=sessions;this.service=service;}
    @PostMapping(consumes="application/octet-stream",headers="X-Daswork-AI-Contract=LITELLM_NATIVE_V1")
    public R<NativeProcessCensus.Receipt> ingest(HttpServletRequest request,
        @RequestHeader("X-Daswork-Fleet-Collector") String collector,
        @RequestHeader("X-Daswork-Fleet-Signature") String signature) throws IOException {
        AiJson.query(Set.of());var actor=sessions.requireAiAdmin();
        NativeFleetCodec.require(request.getContentLengthLong()<=NativeFleetCodec.MAX_SNAPSHOT);
        byte[] raw=request.getInputStream().readNBytes(NativeFleetCodec.MAX_SNAPSHOT+1);
        return R.ok(service.ingest(actor,collector,signature,raw));
    }
    @GetMapping(value="/{id}",headers="X-Daswork-AI-Contract=LITELLM_NATIVE_V1")
    public R<NativeProcessCensus.Receipt> get(@PathVariable String id){AiJson.query(Set.of());return R.ok(service.get(sessions.requireAiAdmin(),id));}
}
