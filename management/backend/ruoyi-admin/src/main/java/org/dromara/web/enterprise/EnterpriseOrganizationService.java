package org.dromara.web.enterprise;

import org.dromara.common.mybatis.core.page.PageQuery;
import org.dromara.common.mybatis.helper.DataPermissionHelper;
import org.dromara.web.enterprise.gateway.NativeSubjectService;
import org.dromara.web.enterprise.gateway.NativeSubjectService.Mapping;
import org.dromara.web.enterprise.gateway.NativeV1Contracts.Subject;
import org.dromara.web.enterprise.integration.AiContracts.Kind;
import org.dromara.web.enterprise.integration.AiContracts.TargetType;
import org.dromara.web.enterprise.integration.GatewayWriteRecovery;
import org.springframework.beans.factory.annotation.Autowired;
import org.dromara.system.domain.bo.SysUserBo;
import org.dromara.system.domain.bo.SysDeptBo;
import org.dromara.system.service.ISysUserService;
import org.dromara.system.service.ISysDeptService;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import tools.jackson.databind.json.JsonMapper;

import java.sql.Timestamp;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;
import java.util.function.Supplier;

/** Enterprise policies and transactional evidence around the original RuoYi organization services. */
@Service
@ConditionalOnProperty(prefix = "enterprise", name = "enabled", havingValue = "true")
public class EnterpriseOrganizationService {
    private static final Pattern LOGIN = Pattern.compile("[A-Za-z0-9._-]{4,64}");
    private static final Pattern CODE = Pattern.compile("[A-Za-z0-9._-]{1,64}");
    private static final Pattern EMAIL = Pattern.compile("[^\\s@]+@[^\\s@]+\\.[^\\s@]+");
    private static final Set<String> ROLES = Set.of("ENTERPRISE_ADMIN", "DEPARTMENT_ADMIN", "EMPLOYEE");
    private final EnterpriseStore store;
    private final JdbcTemplate jdbc;
    private final EnterpriseScopeService scopes;
    private final CredentialDeliveryService credentials;
    private final JsonMapper json;
    private final EnterpriseOrganizationData data;
    private final ISysUserService users;
    private final ISysDeptService departments;
    @Autowired(required = false)
    private GatewayWriteRecovery gatewayWrites;
    @Autowired(required = false)
    private NativeSubjectService nativeSubjects;

    GatewayWriteRecovery.Submission gatewaySubmission(EnterpriseActor actor, String commandId) {
        return gatewayWrites == null ? null : gatewayWrites.submission(actor, commandId);
    }


    public EnterpriseOrganizationService(EnterpriseStore store, EnterpriseScopeService scopes,
                                         CredentialDeliveryService credentials, JsonMapper json,
                                         EnterpriseOrganizationData data, ISysUserService users, ISysDeptService departments) {
        this.store = store;
        this.jdbc = store.jdbc();
        this.scopes = scopes;
        this.credentials = credentials;
        this.json = json; this.data = data; this.users = users; this.departments = departments;
    }

    public Map<String, Object> departments(EnterpriseActor actor) {
        return consistentRead(actor, () -> readDepartments(actor));
    }

    private Map<String, Object> readDepartments(EnterpriseActor actor) {
        Set<Long> visible = scopes.visibleDepartmentIds(actor);
        List<Map<String, Object>> items = new ArrayList<>();
        for (Map<String, Object> row : data.departments()) {
            if (!visible.contains(number(row.get("dept_id")))) continue;
            Map<String, Object> dto = departmentDto(row);
            long parent = number(row.get("parent_id"));
            if (parent != 0 && !visible.contains(parent)) {
                dto.put("parentId", null);
                dto.put("parentCode", null);
            }
            items.add(dto);
        }
        return Map.of("items", items);
    }

    public Map<String, Object> people(EnterpriseActor actor, Long departmentId, boolean includeChildren,
                                     String search, String state, String role, int page, int pageSize) {
        return consistentRead(actor, () -> readPeople(actor, departmentId, includeChildren, search, state, role, page, pageSize, Map.of()));
    }

    public Map<String, Object> people(EnterpriseActor actor, Long departmentId, boolean includeChildren,
                                     String search, String state, String role, int page, int pageSize, Map<String, String> filters) {
        return consistentRead(actor, () -> readPeople(actor, departmentId, includeChildren, search, state, role, page, pageSize, filters));
    }

    private Map<String, Object> readPeople(EnterpriseActor actor, Long departmentId, boolean includeChildren,
                                          String search, String state, String role, int page, int pageSize, Map<String, String> filters) {
        scopes.requireManagement(actor);
        checkPage(page, pageSize);
        if (state != null && !state.isBlank() && !Set.of("PENDING", "ACTIVE", "DISABLED", "ENABLED").contains(state)) {
            throw invalid("账号状态无效");
        }
        if (role != null && !role.isBlank() && !ROLES.contains(role)) throw invalid("角色无效");
        Set<Long> allowed = scopes.visibleDepartmentIds(actor);
        if (departmentId != null && departmentId != 0) {
            if (!allowed.contains(departmentId)) throw new EnterpriseException("NOT_FOUND", "部门不存在或不在授权范围内", 404);
            allowed.retainAll(includeChildren ? subtreeIds(departmentId) : Set.of(departmentId));
        }
        boolean unrestricted = "ENTERPRISE_ADMIN".equals(actor.role()) && (departmentId == null || departmentId == 0);
        if (!unrestricted && allowed.isEmpty()) return pageResult(List.of(), 0L, page, pageSize);
        SysUserBo query = new SysUserBo();
        query.setScopeDeptIds(unrestricted ? null : allowed);
        query.setLiteralSearch(true); query.setOrderByLogin(true);
        query.setAccountStatus(state); query.setRoleKey(role);
        if (search != null && !search.isBlank()) query.setSearch(optionalText(search, "搜索文字", 80));
        query.setUserName(optionalText(filters.get("login"), "账号", 80));
        query.setNickName(optionalText(filters.get("name"), "姓名", 80));
        query.setPhoneNumber(optionalText(filters.get("phoneNumber"), "手机号码", 80));
        for (String bound : List.of("beginTime", "endTime")) {
            String value = filters.get(bound);
            if (value != null && !value.isBlank()) {
                try { query.getParams().put(bound, java.time.LocalDateTime.parse(value.replace(' ', 'T'))); }
                catch (java.time.format.DateTimeParseException failure) { throw invalid("创建时间格式无效"); }
            }
        }
        var result = data.people(query, new PageQuery(pageSize, page));
        return pageResult(result.getRows().stream().map(row -> personDto(actor, row)).toList(), result.getTotal(), page, pageSize);
    }

