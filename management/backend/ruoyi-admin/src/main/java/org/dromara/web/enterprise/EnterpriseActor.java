package org.dromara.web.enterprise;

/** Database-backed identity resolved by the enterprise gate for this request. */
public record EnterpriseActor(long userId, String login, String role, String purpose, long authVersion, String audience) {
    public static final String ADMIN = "ENTERPRISE_ADMIN";
    public static final String DEPARTMENT_ADMIN = "DEPARTMENT_ADMIN";
    public static final String EMPLOYEE = "EMPLOYEE";
    public static final String NORMAL = "NORMAL";
    public static final String CHANGE_PASSWORD = "PASSWORD_CHANGE";
    public static final String WEB = "WEB";
    public static final String DESKTOP = "DESKTOP";

    /** Existing local/W02 callers do not acquire A04 Web authority implicitly. */
    public EnterpriseActor(long userId, String login, String role, String purpose, long authVersion) {
        this(userId, login, role, purpose, authVersion, null);
    }

    public boolean isEnterpriseAdmin() { return ADMIN.equals(role) && NORMAL.equals(purpose); }
    public boolean isDepartmentAdmin() { return DEPARTMENT_ADMIN.equals(role) && NORMAL.equals(purpose); }

    public void requireEnterpriseAdmin() {
        if (!isEnterpriseAdmin()) throw new EnterpriseException("FORBIDDEN", 403, "仅企业管理员可执行此操作");
    }

    public void requireAiAdmin() {
        requireEnterpriseAdmin();
        if (!WEB.equals(audience)) throw new EnterpriseException("WEB_SESSION_REQUIRED", 403, "此操作仅允许企业管理员 Web 会话");
    }

    /** A05 current-budget reads allow scoped management Web identities only. */
    public void requireAiBudgetRead() {
        requireManagement();
        if (!WEB.equals(audience)) throw new EnterpriseException("WEB_SESSION_REQUIRED", 403, "\u6b64\u64cd\u4f5c\u4ec5\u5141\u8bb8\u7ba1\u7406\u5458 Web \u4f1a\u8bdd");
    }

    /** A normal desktop identity is required before any task or model authority is considered. */
    public void requireDesktop() {
        if (!DESKTOP.equals(audience)) throw new EnterpriseException("DESKTOP_SESSION_REQUIRED", 403, "此入口需要桌面会话");
        if (!NORMAL.equals(purpose)) throw new EnterpriseException("PASSWORD_CHANGE_REQUIRED", 403, "请先完成个人密码设置");
    }

    public void requireManagement() {
        if (!isEnterpriseAdmin() && !isDepartmentAdmin()) {
            throw new EnterpriseException("FORBIDDEN", 403, "当前账号没有管理权限");
        }
    }
}
