package org.dromara.web.enterprise.gateway;

import cn.dev33.satoken.annotation.SaIgnore;
import org.dromara.common.core.domain.R;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.web.bind.annotation.*;

import java.util.Set;

/** Business dates only; no native organization, key, model or diagnostic override. */
@SaIgnore
@RestController
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
@RequestMapping(value="/enterprise/ai",headers="X-Daswork-AI-Contract=LITELLM_NATIVE_V1")
public final class NativeUsageReadController {
    private final EnterpriseSessions sessions;private final NativeUsageReadService reads;
    public NativeUsageReadController(EnterpriseSessions sessions,NativeUsageReadService reads){this.sessions=sessions;this.reads=reads;}
    @GetMapping({"/overview","/usage/summary"}) public R<NativeUsageContracts.View> read(@RequestParam String startDate,@RequestParam String endDate){
        AiJson.query(Set.of("startDate","endDate"));return R.ok(reads.read(sessions.requireAiAdmin(),new NativeUsageContracts.Range(startDate,endDate)));
    }
}