    public byte[] exportPeople(EnterpriseActor actor, Long departmentId, boolean includeChildren, String state, String role, Map<String, String> filters) {
        Map<String, Object> data = consistentRead(actor, () -> {
            List<Map<String, Object>> rows = new ArrayList<>();
            for (int page = 1; ; page++) {
                Map<String, Object> result = readPeople(actor, departmentId, includeChildren, null, state, role, page, 100, filters);
                if (((Number) result.get("total")).longValue() > 10000) throw invalid("单次导出最多10000人，请缩小筛选范围");
                @SuppressWarnings("unchecked") List<Map<String, Object>> values = (List<Map<String, Object>>) result.get("items");
                rows.addAll(values);
                if (rows.size() >= ((Number) result.get("total")).longValue() || values.isEmpty()) break;
            }
            return Map.of("rows", rows);
        });
        @SuppressWarnings("unchecked") List<Map<String, Object>> rows = (List<Map<String, Object>>) data.get("rows");
        List<String> keys = List.of("id", "login", "name", "departmentName", "jobNumber", "email", "phoneNumber", "gender", "role", "state", "createdAt", "remark");
        List<String> labels = List.of("用户编号", "账号", "姓名", "部门", "工号", "邮箱", "手机号码", "性别", "角色", "账号状态", "创建时间", "备注");
        return EnterpriseImportService.writeWorkbook("用户", labels,
            rows.stream().map(row -> keys.stream().map(key -> text(row.get(key))).toList()).toList());
    }

    public Map<String, Object> person(EnterpriseActor actor, long id) {
        return consistentRead(actor, () -> {
            scopes.requirePersonRead(actor, id);
            return personDto(actor, personRow(id));
        });
    }

    public Map<String, Object> createDepartment(EnterpriseActor actor, Map<String, Object> input) {
        scopes.requireEnterpriseAdmin(actor);
        return create(actor, input, "CREATE_DEPARTMENT", "DEPARTMENT", () -> prepareDepartment(actor, input));
    }

    record Creation(Mapping mapping, Supplier<Map<String, Object>> insert) { }

    private Map<String, Object> create(EnterpriseActor actor, Map<String, Object> input, String operation,
                                       String target, Supplier<Creation> prepare) {
        String command = commandId(input);
        record Attempt(Map<String, Object> replay, Creation creation) { }
        var attempt = store.tx(() -> {
            // reserveCommand locks the instance and authenticates the actor in this transaction.
            var replay = store.reserveCommand(actor, command, operation, target, input);
            return replay.isPresent() ? new Attempt(replay.get(), null) : new Attempt(null, prepare.get());
        });
        if (attempt.replay() != null) return attempt.replay();
        synchronize(actor, attempt.creation());
        return store.command(actor, command, operation, target, input, attempt.creation().insert());
    }

    void synchronize(EnterpriseActor actor, Creation creation) {
        var subjects = NativeSubjectService.requireConfigured(nativeSubjects);
        if (creation.mapping().subject() == Subject.DEPARTMENT) subjects.checkDepartmentAccess();
        subjects.synchronize(creation.mapping(), ignored -> {
            actor.requireEnterpriseAdmin();
            store.requireCurrentActor(actor);
        });
    }

    public Map<String, Object> updateDepartment(EnterpriseActor actor, long id, Map<String, Object> input) {
        scopes.requireEnterpriseAdmin(actor);
        String commandId = commandId(input);
        var submission = gatewaySubmission(actor, commandId);
        return store.command(actor, commandId, "UPDATE_DEPARTMENT", "DEPARTMENT:" + id, input,
            () -> updateDepartmentInTransaction(actor, id, input, expectedVersion(input), submission));
    }

    Creation prepareDepartment(EnterpriseActor actor, Map<String, Object> input) {
        scopes.requireEnterpriseAdmin(actor);
        String code = required(input, "code", 64);
        if (!CODE.matcher(code).matches()) throw invalid("部门代码仅允许1–64位字母数字及._-");
        String name = required(input, "name", 80);
        String reason = reason(input);
        long parentId = departmentParent(optionalId(input.get("parentId")));
        validateNewDepartment(code, parentId);
        SysDeptBo bo = departmentBo(input, Map.of());
        var subjects = NativeSubjectService.requireConfigured(nativeSubjects);
        var mapping = subjects.reserveMember(Subject.DEPARTMENT, code);
        long id = Long.parseLong(mapping.subjectId());
        bo.setDeptId(id); bo.setParentId(parentId); bo.setDeptCode(code); bo.setDeptName(name);
        return new Creation(mapping, () -> {
            validateNewDepartment(code, parentId);
            departments.insertDept(bo);
            subjects.publish(mapping);
            bumpOrganizationVersion();
            Map<String, Object> after = departmentDto(departmentRow(id));
            store.audit(actor, "CREATE_DEPARTMENT", "DEPARTMENT", Long.toString(id), Map.of(), after, reason);
            return after;
        });
    }

    private void validateNewDepartment(String code, long parentId) {
        activeParent(parentId);
        if (count("select count(*) from sys_dept where dept_code=?", code) > 0) {
            throw new EnterpriseException("DUPLICATE_DEPARTMENT_CODE", "部门代码已使用", 409);
        }
    }

    public Map<String, Object> updateDepartmentInTransaction(EnterpriseActor actor, long id,
                                                            Map<String, Object> input, long expectedVersion) {
        return updateDepartmentInTransaction(actor, id, input, expectedVersion, null);
    }

    Map<String, Object> updateDepartmentInTransaction(EnterpriseActor actor, long id, Map<String, Object> input,
                                                      long expectedVersion, GatewayWriteRecovery.Submission submission) {
        return applyDepartmentUpdate(actor, id, input, expectedVersion, submission, false);
    }

    private Map<String, Object> applyDepartmentUpdate(EnterpriseActor actor, long id, Map<String, Object> input,
                                                       long expectedVersion, GatewayWriteRecovery.Submission submission,
                                                       boolean restoring) {
        scopes.requireEnterpriseAdmin(actor);
        store.lockInstance();
        Map<String, Object> beforeRow = departmentRow(id);
        checkVersion(beforeRow, expectedVersion);
        if (input.containsKey("code") && !text(input.get("code")).equals(beforeRow.get("dept_code"))) {
            throw invalid("部门代码创建后不可修改");
        }
        String name = required(input, "name", 80);
        String reason = reason(input);
        long parentId = input.containsKey("parentId") ? optionalId(input.get("parentId")) : number(beforeRow.get("parent_id"));
        if (isRootDepartment(beforeRow)) {
            if (parentId != 0 || "DISABLED".equals(input.get("status"))) throw rootProtected();
        } else parentId = departmentParent(parentId);
        Set<Long> descendants = subtreeIds(id);
        if (descendants.contains(parentId)) throw invalid("部门不能移动到自身或下级部门");
        Map<String, Object> parent = parentId == number(beforeRow.get("parent_id"))
            ? (parentId == 0 ? Map.of() : departmentRow(parentId)) : activeParent(parentId);
        if ("ACTIVE".equals(input.get("status")) && "1".equals(beforeRow.get("status"))) activeParent(parentId);
        String ancestors = parentId == 0 ? "0" : ancestorPath(parent, parentId);
        Map<String, Object> before = departmentDto(beforeRow);
        SysDeptBo bo = departmentBo(input, beforeRow);
        bo.setDeptId(id); bo.setParentId(parentId); bo.setDeptName(name);
        boolean moved = number(beforeRow.get("parent_id")) != parentId;
        List<String> affectedUsers = List.of();
        List<String> affectedTeams = List.of();
        if (!restoring && gatewayWrites != null && gatewayWrites.enabled() && bo.getStatus().equals(beforeRow.get("status"))) {
            var scope = moved ? descendants.stream().map(String::valueOf).toList() : List.of(String.valueOf(id));
            gatewayWrites.requireFree(Kind.DEPARTMENT_MOVE, List.of(), scope);
            if (moved) {
                affectedUsers = gatewayWrites.participants(descendants);
                if (!affectedUsers.isEmpty() || !gatewayWrites.provisionedTeams(descendants).isEmpty()) affectedTeams = scope;
            }
        }
        descendants.remove(id);
        // The template owns ancestor maintenance; enterprise versions invalidate every affected descendant preview.
        departments.updateDept(bo);
        jdbc.update("update sys_dept set version=version+1 where dept_id=?", id);
        if (moved) {
            if (!descendants.isEmpty()) jdbc.update("update sys_dept set version=version+1 where dept_id in (" + placeholders(descendants.size()) + ")", descendants.toArray());
            revokeChangedTreeScopes(text(beforeRow.get("ancestors")), ancestors);
        }
        bumpOrganizationVersion();
        Map<String, Object> after = departmentDto(departmentRow(id));
        store.audit(actor, restoring ? "COMPENSATE_DEPARTMENT_MOVE" : "UPDATE_DEPARTMENT", "DEPARTMENT", Long.toString(id), before, after, reason);
        if (!affectedUsers.isEmpty() || !affectedTeams.isEmpty()) {
            var accepted = gatewayWrites.accept(actor, submission, Kind.DEPARTMENT_MOVE, id, number(after.get("version")),
                affectedUsers, affectedTeams, changedFields(before, after, "parentId", "name", "deptCategory", "orderNum",
                    "leader", "phone", "email"), reason);
            after.put("operationId", accepted.operationId());
        }
        return after;
    }

