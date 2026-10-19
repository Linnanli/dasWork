package org.dromara.web.enterprise.gateway;

import cn.dev33.satoken.annotation.SaIgnore;
import org.dromara.common.core.domain.R;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.integration.*;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import java.util.Set;
import static org.dromara.web.enterprise.gateway.NativeBudgetManagementContracts.*;
import static org.dromara.web.enterprise.gateway.NativeBudgetContracts.SubjectType;

/** Only a current normal enterprise-admin Web identity can preview or accept a budget mutation. */
@RestController @SaIgnore
@RequestMapping(value="/enterprise/ai/budgets",headers="X-Daswork-AI-Contract=LITELLM_NATIVE_V1")
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class NativeBudgetManagementController {
    private final EnterpriseSessions sessions;private final NativeBudgetManagementService budgets;private final AiJson json;
    public NativeBudgetManagementController(EnterpriseSessions sessions,NativeBudgetManagementService budgets,AiJson json){this.sessions=sessions;this.budgets=budgets;this.json=json;}
    @GetMapping("/{subjectType}/{subjectId}/control") public R<Control> get(@PathVariable SubjectType subjectType,@PathVariable String subjectId){
        AiJson.query(Set.of());return R.ok(budgets.get(sessions.requireAiAdmin(),subjectType,subjectId));
    }
    @PostMapping("/{subjectType}/{subjectId}:preview") public R<AiContracts.ImpactPreview> preview(@PathVariable SubjectType subjectType,@PathVariable String subjectId,@RequestBody String body){
        AiJson.query(Set.of());return R.ok(budgets.preview(sessions.requireAiAdmin(),subjectType,subjectId,json.read(body,Proposal.class)));
    }
    @PostMapping("/{subjectType}/{subjectId}:adjust") public ResponseEntity<R<AiContracts.Accepted>> adjust(@PathVariable SubjectType subjectType,@PathVariable String subjectId,@RequestBody String body){
        AiJson.query(Set.of());var actor=sessions.requireAiAdmin();return ResponseEntity.status(202).body(R.ok(budgets.adjust(actor,sessions.aiOriginReference(),subjectType,subjectId,json.read(body,Adjust.class))));
    }
}
