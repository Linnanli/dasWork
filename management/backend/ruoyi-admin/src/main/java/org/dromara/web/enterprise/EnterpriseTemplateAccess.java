package org.dromara.web.enterprise;

import java.util.Set;

/** Template modules remain available; account and organization writes use the enterprise services. */
public final class EnterpriseTemplateAccess {
    public static void authorize(EnterpriseActor actor, String method, String path) {
        if (EnterpriseActor.NORMAL.equals(actor.purpose()) && personalEndpoint(method, path)) return;
        actor.requireEnterpriseAdmin();
        if (!allows(method, path)) throw new EnterpriseException("TEMPLATE_API_DISABLED", 404, "账号和组织写入请使用企业业务接口");
    }
    private static final Set<String> MODULES = Set.of(
        "/system/menu", "/system/dict", "/system/config", "/system/post", "/system/notice", "/system/client",
        "/resource/oss", "/resource/message", "/monitor/operlog", "/monitor/loginInfo", "/monitor/online",
        "/monitor/cache", "/tool/gen", "/demo/demo", "/demo/tree", "/workflow", "/business");

    private EnterpriseTemplateAccess() { }

    public static boolean allows(String method, String path) {
        if (path.startsWith("/system/user/unlock/")) return false;
        if (MODULES.stream().anyMatch(prefix -> under(path, prefix))) return true;
        return "GET".equals(method) && Set.of("/system/user", "/system/dept", "/system/role").stream()
            .anyMatch(prefix -> under(path, prefix));
    }

    static boolean personalEndpoint(String method, String path) {
        return "GET".equals(method) && (path.equals("/monitor/online") || path.startsWith("/system/dict/data/type/"))
            || "DELETE".equals(method) && path.matches("/monitor/online/myself/[^/]+");
    }

    private static boolean under(String path, String prefix) {
        return path.equals(prefix) || path.startsWith(prefix + "/");
    }
}
