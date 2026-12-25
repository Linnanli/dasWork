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
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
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
    private static final long WEB_NORMAL_SECONDS = 8 * 3600;
    private static final long IDLE_SECONDS = 30 * 60;
    private final EnterpriseStore store;
    private final long desktopNormalSeconds;

    public EnterpriseSessions(EnterpriseStore store) { this(store, 24 * 3600); }

    @Autowired
    public EnterpriseSessions(EnterpriseStore store,
        @Value("${enterprise.desktop-session-duration-seconds:86400}") long desktopNormalSeconds) {
        if (desktopNormalSeconds <= 0) throw new IllegalArgumentException("Desktop session duration must be positive");
        // Sa-Token and Redis also represent TTLs in milliseconds. Reject overflow at startup.
        Math.multiplyExact(desktopNormalSeconds, 1000L);
        Instant.now().plusSeconds(desktopNormalSeconds);
        this.store = store;
        this.desktopNormalSeconds = desktopNormalSeconds;
    }

    public EnterpriseActor requireActor() {
        Object actor = ServletUtils.getRequest().getAttribute(REQUEST_ACTOR);
        if (actor instanceof EnterpriseActor value) return value;
        throw unauthorized();
    }

    public EnterpriseActor require() { return requireActor(); }
    public EnterpriseActor requireEnterpriseAdmin() {
        EnterpriseActor actor = requireActor(); actor.requireEnterpriseAdmin(); return actor;
    }
    public EnterpriseActor requireAiAdmin() {
        EnterpriseActor actor = requireActor(); actor.requireAiAdmin(); store.requireCurrentActor(actor); return actor;
    }
    /** Opaque server-generated reference; the token itself stays exclusively in session Redis. */
    public String aiOriginReference() {
        EnterpriseActor actor = requireAiAdmin();
        String token = StpUtil.getTokenValue();
        if (token == null || token.isEmpty()) throw unauthorized();
        SaSession session;
        Instant expires;
        Instant activity;
        try {
            // The request actor can outlive its token session during an external read.
            session = StpUtil.getStpLogic().getTokenSession(false);
            if (session == null) throw unauthorized();
            expires = Instant.ofEpochSecond(EnterpriseStore.number(session.get("enterpriseExpiresAt")));
            activity = Instant.ofEpochSecond(EnterpriseStore.number(session.get("enterpriseLastActivity")));
        } catch (NotLoginException | NumberFormatException failure) {
            throw unauthorized();
        }
        String fingerprint = tokenFingerprint(token);
        String reference = store.tx(() -> {
            // Serialize lazy legacy registration against logout even if a node cached an older session object.
            lockTokenAuthority(fingerprint);
            Integer revoked = store.jdbc().queryForObject("select count(*) from enterprise_ai_session_revocation where token_fingerprint=?", Integer.class, fingerprint);
            if (!Integer.valueOf(0).equals(revoked)) throw unauthorized();
            String ref = store.jdbc().queryForObject("""
                insert into enterprise_ai_origin_session(ref,token_fingerprint,actor_id,auth_version,expires_at,last_activity)
                values (?::uuid,?,?,?,?,?) on conflict(token_fingerprint) do update set token_fingerprint=excluded.token_fingerprint returning ref::text
                """, String.class, java.util.UUID.randomUUID().toString(), fingerprint, actor.userId(), actor.authVersion(),
                java.sql.Timestamp.from(expires), java.sql.Timestamp.from(activity));
            requireAiOriginCommit(actor.userId(), actor.authVersion(), ref);
            return ref;
        });
        session.set("enterpriseAiOrigin", reference);
        RedisUtils.setCacheObject("enterprise:ai-origin:" + reference, token, Duration.ofSeconds(Math.max(1, StpUtil.getTokenTimeout())));
        return reference;
    }
    private void lockTokenAuthority(String fingerprint) {
        store.jdbc().queryForObject("select pg_advisory_xact_lock(hashtextextended(?,409))", Object.class, fingerprint);
    }

    /** PG is the commit authority. Logout locks this same row before acknowledging revocation. No Redis I/O here. */
    public void requireAiOriginCommit(long userId, long authVersion, String reference) {
        if (!org.springframework.transaction.support.TransactionSynchronizationManager.isActualTransactionActive())
            throw new IllegalStateException("会话提交核对必须在事务中执行");
        var rows = store.jdbc().queryForList("select * from enterprise_ai_origin_session where ref=?::uuid for update", reference);
        if (rows.size() != 1) throw unauthorized();
        var origin = rows.getFirst();
        if (origin.get("revoked_at") != null || EnterpriseStore.number(origin.get("actor_id")) != userId
            || EnterpriseStore.number(origin.get("auth_version")) != authVersion
            || !validTime(Instant.now(), EnterpriseStore.instant(origin.get("expires_at")), EnterpriseStore.instant(origin.get("last_activity")), EnterpriseActor.NORMAL))
            throw unauthorized();
        Map<String, Object> user = store.user(userId);
        if (user.get("credential_kind") != null) throw unauthorized();
        EnterpriseActor actor = new EnterpriseActor(userId, user.get("user_name").toString(), user.get("role_key").toString(),
            EnterpriseActor.NORMAL, authVersion, EnterpriseActor.WEB);
        actor.requireAiAdmin(); store.requireCurrentActor(actor);
    }

    /** Rechecks the fixed acceptance or explicit recovery Web session before an availability-increasing commit. */
    public EnterpriseActor requireAiOrigin(long userId, long authVersion, String reference) {
        org.dromara.web.enterprise.integration.AiJson.uuid(reference);
        String token = RedisUtils.getCacheObject("enterprise:ai-origin:" + reference);
        if (token == null || RedisUtils.hasKey(logoutKey(token))) throw unauthorized();
        try {
            if (!Objects.equals("enterprise:" + userId, StpUtil.getLoginIdByToken(token))) throw unauthorized();
            SaSession session = StpUtil.getTokenSessionByToken(token);
            if (session == null || EnterpriseStore.number(session.get("enterpriseUserId")) != userId
                || EnterpriseStore.number(session.get("enterpriseAuthVersion")) != authVersion
                || !EnterpriseActor.NORMAL.equals(session.get("enterprisePurpose"))
                || !EnterpriseActor.WEB.equals(audienceFromSession(session.get("enterpriseAudience"), StpUtil.getLoginDeviceTypeByToken(token))))
                throw unauthorized();
            Instant expires = Instant.ofEpochSecond(EnterpriseStore.number(session.get("enterpriseExpiresAt")));
            Instant activity = Instant.ofEpochSecond(EnterpriseStore.number(session.get("enterpriseLastActivity")));
            if (!validTime(Instant.now(), expires, activity, EnterpriseActor.NORMAL)) throw unauthorized();
            Map<String, Object> user = store.user(userId);
            if (user.get("credential_kind") != null) throw unauthorized();
            EnterpriseActor actor = new EnterpriseActor(userId, user.get("user_name").toString(), user.get("role_key").toString(),
                EnterpriseActor.NORMAL, authVersion, EnterpriseActor.WEB);
            actor.requireAiAdmin(); store.requireCurrentActor(actor);
            return actor;
        } catch (NotLoginException | NumberFormatException failure) { throw unauthorized(); }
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
            String audience = audienceFromSession(session.get("enterpriseAudience"), StpUtil.getLoginDeviceType());
            Map<String, Object> user = EnterpriseActor.DESKTOP.equals(audience) ? desktopUser(userId) : store.user(userId);
            long authVersion = EnterpriseStore.number(session.get("enterpriseAuthVersion"));
            String purpose = Objects.toString(session.get("enterprisePurpose"), "");
            Instant now = Instant.now();
            Instant expiresAt = Instant.ofEpochSecond(EnterpriseStore.number(session.get("enterpriseExpiresAt")));
            if (!validTime(now, expiresAt, null, purpose) || authVersion != EnterpriseStore.number(user.get("auth_version"))
                || "DISABLED".equals(user.get("account_status"))) throw unauthorized();
            if (EnterpriseActor.NORMAL.equals(purpose)) {
                Instant lastActivity = Instant.ofEpochSecond(EnterpriseStore.number(session.get("enterpriseLastActivity")));
                if (!"ACTIVE".equals(user.get("account_status")) || user.get("credential_kind") != null
                    || !validTime(now, expiresAt, EnterpriseActor.DESKTOP.equals(audience) ? null : lastActivity, purpose)) throw unauthorized();
            } else if (EnterpriseActor.CHANGE_PASSWORD.equals(purpose)) {
                if (!Set.of("INITIAL", "RESET", "RECOVERY").contains(Objects.toString(user.get("credential_kind"), ""))
                    || EnterpriseStore.number(session.get("enterpriseGeneration")) != EnterpriseStore.number(user.get("credential_generation"))
                    || user.get("credential_expires_at") == null
                    || !now.isBefore(EnterpriseStore.instant(user.get("credential_expires_at")))) throw unauthorized();
            } else throw unauthorized();
            EnterpriseActor actor = new EnterpriseActor(userId, user.get("user_name").toString(),
                user.get("role_key").toString(), purpose, authVersion,
                audience);
            if (EnterpriseActor.DESKTOP.equals(audience)) {
                String reference = Objects.toString(session.get("enterpriseDesktopOrigin"), "");
                store.tx(() -> { checkDesktopOrigin(userId, authVersion, reference, purpose, tokenFingerprint(presentedToken)); return null; });
            }
            request.setAttribute(REQUEST_ACTOR, actor);
            if (EnterpriseActor.NORMAL.equals(purpose) && EnterpriseActor.WEB.equals(actor.audience())) installTemplateIdentity(user, session);
            return actor;
        } catch (NotLoginException failure) {
            throw unauthorized();
        } catch (EnterpriseException failure) {
            if (failure.status() == 401) logout();
            throw failure;
        }
    }

    public Map<String, Object> issue(Map<String, Object> user, String purpose) {
        return issueForAudience(user, purpose, EnterpriseActor.WEB);
    }

    /** Private Desktop token issuance; external Redis I/O occurs outside the PG origin transaction. */
    public Map<String, Object> issueDesktop(Map<String, Object> user, String purpose) {
        if (org.springframework.transaction.support.TransactionSynchronizationManager.isActualTransactionActive())
            throw new IllegalStateException("桌面会话签发不得持有业务事务");
        return issueForAudience(user, purpose, EnterpriseActor.DESKTOP);
    }

    private Map<String, Object> issueForAudience(Map<String, Object> user, String purpose, String audience) {
        boolean desktop = EnterpriseActor.DESKTOP.equals(audience);
        Instant now = desktop ? EnterpriseStore.instant(store.jdbc().queryForObject("select clock_timestamp()", java.sql.Timestamp.class)) : Instant.now();
        Instant expires = EnterpriseActor.NORMAL.equals(purpose) ? now.plusSeconds(desktop ? desktopNormalSeconds : WEB_NORMAL_SECONDS)
            : EnterpriseStore.instant(user.get("credential_expires_at"));
        long timeout = expires.getEpochSecond() - now.getEpochSecond();
        if (timeout <= 0) throw unauthorized();
        String device = desktop ? "enterprise-desktop" : "enterprise-web";
        SaLoginParameter parameter = new SaLoginParameter().setDeviceType(device).setTimeout(timeout).setActiveTimeout(-1)
            .setExtra(LoginHelper.USER_KEY, EnterpriseStore.number(user.get("user_id")))
            .setExtra(LoginHelper.USER_NAME_KEY, user.get("user_name"))
            .setExtra(LoginHelper.CLIENT_KEY, device);
        if (desktop) parameter.setIsShare(false);
        StpUtil.login("enterprise:" + user.get("user_id"), parameter);
        SaSession session = StpUtil.getTokenSession();
        session.set("enterpriseUserId", EnterpriseStore.number(user.get("user_id")));
        session.set("enterpriseAuthVersion", EnterpriseStore.number(user.get("auth_version")));
        session.set("enterprisePurpose", purpose);
        session.set("enterpriseAudience", audience);
        session.set("enterpriseGeneration", EnterpriseStore.number(user.get("credential_generation")));
        session.set("enterpriseIssuedAt", now.getEpochSecond());
        session.set("enterpriseLastActivity", now.getEpochSecond());
        session.set("enterpriseExpiresAt", expires.getEpochSecond());
        if (!desktop && EnterpriseActor.NORMAL.equals(purpose)) installTemplateIdentity(user, session);
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("token", StpUtil.getTokenValue());
        result.put("purpose", purpose);
        result.put("user", publicUser(user));
        result.put("expiresAt", expires.toString());
        if (desktop) {
            String token = StpUtil.getTokenValue();
            try {
                DesktopOrigin origin = store.tx(() -> {
                    store.lockInstance(); lockTokenAuthority(tokenFingerprint(token));
                    Map<String, Object> current = store.user(EnterpriseStore.number(user.get("user_id")));
                    EnterpriseActor actor = new EnterpriseActor(EnterpriseStore.number(user.get("user_id")), current.get("user_name").toString(),
                        current.get("role_key").toString(), purpose, EnterpriseStore.number(user.get("auth_version")), EnterpriseActor.DESKTOP);
                    store.requireCurrentActor(actor);
                    requireDesktopPurpose(current, purpose, EnterpriseStore.number(user.get("credential_generation")));
                    if (!expires.isAfter(databaseNow()) || !Integer.valueOf(0).equals(store.jdbc().queryForObject(
                        "select count(*) from enterprise_ai_session_revocation where token_fingerprint=?", Integer.class, tokenFingerprint(token)))) throw unauthorized();
                    String reference = java.util.UUID.randomUUID().toString();
                    store.jdbc().update("""
                        insert into enterprise_ai_desktop_session(ref,instance_id,token_fingerprint,actor_id,auth_version,credential_generation,purpose,issued_at,expires_at)
                        values (?::uuid,1,?,?,?,?,?,?,?)
                        """, reference, tokenFingerprint(token), actor.userId(), actor.authVersion(), EnterpriseStore.number(user.get("credential_generation")),
                        purpose, java.sql.Timestamp.from(now), java.sql.Timestamp.from(expires));
                    return checkDesktopOrigin(actor.userId(), actor.authVersion(), reference, purpose, tokenFingerprint(token));
                });
                session.set("enterpriseDesktopOrigin", origin.reference());
                RedisUtils.setCacheObject("enterprise:desktop-origin:" + origin.reference(), token,
                    Duration.ofSeconds(Math.max(1, expires.getEpochSecond() - Instant.now().getEpochSecond())));
                result.put("sessionRef", origin.reference()); result.put("enterpriseId", origin.enterpriseId());
            } catch (RuntimeException failure) {
                try { logout(); } catch (RuntimeException unavailable) { try { StpUtil.logout(); } catch (RuntimeException ignored) { } }
                throw new EnterpriseException("DESKTOP_SESSION_UNAVAILABLE", 503, "桌面会话未能完成登记，请重新登录");
            }
        }
        return result;
    }

    /** Durable metadata, without token material or execution-instance qualification. */
    public record DesktopOrigin(String reference, String enterpriseId, long userId, long authVersion, String purpose, Instant expiresAt) { }

    public EnterpriseActor requireDesktop() {
        EnterpriseActor actor = requireActor(); actor.requireDesktop(); store.requireCurrentActor(actor); return actor;
    }

    public String desktopOriginReference() {
        requireDesktop(); return Objects.toString(StpUtil.getTokenSession().get("enterpriseDesktopOrigin"), "");
    }

    /** Login/changed-password responses use the newly issued Sa-Token, not an absent or stale request actor. */
    public DesktopOrigin requireIssuedDesktopOrigin(String reference) {
        SaSession issued = StpUtil.getTokenSession();
        if (issued == null || !Objects.equals(reference, issued.get("enterpriseDesktopOrigin"))) throw unauthorized();
        return requireDesktopOrigin(EnterpriseStore.number(issued.get("enterpriseUserId")),
            EnterpriseStore.number(issued.get("enterpriseAuthVersion")), reference);
    }

    /** Rechecks live token storage before entering the short PG commit check. No Redis call runs with a PG lock. */
    public DesktopOrigin requireDesktopOrigin(long userId, long authVersion, String reference) {
        return desktopOrigin(userId, authVersion, reference, true);
    }

    /** gRPC has no servlet request. Bind its bearer to the issued desktop origin before accepting a stream. */
    public DesktopOrigin authenticateDesktopChannel(String token) {
        if (token == null || !token.matches("[!-~]{16,4096}")) throw unauthorized();
        try {
            if (StpUtil.getLoginIdByToken(token) == null) throw unauthorized();
            SaSession issued = StpUtil.getTokenSessionByToken(token);
            if (issued == null || !EnterpriseActor.DESKTOP.equals(issued.get("enterpriseAudience"))
                || !EnterpriseActor.NORMAL.equals(issued.get("enterprisePurpose"))) throw unauthorized();
            String reference = Objects.toString(issued.get("enterpriseDesktopOrigin"), "");
            if (!reference.matches("[0-9a-f-]{36}")) throw unauthorized();
            String bound = RedisUtils.getCacheObject("enterprise:desktop-origin:" + reference);
            if (bound == null || !MessageDigest.isEqual(token.getBytes(StandardCharsets.UTF_8), bound.getBytes(StandardCharsets.UTF_8)))
                throw unauthorized();
            return readDesktopOrigin(EnterpriseStore.number(issued.get("enterpriseUserId")),
                EnterpriseStore.number(issued.get("enterpriseAuthVersion")), reference);
        } catch (NotLoginException | NumberFormatException failure) {
            throw unauthorized();
        }
    }

    /** Live token plus current PG observation only. */
    public DesktopOrigin readDesktopOrigin(long userId, long authVersion, String reference) {
        return desktopOrigin(userId, authVersion, reference, false);
    }

    private DesktopOrigin desktopOrigin(long userId, long authVersion, String reference, boolean locked) {
        org.dromara.web.enterprise.integration.AiJson.uuid(reference);
        String token = RedisUtils.getCacheObject("enterprise:desktop-origin:" + reference);
        if (token == null || RedisUtils.hasKey(logoutKey(token))) throw unauthorized();
        try {
            if (!Objects.equals("enterprise:" + userId, StpUtil.getLoginIdByToken(token))) throw unauthorized();
            SaSession session = StpUtil.getTokenSessionByToken(token);
            if (session == null || EnterpriseStore.number(session.get("enterpriseUserId")) != userId
                || EnterpriseStore.number(session.get("enterpriseAuthVersion")) != authVersion
                || !EnterpriseActor.NORMAL.equals(session.get("enterprisePurpose"))
                || !reference.equals(session.get("enterpriseDesktopOrigin"))
                || !EnterpriseActor.DESKTOP.equals(audienceFromSession(session.get("enterpriseAudience"), StpUtil.getLoginDeviceTypeByToken(token)))
                || !Instant.now().isBefore(Instant.ofEpochSecond(EnterpriseStore.number(session.get("enterpriseExpiresAt"))))) throw unauthorized();
            return store.tx(() -> checkDesktopOrigin(userId, authVersion, reference, EnterpriseActor.NORMAL, tokenFingerprint(token), locked));
        } catch (NotLoginException | NumberFormatException failure) { throw unauthorized(); }
    }

    /** PG revocation/account state is the commit authority; caller must already have verified the live session. */
    public DesktopOrigin requireDesktopOriginCommit(long userId, long authVersion, String reference) {
        return checkDesktopOrigin(userId, authVersion, reference, EnterpriseActor.NORMAL, null);
    }

    /** Current read observation only. It cannot replace the locked check for a new execution or other availability-increasing commit. */
    public DesktopOrigin readDesktopOriginCommit(long userId, long authVersion, String reference) {
        return checkDesktopOrigin(userId, authVersion, reference, EnterpriseActor.NORMAL, null, false);
    }

    private DesktopOrigin checkDesktopOrigin(long userId, long authVersion, String reference, String purpose, String fingerprint) {
        return checkDesktopOrigin(userId, authVersion, reference, purpose, fingerprint, true);
    }

    private DesktopOrigin checkDesktopOrigin(long userId, long authVersion, String reference, String purpose, String fingerprint, boolean locked) {
        if (!org.springframework.transaction.support.TransactionSynchronizationManager.isActualTransactionActive())
            throw new IllegalStateException("桌面会话提交核对必须在事务中执行");
        if (userId <= 0) throw unauthorized();
        try { org.dromara.web.enterprise.integration.AiJson.uuid(reference); } catch (EnterpriseException malformed) { throw unauthorized(); }
        if (locked && !"READY".equals(store.lockInstance().get("state"))) throw unauthorized();
        // Commit checks lock the origin before sampling PG time. Continuation observations
        // read committed state without waiting for those locks; both re-read the account and role.
        var rows = store.jdbc().queryForList("""
            with origin as materialized (
                select s.*,i.public_id from enterprise_ai_desktop_session s
                join enterprise_ai_desktop_identity i using(instance_id)
                join enterprise_instance root on root.id=s.instance_id and root.state='READY'
                where s.ref=?::uuid
            """ + (locked ? " for update of s" : "") + """
            )
            select
            """ + EnterpriseStore.USER_COLUMNS + """
                ,o.public_id,o.revoked_at as origin_revoked_at,o.actor_id as origin_actor_id,
                o.auth_version as origin_auth_version,o.purpose as origin_purpose,
                o.token_fingerprint as origin_token_fingerprint,o.expires_at as origin_expires_at,
                o.credential_generation as origin_credential_generation,clock_timestamp() as origin_checked_at
            from origin o left join sys_user u on u.user_id=? and u.del_flag='0'
            """, reference, userId);
        if (rows.size() != 1) throw unauthorized();
        var origin = rows.getFirst();
        if (origin.get("origin_revoked_at") != null || EnterpriseStore.number(origin.get("origin_actor_id")) != userId
            || EnterpriseStore.number(origin.get("origin_auth_version")) != authVersion || !purpose.equals(origin.get("origin_purpose"))
            || (fingerprint != null && !fingerprint.equals(origin.get("origin_token_fingerprint")))
            || !EnterpriseStore.instant(origin.get("origin_checked_at")).isBefore(EnterpriseStore.instant(origin.get("origin_expires_at")))
            || origin.get("user_id") == null) throw unauthorized();
        EnterpriseStore.requireUserConfiguration(origin);
        EnterpriseStore.requireCurrentActor(new EnterpriseActor(userId, origin.get("user_name").toString(), origin.get("role_key").toString(), purpose, authVersion, EnterpriseActor.DESKTOP), origin);
        requireDesktopPurpose(origin, purpose, EnterpriseStore.number(origin.get("origin_credential_generation")));
        return new DesktopOrigin(reference, origin.get("public_id").toString(), userId, authVersion, purpose, EnterpriseStore.instant(origin.get("origin_expires_at")));
    }

    private void requireDesktopPurpose(Map<String, Object> user, String purpose, long generation) {
        if (EnterpriseActor.NORMAL.equals(purpose)) {
            if (user.get("credential_kind") != null || !"ACTIVE".equals(user.get("account_status"))) throw unauthorized();
        } else if (!EnterpriseActor.CHANGE_PASSWORD.equals(purpose)
            || !Set.of("INITIAL", "RESET", "RECOVERY").contains(Objects.toString(user.get("credential_kind"), ""))
            || generation != EnterpriseStore.number(user.get("credential_generation")) || user.get("credential_expires_at") == null
            || !databaseNow().isBefore(EnterpriseStore.instant(user.get("credential_expires_at")))) throw unauthorized();
    }

    private Instant databaseNow() { return EnterpriseStore.instant(store.jdbc().queryForObject("select clock_timestamp()", java.sql.Timestamp.class)); }

    private Map<String, Object> desktopUser(long userId) {
        try { return store.user(userId); }
        catch (EnterpriseException missing) {
            if (missing.status() == 404) throw unauthorized();
            throw missing;
        }
    }

    public Map<String, Object> desktopMe() {
        EnterpriseActor actor = requireActor();
        if (!EnterpriseActor.DESKTOP.equals(actor.audience())) throw new EnterpriseException("DESKTOP_SESSION_REQUIRED", 403, "此入口需要桌面会话");
        String reference = Objects.toString(StpUtil.getTokenSession().get("enterpriseDesktopOrigin"), "");
        DesktopOrigin origin = store.tx(() -> checkDesktopOrigin(actor.userId(), actor.authVersion(), reference, actor.purpose(), tokenFingerprint(StpUtil.getTokenValue())));
        Map<String, Object> result = new LinkedHashMap<>(publicUser(store.user(actor.userId())));
        result.put("purpose", actor.purpose()); result.put("expiresAt", origin.expiresAt().toString());
        result.put("sessionRef", origin.reference()); result.put("enterpriseId", origin.enterpriseId()); return result;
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

    /** Both inputs come from authenticated server state, never the request's clientid/header. */
    static String audienceFromSession(Object issuedAudience, String serverDevice) {
        // Before A04, this server's only enterprise issuer always fixed enterprise-web as device type.
        if (issuedAudience == null && "enterprise-web".equals(serverDevice)) return EnterpriseActor.WEB;
        if (EnterpriseActor.WEB.equals(issuedAudience) && "enterprise-web".equals(serverDevice)) return EnterpriseActor.WEB;
        if (EnterpriseActor.DESKTOP.equals(issuedAudience) && "enterprise-desktop".equals(serverDevice)) return EnterpriseActor.DESKTOP;
        return "UNKNOWN";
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
        if (now - last >= 30) {
            session.set("enterpriseLastActivity", now);
            Object origin = session.get("enterpriseAiOrigin");
            if (origin != null) store.jdbc().update("update enterprise_ai_origin_session set last_activity=? where ref=?::uuid and revoked_at is null",
                java.sql.Timestamp.from(Instant.ofEpochSecond(now)), origin.toString());
        }
    }

    public void revokeAll(long userId) {
        store.tx(() -> { store.lockInstance(); revokeAuthorities(userId); return null; });
        StpUtil.kickout("enterprise:" + userId);
    }

    /** Revoke both audience authorities inside the account mutation, without waiting on Redis. */
    public void revokeAuthorities(long userId) {
        if (!org.springframework.transaction.support.TransactionSynchronizationManager.isActualTransactionActive())
            throw new IllegalStateException("会话撤销须与认证版本在同一事务内提交");
        store.jdbc().update("update enterprise_ai_origin_session set revoked_at=coalesce(revoked_at,clock_timestamp()) where actor_id=?", userId);
        store.jdbc().update("update enterprise_ai_desktop_session set revoked_at=coalesce(revoked_at,clock_timestamp()) where actor_id=?", userId);
    }

    public void logout() {
        try {
            String token = StpUtil.getTokenValue();
            if (token != null) {
                String fingerprint = tokenFingerprint(token);
                var origins = store.tx(() -> {
                    store.lockInstance();
                    lockTokenAuthority(fingerprint);
                    store.jdbc().update("insert into enterprise_ai_session_revocation(token_fingerprint) values (?) on conflict do nothing", fingerprint);
                    var cacheKeys = new java.util.ArrayList<String>();
                    store.jdbc().queryForList("update enterprise_ai_desktop_session set revoked_at=coalesce(revoked_at,clock_timestamp()) where token_fingerprint=? returning ref", fingerprint)
                        .forEach(origin -> cacheKeys.add("enterprise:desktop-origin:" + origin.get("ref")));
                    store.jdbc().queryForList("update enterprise_ai_origin_session set revoked_at=coalesce(revoked_at,now()) where token_fingerprint=? returning ref", fingerprint)
                        .forEach(origin -> cacheKeys.add("enterprise:ai-origin:" + origin.get("ref")));
                    return cacheKeys;
                });
                origins.forEach(RedisUtils::deleteObject);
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
        return "enterprise:logout:" + tokenFingerprint(token);
    }
    private static String tokenFingerprint(String token) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(token.getBytes(StandardCharsets.UTF_8)));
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
