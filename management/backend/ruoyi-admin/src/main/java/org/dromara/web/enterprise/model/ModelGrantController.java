package org.dromara.web.enterprise.model;

import cn.dev33.satoken.annotation.SaIgnore;
import org.dromara.common.core.domain.R;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.web.bind.annotation.*;
import java.util.Set;
import static org.dromara.web.enterprise.model.AiGrantContracts.*;

/** Strict current-administrator Web contracts; organization selectors remain the existing enterprise APIs. */
@RestController
@RequestMapping("/enterprise/ai")
@SaIgnore
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public class ModelGrantController {
    private final EnterpriseSessions sessions;private final AiJson json;private final ModelGrantService grants;private final ModelControlService control;
    public ModelGrantController(EnterpriseSessions sessions,AiJson json,ModelGrantService grants,ModelControlService control) {this.sessions=sessions;this.json=json;this.grants=grants;this.control=control;}
    @GetMapping("/grants/{subjectType}/{subjectId}")
    public R<GrantView> grant(@PathVariable String subjectType,@PathVariable String subjectId) {AiJson.query(Set.of());return R.ok(grants.get(sessions.requireAiAdmin(),subjectType,subjectId));}
    @PostMapping("/grants:preview")
    public R<GrantPreview> preview(@RequestBody String body) {AiJson.query(Set.of());return R.ok(grants.preview(sessions.requireAiAdmin(),json.read(body,GrantPreviewRequest.class)));}
    @PutMapping("/grants/{subjectType}/{subjectId}")
    public R<GrantView> save(@PathVariable String subjectType,@PathVariable String subjectId,@RequestBody String body) {AiJson.query(Set.of());return R.ok(grants.save(sessions.requireAiAdmin(),subjectType,subjectId,json.read(body,SaveGrant.class)));}
    @GetMapping("/default-model")
    public R<DefaultView> defaultModel() {AiJson.query(Set.of());return R.ok(grants.getDefault(sessions.requireAiAdmin()));}
    @PutMapping("/default-model")
    public R<DefaultView> defaultModel(@RequestBody String body) {AiJson.query(Set.of());return R.ok(grants.saveDefault(sessions.requireAiAdmin(),json.read(body,SaveDefault.class)));}
    @PostMapping("/providers/{id}/disable")
    public R<ProviderDisabled> disableProvider(@PathVariable String id,@RequestBody String body) {AiJson.query(Set.of());return R.ok(control.provider(sessions.requireAiAdmin(),id,json.read(body,Disable.class)));}
    @PostMapping("/models/{id}/disable")
    public R<ModelDisabled> disableModel(@PathVariable String id,@RequestBody String body) {AiJson.query(Set.of());return R.ok(control.model(sessions.requireAiAdmin(),id,json.read(body,Disable.class)));}
}