    public Map<String, Object> departmentImpact(EnterpriseActor actor, long id, Long parentId) {
        return consistentRead(actor, () -> readDepartmentImpact(actor, id, parentId));
    }

    private Map<String, Object> readDepartmentImpact(EnterpriseActor actor, long id, Long parentId) {
        scopes.requireEnterpriseAdmin(actor);
        Map<String, Object> row = departmentRow(id);
        Set<Long> subtree = subtreeIds(id);
        if (parentId != null) {
            if (isRootDepartment(row)) {
                if (parentId != 0) throw rootProtected();
            } else parentId = departmentParent(parentId);
            if (subtree.contains(parentId)) throw invalid("部门不能移动到自身或下级部门");
            if (parentId != number(row.get("parent_id"))) activeParent(parentId);
        }
        long members = count("select count(*) from sys_user where del_flag='0' and dept_id in ("
            + placeholders(subtree.size()) + ")", subtree.toArray());
        return Map.of("childCount", subtree.size() - 1, "memberCount", members,
            "historyCount", departmentHistoryCount(id), "version", number(row.get("version")),
            "models", notIntegrated(), "tasks", notIntegrated());
    }

    public Map<String, Object> departmentStatus(EnterpriseActor actor, long id, Map<String, Object> input) {
        scopes.requireEnterpriseAdmin(actor);
        return store.command(actor, commandId(input), "DEPARTMENT_STATUS", "DEPARTMENT:" + id, input, () -> {
            Map<String, Object> row = departmentRow(id);
            checkVersion(row, expectedVersion(input));
            String target = required(input, "status", 16);
            if (!Set.of("ACTIVE", "DISABLED").contains(target)) throw invalid("部门状态无效");
            if (isRootDepartment(row) && "DISABLED".equals(target)) throw rootProtected();
            String reason = reason(input);
            if ("ACTIVE".equals(target)) activeParent(number(row.get("parent_id")));
            Map<String, Object> before = departmentDto(row);
            if (target.equals(before.get("status"))) return before;
            SysDeptBo bo = departmentBo(Map.of("status", target), row);
            bo.setDeptId(id); bo.setParentId(number(row.get("parent_id"))); bo.setDeptName(text(row.get("dept_name")));
            departments.updateDept(bo);
            jdbc.update("update sys_dept set version=version+1 where dept_id=?", id);
            bumpOrganizationVersion();
            Map<String, Object> after = departmentDto(departmentRow(id));
            store.audit(actor, "DEPARTMENT_STATUS", "DEPARTMENT", Long.toString(id), before, after, reason);
            return after;
        });
    }

    public Map<String, Object> deleteDepartment(EnterpriseActor actor, long id, Map<String, Object> input) {
        scopes.requireEnterpriseAdmin(actor);
        return store.command(actor, commandId(input), "DELETE_DEPARTMENT", "DEPARTMENT:" + id, input, () -> {
            Map<String, Object> row = departmentRow(id);
            checkVersion(row, expectedVersion(input));
            String reason = reason(input);
            if (isRootDepartment(row)) throw rootProtected();
            if (departments.hasChildByDeptId(id) || departments.checkDeptExistUser(id)) {
                throw new EnterpriseException("DEPARTMENT_IN_USE", "有子部门或成员的部门不能删除", 409);
            }
            if (departmentHistoryCount(id) > 0 || count("select count(*) from enterprise_management_scope where dept_id=?", id) > 0) {
                throw new EnterpriseException("DEPARTMENT_HAS_HISTORY", "部门存在历史关联或管理授权，请使用停用", 409);
            }
            Map<String, Object> before = departmentDto(row);
            jdbc.update("update sys_dept set version=version+1 where dept_id=?", id);
            departments.deleteDeptById(id);
            bumpOrganizationVersion();
            Map<String, Object> after = Map.of("id", Long.toString(id), "deleted", true,
                "version", number(row.get("version")) + 1);
            store.audit(actor, "DELETE_DEPARTMENT", "DEPARTMENT", Long.toString(id), before, after, reason);
            return after;
        });
    }

    public Map<String, Object> createPerson(EnterpriseActor actor, Map<String, Object> input) {
        scopes.requireEnterpriseAdmin(actor);
        return create(actor, input, "CREATE_PERSON", "PERSON", () -> preparePerson(actor, input));
    }

    public Map<String, Object> updatePerson(EnterpriseActor actor, long id, Map<String, Object> input) {
        scopes.requireEnterpriseAdmin(actor);
        String commandId = commandId(input);
        var submission = gatewaySubmission(actor, commandId);
        return store.command(actor, commandId, "UPDATE_PERSON", "PERSON:" + id, input,
            () -> updatePersonInTransaction(actor, id, input, expectedVersion(input), submission));
    }

    Creation preparePerson(EnterpriseActor actor, Map<String, Object> input) {
        scopes.requireEnterpriseAdmin(actor);
        String login = required(input, "login", 64);
        if (!LOGIN.matcher(login).matches()) throw invalid("账号仅允许4–64位字母数字及._-");
        String name = required(input, "name", 80);
        String reason = reason(input);
        long departmentId = requiredId(input.get("departmentId"));
        activeParent(departmentId);
        String jobNumber = optionalText(input.get("jobNumber"), "工号", 64);
        String email = email(input.get("email"));
        ensureUniquePerson(login, jobNumber, null);
        SysUserBo bo = personBo(input, Map.of());
        bo.setDeptId(departmentId); bo.setUserName(login); bo.setNickName(name); bo.setEmail(email);
        bo.setStatus("0"); bo.setCreateBy(actor.userId()); bo.setUpdateBy(actor.userId());
        bo.setPostIds(validatedPosts(departmentId, input.get("postIds")));
        var subjects = NativeSubjectService.requireConfigured(nativeSubjects);
        var mapping = subjects.reserveMember(Subject.USER, login);
        long id = Long.parseLong(mapping.subjectId());
        bo.setUserId(id);
        return new Creation(mapping, () -> {
            activeParent(departmentId);
            ensureUniquePerson(login, jobNumber, null);
            bo.setPostIds(validatedPosts(departmentId, input.get("postIds")));
            bo.setRoleIds(new Long[] {fixedRoleId("EMPLOYEE")});
            users.insertUser(bo);
            jdbc.update("update sys_user set job_number=? where user_id=?", jobNumber, id);
            subjects.publish(mapping);
            Map<String, Object> delivery = credentials.issue(actor, id, "INITIAL");
            bumpOrganizationVersion();
            Map<String, Object> after = personDto(actor, personRow(id));
            store.audit(actor, "CREATE_PERSON", "PERSON", Long.toString(id), Map.of(), snapshot(after), reason);
            after.putAll(delivery);
            return after;
        });
    }

