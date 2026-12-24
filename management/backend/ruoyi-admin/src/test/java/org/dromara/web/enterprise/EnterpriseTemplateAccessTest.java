package org.dromara.web.enterprise;

import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.*;

@Tag("dev")
class EnterpriseTemplateAccessTest {
    private final EnterpriseActor admin = new EnterpriseActor(7, "admin007", EnterpriseActor.ADMIN, EnterpriseActor.NORMAL, 1);

    @Test void templatePermissionLoadingWorksBeforeAnyRequestContextExists() {
        assertDoesNotThrow(() -> org.dromara.common.core.utils.ThreadUtils.virtualInvokeAll(() ->
            assertFalse(org.dromara.common.satoken.utils.LoginHelper.isSuperAdmin(91L))));
    }

    @Test void templateSuperadminMarkerBelongsOnlyToEnterpriseAdministrator() {
        assertTrue(EnterpriseSessions.templateRolePermissions(EnterpriseActor.ADMIN).contains("superadmin"));
        assertEquals(java.util.Set.of(EnterpriseActor.DEPARTMENT_ADMIN), EnterpriseSessions.templateRolePermissions(EnterpriseActor.DEPARTMENT_ADMIN));
        assertEquals(java.util.Set.of(EnterpriseActor.EMPLOYEE), EnterpriseSessions.templateRolePermissions(EnterpriseActor.EMPLOYEE));
    }

    @Test void enterpriseAdminCanUseOriginalInfrastructureModules() {
        for (String path : new String[]{"/system/dict/type", "/system/config", "/system/menu", "/system/post", "/system/notice", "/system/client", "/resource/oss/config"}) {
            assertDoesNotThrow(() -> EnterpriseTemplateAccess.authorize(admin, "POST", path));
        }
        assertDoesNotThrow(() -> EnterpriseTemplateAccess.authorize(admin, "GET", "/monitor/cache/getNames"));
    }

    @Test void legacyAccountAndOrganizationWriteBypassesStayClosed() {
        for (String path : new String[]{"/system/user", "/system/user/resetPwd", "/system/user/changeStatus", "/system/user/importData", "/system/user/authRole", "/system/dept", "/system/role", "/system/role/authUser"}) {
            for (String method : new String[]{"POST", "PUT", "DELETE"}) {
                EnterpriseException error = assertThrows(EnterpriseException.class, () -> EnterpriseTemplateAccess.authorize(admin, method, path));
                assertEquals("TEMPLATE_API_DISABLED", error.code());
            }
        }
    }

    @Test void readOnlyUserOptionsRemainAvailableToTemplateForms() {
        assertTrue(EnterpriseTemplateAccess.allows("GET", "/system/user/list"));
        assertTrue(EnterpriseTemplateAccess.allows("GET", "/system/dept/treeselect"));
        assertTrue(EnterpriseTemplateAccess.allows("GET", "/system/role/list"));
    }

    @Test void departmentAdminAndEmployeeCannotUseInfrastructureModules() {
        for (String role : new String[]{EnterpriseActor.DEPARTMENT_ADMIN, EnterpriseActor.EMPLOYEE}) {
            EnterpriseActor actor = new EnterpriseActor(8, "person008", role, EnterpriseActor.NORMAL, 1);
            assertEquals(403, assertThrows(EnterpriseException.class, () -> EnterpriseTemplateAccess.authorize(actor, "GET", "/system/config/list")).status());
        }
    }

    @Test void temporaryCredentialsCannotUseTemplatePermissions() {
        EnterpriseActor actor = new EnterpriseActor(7, "admin007", EnterpriseActor.ADMIN, EnterpriseActor.CHANGE_PASSWORD, 1);
        assertEquals(403, assertThrows(EnterpriseException.class, () -> EnterpriseTemplateAccess.authorize(actor, "GET", "/system/menu/list")).status());
    }

    @Test void removedTemplateEndpointsStayClosed() {
        for (String path : new String[]{"/demo/demo/list", "/demo/tree/list", "/tool/gen/list"}) {
            assertFalse(EnterpriseTemplateAccess.allows("GET", path), path);
        }
        assertFalse(EnterpriseTemplateAccess.allows("POST", "/snail-ai/user/register"));
    }

    @Test void prefixesDoNotOpenAuthenticationOrAdjacentModules() {
        for (String path : new String[]{"/system/menu-other", "/system/configuration", "/auth/login", "/auth/register", "/demo/auth", "/system/tenant", "/resource/other"}) {
            assertFalse(EnterpriseTemplateAccess.allows("GET", path), path);
        }
    }
}
