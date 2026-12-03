package org.dromara.web.enterprise.model;

import cn.dev33.satoken.annotation.SaIgnore;
import org.dromara.common.core.domain.R;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.web.bind.annotation.*;
import java.util.Set;
import static org.dromara.web.enterprise.model.AiGrantContracts.*;

/** Enterprise default model preference. */
@RestController
@RequestMapping("/enterprise/ai")
@SaIgnore
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public class ModelControlController {
    private final EnterpriseSessions sessions;private final AiJson json;private final ModelGrantService grants;
    public ModelControlController(EnterpriseSessions sessions,AiJson json,ModelGrantService grants) {this.sessions=sessions;this.json=json;this.grants=grants;}
    @GetMapping("/default-model")
    public R<DefaultView> defaultModel() {AiJson.query(Set.of());return R.ok(grants.getDefault(sessions.requireAiAdmin()));}
    @PutMapping("/default-model")
    public R<DefaultView> defaultModel(@RequestBody String body) {AiJson.query(Set.of());return R.ok(grants.saveDefault(sessions.requireAiAdmin(),json.read(body,SaveDefault.class)));}
}