    public Map<String, Object> updatePersonInTransaction(EnterpriseActor actor, long id,
                                                        Map<String, Object> input, long expectedVersion) {
        return updatePersonInTransaction(actor, id, input, expectedVersion, null);
    }

    Map<String, Object> updatePersonInTransaction(EnterpriseActor actor, long id, Map<String, Object> input,
                                                  long expectedVersion, GatewayWriteRecovery.Submission submission) {
        return applyPersonUpdate(actor, id, input, expectedVersion, submission, false);
    }

    private Map<String, Object> applyPersonUpdate(EnterpriseActor actor, long id, Map<String, Object> input,
                                                   long expectedVersion, GatewayWriteRecovery.Submission submission,
                                                   boolean restoring) {
        scopes.requireEnterpriseAdmin(actor);
        store.lockInstance();
        Map<String, Object> row = personRow(id);
        checkVersion(row, expectedVersion);
        if (input.containsKey("login") && !text(input.get("login")).equals(row.get("user_name"))) {
            throw invalid("登录账号创建后不可修改");
        }
        String name = restoring && !input.containsKey("name") ? text(row.get("nick_name")) : required(input, "name", 80);
        String reason = reason(input);
        long departmentId = input.get("departmentId") == null ? optionalId(row.get("dept_id"))
            : restoring ? optionalId(input.get("departmentId")) : requiredId(input.get("departmentId"));
        if (departmentId == 0 && !"ENTERPRISE_ADMIN".equals(row.get("role"))) throw invalid("主部门不能为空");
        if (departmentId != 0 && optionalId(row.get("dept_id")) != departmentId) activeParent(departmentId);
        String jobNumber = optionalText(input.containsKey("jobNumber") ? input.get("jobNumber") : row.get("job_number"), "工号", 64);
        String email = email(input.containsKey("email") ? input.get("email") : row.get("email"));
        ensureUniquePerson(text(row.get("user_name")), jobNumber, id);
        Map<String, Object> before = personDto(actor, row);
        boolean transferred = optionalId(row.get("dept_id")) != departmentId;
        boolean tracksGateway = !restoring && gatewayWrites != null && gatewayWrites.enabled();
        var gatewayUsers = List.of(String.valueOf(id));
        var gatewayTeams = java.util.stream.LongStream.of(optionalId(row.get("dept_id")), departmentId)
            .filter(value -> value > 0).distinct().mapToObj(String::valueOf).toList();
        if (tracksGateway) gatewayWrites.requireFree(Kind.PERSON_TRANSFER, gatewayUsers, gatewayTeams);
        boolean synchronize = tracksGateway && transferred && gatewayWrites.hasParticipant(id);
        SysUserBo bo = personBo(input, row);
        bo.setUserId(id); bo.setDeptId(departmentId == 0 ? null : departmentId); bo.setNickName(name); bo.setEmail(email); bo.setUpdateBy(actor.userId());
        if (input.containsKey("postIds")) bo.setPostIds(validatedPosts(departmentId, input.get("postIds")));
        else if (transferred && !posts(id).isEmpty()) throw invalid("调岗时请重新选择岗位");
        users.updateUser(bo);
        jdbc.update("update sys_user set job_number=?,version=version+1 where user_id=? and version=?",
            jobNumber, id, expectedVersion);
        bumpOrganizationVersion();
        Map<String, Object> after = personDto(actor, personRow(id));
        store.audit(actor, restoring ? "COMPENSATE_PERSON_TRANSFER" : transferred ? "TRANSFER_PERSON" : "UPDATE_PERSON",
            "PERSON", Long.toString(id), snapshot(before), snapshot(after), reason);
        if (synchronize) {
            var accepted = gatewayWrites.accept(actor, submission, Kind.PERSON_TRANSFER, id, number(after.get("version")),
                gatewayUsers, gatewayTeams, changedFields(before, after, "departmentId", "postIds", "name", "jobNumber",
                    "email", "phoneNumber", "gender", "remark"), reason);
            after.put("operationId", accepted.operationId());
        }
        return after;
    }

    public Map<String, Object> restoreGatewayChange(EnterpriseActor actor, TargetType type, long id, GatewayWriteRecovery.Change change) {
        Map<String, Object> input = new LinkedHashMap<>(change.before());
        input.put("reason", "恢复网关同步确定失败的组织变更");
        // The worker has no HTTP session. The enterprise service still checks the recovery actor and row version.
        return DataPermissionHelper.ignore(() -> {
            if (type == TargetType.USER) {
                if (input.get("departmentId") == null) input.put("departmentId", "0");
                return applyPersonUpdate(actor, id, input, change.businessVersion(), null, true);
            }
            input.putIfAbsent("name", text(departmentRow(id).get("dept_name")));
            return applyDepartmentUpdate(actor, id, input, change.businessVersion(), null, true);
        });
    }

    private static Map<String, Object> changedFields(Map<String, Object> before, Map<String, Object> after, String... fields) {
        Map<String, Object> changed = new LinkedHashMap<>();
        for (String field : fields) {
            if (!java.util.Objects.equals(before.get(field), after.get(field))) changed.put(field, before.get(field));
        }
        return changed;
    }

    public Map<String, Object> deletePerson(EnterpriseActor actor, long id, Map<String, Object> input) {
        scopes.requireEnterpriseAdmin(actor);
        return store.command(actor, commandId(input), "DELETE_PERSON", "PERSON:" + id, input, () -> {
            return deletePersonInTransaction(actor, id, input);
        });
    }

    /** Original multi-selection delete, with per-object versions and one atomic command. */
    public Map<String, Object> deletePeople(EnterpriseActor actor, Map<String, Object> input) {
        scopes.requireEnterpriseAdmin(actor);
        if (!(input.get("items") instanceof List<?> items) || items.isEmpty() || items.size() > 100) throw invalid("请选择 1–100 位人员");
        return store.command(actor, commandId(input), "DELETE_PEOPLE", "PERSON", input, () -> {
            Set<Long> ids = new LinkedHashSet<>();
            for (Object item : items) {
                if (!(item instanceof Map<?, ?> fields)) throw invalid("人员列表格式错误");
                long id = requiredId(fields.get("id"));
                if (!ids.add(id)) throw invalid("人员不能重复");
                Map<String, Object> row = personRow(id);
                checkVersion(row, requiredId(fields.get("expectedVersion")));
                if (!text(row.get("user_name")).equals(text(fields.get("confirmationLogin")))) throw invalid("确认账号与当前人员不一致");
            }
            for (Object item : items) {
                Map<?, ?> fields = (Map<?, ?>) item;
                deletePersonInTransaction(actor, requiredId(fields.get("id")), Map.of("expectedVersion", fields.get("expectedVersion"),
                    "confirmationLogin", fields.get("confirmationLogin"), "reason", reason(input)));
            }
            return Map.of("deleted", true, "count", ids.size(), "ids", ids.stream().map(String::valueOf).toList());
        });
    }

