package org.dromara.web.enterprise;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

/** Independent management grants; a person's main department never grants authority. */
@Service
@ConditionalOnProperty(prefix = "enterprise", name = "enabled", havingValue = "true")
public class EnterpriseScopeService {
    private final JdbcTemplate jdbc;

    public EnterpriseScopeService(EnterpriseStore store) {
        this.jdbc = store.jdbc();
    }

    public void requireEnterpriseAdmin(EnterpriseActor actor) {
        if (!"ENTERPRISE_ADMIN".equals(actor.role()) || !"NORMAL".equals(actor.purpose())) {
            throw new EnterpriseException("FORBIDDEN", "仅企业管理员可执行此操作", 403);
        }
    }

    public void requireManagement(EnterpriseActor actor) {
        if (!"NORMAL".equals(actor.purpose()) || !("ENTERPRISE_ADMIN".equals(actor.role())
            || "DEPARTMENT_ADMIN".equals(actor.role()))) {
            throw new EnterpriseException("FORBIDDEN", "当前账号没有管理权限", 403);
        }
    }

    public Set<Long> visibleDepartmentIds(EnterpriseActor actor) {
        requireManagement(actor);
        List<Long> ids;
        if ("ENTERPRISE_ADMIN".equals(actor.role())) {
            ids = jdbc.queryForList("select dept_id from sys_dept where del_flag='0'", Long.class);
        } else {
            ids = jdbc.queryForList("""
                with recursive allowed(dept_id, include_children) as (
                    select d.dept_id, s.include_children
                    from enterprise_management_scope s join sys_dept d on d.dept_id=s.dept_id
                    where s.user_id=? and d.del_flag='0'
                    union
                    select d.dept_id, true
                    from sys_dept d join allowed a on d.parent_id=a.dept_id
                    where a.include_children and d.del_flag='0'
                ) select distinct dept_id from allowed
                """, Long.class, actor.userId());
        }
        return new LinkedHashSet<>(ids);
    }

    public boolean canReadPerson(EnterpriseActor actor, long id) {
        requireManagement(actor);
        List<Long> departments = jdbc.query("select dept_id from sys_user where user_id=? and del_flag='0'",
            (rs, row) -> rs.getObject("dept_id", Long.class), id);
        if (departments.isEmpty()) return false;
        if ("ENTERPRISE_ADMIN".equals(actor.role())) return true;
        Long departmentId = departments.getFirst();
        return departmentId != null && visibleDepartmentIds(actor).contains(departmentId);
    }

    /** Unauthorized direct links deliberately have the same result as absent objects. */
    public void requirePersonRead(EnterpriseActor actor, long id) {
        if (!canReadPerson(actor, id)) {
            throw new EnterpriseException("NOT_FOUND", "人员不存在或不在授权范围内", 404);
        }
    }
}
