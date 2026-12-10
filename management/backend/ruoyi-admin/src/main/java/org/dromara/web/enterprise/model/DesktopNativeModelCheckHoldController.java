package org.dromara.web.enterprise.model;

import cn.dev33.satoken.annotation.SaIgnore;
import org.dromara.common.core.domain.R;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import jakarta.servlet.http.HttpServletRequest;
import java.util.Map;
import java.util.Set;

/** Main-only original observation discovery; it cannot confirm a case or grant a model send. */
@SaIgnore
@RestController
@RequestMapping("/desktop/ai/native-diagnostic-holds")
@ConditionalOnProperty(name = {"enterprise.enabled", "enterprise.ai.gateway.enabled"}, havingValue = "true")
public final class DesktopNativeModelCheckHoldController {
    private static final Set<String> FIELDS = Set.of("operationId", "nativeThreadId", "nativeTurnId");
    private final DesktopNativeModelCheckHoldService service;

    public DesktopNativeModelCheckHoldController(DesktopNativeModelCheckHoldService service) {
        this.service = service;
    }

    @GetMapping
    public R<DesktopNativeModelCheckHoldService.Discovery> discover(@RequestParam Map<String, String> input,
                                                                     HttpServletRequest request) {
        AiJson.query(FIELDS);
        if (!input.keySet().equals(FIELDS)
            || request.getParameterMap().values().stream().anyMatch(values -> values.length != 1))
            throw AiJson.invalid();
        return R.ok(service.discover(input.get("operationId"), input.get("nativeThreadId"), input.get("nativeTurnId")));
    }
}
