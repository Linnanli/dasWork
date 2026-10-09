package org.dromara.web.enterprise;

/** Database-backed identity resolved by the enterprise gate for this request. */
public record EnterpriseActor(long userId, String login, String role, String purpose, long authVersion) {
    public static final String ADMIN = "ENTERPRISE_ADMIN";
    public static final String DEPARTMENT_ADMIN = "DEPARTMENT_ADMIN";
    public static final String EMPLOYEE = "EMPLOYEE";
    public static final String NORMAL = "NORMAL";
    public static final String CHANGE_PASSWORD = "PASSWORD_CHANGE";

    public boolean isEnterpriseAdmin() { return ADMIN.equals(role) && NORMAL.equals(purpose); }
    public boolean isDepartmentAdmin() { return DEPARTMENT_ADMIN.equals(role) && NORMAL.equals(purpose); }

    public void requireEnterpriseAdmin() {
        if (!isEnterpriseAdmin()) throw new EnterpriseException("FORBIDDEN", 403, "仅企业管理员可执行此操作");
    }

    public void requireManagement() {
        if (!isEnterpriseAdmin() && !isDepartmentAdmin()) {
            throw new EnterpriseException("FORBIDDEN", 403, "当前账号没有管理权限");
        }
    }
}
