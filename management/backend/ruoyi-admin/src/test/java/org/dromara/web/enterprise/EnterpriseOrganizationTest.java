package org.dromara.web.enterprise;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import tools.jackson.databind.json.JsonMapper;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Supplier;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

/** Decisions that must hold regardless of UI controls or the upstream super-admin ID. */
@Tag("dev")
class EnterpriseOrganizationTest {
    private final EnterpriseActor admin = new EnterpriseActor(7L, "admin-one", "ENTERPRISE_ADMIN", "NORMAL", 1L);
    private final EnterpriseActor departmentAdmin = new EnterpriseActor(8L, "dept-admin", "DEPARTMENT_ADMIN", "NORMAL", 1L);
    private JdbcTemplate jdbc;
    private EnterpriseStore store;
    private EnterpriseScopeService scopes;
    private EnterpriseOrganizationService organization;
    private EnterpriseOrganizationData data;

    @BeforeEach
    void prepare() {
        jdbc = mock(JdbcTemplate.class);
        store = mock(EnterpriseStore.class);
        when(store.jdbc()).thenReturn(jdbc);
        scopes = new EnterpriseScopeService(store);
        data = mock(EnterpriseOrganizationData.class);
        when(data.posts(anyLong())).thenReturn(List.of());
        organization = new EnterpriseOrganizationService(store, scopes, mock(CredentialDeliveryService.class), JsonMapper.builder().build(),
            data, mock(org.dromara.system.service.ISysUserService.class), mock(org.dromara.system.service.ISysDeptService.class));
        when(store.command(any(), anyString(), anyString(), anyString(), anyMap(), any())).thenAnswer(invocation -> {
            Supplier<Map<String, Object>> work = invocation.getArgument(5);
            return work.get();
        });
    }

    @Test
    void reservedTemplateSuperAdminIdDoesNotGrantEnterprisePermission() {
        EnterpriseActor employee = new EnterpriseActor(1761100000000000001L, "employee", "EMPLOYEE", "NORMAL", 1L);
        assertEquals("FORBIDDEN", assertThrows(EnterpriseException.class,
            () -> scopes.requireEnterpriseAdmin(employee)).code());
        verifyNoInteractions(jdbc);
    }

    @Test
    void passwordChangeSessionCannotReadManagementDataEvenWithAdminRole() {
        EnterpriseActor limited = new EnterpriseActor(7L, "admin-one", "ENTERPRISE_ADMIN", "PASSWORD_CHANGE", 1L);
        assertEquals("FORBIDDEN", assertThrows(EnterpriseException.class,
            () -> organization.departments(limited)).code());
        verifyNoInteractions(jdbc);
    }

    @Test
    void mainDepartmentDoesNotBecomeAnImplicitGrant() {
        when(jdbc.query(anyString(), org.mockito.ArgumentMatchers.<RowMapper<Long>>any(), eq(91L))).thenReturn(List.of(12L));
        when(jdbc.queryForList(contains("with recursive"), eq(Long.class), eq(8L))).thenReturn(List.of());
        assertFalse(scopes.canReadPerson(departmentAdmin, 91L));
        EnterpriseException denied = assertThrows(EnterpriseException.class,
            () -> scopes.requirePersonRead(departmentAdmin, 91L));
        assertEquals("NOT_FOUND", denied.code());
    }

    @Test
    void explicitGrantAllowsIncludedDepartmentAndRejectsOtherDepartment() {
        when(jdbc.query(anyString(), org.mockito.ArgumentMatchers.<RowMapper<Long>>any(), eq(91L))).thenReturn(List.of(12L));
        when(jdbc.query(anyString(), org.mockito.ArgumentMatchers.<RowMapper<Long>>any(), eq(92L))).thenReturn(List.of(99L));
        when(jdbc.queryForList(contains("with recursive"), eq(Long.class), eq(8L))).thenReturn(List.of(11L, 12L));
        assertTrue(scopes.canReadPerson(departmentAdmin, 91L));
        assertFalse(scopes.canReadPerson(departmentAdmin, 92L));
    }

    @Test
    void lastAvailableAdministratorCannotBeDemoted() {
        when(data.person(91L)).thenReturn(person("ACTIVE", "ENTERPRISE_ADMIN", 2L));
        when(jdbc.queryForObject(contains("join sys_role r"), eq(Long.class), any(Object[].class))).thenReturn(1L);
        Map<String, Object> input = new LinkedHashMap<>(writeInput(2L));
        input.put("role", "EMPLOYEE"); input.put("managementScopes", List.of());
        assertEquals("LAST_ADMIN_PROTECTED", assertThrows(EnterpriseException.class,
            () -> organization.personRole(admin, 91L, input)).code());
        verify(store).lockInstance();
        verify(jdbc, never()).update(anyString(), any(Object[].class));
    }