    private Map<String, Object> deletePersonInTransaction(EnterpriseActor actor, long id, Map<String, Object> input) {
        Map<String, Object> row = personRow(id);
        checkVersion(row, expectedVersion(input));
        if (!text(row.get("user_name")).equals(required(input, "confirmationLogin", 64))) throw invalid("确认账号与当前人员不一致");
        protectLastAdmin(row, "EMPLOYEE", "DISABLED");
        Map<String, Object> before = snapshot(personDto(actor, row));
        credentials.invalidate(id);
        jdbc.update("update sys_user set account_status='DISABLED',auth_version=auth_version+1,version=version+1,credential_hash=null,credential_kind=null,credential_expires_at=null where user_id=?", id);
        users.updateUserStatus(id, "1");
        users.deleteUserById(id);
        jdbc.update("delete from enterprise_management_scope where user_id=?", id);
        bumpOrganizationVersion();
        Map<String, Object> after = Map.of("id", Long.toString(id), "deleted", true, "version", expectedVersion(input) + 1);
        store.audit(actor, "DELETE_PERSON", "PERSON", id, before, after, reason(input));
        return after;
    }

    public Map<String, Object> profile(EnterpriseActor actor) {
        if (!EnterpriseActor.NORMAL.equals(actor.purpose())) throw new EnterpriseException("FORBIDDEN", "请先完成改密", 403);
        return store.tx(() -> { store.lockInstance(); store.requireCurrentActor(actor); return personDto(actor, personRow(actor.userId())); });
    }

    public Map<String, Object> updateProfile(EnterpriseActor actor, Map<String, Object> input) {
        if (!EnterpriseActor.NORMAL.equals(actor.purpose())) throw new EnterpriseException("FORBIDDEN", "请先完成改密", 403);
        return store.command(actor, commandId(input), "SELF_PROFILE", "PERSON:" + actor.userId(), input, () -> {
            Map<String, Object> row = personRow(actor.userId());
            checkVersion(row, expectedVersion(input));
            Map<String, Object> before = snapshot(personDto(actor, row));
            Long avatar = input.containsKey("avatar") ? nullableId(input.get("avatar")) : nullableId(row.get("avatar"));
            if (avatar != null && avatarUrl(avatar) == null) throw invalid("头像文件不存在");
            SysUserBo bo = personBo(input, row);
            bo.setUserId(actor.userId()); bo.setNickName(required(input, "name", 80)); bo.setAvatar(avatar);
            users.updateUserProfile(bo);
            jdbc.update("update sys_user set version=version+1 where user_id=?", actor.userId());
            bumpOrganizationVersion();
            Map<String, Object> after = personDto(actor, personRow(actor.userId()));
            store.audit(actor, "SELF_PROFILE", "PERSON", actor.userId(), before, snapshot(after), "修改个人资料");
            return after;
        });
    }

    public Map<String, Object> postOptions(EnterpriseActor actor, Long deptId, List<Long> selected) {
        return consistentRead(actor, () -> {
            Set<Long> allowed = scopes.visibleDepartmentIds(actor);
            if (deptId != null && deptId != 0 && !allowed.contains(deptId)) throw new EnterpriseException("NOT_FOUND", "部门不存在或不在授权范围内", 404);
            List<Map<String, Object>> values = data.postOptions();
            return Map.of("items", values.stream().filter(row -> allowed.contains(number(row.get("deptId")))
                && (deptId == null || deptId == 0 || number(row.get("deptId")) == deptId || selected.contains(number(row.get("postId")))))
                .toList());
        });
    }

    private List<Map<String, Object>> posts(long id) { return data.posts(id); }

    private Long[] validatedPosts(long deptId, Object value) {
        List<?> supplied = value == null ? List.of() : value instanceof List<?> list ? list : null;
        if (supplied == null) throw invalid("岗位格式无效");
        Set<Long> ids = new LinkedHashSet<>();
        for (Object item : supplied) {
            long id = requiredId(item);
            if (!ids.add(id)) throw invalid("岗位不能重复");
            if (count("select count(*) from sys_post where post_id=? and dept_id=? and status='0' and del_flag='0'", id, deptId) != 1) throw invalid("岗位不存在、已停用或不属于所选部门");
        }
        return ids.toArray(Long[]::new);
    }

    private SysUserBo personBo(Map<String, Object> input, Map<String, Object> row) {
        SysUserBo bo = new SysUserBo();
        bo.setReplaceNullableFields(true);
        bo.setNickName(text(retain(input, row, "name", "nick_name")));
        bo.setPhoneNumber(phone(retain(input, row, "phoneNumber", "phone_number")));
        bo.setEmail(email(retain(input, row, "email", "email")));
        bo.setGender(gender(retain(input, row, "gender", "gender")));
        bo.setRemark(optionalText(retain(input, row, "remark", "remark"), "备注", 500));
        return bo;
    }

    private SysDeptBo departmentBo(Map<String, Object> input, Map<String, Object> row) {
        SysDeptBo bo = new SysDeptBo();
        bo.setActivateAncestors(false); bo.setReplaceNullableFields(true);
        bo.setOrderNum(orderNum(retain(input, row, "orderNum", "order_num")));
        bo.setDeptCategory(optionalText(retain(input, row, "deptCategory", "dept_category"), "类别编码", 100));
        bo.setLeader(leader(retain(input, row, "leader", "leader"), number(row.get("dept_id"))));
        bo.setPhone(phone(retain(input, row, "phone", "phone"))); bo.setEmail(email(retain(input, row, "email", "email")));
        bo.setStatus(departmentState(input.get("status"), row.isEmpty() ? "0" : text(row.get("status"))));
        return bo;
    }

    private String avatarUrl(Object value) {
        if (value == null) return null;
        return data.avatarUrl(requiredId(value));
    }

    private Long leader(Object value, long deptId) {
        Long id = nullableId(value);
        if (id != null && count("select count(*) from sys_user where user_id=? and dept_id=? and del_flag='0'", id, deptId) != 1) throw invalid("负责人必须属于当前部门");
        return id;
    }

    private static Long nullableId(Object value) { long id = optionalId(value); return id == 0 ? null : id; }
    private static Object retain(Map<String, Object> input, Map<String, Object> row, String key, String column) { return input.containsKey(key) ? input.get(key) : row.get(column); }
    private static String phone(Object value) { String phone = optionalText(value, "联系电话", 11); if (phone != null && !phone.matches("1[3-9][0-9]{9}")) throw invalid("联系电话须为有效手机号码"); return phone == null ? "" : phone; }
    private static String gender(Object value) { String gender = optionalText(value, "性别", 1); if (gender != null && !Set.of("0", "1", "2").contains(gender)) throw invalid("性别无效"); return gender == null ? "2" : gender; }
    private static String departmentState(Object value, String fallback) { if (value == null) return fallback; if (!Set.of("ACTIVE", "DISABLED").contains(value.toString())) throw invalid("部门状态无效"); return "ACTIVE".equals(value) ? "0" : "1"; }
    private static int orderNum(Object value) { long order = optionalId(value); if (order > Integer.MAX_VALUE) throw invalid("排序超出范围"); return (int) order; }

