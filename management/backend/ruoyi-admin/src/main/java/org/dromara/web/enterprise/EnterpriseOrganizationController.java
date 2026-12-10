package org.dromara.web.enterprise;

import cn.dev33.satoken.annotation.SaIgnore;
import org.dromara.common.core.domain.R;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;

/** The enterprise business surface; no upstream generic user-role or password mutation is exposed. */
@RestController
@RequestMapping("/enterprise")
@SaIgnore
@ConditionalOnProperty(prefix = "enterprise", name = "enabled", havingValue = "true")
public class EnterpriseOrganizationController {
    private final EnterpriseOrganizationService organization;
    private final EnterpriseSessions sessions;

    public EnterpriseOrganizationController(EnterpriseOrganizationService organization, EnterpriseSessions sessions) {
        this.organization = organization;
        this.sessions = sessions;
    }

    @GetMapping("/departments")
    public R<Map<String, Object>> departments() {
        return R.ok(organization.departments(sessions.requireActor()));
    }

    @PostMapping("/departments")
    public R<Map<String, Object>> createDepartment(@RequestBody Map<String, Object> input) {
        return R.ok(organization.createDepartment(sessions.requireActor(), input));
    }

    @PutMapping("/departments/{id}")
    public ResponseEntity<R<Map<String, Object>>> updateDepartment(@PathVariable long id, @RequestBody Map<String, Object> input) {
        var result = organization.updateDepartment(sessions.requireActor(), id, input);
        return ResponseEntity.status(result.containsKey("operationId") ? 202 : 200).body(R.ok(result));
    }

    @GetMapping("/departments/{id}/impact")
    public R<Map<String, Object>> departmentImpact(@PathVariable long id,
                                                 @RequestParam(required = false) Long parentId) {
        return R.ok(organization.departmentImpact(sessions.requireActor(), id, parentId));
    }

    @PostMapping("/departments/{id}/status")
    public R<Map<String, Object>> departmentStatus(@PathVariable long id, @RequestBody Map<String, Object> input) {
        return R.ok(organization.departmentStatus(sessions.requireActor(), id, input));
    }

    @DeleteMapping("/departments/{id}")
    public R<Map<String, Object>> deleteDepartment(@PathVariable long id, @RequestBody Map<String, Object> input) {
        return R.ok(organization.deleteDepartment(sessions.requireActor(), id, input));
    }

    @GetMapping("/people")
    public R<Map<String, Object>> people(@RequestParam(required = false) Long departmentId,
                                        @RequestParam(defaultValue = "true") boolean includeChildren,
                                        @RequestParam(required = false) String search,
                                        @RequestParam(required = false) String state,
                                        @RequestParam(required = false) String role,
                                        @RequestParam(defaultValue = "1") int page,
                                        @RequestParam(defaultValue = "20") int pageSize,
                                        @RequestParam Map<String, String> filters) {
        return R.ok(organization.people(sessions.requireActor(), departmentId, includeChildren,
            search, state, role, page, pageSize, filters));
    }

    @GetMapping("/people/export")
    public org.springframework.http.ResponseEntity<byte[]> exportPeople(@RequestParam(required = false) Long departmentId,
        @RequestParam(defaultValue = "true") boolean includeChildren, @RequestParam(required = false) String state,
        @RequestParam(required = false) String role, @RequestParam Map<String, String> filters) {
        return org.springframework.http.ResponseEntity.ok()
            .header("Content-Disposition", "attachment; filename=people.xlsx")
            .contentType(org.springframework.http.MediaType.parseMediaType("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"))
            .body(organization.exportPeople(sessions.requireActor(), departmentId, includeChildren, state, role, filters));
    }

    @PostMapping("/people")
    public R<Map<String, Object>> createPerson(@RequestBody Map<String, Object> input) {
        return R.ok(organization.createPerson(sessions.requireActor(), input));
    }

    @GetMapping("/people/{id}")
    public R<Map<String, Object>> person(@PathVariable long id) {
        return R.ok(organization.person(sessions.requireActor(), id));
    }

    @PutMapping("/people/{id}")
    public ResponseEntity<R<Map<String, Object>>> updatePerson(@PathVariable long id, @RequestBody Map<String, Object> input) {
        var result = organization.updatePerson(sessions.requireActor(), id, input);
        return ResponseEntity.status(result.containsKey("operationId") ? 202 : 200).body(R.ok(result));
    }

    @DeleteMapping("/people/{id}")
    public R<Map<String, Object>> deletePerson(@PathVariable long id, @RequestBody Map<String, Object> input) {
        return R.ok(organization.deletePerson(sessions.requireActor(), id, input));
    }

    @PostMapping("/people/delete")
    public R<Map<String, Object>> deletePeople(@RequestBody Map<String, Object> input) {
        return R.ok(organization.deletePeople(sessions.requireActor(), input));
    }

    @GetMapping("/profile")
    public R<Map<String, Object>> profile() { return R.ok(organization.profile(sessions.requireActor())); }

    @PutMapping("/profile")
    public R<Map<String, Object>> profile(@RequestBody Map<String, Object> input) {
        return R.ok(organization.updateProfile(sessions.requireActor(), input));
    }

    @GetMapping("/post-options")
    public R<Map<String, Object>> postOptions(@RequestParam(required = false) Long departmentId,
                                             @RequestParam(defaultValue = "") java.util.List<Long> postIds) {
        return R.ok(organization.postOptions(sessions.requireActor(), departmentId, postIds));
    }

    @GetMapping("/people/{id}/impact")
    public R<Map<String, Object>> personImpact(@PathVariable long id,
                                             @RequestParam(required = false) Long departmentId) {
        return R.ok(organization.personImpact(sessions.requireActor(), id, departmentId));
    }

    @PutMapping("/people/{id}/role")
    public R<Map<String, Object>> personRole(@PathVariable long id, @RequestBody Map<String, Object> input) {
        return R.ok(organization.personRole(sessions.requireActor(), id, input));
    }

    @PostMapping("/people/{id}/status")
    public R<Map<String, Object>> personStatus(@PathVariable long id, @RequestBody Map<String, Object> input) {
        return R.ok(organization.personStatus(sessions.requireActor(), id, input));
    }

    @GetMapping("/people/{id}/history")
    public R<Map<String, Object>> history(@PathVariable long id,
                                         @RequestParam(defaultValue = "1") int page,
                                         @RequestParam(defaultValue = "20") int pageSize,
                                         @RequestParam(required = false) String action,
                                         @RequestParam(required = false) String result) {
        return R.ok(organization.history(sessions.requireActor(), id, page, pageSize, action, result));
    }
}
