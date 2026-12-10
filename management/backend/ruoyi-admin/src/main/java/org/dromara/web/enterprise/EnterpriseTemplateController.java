package org.dromara.web.enterprise;

import cn.dev33.satoken.annotation.SaIgnore;
import org.dromara.common.core.constant.Constants;
import org.dromara.common.core.constant.SystemConstants;
import org.dromara.common.core.domain.R;
import org.dromara.common.core.utils.TreeBuildUtils;
import org.dromara.system.domain.SysMenu;
import org.dromara.system.mapper.SysMenuMapper;
import org.dromara.system.service.ISysMenuService;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.core.env.Environment;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;

/** Reuses the original menu data and router builder under the current enterprise identity. */
@RestController
@RequestMapping("/enterprise")
@SaIgnore
@ConditionalOnProperty(name = "enterprise.enabled", havingValue = "true")
public class EnterpriseTemplateController {
    private final EnterpriseSessions sessions;
    private final EnterpriseStore store;
    private final SysMenuMapper menus;
    private final ISysMenuService menuService;
    private final Environment environment;

    public EnterpriseTemplateController(EnterpriseSessions sessions, EnterpriseStore store, SysMenuMapper menus,
                                        ISysMenuService menuService, Environment environment) {
        this.sessions = sessions; this.store = store; this.menus = menus;
        this.menuService = menuService; this.environment = environment;
    }

    @GetMapping("/navigation")
    public R<Map<String, Object>> navigation() {
        EnterpriseActor actor = sessions.requireManagement();
        List<SysMenu> available = menus.selectMenuTreeAll();
        List<SysMenu> selected = actor.isEnterpriseAdmin() ? available : departmentAdminMenus(available);
        List<SysMenu> tree = TreeBuildUtils.build(selected, Constants.TOP_PARENT_ID, SysMenu::getParentId,
            (menu, children) -> menu.setChildren(children.getOrDefault(menu.getMenuId(), Collections.emptyList())));
        Map<String, Object> user = store.user(actor.userId());
        return R.ok(Map.of("routes", menuService.buildMenus(tree),
            "userInfo", Map.of("user", Map.of("userId", String.valueOf(actor.userId()), "userName", actor.login(),
                "nickName", user.get("nick_name")), "roles", List.of(actor.role()),
                "permissions", EnterpriseSessions.templateMenuPermissions(actor.role())),
            "modules", Map.of("workflow", environment.getProperty("warm-flow.enabled", Boolean.class, false),
                "ai", environment.getProperty("snail-ai.enabled", Boolean.class, false),
                "admin", environment.getProperty("spring.boot.admin.client.enabled", Boolean.class, false),
                "job", environment.getProperty("snail-job.enabled", Boolean.class, false),
                "demo", org.springframework.util.ClassUtils.isPresent("org.dromara.demo.controller.TestDemoController", getClass().getClassLoader()))));
    }

    /** 部门管理员沿用原用户菜单及上级目录，不开放其兄弟菜单或任何写入权限。 */
    private List<SysMenu> departmentAdminMenus(List<SysMenu> available) {
        SysMenu userMenu = available.stream()
            .filter(menu -> "system/user/index".equals(menu.getComponent()))
            .findFirst().orElse(null);
        if (userMenu == null) return List.of();
        Map<Long, SysMenu> byId = available.stream().collect(Collectors.toMap(SysMenu::getMenuId, Function.identity()));
        Set<Long> selectedIds = new HashSet<>();
        SysMenu current = userMenu;
        while (current != null) {
            if (!selectedIds.add(current.getMenuId())) return List.of();
            if (Constants.TOP_PARENT_ID.equals(current.getParentId())) {
                return available.stream().filter(menu -> selectedIds.contains(menu.getMenuId())).toList();
            }
            current = byId.get(current.getParentId());
            if (current != null && !SystemConstants.TYPE_DIR.equals(current.getMenuType())) return List.of();
        }
        // 缺失或停用的父目录不通过虚构菜单补齐。
        return List.of();
    }

    @GetMapping("/roles")
    public R<Map<String, Object>> roles() {
        sessions.requireEnterpriseAdmin();
        return R.ok(Map.of("items", store.jdbc().queryForList("""
            select r.role_id::text as id,r.role_key as role,r.role_name as name,count(ur.user_id) as "memberCount"
            from sys_role r left join sys_user_role ur on ur.role_id=r.role_id
            where r.role_key in ('ENTERPRISE_ADMIN','DEPARTMENT_ADMIN','EMPLOYEE')
            group by r.role_id,r.role_key,r.role_name order by r.role_sort,r.role_id
            """)));
    }
}