    public Map<String, Object> personImpact(EnterpriseActor actor, long id, Long departmentId) {
        return consistentRead(actor, () -> readPersonImpact(actor, id, departmentId));
    }

    private Map<String, Object> readPersonImpact(EnterpriseActor actor, long id, Long departmentId) {
        scopes.requireEnterpriseAdmin(actor);
        Map<String, Object> row = personRow(id);
        if (departmentId != null && (row.get("dept_id") == null || departmentId != number(row.get("dept_id")))) {
            activeParent(departmentId);
        }
        return Map.of("version", number(row.get("version")), "managementScopesUnchanged", true,
            "historyUnchanged", true, "models", notIntegrated(), "budget", notIntegrated(), "tasks", notIntegrated());
    }

    public Map<String, Object> personRole(EnterpriseActor actor, long id, Map<String, Object> input) {
        scopes.requireEnterpriseAdmin(actor);
        return store.command(actor, commandId(input), "PERSON_ROLE", "PERSON:" + id, input, () -> {
            Map<String, Object> row = personRow(id);
            checkVersion(row, expectedVersion(input));
            String role = required(input, "role", 32);
            if (!ROLES.contains(role)) throw invalid("仅允许三个固定业务角色");
            String reason = reason(input);
            List<Map<String, Object>> grants = managementScopes(input, role);
            protectLastAdmin(row, role, text(row.get("account_status")));
            Map<String, Object> before = personDto(actor, row);
            users.insertUserAuth(id, new Long[] {fixedRoleId(role)});
            jdbc.update("delete from enterprise_management_scope where user_id=?", id);
            for (Map<String, Object> grant : grants) {
                jdbc.update("insert into enterprise_management_scope(user_id,dept_id,include_children) values(?,?,?)",
                    id, number(grant.get("departmentId")), grant.get("includeChildren"));
            }
            jdbc.update("update sys_user set version=version+1,auth_version=auth_version+1,update_by=?,update_time=now() where user_id=?",
                actor.userId(), id);
            bumpOrganizationVersion();
            Map<String, Object> after = personDto(actor, personRow(id));
            store.audit(actor, "PERSON_ROLE", "PERSON", Long.toString(id), snapshot(before), snapshot(after), reason);
            return after;
        });
    }

    public Map<String, Object> personStatus(EnterpriseActor actor, long id, Map<String, Object> input) {
        scopes.requireEnterpriseAdmin(actor);
        return store.command(actor, commandId(input), "PERSON_STATUS", "PERSON:" + id, input, () -> {
            Map<String, Object> row = personRow(id);
            checkVersion(row, expectedVersion(input));
            String target = required(input, "state", 16);
            if (!Set.of("ACTIVE", "DISABLED").contains(target)) throw invalid("仅允许禁用或重新启用操作");
            if (!text(row.get("user_name")).equals(required(input, "confirmationLogin", 64))) {
                throw invalid("确认账号与当前人员不一致");
            }
            String reason = reason(input);
            String current = text(row.get("account_status"));
            Map<String, Object> before = personDto(actor, row);
            if ("DISABLED".equals(target) && "DISABLED".equals(current)
                || "ACTIVE".equals(target) && !"DISABLED".equals(current)) return before;
            String next = "DISABLED".equals(target) ? "DISABLED" : text(row.get("disabled_previous_status"));
            if ("ACTIVE".equals(target) && !Set.of("PENDING", "ACTIVE").contains(next)) {
                throw new EnterpriseException("ACCOUNT_STATE_INVALID", "停用前状态不一致，需要核对", 409);
            }
            protectLastAdmin(row, text(row.get("role")), next);
            credentials.invalidate(id);
            jdbc.update("""
                update sys_user set account_status=?,disabled_previous_status=?,version=version+1,
                       auth_version=auth_version+1,credential_hash=null,credential_kind=null,
                       credential_expires_at=null,credential_generation=credential_generation+1,
                       update_by=?,update_time=now() where user_id=?
                """, next, "DISABLED".equals(target) ? current : null,
                actor.userId(), id);
            users.updateUserStatus(id, "DISABLED".equals(next) ? "1" : "0");
            bumpOrganizationVersion();
            Map<String, Object> after = personDto(actor, personRow(id));
            store.audit(actor, "DISABLED".equals(next) ? "DISABLE_PERSON" : "ENABLE_PERSON", "PERSON", Long.toString(id),
                snapshot(before), snapshot(after), reason);
            return after;
        });
    }

    public Map<String, Object> history(EnterpriseActor actor, long id, int page, int pageSize, String action, String result) {
        return consistentRead(actor, () -> readHistory(actor, id, page, pageSize, action, result));
    }

    private Map<String, Object> readHistory(EnterpriseActor actor, long id, int page, int pageSize, String action, String result) {
        scopes.requireEnterpriseAdmin(actor);
        personRow(id);
        checkPage(page, pageSize);
        StringBuilder where = new StringBuilder(" where object_type in ('PERSON','USER') and object_id=?");
        List<Object> args = new ArrayList<>(); args.add(Long.toString(id));
        if (action != null && !action.isBlank()) { where.append(" and action=?"); args.add(action); }
        if (result != null && !result.isBlank()) { where.append(" and result=?"); args.add(result); }
        long total = count("select count(*) from enterprise_audit" + where, args.toArray());
        args.add(pageSize); args.add((long) (page - 1) * pageSize);
        List<Map<String, Object>> rows = jdbc.queryForList("select * from enterprise_audit" + where
            + " order by created_at desc,id desc limit ? offset ?", args.toArray());
        List<Map<String, Object>> items = rows.stream().map(row -> {
            Map<String, Object> dto = new LinkedHashMap<>();
            dto.put("id", text(row.get("id"))); dto.put("actorLogin", row.get("actor_login"));
            dto.put("action", row.get("action")); dto.put("before", jsonValue(row.get("before_value")));
            dto.put("after", jsonValue(row.get("after_value"))); dto.put("reason", row.get("reason"));
            dto.put("result", row.get("result")); dto.put("createdAt", instant(row.get("created_at")));
            return dto;
        }).toList();
        return pageResult(items, total, page, pageSize);
    }

    /** Includes tombstones for uniqueness validation, but deliberately omits all secrets. */
    public List<Map<String, Object>> departmentsSnapshot() {
        return jdbc.queryForList("select dept_id,dept_id as id,dept_code,dept_name,parent_id,status,version,del_flag from sys_dept");
    }

    public List<Map<String, Object>> peopleSnapshot() {
        return jdbc.queryForList("select user_id,user_name,nick_name,dept_id,job_number,email,version,account_status,del_flag from sys_user");
    }

    private Map<String, Object> departmentRow(long id) { return data.department(id); }

    private Map<String, Object> personRow(long id) { return data.person(id); }

    private long departmentParent(long parentId) { return parentId == 0 ? store.rootDepartmentId() : parentId; }

    private static boolean isRootDepartment(Map<String, Object> row) { return number(row.get("parent_id")) == 0; }

    private static EnterpriseException rootProtected() {
        return new EnterpriseException("ROOT_DEPARTMENT_PROTECTED", "企业根部门不能删除、停用或移动", 409);
    }

