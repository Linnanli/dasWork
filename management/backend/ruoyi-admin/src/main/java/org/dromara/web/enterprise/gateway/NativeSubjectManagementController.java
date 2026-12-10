package org.dromara.web.enterprise.gateway;

import cn.dev33.satoken.annotation.SaIgnore;
import org.dromara.common.core.domain.R;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.integration.AiContracts.Page;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import java.util.Set;
import static org.dromara.web.enterprise.gateway.NativeSubjectManagementContracts.*;

/** Explicit native contract; EnterpriseSessions owns Web authority instead of upstream demo permissions. */
@RestController @SaIgnore
@RequestMapping(value="/enterprise/ai/native-subjects",headers="X-Daswork-AI-Contract=LITELLM_NATIVE_V1")
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class NativeSubjectManagementController {
    private final EnterpriseSessions sessions;private final NativeSubjectManagementService subjects;private final AiJson json;
    public NativeSubjectManagementController(EnterpriseSessions sessions,NativeSubjectManagementService subjects,AiJson json){this.sessions=sessions;this.subjects=subjects;this.json=json;}
    @GetMapping public R<Page<View>> list(@RequestParam(required=false) NativeV1Contracts.Subject subject,@RequestParam(required=false) String subjectId,
        @RequestParam(defaultValue="1") int page,@RequestParam(defaultValue="20") int pageSize){
        AiJson.query(Set.of("subject","subjectId","page","pageSize"));return R.ok(subjects.list(sessions.requireAiAdmin(),subject,subjectId,page,pageSize));
    }
    @GetMapping("/{id}") public R<View> get(@PathVariable String id){AiJson.query(Set.of());return R.ok(subjects.get(sessions.requireAiAdmin(),id));}
    @PostMapping public ResponseEntity<R<NativeSubjectService.Mapping>> create(@RequestBody String body){
        AiJson.query(Set.of());var actor=sessions.requireAiAdmin();return ResponseEntity.status(201).body(R.ok(subjects.create(actor,json.read(body,Create.class))));
    }
    @PostMapping("/{id}:provision") public ResponseEntity<R<Receipt>> provision(@PathVariable String id,@RequestBody String body){return act(id,body,Action.PROVISION);}
    @PostMapping("/{id}:reconcile") public ResponseEntity<R<Receipt>> reconcile(@PathVariable String id,@RequestBody String body){return act(id,body,Action.RECONCILE);}
    private ResponseEntity<R<Receipt>> act(String id,String body,Action action){
        AiJson.query(Set.of());var actor=sessions.requireAiAdmin();return ResponseEntity.status(202).body(R.ok(subjects.act(actor,id,action,json.read(body,Mutation.class))));
    }
}
