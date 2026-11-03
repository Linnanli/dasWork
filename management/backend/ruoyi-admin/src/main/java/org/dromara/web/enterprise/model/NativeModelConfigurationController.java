package org.dromara.web.enterprise.model;

import cn.dev33.satoken.annotation.SaIgnore;
import org.dromara.common.core.domain.R;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.web.bind.annotation.*;
import java.util.Set;
import static org.dromara.web.enterprise.model.NativeModelCatalogContracts.*;

@RestController @SaIgnore
@RequestMapping("/enterprise/ai/models/{id}/configuration")
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class NativeModelConfigurationController {
    private final EnterpriseSessions sessions;private final NativeModelConfigurationService configurations;private final AiJson json;
    public NativeModelConfigurationController(EnterpriseSessions sessions,NativeModelConfigurationService configurations,AiJson json){this.sessions=sessions;this.configurations=configurations;this.json=json;}
    @PutMapping(headers="X-Daswork-AI-Contract=LITELLM_NATIVE_V1")
    public R<ConfigurationView> save(@PathVariable String id,@RequestBody String body){
        AiJson.query(Set.of());var actor=sessions.requireAiAdmin();return R.ok(configurations.save(actor,sessions.aiOriginReference(),id,json.read(body,SaveConfiguration.class)));
    }
    @GetMapping(headers="X-Daswork-AI-Contract=LITELLM_NATIVE_V1")
    public R<ConfigurationView> current(@PathVariable String id,@RequestParam(required=false) String commandId){
        AiJson.query(Set.of("commandId"));return R.ok(configurations.current(sessions.requireAiAdmin(),id,commandId));
    }
    @GetMapping(value="/pricing-schema",headers="X-Daswork-AI-Contract=LITELLM_NATIVE_V1")
    public R<java.util.Map<String,Object>> schema(){
        AiJson.query(Set.of());return R.ok(configurations.pricingSchema(sessions.requireAiAdmin()));
    }
    @GetMapping(value="/effective-cost",headers="X-Daswork-AI-Contract=LITELLM_NATIVE_V1")
    public R<EffectiveCostView> effectiveCost(@PathVariable String id){
        AiJson.query(Set.of());return R.ok(configurations.effectiveCost(sessions.requireAiAdmin(),id));
    }
}