    private Map<String, Object> activeParent(long id) {
        if (id == 0) return Map.of();
        Map<String, Object> row = departmentRow(id);
        if (!"0".equals(text(row.get("status")))) throw invalid("停用部门不可分配新成员或作为上级");
        // A disabled ancestor makes the whole branch unavailable for new assignments.
        for (String part : text(row.get("ancestors")).split(",")) {
            if (part.isBlank() || "0".equals(part)) continue;
            if (count("select count(*) from sys_dept where dept_id=? and status='0' and del_flag='0'", Long.parseLong(part)) != 1) {
                throw invalid("目标部门的上级部门不可用");
            }
        }
        return row;
    }

    private Set<Long> subtreeIds(long id) { return new LinkedHashSet<>(data.subtree(id)); }

    private String ancestorPath(Map<String, Object> parent, long parentId) {
        String path = text(parent.get("ancestors")) + "," + parentId;
        if (path.length() > 500) throw invalid("部门层级超过支持深度");
        return path;
    }

    /** A structural move can narrow inherited grants even though explicit grant rows stay unchanged. */
    private void revokeChangedTreeScopes(String oldPath, String newPath) {
        Set<Long> oldAncestors = ancestorIds(oldPath);
        Set<Long> newAncestors = ancestorIds(newPath);
        Set<Long> common = new HashSet<>(oldAncestors);
        common.retainAll(newAncestors);
        oldAncestors.addAll(newAncestors);
        oldAncestors.removeAll(common);
        if (oldAncestors.isEmpty()) return;
        jdbc.update("""
            update sys_user set auth_version=auth_version+1 where del_flag='0' and user_id in (
                select user_id from enterprise_management_scope where include_children and dept_id in (
            """ + placeholders(oldAncestors.size()) + "))", oldAncestors.toArray());
    }

    private static Set<Long> ancestorIds(String path) {
        Set<Long> ids = new LinkedHashSet<>();
        for (String id : path.split(",")) if (!id.isBlank() && !"0".equals(id)) ids.add(Long.parseLong(id));
        return ids;
    }

    private long departmentHistoryCount(long id) {
        return count("""
            select count(*) from enterprise_audit where object_type in ('PERSON','USER') and (
                before_value->>'departmentId'=? or after_value->>'departmentId'=?
                or before_value->'departmentAncestors' @> cast(? as jsonb)
                or after_value->'departmentAncestors' @> cast(? as jsonb)
                or before_value->'managementScopes' @> cast(? as jsonb)
                or after_value->'managementScopes' @> cast(? as jsonb))
            """, Long.toString(id), Long.toString(id), "[\"" + id + "\"]", "[\"" + id + "\"]",
            "[{\"departmentId\":\"" + id + "\"}]", "[{\"departmentId\":\"" + id + "\"}]");
    }

    private Map<String, Object> departmentDto(Map<String, Object> row) {
        Map<String, Object> dto = new LinkedHashMap<>();
        dto.put("id", text(row.get("dept_id"))); dto.put("code", row.get("dept_code")); dto.put("name", row.get("dept_name"));
        long parentId = number(row.get("parent_id")); dto.put("parentId", parentId == 0 ? null : Long.toString(parentId));
        dto.put("parentCode", row.get("parent_code")); dto.put("status", "0".equals(text(row.get("status"))) ? "ACTIVE" : "DISABLED");
        dto.put("version", number(row.get("version")));
        dto.put("isRoot", isRootDepartment(row));
        for (String column : List.of("dept_category", "order_num", "leader", "phone", "email")) {
            String key = Map.of("dept_category", "deptCategory", "order_num", "orderNum", "leader", "leader", "phone", "phone", "email", "email").get(column);
            dto.put(key, "leader".equals(column) && row.get(column) != null ? text(row.get(column)) : row.get(column));
        }
        dto.put("createdAt", instant(row.get("create_time")));
        return dto;
    }

    private Map<String, Object> personDto(EnterpriseActor actor, Map<String, Object> row) {
        Map<String, Object> dto = new LinkedHashMap<>();
        dto.put("id", text(row.get("user_id"))); dto.put("login", row.get("user_name")); dto.put("name", row.get("nick_name"));
        dto.put("departmentId", row.get("dept_id") == null ? null : text(row.get("dept_id")));
        dto.put("departmentCode", row.get("dept_code")); dto.put("departmentName", row.get("dept_name"));
        dto.put("phoneNumber", row.get("phone_number")); dto.put("gender", row.get("gender")); dto.put("remark", row.get("remark"));
        dto.put("avatar", row.get("avatar") == null ? null : text(row.get("avatar")));
        dto.put("avatarUrl", avatarUrl(row.get("avatar"))); dto.put("createdAt", instant(row.get("create_time")));
        dto.put("loginIp", row.get("login_ip")); dto.put("loginDate", instant(row.get("login_date")));
        List<Map<String, Object>> posts = posts(number(row.get("user_id")));
        dto.put("posts", posts); dto.put("postIds", posts.stream().map(post -> text(post.get("postId"))).toList());
        dto.put("jobNumber", row.get("job_number")); dto.put("email", row.get("email")); dto.put("role", row.get("role"));
        dto.put("state", row.get("account_status")); dto.put("version", number(row.get("version")));
        dto.put("updatedAt", instant(row.get("update_time")));
        dto.put("managementScopes", "ENTERPRISE_ADMIN".equals(actor.role()) ? grants(number(row.get("user_id"))) : List.of());
        if ("ENTERPRISE_ADMIN".equals(actor.role())) {
            dto.put("lastAvailableEnterpriseAdmin", "ENTERPRISE_ADMIN".equals(row.get("role"))
                && "ACTIVE".equals(row.get("account_status")) && Boolean.TRUE.equals(row.get("normal_login_available"))
                && availableAdministratorCount() == 1);
        }
        dto.put("models", Map.of("state", "QUERY_AVAILABLE")); dto.put("usage", notIntegrated()); dto.put("tasks", notIntegrated());
        return dto;
    }

    private List<Map<String, Object>> grants(long id) {
        return jdbc.queryForList("select dept_id,include_children from enterprise_management_scope where user_id=? order by dept_id", id)
            .stream().map(row -> Map.<String, Object>of("departmentId", text(row.get("dept_id")), "includeChildren", row.get("include_children"))).toList();
    }

    private Map<String, Object> snapshot(Map<String, Object> dto) {
        Map<String, Object> snapshot = new LinkedHashMap<>(dto);
        snapshot.remove("models"); snapshot.remove("usage"); snapshot.remove("tasks");
        snapshot.remove("lastAvailableEnterpriseAdmin");
        Object id = dto.get("departmentId");
        if (id != null) {
            Map<String, Object> department = departmentRow(number(id));
            List<String> ancestors = new ArrayList<>();
            for (String value : text(department.get("ancestors")).split(",")) if (!value.isBlank() && !"0".equals(value)) ancestors.add(value);
            snapshot.put("departmentAncestors", ancestors);
        } else snapshot.put("departmentAncestors", List.of());
        return snapshot;
    }

