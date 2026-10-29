package org.dromara.web.enterprise.gateway;

import cn.dev33.satoken.annotation.SaIgnore;
import org.dromara.common.core.domain.R;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.Set;

/** No user-selected native filters or request bodies; only the persisted admission ID can select a source. */
@SaIgnore
@RestController
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
@RequestMapping(value="/enterprise/ai/traces/requests",headers="X-Daswork-AI-Contract=LITELLM_NATIVE_V1")
public final class NativeTaskRequestLogReadController {
    private final EnterpriseSessions sessions;
    private final NativeTaskRequestLogReadService reads;
    public NativeTaskRequestLogReadController(EnterpriseSessions sessions,NativeTaskRequestLogReadService reads){this.sessions=sessions;this.reads=reads;}
    @GetMapping("/{requestId}/native-log") public R<NativeTaskRequestLogReadService.View> read(@PathVariable String requestId){
        AiJson.query(Set.of());return R.ok(reads.read(sessions.requireAiAdmin(),requestId));
    }
}
