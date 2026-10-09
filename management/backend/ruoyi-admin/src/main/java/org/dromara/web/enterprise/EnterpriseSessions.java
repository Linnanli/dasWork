package org.dromara.web.enterprise;

import cn.dev33.satoken.exception.NotLoginException;
import cn.dev33.satoken.session.SaSession;
import cn.dev33.satoken.stp.StpUtil;
import cn.dev33.satoken.stp.parameter.SaLoginParameter;
import jakarta.servlet.http.HttpServletRequest;
import org.dromara.common.core.utils.ServletUtils;
import org.dromara.common.redis.utils.RedisUtils;
import org.dromara.common.satoken.utils.LoginHelper;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import org.dromara.system.api.model.LoginUser;
import org.dromara.system.api.domain.RoleDTO;
import java.util.List;

import java.time.Instant;
import java.time.Duration;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Objects;
import java.util.Set;

/** Uses Sa-Token transport/storage while keeping purpose and expiry authoritative. */
@Service
@ConditionalOnProperty(name = "enterprise.enabled", havingValue = "true")
public class EnterpriseSessions {
    public static final String REQUEST_ACTOR = EnterpriseSessions.class.getName() + ".actor";
    private static final long NORMAL_SECONDS = 8 * 3600;
    private static final long IDLE_SECONDS = 30 * 60;
    private final EnterpriseStore store;

    public EnterpriseSessions(EnterpriseStore store) { this.store = store; }

    public EnterpriseActor requireActor() {
        Object actor = ServletUtils.getRequest().getAttribute(REQUEST_ACTOR);
        if (actor instanceof EnterpriseActor value) return value;
        throw unauthorized();
    }

    public EnterpriseActor require() { return requireActor(); }
    public EnterpriseActor requireEnterpriseAdmin() {
        EnterpriseActor actor = requireActor(); actor.requireEnterpriseAdmin(); return actor;
    }
    public EnterpriseActor requireManagement() {
        EnterpriseActor actor = requireActor(); actor.requireManagement(); return actor;
    }

    public EnterpriseActor resolve(HttpServletRequest request) {
        try {
            String presentedToken = StpUtil.getTokenValue();
            if (presentedToken != null && RedisUtils.hasKey(logoutKey(presentedToken))) throw unauthorized();
            StpUtil.checkLogin();
            SaSession session = StpUtil.getTokenSession();
            Object rawId = session.get("enterpriseUserId");
            if (rawId == null) throw unauthorized();
            long userId = EnterpriseStore.number(rawId);
            Map<String, Object> user = store.user(userId);
            long authVersion = EnterpriseStore.number(session.get("enterpriseAuthVersion"));
            String purpose = Objects.toString(session.get("enterprisePurpose"), "");
            Instant now = Instant.now();
            Instant expiresAt = Instant.ofEpochSecond(EnterpriseStore.number(session.get("enterpriseExpiresAt")));
            if (!validTime(now, expiresAt, null, purpose) || authVersion != EnterpriseStore.number(user.get("auth_version"))
                || "DISABLED".equals(user.get("account_status"))) throw unauthorized();
            if (EnterpriseActor.NORMAL.equals(purpose)) {
                Instant lastActivity = Instant.ofEpochSecond(EnterpriseStore.number(session.get("enterpriseLastActivity")));
                if (!"ACTIVE".equals(user.get("account_status")) || user.get("credential_kind") != null
                    || !validTime(now, expiresAt, lastActivity, purpose)) throw unauthorized();
            } else if (EnterpriseActor.CHANGE_PASSWORD.equals(purpose)) {
                if (!Set.of("INITIAL", "RESET", "RECOVERY").contains(Objects.toString(user.get("credential_kind"), ""))
                    || EnterpriseStore.number(session.get("enterpriseGeneration")) != EnterpriseStore.number(user.get("credential_generation"))
                    || user.get("credential_expires_at") == null
                    || !now.isBefore(EnterpriseStore.instant(user.get("credential_expires_at")))) throw unauthorized();
            } else throw unauthorized();
            EnterpriseActor actor = new EnterpriseActor(userId, user.get("user_name").toString(),
                user.get("role_key").toString(), purpose, authVersion);
            request.setAttribute(REQUEST_ACTOR, actor);
            if (EnterpriseActor.NORMAL.equals(purpose)) installTemplateIdentity(user, session);
            return actor;
        } catch (NotLoginException failure) {
            throw unauthorized();
        } catch (EnterpriseException failure) {
            if (failure.status() == 401) logout();
            throw failure;
        }
    }

    public Map<String, Object> issue(Map<String, Object> user, String purpose) {
        Instant now = Instant.now();
        Instant expires = EnterpriseActor.NORMAL.equals(purpose) ? now.plusSeconds(NORMAL_SECONDS)
            : EnterpriseStore.instant(user.get("credential_expires_at"));
        long timeout = expires.getEpochSecond() - now.getEpochSecond();
        if (timeout <= 0) throw unauthorized();
        SaLoginParameter parameter = new SaLoginParameter().setDeviceType("enterprise-web").setTimeout(timeout).setActiveTimeout(-1)
            .setExtra(LoginHelper.USER_KEY, EnterpriseStore.number(user.get("user_id")))
            .setExtra(LoginHelper.USER_NAME_KEY, user.get("user_name"))
            .setExtra(LoginHelper.CLIENT_KEY, "enterprise-web");
        StpUtil.login("enterprise:" + user.get("user_id"), parameter);
        SaSession session = StpUtil.getTokenSession();
        session.set("enterpriseUserId", EnterpriseStore.number(user.get("user_id")));
        session.set("enterpriseAuthVersion", EnterpriseStore.number(user.get("auth_version")));
        session.set("enterprisePurpose", purpose);
        session.set("enterpriseGeneration", EnterpriseStore.number(user.get("credential_generation")));
        session.set("enterpriseIssuedAt", now.getEpochSecond());
        session.set("enterpriseLastActivity", now.getEpochSecond());
        session.set("enterpriseExpiresAt", expires.getEpochSecond());
        if (EnterpriseActor.NORMAL.equals(purpose)) installTemplateIdentity(user, session);
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("token", StpUtil.getTokenValue());
        result.put("purpose", purpose);
        result.put("user", publicUser(user));
        result.put("expiresAt", expires.toString());
        return result;
    }

