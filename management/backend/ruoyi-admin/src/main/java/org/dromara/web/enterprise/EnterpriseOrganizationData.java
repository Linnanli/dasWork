package org.dromara.web.enterprise;

import cn.hutool.core.bean.BeanUtil;
import org.dromara.common.core.domain.PageResult;
import org.dromara.common.mybatis.core.page.PageQuery;
import org.dromara.common.mybatis.helper.DataPermissionHelper;
import org.dromara.system.domain.bo.SysDeptBo;
import org.dromara.system.domain.bo.SysUserBo;
import org.dromara.system.domain.bo.SysPostBo;
import org.dromara.system.domain.vo.SysUserVo;
import org.dromara.system.mapper.SysDeptMapper;
import org.dromara.system.mapper.SysOssMapper;
import org.dromara.system.service.ISysDeptService;
import org.dromara.system.service.ISysPostService;
import org.dromara.system.service.ISysUserService;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;

/** Adapts template BO/VO data to the existing enterprise contract; never implements another CRUD path. */
@Component
@ConditionalOnProperty(name = "enterprise.enabled", havingValue = "true")
public class EnterpriseOrganizationData {
    private static final String PERSON_METADATA = """
        select u.user_id,u.job_number,u.account_status,u.disabled_previous_status,u.version,u.auth_version,
               (coalesce(u.password,'')<>'' and coalesce(u.credential_kind,'')='') as normal_login_available,
               d.dept_code,
               (select r.role_key from sys_user_role ur join sys_role r on r.role_id=ur.role_id
                where ur.user_id=u.user_id and r.role_key in ('ENTERPRISE_ADMIN','DEPARTMENT_ADMIN','EMPLOYEE')
                and r.del_flag='0' and r.status='0' limit 1) as role
        from sys_user u left join sys_dept d on d.dept_id=u.dept_id
        """;
    private final JdbcTemplate jdbc;
    private final ISysUserService users;
    private final ISysDeptService departments;
    private final ISysPostService posts;
    private final SysDeptMapper deptMapper;
    private final SysOssMapper ossMapper;

    public EnterpriseOrganizationData(EnterpriseStore store, ISysUserService users, ISysDeptService departments,
                                      ISysPostService posts, SysDeptMapper deptMapper, SysOssMapper ossMapper) {
        this.jdbc = store.jdbc(); this.users = users; this.departments = departments;
        this.posts = posts; this.deptMapper = deptMapper; this.ossMapper = ossMapper;
    }

    /** Caller has checked the current actor and supplied an explicit enterprise department restriction. */
    public PageResult<Map<String, Object>> people(SysUserBo query, PageQuery page) {
        // Template role data scopes describe a different policy. Enterprise scopes are already in the query BO.
        PageResult<SysUserVo> result = DataPermissionHelper.ignore(() -> users.selectPageUserList(query, page));
        List<Map<String, Object>> rows = new ArrayList<>();
        for (SysUserVo user : result.getRows()) rows.add(personRow(user));
        return PageResult.build(rows, result.getTotal());
    }

    public Map<String, Object> person(long id) {
        SysUserVo user = users.selectUserById(id);
        if (user == null) throw new EnterpriseException("NOT_FOUND", "人员不存在", 404);
        return personRow(user);
    }

    private Map<String, Object> personRow(SysUserVo user) {
        Map<String, Object> row = BeanUtil.beanToMap(user, true, false);
        row.remove("password");
        row.putAll(jdbc.queryForMap(PERSON_METADATA + " where u.user_id=? and u.del_flag='0'", user.getUserId()));
        if (user.getDeptId() != null) {
            var department = deptMapper.selectVoById(user.getDeptId());
            row.put("dept_name", department == null ? null : department.getDeptName());
        }
        return row;
    }

    public List<Map<String, Object>> departments() {
        return DataPermissionHelper.ignore(() -> departments.selectDeptList(new SysDeptBo())).stream()
            .map(department -> departmentMetadata(BeanUtil.beanToMap(department, true, false))).toList();
    }

    public Map<String, Object> department(long id) {
        // Read directly through the original mapper so a transaction sees its own update before cache eviction.
        var department = deptMapper.selectVoById(id);
        if (department == null) throw new EnterpriseException("NOT_FOUND", "部门不存在", 404);
        return departmentMetadata(BeanUtil.beanToMap(department, true, false));
    }

    private Map<String, Object> departmentMetadata(Map<String, Object> row) {
        row.putAll(jdbc.queryForMap("""
            select d.dept_code,d.version,p.dept_code as parent_code from sys_dept d
            left join sys_dept p on p.dept_id=d.parent_id where d.dept_id=? and d.del_flag='0'
            """, row.get("dept_id")));
        return row;
    }

    public List<Long> subtree(long id) { return deptMapper.selectDeptAndChildById(id); }

    public List<Map<String, Object>> postOptions() {
        return DataPermissionHelper.ignore(() -> posts.selectPostList(new SysPostBo())).stream().map(this::postRow).toList();
    }

    public List<Map<String, Object>> posts(long userId) {
        return posts.selectPostsByUserId(userId).stream().map(this::postRow).toList();
    }

    private Map<String, Object> postRow(Object post) {
        Map<String, Object> row = new LinkedHashMap<>(BeanUtil.beanToMap(post, false, false));
        for (String key : List.of("postId", "deptId")) row.put(key, Objects.toString(row.get(key), ""));
        return row;
    }

    public String avatarUrl(long id) {
        var file = ossMapper.selectVoById(id);
        return file == null ? null : file.getUrl();
    }
}
