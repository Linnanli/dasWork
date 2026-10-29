package org.dromara.web.enterprise.model;

import cn.dev33.satoken.annotation.SaIgnore;
import jakarta.servlet.http.HttpServletRequest;
import org.dromara.common.core.domain.R;
import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.gateway.NativeV1Contracts;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.web.bind.annotation.*;
import java.util.Collections;
import java.util.Set;

/** Explicit native read contract; refreshing cannot retry permission writes or issue/adopt a Key. */
@RestController @SaIgnore @RequestMapping("/enterprise/ai/grants")
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class NativeModelPermissionReadController {
    private final EnterpriseSessions sessions;private final NativeModelPermissionReadService reads;
    public NativeModelPermissionReadController(EnterpriseSessions sessions,NativeModelPermissionReadService reads){this.sessions=sessions;this.reads=reads;}
    /** Read only; no filters, alternate subject selector or mutation method. */
    @GetMapping("/{type}/{id}/native-sync")
    public R<NativeModelPermissionReadContracts.View> read(@PathVariable String type,@PathVariable String id,HttpServletRequest request){
        var headers=Collections.list(request.getHeaders("X-Daswork-AI-Contract"));
        if(headers.size()!=1||!NativeV1Contracts.VERSION.equals(headers.getFirst()))throw new EnterpriseException("AI_CONTRACT_REQUIRED",400,"此查询需要明确的原生接口版本");
        AiJson.query(Set.of());return R.ok(reads.read(sessions.requireAiAdmin(),type,id));
    }
}