    private List<Map<String, Object>> managementScopes(Map<String, Object> input, String role) {
        Object value = input.get("managementScopes");
        if (value != null && !(value instanceof List<?>)) throw invalid("管理范围格式无效");
        List<?> supplied = value == null ? List.of() : (List<?>) value;
        if (!"DEPARTMENT_ADMIN".equals(role)) {
            if (!supplied.isEmpty()) throw invalid("仅部门管理员可配置部门管理范围");
            return List.of();
        }
        if (supplied.isEmpty()) throw invalid("部门管理员的管理范围不能为空");
        List<Map<String, Object>> grants = new ArrayList<>();
        Set<Long> seen = new HashSet<>();
        for (Object item : supplied) {
            if (!(item instanceof Map<?, ?> grant)) throw invalid("管理范围格式无效");
            long departmentId = requiredId(grant.get("departmentId"));
            activeParent(departmentId);
            if (!seen.add(departmentId)) throw invalid("管理部门不能重复");
            if (!(grant.get("includeChildren") instanceof Boolean includeChildren)) throw invalid("必须显式设置是否包含下级");
            grants.add(Map.of("departmentId", departmentId, "includeChildren", includeChildren));
        }
        return grants;
    }

    private void protectLastAdmin(Map<String, Object> current, String nextRole, String nextState) {
        // All enterprise writes serialize on this row, including two concurrent administrator changes.
        store.lockInstance();
        if (!"ENTERPRISE_ADMIN".equals(current.get("role")) || !"ACTIVE".equals(current.get("account_status"))
            || !Boolean.TRUE.equals(current.get("normal_login_available"))) return;
        if ("ENTERPRISE_ADMIN".equals(nextRole) && "ACTIVE".equals(nextState)) return;
        if (availableAdministratorCount() <= 1) {
            throw new EnterpriseException("LAST_ADMIN_PROTECTED", "最后一位可用企业管理员不能禁用或降级", 409);
        }
    }

    private long availableAdministratorCount() {
        return count("""
            select count(distinct u.user_id) from sys_user u join sys_user_role ur on ur.user_id=u.user_id
            join sys_role r on r.role_id=ur.role_id where u.del_flag='0' and u.account_status='ACTIVE'
            and coalesce(u.password,'')<>'' and coalesce(u.credential_kind,'')=''
            and r.role_key='ENTERPRISE_ADMIN' and r.del_flag='0' and r.status='0'
            """);
    }

    private Long fixedRoleId(String role) {
        List<Long> ids = jdbc.queryForList("select role_id from sys_role where role_key=? and status='0' and del_flag='0'", Long.class, role);
        if (ids.size() != 1) throw new EnterpriseException("ROLE_CONFIGURATION_INVALID", "固定角色配置不完整，需要核对", 503);
        return ids.getFirst();
    }

    private void ensureUniquePerson(String login, String jobNumber, Long exceptId) {
        if (exceptId == null && count("select count(*) from sys_user where lower(user_name)=lower(?)", login) > 0) {
            throw new EnterpriseException("DUPLICATE_LOGIN", "登录账号已使用", 409);
        }
        if (jobNumber != null && !jobNumber.isEmpty() && count("select count(*) from sys_user where job_number=? and user_id<>?",
            jobNumber, exceptId == null ? 0L : exceptId) > 0) throw new EnterpriseException("DUPLICATE_JOB_NUMBER", "工号已使用", 409);
    }

    private void bumpOrganizationVersion() {
        store.bumpOrgVersion();
    }

    private Map<String, Object> consistentRead(EnterpriseActor actor, java.util.function.Supplier<Map<String, Object>> read) {
        scopes.requireManagement(actor);
        return store.tx(() -> {
            store.lockInstance();
            store.requireCurrentActor(actor);
            return read.get();
        });
    }

    private static void checkVersion(Map<String, Object> row, long expected) {
        if (expected <= 0 || number(row.get("version")) != expected) {
            throw new EnterpriseException("VERSION_CONFLICT", "对象已经变化，请重新读取后确认", 409);
        }
    }

    private long count(String sql, Object... args) {
        Long count = jdbc.queryForObject(sql, Long.class, args);
        return count == null ? 0 : count;
    }

    private Object jsonValue(Object value) {
        return value == null ? Map.of() : json.readValue(value.toString(), Map.class);
    }

    private static Map<String, Object> pageResult(List<Map<String, Object>> items, long total, int page, int pageSize) {
        return Map.of("items", items, "total", total, "page", page, "pageSize", pageSize);
    }

    private static void checkPage(int page, int size) {
        if (page < 1 || size < 1 || size > 100) throw invalid("分页范围无效，每页最多100条");
    }

    static Map<String, Object> notIntegrated() { return Map.of("state", "NOT_INTEGRATED"); }

    private static String placeholders(int count) { return String.join(",", java.util.Collections.nCopies(count, "?")); }

    private static String commandId(Map<String, Object> input) { return required(input, "commandId", 128); }

    private static long expectedVersion(Map<String, Object> input) { return requiredId(input.get("expectedVersion")); }

    private static String reason(Map<String, Object> input) { return required(input, "reason", 500); }

    static String required(Map<String, Object> input, String field, int maxLength) {
        Object value = input.get(field);
        if (!(value instanceof String)) throw invalid(field + "必须为文本");
        String text = ((String) value).trim();
        if (text.isEmpty() || text.codePointCount(0, text.length()) > maxLength || hasControl(text)) throw invalid(field + "长度或内容无效");
        return text;
    }

    static String optionalText(Object value, String label, int maxLength) {
        if (value == null) return null;
        if (!(value instanceof String)) throw invalid(label + "必须为文本");
        String result = ((String) value).trim();
        if (result.codePointCount(0, result.length()) > maxLength || hasControl(result)) throw invalid(label + "长度或内容无效");
        return result.isEmpty() ? null : result;
    }

    static String email(Object value) {
        String email = optionalText(value, "邮箱", 254);
        if (email != null && !EMAIL.matcher(email).matches()) throw invalid("联系邮箱格式无效");
        return email == null ? "" : email;
    }

    private static boolean hasControl(String text) { return text.codePoints().anyMatch(Character::isISOControl); }

    static long requiredId(Object value) {
        long result = optionalId(value);
        if (result <= 0) throw invalid("对象编号或版本无效");
        return result;
    }

    private static long optionalId(Object value) {
        if (value == null || "".equals(value) || "0".equals(value)) return 0;
        try {
            if (value instanceof Number number) {
                long result;
                try { result = new java.math.BigDecimal(number.toString()).longValueExact(); }
                catch (ArithmeticException failure) { throw invalid("对象编号必须为有效整数"); }
                if (result < 0) throw invalid("对象编号不能为负数");
                return result;
            }
            long result = Long.parseLong(value.toString());
            if (result < 0) throw invalid("对象编号不能为负数");
            return result;
        } catch (NumberFormatException exception) { throw invalid("对象编号无效"); }
    }

    private static long number(Object value) { return value == null ? 0 : Long.parseLong(value.toString()); }

    private static String text(Object value) { return value == null ? "" : value.toString(); }

    private static Object instant(Object value) {
        if (value == null) return null;
        if (value instanceof Timestamp timestamp) return timestamp.toInstant().toString();
        if (value instanceof java.time.LocalDateTime time) return time.atZone(java.time.ZoneId.systemDefault()).toInstant().toString();
        if (value instanceof OffsetDateTime time) return time.toInstant().toString();
        return value.toString();
    }

    private static EnterpriseException invalid(String message) { return new EnterpriseException("VALIDATION_ERROR", message, 400); }
}