    @Test
    void reenablingPendingAccountRestoresPendingState() {
        Map<String, Object> before = person("DISABLED", "EMPLOYEE", 2L);
        before.put("disabled_previous_status", "PENDING");
        Map<String, Object> after = person("PENDING", "EMPLOYEE", 3L);
        when(data.person(91L)).thenReturn(before, after);
        when(jdbc.queryForList(contains("enterprise_management_scope"), eq(91L))).thenReturn(List.of());
        when(data.department(12L)).thenReturn(department());
        Map<String, Object> input = new LinkedHashMap<>(writeInput(2L));
        input.put("state", "ACTIVE"); input.put("confirmationLogin", "employee-one");
        assertEquals("PENDING", organization.personStatus(admin, 91L, input).get("state"));
        verify(store).bumpOrgVersion();
        verify(store).audit(eq(admin), eq("ENABLE_PERSON"), eq("PERSON"), eq("91"), anyMap(), anyMap(), eq("test reason"));
    }

    @Test
    void alreadyDisabledAccountDoesNotCreateAnotherChangeOrAudit() {
        when(data.person(91L)).thenReturn(person("DISABLED", "EMPLOYEE", 2L));
        when(jdbc.queryForList(contains("enterprise_management_scope"), eq(91L))).thenReturn(List.of());
        Map<String, Object> input = new LinkedHashMap<>(writeInput(2L));
        input.put("state", "DISABLED"); input.put("confirmationLogin", "employee-one");
        assertEquals(2L, organization.personStatus(admin, 91L, input).get("version"));
        verify(store, never()).bumpOrgVersion();
        verify(store, never()).audit(any(), anyString(), anyString(), any(), anyMap(), anyMap(), anyString());
    }

    @Test
    void activeAdministratorInPasswordResetIsNotReportedAsNormallyAvailable() {
        Map<String, Object> resetting = person("ACTIVE", "ENTERPRISE_ADMIN", 2L);
        resetting.put("normal_login_available", false);
        when(data.person(91L)).thenReturn(resetting);
        when(jdbc.queryForList(contains("enterprise_management_scope"), eq(91L))).thenReturn(List.of());
        Map<String, Object> input = new LinkedHashMap<>(writeInput(2L));
        input.put("state", "ACTIVE"); input.put("confirmationLogin", "employee-one");
        assertEquals(false, organization.personStatus(admin, 91L, input).get("lastAvailableEnterpriseAdmin"));
        verify(store, never()).bumpOrgVersion();
    }

    @Test
    void conflictingVersionFailsBeforeMutation() {
        when(data.person(91L)).thenReturn(person("ACTIVE", "EMPLOYEE", 3L));
        Map<String, Object> input = new LinkedHashMap<>(writeInput(2L));
        input.put("state", "DISABLED"); input.put("confirmationLogin", "employee-one");
        assertEquals("VERSION_CONFLICT", assertThrows(EnterpriseException.class,
            () -> organization.personStatus(admin, 91L, input)).code());
        verify(store, never()).bumpOrgVersion();
    }

    @Test
    void identifiersRetainLeadingZerosAndOptionalEditingCanClearValue() {
        assertEquals("00123", EnterpriseOrganizationService.optionalText("00123", "工号", 64));
        assertNull(EnterpriseOrganizationService.optionalText("", "工号", 64));
        assertThrows(EnterpriseException.class, () -> EnterpriseOrganizationService.optionalText(123L, "工号", 64));
    }

    private static Map<String, Object> writeInput(long version) {
        return Map.of("commandId", "test-command-001", "expectedVersion", version, "reason", "test reason");
    }

    private static Map<String, Object> person(String state, String role, long version) {
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("user_id", 91L); result.put("user_name", "employee-one"); result.put("nick_name", "测试员工");
        result.put("dept_id", 12L); result.put("dept_code", "dept-12"); result.put("dept_name", "测试部门");
        result.put("job_number", "00123"); result.put("email", ""); result.put("account_status", state);
        result.put("role", role); result.put("version", version); result.put("auth_version", 1L);
        result.put("normal_login_available", "ACTIVE".equals(state));
        return result;
    }

    private static Map<String, Object> department() {
        return Map.of("dept_id", 12L, "dept_code", "dept-12", "dept_name", "测试部门", "parent_id", 0L,
            "ancestors", "0", "status", "0", "version", 1L);
    }
}