    public Map<String, Object> me() {
        EnterpriseActor actor = requireActor();
        Map<String, Object> result = new LinkedHashMap<>(publicUser(store.user(actor.userId())));
        result.put("purpose", actor.purpose());
        result.put("expiresAt", Instant.ofEpochSecond(EnterpriseStore.number(StpUtil.getTokenSession().get("enterpriseExpiresAt"))).toString());
        return result;
    }

    private void installTemplateIdentity(Map<String, Object> user, SaSession session) {
        LoginUser identity = new LoginUser();
        identity.setUserId(EnterpriseStore.number(user.get("user_id")));
        identity.setUserType("enterprise");
        identity.setUsername(user.get("user_name").toString());
        identity.setNickname(user.get("nick_name").toString());
        if (user.get("dept_id") != null) identity.setDeptId(EnterpriseStore.number(user.get("dept_id")));
        String role = user.get("role_key").toString();
        // The template menu controller additionally requires its internal superadmin marker.
        // This is a session adapter only; sys_user_role still contains exactly one fixed business role.
        identity.setRolePermission(templateRolePermissions(role));
        identity.setMenuPermission(templateMenuPermissions(role));
        RoleDTO scope = new RoleDTO();
        scope.setRoleId(EnterpriseStore.number(user.get("role_id")));
        scope.setRoleKey(role);
        scope.setDataScope("ENTERPRISE_ADMIN".equals(role) ? "1" : "5");
        identity.setRoles(List.of(scope));
        identity.setPosts(store.jdbc().query("select p.* from sys_post p join sys_user_post up on up.post_id=p.post_id where up.user_id=? and p.del_flag='0'", (rs, index) -> {
            org.dromara.system.api.domain.PostDTO post = new org.dromara.system.api.domain.PostDTO();
            post.setPostId(rs.getLong("post_id")); post.setDeptId(rs.getLong("dept_id")); post.setPostCode(rs.getString("post_code")); post.setPostName(rs.getString("post_name")); post.setPostCategory(rs.getString("post_category")); return post;
        }, user.get("user_id")));
        identity.setDataScopeRoleMap(Map.of());
        identity.setClientKey("enterprise-web");
        identity.setDeviceType("enterprise-web");
        session.set(LoginHelper.LOGIN_USER_KEY, identity);
    }

    static Set<String> templateRolePermissions(String role) {
        return EnterpriseActor.ADMIN.equals(role) ? Set.of(role, "superadmin") : Set.of(role);
    }

    static Set<String> templateMenuPermissions(String role) {
        if (EnterpriseActor.ADMIN.equals(role)) return Set.of("*:*:*");
        if (EnterpriseActor.DEPARTMENT_ADMIN.equals(role)) return Set.of("system:user:list", "system:user:query");
        return Set.of();
    }

    public void activity() {
        EnterpriseActor actor = requireActor();
        if (!EnterpriseActor.NORMAL.equals(actor.purpose())) return;
        SaSession session = StpUtil.getTokenSession();
        long now = Instant.now().getEpochSecond();
        long last = EnterpriseStore.number(session.get("enterpriseLastActivity"));
        if (now - last >= 30) session.set("enterpriseLastActivity", now);
    }

    public void revokeAll(long userId) {
        StpUtil.kickout("enterprise:" + userId);
    }

    public void logout() {
        try {
            String token = StpUtil.getTokenValue();
            if (token != null) {
                long timeout = Math.max(1, StpUtil.getTokenTimeout());
                // Check this direct Redis tombstone across nodes; the framework DAO caches token mappings for five seconds.
                RedisUtils.setCacheObject(logoutKey(token), true, Duration.ofSeconds(timeout));
            }
            StpUtil.logout();
        } catch (NotLoginException ignored) { }
    }

    public static boolean validTime(Instant now, Instant expiresAt, Instant lastActivity, String purpose) {
        return now.isBefore(expiresAt) && (!EnterpriseActor.NORMAL.equals(purpose)
            || lastActivity == null || now.isBefore(lastActivity.plusSeconds(IDLE_SECONDS)));
    }

    private static String logoutKey(String token) {
        try {
            return "enterprise:logout:" + HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(token.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException impossible) { throw new IllegalStateException(impossible); }
    }

    public static Map<String, Object> publicUser(Map<String, Object> user) {
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("id", user.get("user_id").toString());
        result.put("login", user.get("user_name"));
        result.put("name", user.get("nick_name"));
        result.put("role", user.get("role_key"));
        result.put("state", user.get("account_status"));
        result.put("version", EnterpriseStore.number(user.get("version")));
        return result;
    }

    private static EnterpriseException unauthorized() {
        return new EnterpriseException("AUTH_REVOKED", 401, "会话已失效，请重新登录");
    }
}
