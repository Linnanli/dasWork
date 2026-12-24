package org.dromara.web.enterprise;

import org.dromara.system.domain.SysMenu;
import org.dromara.system.domain.vo.RouterVo;
import org.dromara.system.mapper.SysMenuMapper;
import org.dromara.system.service.impl.SysMenuServiceImpl;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.mock.env.MockEnvironment;

import java.util.List;
import java.util.Map;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

/** 使用原路由构建器验证企业身份的菜单边界。 */
@Tag("dev")
class EnterpriseNavigationTest {
    private final EnterpriseSessions sessions = mock(EnterpriseSessions.class);
    private final EnterpriseStore store = mock(EnterpriseStore.class);
    private final SysMenuMapper menus = mock(SysMenuMapper.class);
    private final EnterpriseTemplateController controller = new EnterpriseTemplateController(sessions, store, menus,
        mock(SysMenuServiceImpl.class, CALLS_REAL_METHODS), new MockEnvironment());

    @Test void enterpriseAdminRetainsOriginalModules() {
        Map<String, Object> result = navigation(EnterpriseActor.ADMIN, originalMenus());
        List<RouterVo> routes = routes(result);
        assertEquals(List.of("/system", "/monitor"), routes.stream().map(RouterVo::getPath).toList());
        assertEquals(List.of("user", "dept", "role"), routes.getFirst().getChildren().stream().map(RouterVo::getPath).toList());
        assertEquals(Set.of("*:*:*"), permissions(result));
        assertEquals(Map.of("workflow", false, "admin", false), result.get("modules"));
    }

    @Test void departmentAdminUsesOnlyOriginalUserMenuAndItsParents() {
        Map<String, Object> result = navigation(EnterpriseActor.DEPARTMENT_ADMIN, originalMenus());
        List<RouterVo> routes = routes(result);
        assertEquals(1, routes.size());
        RouterVo system = routes.getFirst();
        assertEquals("/system", system.getPath());
        assertEquals("系统管理", system.getMeta().getTitle());
        assertEquals(1, system.getChildren().size());
        RouterVo user = system.getChildren().getFirst();
        assertEquals("user", user.getPath());
        assertEquals("system/user/index", user.getComponent());
        assertEquals("用户管理", user.getMeta().getTitle());
        assertEquals(Set.of("system:user:list", "system:user:query"), permissions(result));
        // 菜单读权限不能打开没有业务范围校验的旧查询接口，也不能打开写入口。
        EnterpriseActor actor = new EnterpriseActor(9, "manager009", EnterpriseActor.DEPARTMENT_ADMIN, EnterpriseActor.NORMAL, 1);
        for (String path : List.of("/system/user/list", "/system/user/9", "/system/user/resetPwd")) {
            assertEquals(403, assertThrows(EnterpriseException.class, () -> EnterpriseTemplateAccess.authorize(actor, "GET", path)).status());
        }
    }

    @Test void departmentAdminMenuFailsClosedForMissingOrCyclicAncestors() {
        SysMenu user = menu(2, 1, "user", "system/user/index", "C", "用户管理");
        assertTrue(routes(navigation(EnterpriseActor.DEPARTMENT_ADMIN, List.of(user))).isEmpty());
        SysMenu cycle = menu(1, 2, "system", null, "M", "系统管理");
        assertTrue(routes(navigation(EnterpriseActor.DEPARTMENT_ADMIN, List.of(cycle, user))).isEmpty());
        assertTrue(routes(navigation(EnterpriseActor.DEPARTMENT_ADMIN, List.of())).isEmpty());
    }

    @Test void departmentAdminReceivesOneUserEntryWhenMenuDataHasAliases() {
        List<SysMenu> original = originalMenus();
        List<SysMenu> withAlias = new java.util.ArrayList<>(original);
        withAlias.add(menu(7, 1, "user-alias", "system/user/index", "C", "用户副本"));
        List<RouterVo> routes = routes(navigation(EnterpriseActor.DEPARTMENT_ADMIN, withAlias));
        assertEquals(1, routes.getFirst().getChildren().size());
        assertEquals("user", routes.getFirst().getChildren().getFirst().getPath());
    }

    @Test void employeeAndTemporarySessionsCannotLoadManagementNavigation() {
        for (EnterpriseActor actor : List.of(
            new EnterpriseActor(9, "employee009", EnterpriseActor.EMPLOYEE, EnterpriseActor.NORMAL, 1),
            new EnterpriseActor(9, "manager009", EnterpriseActor.ADMIN, EnterpriseActor.CHANGE_PASSWORD, 1))) {
            doAnswer(invocation -> { actor.requireManagement(); return actor; }).when(sessions).requireManagement();
            assertEquals(403, assertThrows(EnterpriseException.class, controller::navigation).status());
        }
        verifyNoInteractions(menus, store);
        assertTrue(EnterpriseSessions.templateMenuPermissions(EnterpriseActor.EMPLOYEE).isEmpty());
    }

    private Map<String, Object> navigation(String role, List<SysMenu> available) {
        EnterpriseActor actor = new EnterpriseActor(9, "manager009", role, EnterpriseActor.NORMAL, 1);
        when(sessions.requireManagement()).thenReturn(actor);
        when(store.user(9)).thenReturn(Map.of("nick_name", "验收人员"));
        when(menus.selectMenuTreeAll()).thenReturn(available);
        return controller.navigation().getData();
    }

    @SuppressWarnings("unchecked")
    private List<RouterVo> routes(Map<String, Object> result) { return (List<RouterVo>) result.get("routes"); }

    @SuppressWarnings("unchecked")
    private Set<String> permissions(Map<String, Object> result) {
        return (Set<String>) ((Map<String, Object>) result.get("userInfo")).get("permissions");
    }

    private List<SysMenu> originalMenus() {
        return List.of(menu(1, 0, "system", null, "M", "系统管理"),
            menu(2, 1, "user", "system/user/index", "C", "用户管理"),
            menu(3, 1, "dept", "system/dept/index", "C", "部门管理"),
            menu(4, 1, "role", "system/role/index", "C", "角色管理"),
            menu(5, 0, "monitor", null, "M", "系统监控"),
            menu(6, 5, "online", "monitor/online/index", "C", "在线用户"));
    }

    private SysMenu menu(long id, long parentId, String path, String component, String type, String title) {
        SysMenu menu = new SysMenu();
        menu.setMenuId(id); menu.setParentId(parentId); menu.setPath(path); menu.setComponent(component);
        menu.setMenuName(title); menu.setMenuType(type); menu.setVisible("0"); menu.setStatus("0");
        menu.setIsFrame("N"); menu.setIsCache("Y");
        return menu;
    }
}
