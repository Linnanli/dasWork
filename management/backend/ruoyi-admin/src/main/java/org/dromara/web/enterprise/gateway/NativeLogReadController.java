package org.dromara.web.enterprise.gateway;

import cn.dev33.satoken.annotation.SaIgnore;
import org.dromara.common.core.domain.R;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.web.bind.annotation.*;
import java.util.Set;

/** Closed business filters only. The public request/call id is never a Key/hash lookup. */
@SaIgnore @RestController
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
@RequestMapping(value="/enterprise/ai/native-logs",headers="X-Daswork-AI-Contract=LITELLM_NATIVE_LOGS_V1")
public final class NativeLogReadController {
    private final EnterpriseSessions sessions;private final NativeLogReadService reads;
    public NativeLogReadController(EnterpriseSessions sessions,NativeLogReadService reads){this.sessions=sessions;this.reads=reads;}
    @GetMapping public R<NativeLogContracts.View> read(@RequestParam String startDate,@RequestParam String endDate,
        @RequestParam(required=false) String employeeId,@RequestParam(required=false) String departmentId,@RequestParam(required=false) String modelId,
        @RequestParam(required=false) String status,@RequestParam(required=false) String requestId,
        @RequestParam(defaultValue="1") int page,@RequestParam(defaultValue="20") int pageSize){
        AiJson.query(Set.of("startDate","endDate","employeeId","departmentId","modelId","status","requestId","page","pageSize"));
        return R.ok(reads.read(sessions.requireManagement(),new NativeLogContracts.Query(startDate,endDate,employeeId,departmentId,modelId,status,requestId,page,pageSize)));
    }
}
