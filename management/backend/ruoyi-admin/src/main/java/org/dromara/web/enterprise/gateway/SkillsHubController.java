package org.dromara.web.enterprise.gateway;

import cn.dev33.satoken.annotation.SaIgnore;
import org.dromara.common.core.domain.R;
import org.dromara.web.enterprise.EnterpriseActor;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.EnterpriseStore;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.util.Map;

@SaIgnore
@RestController
@ConditionalOnProperty(name = {"enterprise.enabled", "enterprise.ai.native-management.enabled"}, havingValue = "true")
@RequestMapping("/enterprise/skills-hub")
public final class SkillsHubController {
    private final EnterpriseSessions sessions;
    private final EnterpriseStore store;
    private final SkillsHubService hub;
    private final java.util.Optional<SkillsHubRevocations> revocations;

    public SkillsHubController(EnterpriseSessions sessions, EnterpriseStore store, SkillsHubService hub,
                               java.util.Optional<SkillsHubRevocations> revocations) {
        this.revocations = revocations;
        this.sessions = sessions;
        this.store = store;
        this.hub = hub;
    }

    private EnterpriseActor actor() {
        var actor = sessions.requireActor();
        if (!EnterpriseActor.WEB.equals(actor.audience()) || !EnterpriseActor.NORMAL.equals(actor.purpose())) {
            throw new EnterpriseException("WEB_SESSION_REQUIRED", 403, "请使用已完成密码设置的 Web 会话");
        }
        store.requireCurrentActor(actor);
        return actor;
    }

    @GetMapping("/market")
    public R<SkillsHubService.Page> market(@RequestParam SkillsHubService.Kind type,
        @RequestParam(defaultValue = "") String query, @RequestParam(defaultValue = "") String tag,
        @RequestParam(defaultValue = "updated_at") String sort, @RequestParam(defaultValue = "desc") String order,
        @RequestParam(defaultValue = "1") int page, @RequestParam(defaultValue = "20") int size) {
        actor();
        return R.ok(hub.market(type, query.strip(), tag.strip(), sort, order, page, size));
    }

    @GetMapping("/market/{name}")
    public R<Map<String, Object>> detail(@PathVariable String name, @RequestParam(defaultValue = "0") int offset) {
        var user = actor();
        var detail = hub.detail(name,offset);
        if (user.isEnterpriseAdmin() && revocations.isPresent()) {
            detail.put("canRevoke",true);
            revocations.get().annotate(java.util.List.of(detail));
        }
        return R.ok(detail);
    }

    @GetMapping("/unlisted")
    public R<SkillsHubService.Page> unlisted(@RequestParam(defaultValue = "1") int page,
        @RequestParam(defaultValue = "20") int size) {
        var hidden = hub.unlisted(actor(),page,size);
        revocations.ifPresent(service->{
            service.annotate(hidden.items());
            hidden.items().forEach(row->row.put("canRevoke",true));
        });
        return R.ok(hidden);
    }

    private SkillsHubRevocations controls() {
        return revocations.orElseThrow(()->new EnterpriseException("HUB_CONTROL_DISABLED",503,"客户端管理通道未开启"));
    }

    @PostMapping("/revocations")
    public R<SkillsHubRevocations.Commit> revoke(@RequestBody SkillsHubRevocations.Request request) {
        var user = actor();
        user.requireAiAdmin();
        return R.ok(controls().revoke(user,request));
    }

    @GetMapping("/revocations/{operationId}")
    public R<SkillsHubRevocations.Results> results(@PathVariable String operationId,
        @RequestParam(defaultValue = "1") int page, @RequestParam(defaultValue = "20") int size) {
        var user = actor();
        user.requireAiAdmin();
        return R.ok(controls().results(user,operationId,page,size));
    }

    @GetMapping("/lifecycle/{name}/evidence")
    public R<Map<String, Object>> evidence(@PathVariable String name, @RequestParam(required = false) String versionId) {
        return R.ok(hub.evidence(actor(),name,versionId));
    }

    @PostMapping("/lifecycle/{name}/{action}")
    public R<Void> change(@PathVariable String name, @PathVariable SkillsHubService.Action action,
        @RequestBody SkillsHubService.Change change) {
        String changed=hub.change(actor(),name,action,change);
        revocations.ifPresent(service -> service.invalidate(changed));
        return R.ok();
    }

    @GetMapping("/market/{name}/download")
    public ResponseEntity<byte[]> download(@PathVariable String name, @RequestParam String version) {
        actor();
        byte[] content = hub.download(name, version);
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
            .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=" + name + ".zip")
            .header(HttpHeaders.CONTENT_TYPE, "application/zip").body(content);
    }

    @PostMapping(value = "/upload", consumes = "multipart/form-data")
    public R<Map<String, Object>> upload(@RequestParam SkillsHubService.Kind type, @RequestParam String name,
        @RequestParam(defaultValue = "") String version, @RequestParam(defaultValue = "") String description,
        @RequestParam(defaultValue = "") String tags, @RequestParam(required = false) String updated,
        @RequestParam(required = false) String submission, @RequestParam(required = false) Integer revision,
        @RequestParam MultipartFile file) throws IOException {
        var user = actor();
        if (file.isEmpty() || file.getSize() > 10 * 1024 * 1024) throw AiJson.invalid();
        var spec = new SkillsHubService.Upload(type, name, version, description, tags, updated, submission, revision);
        return R.ok(hub.upload(user, spec, file.getBytes()));
    }

    @GetMapping("/submissions")
    public R<SkillsHubService.Page> submissions(@RequestParam(defaultValue = "1") int page,
        @RequestParam(defaultValue = "20") int size) {
        return R.ok(hub.submissions(actor(), page, size));
    }

    @GetMapping("/submissions/{id}")
    public R<Map<String, Object>> submission(@PathVariable String id) {
        return R.ok(hub.submission(actor(), id));
    }

    record Edit(Integer revision, String description) {
        Edit {
            if (revision == null || revision < 0) throw AiJson.invalid();
        }
    }

    @PutMapping("/submissions/{id}")
    public R<Void> revise(@PathVariable String id, @RequestBody Edit edit) {
        hub.revise(actor(), id, edit.revision(), edit.description(), false);
        return R.ok();
    }

    @PostMapping("/submissions/{id}/withdraw")
    public R<Void> withdraw(@PathVariable String id, @RequestBody Edit edit) {
        hub.revise(actor(), id, edit.revision(), null, true);
        return R.ok();
    }

    @GetMapping("/submissions/{id}/scan")
    public R<Map<String, Object>> scan(@PathVariable String id) {
        return R.ok(hub.scan(actor(), id, null));
    }

    @PostMapping("/submissions/{id}/scan")
    public R<Map<String, Object>> start(@PathVariable String id, @RequestBody Edit edit) {
        return R.ok(hub.scan(actor(), id, edit.revision()));
    }

    @PostMapping("/submissions/{id}/approve")
    public R<Void> approve(@PathVariable String id, @RequestBody SkillsHubService.Decision decision) {
        hub.review(actor(), id, decision, true)
            .ifPresent(changed -> revocations.ifPresent(service -> service.invalidate(changed)));
        return R.ok();
    }

    @PostMapping("/submissions/{id}/reject")
    public R<Void> reject(@PathVariable String id, @RequestBody SkillsHubService.Decision decision) {
        hub.review(actor(), id, decision, false);
        return R.ok();
    }
}
