package org.dromara.web.enterprise.execution;

import cn.dev33.satoken.annotation.SaIgnore;
import jakarta.servlet.http.HttpServletRequest;
import org.dromara.common.core.domain.R;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;
import java.util.Set;

/** Main-only read of the current non-secret diagnostic source. No caller-selected route or Key. */
@SaIgnore
@RestController
@RequestMapping("/desktop/ai/native-diagnostic-bootstrap")
@ConditionalOnProperty(name={"enterprise.enabled","enterprise.ai.gateway.enabled"},havingValue="true")
public final class DesktopNativeDiagnosticBootstrapController {
    private final DesktopNativeDiagnosticBootstrapService service;

    public DesktopNativeDiagnosticBootstrapController(DesktopNativeDiagnosticBootstrapService service) {
        this.service=service;
    }

    @GetMapping
    public R<Map<String,Object>> current(@RequestParam Map<String,String> input,HttpServletRequest request) {
        var fields=Set.of("schemaVersion","operationId","executionInstanceId");
        AiJson.query(fields);
        if(!input.keySet().equals(fields) || !"1".equals(input.get("schemaVersion"))
            || request.getParameterMap().values().stream().anyMatch(values->values.length!=1))throw AiJson.invalid();
        return R.ok(service.current(new DesktopNativeDiagnosticBootstrapService.Input(1,
            input.get("operationId"),input.get("executionInstanceId"))));
    }
}
