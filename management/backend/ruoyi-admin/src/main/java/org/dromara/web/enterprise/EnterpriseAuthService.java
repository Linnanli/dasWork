package org.dromara.web.enterprise;

import org.dromara.common.redis.utils.RedisUtils;
import org.dromara.web.enterprise.gateway.NativeSubjectService;
import org.redisson.api.RLock;
import org.redisson.api.RMap;
import org.redisson.api.RateType;
import org.redisson.client.codec.StringCodec;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.dao.DataAccessException;
import org.springframework.stereotype.Service;

import java.time.Duration;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.TimeUnit;

@Service
@ConditionalOnProperty(name = "enterprise.enabled", havingValue = "true")
public class EnterpriseAuthService {
    private final EnterpriseStore store;
    private final EnterpriseSessions sessions;
    private final PasswordHashService passwords;
    private final CredentialDeliveryService deliveries;
    private final org.dromara.system.service.ISysDeptService departments;
    private final String dummyHash;
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private NativeSubjectService nativeSubjects;
    private org.dromara.web.service.SysLoginService templateLogin;
    @org.springframework.beans.factory.annotation.Autowired
    public void setTemplateLogin(org.dromara.web.service.SysLoginService templateLogin) { this.templateLogin = templateLogin; }

    public EnterpriseAuthService(EnterpriseStore store, EnterpriseSessions sessions, PasswordHashService passwords,
                                 CredentialDeliveryService deliveries, org.dromara.system.service.ISysDeptService departments) {
        this.store = store; this.sessions = sessions; this.passwords = passwords; this.deliveries = deliveries;
        this.departments = departments;
        this.dummyHash = passwords.hash(passwords.randomPassword());
    }

    public Map<String, Object> setupStatus() {
        try {
            List<Map<String, Object>> rows = store.jdbc().queryForList("select * from enterprise_instance where id=1");
            if (rows.size() != 1) return blocked();
            Map<String, Object> row = rows.getFirst();
            String state = Objects.toString(row.get("state"), "BLOCKED");
            Long users = store.jdbc().queryForObject("select count(*) from sys_user", Long.class);
            Long departmentCount = store.jdbc().queryForObject("select count(*) from sys_dept where del_flag='0'", Long.class);
            if ("NOT_INITIALIZED".equals(state) && (users != null && users == 0) && departmentCount != null && departmentCount == 0
                && row.get("first_admin_id") == null && row.get("root_dept_id") == null) {
                return Map.of("mode", "ENTERPRISE", "state", state);
            }
            if ("READY".equals(state) && row.get("first_admin_id") != null) {
                Long first = store.jdbc().queryForObject("select count(*) from sys_user where user_id=?", Long.class, row.get("first_admin_id"));
                Long root = store.jdbc().queryForObject("select count(*) from sys_dept where dept_id=? and parent_id=0 and status='0' and del_flag='0'", Long.class, row.get("root_dept_id"));
                if (first != null && first == 1 && root != null && root == 1 && row.get("initialized_at") != null) return Map.of("mode", "ENTERPRISE", "state", "READY");
            }
            return blocked();
        } catch (DataAccessException unavailable) { return blocked(); }
    }

    public void requireReady() {
        String state = setupStatus().get("state").toString();
        if (!"READY".equals(state)) throw new EnterpriseException("NOT_INITIALIZED".equals(state) ? "INITIALIZATION_REQUIRED" : "INITIALIZATION_BLOCKED", 503,
            "NOT_INITIALIZED".equals(state) ? "请先完成首位管理员初始化" : "初始化状态无法核对，请联系部署负责人");
    }

    public Map<String, Object> initialize(String enterpriseName, String login, String name, String password, String confirmation, String commandId) {
        String company = EnterpriseOrganizationService.optionalText(enterpriseName, "企业名称", 80);
        if (company == null) throw new EnterpriseException("VALIDATION_ERROR", "企业名称不能为空");
        login = login(login); name = name(name);
        if (!Objects.equals(password, confirmation)) throw new EnterpriseException("VALIDATION_ERROR", "两次密码输入不一致");
        passwords.validatePersonal(password, login, name);
        EnterpriseStore.requireCommandId(commandId);
        String account = login;
        String displayName = name;
        var subjects = NativeSubjectService.requireConfigured(nativeSubjects);
        var instance = requireUninitialized();
        String pending = (String) instance.get("setup_password_hash");
        if (pending != null && !passwords.matches(password, pending)) throw NativeSubjectService.setupConflict();
        String hash = pending == null ? passwords.hash(password) : pending;
        subjects.checkDepartmentAccess();

        var setup = store.tx(() -> {
            var current = store.lockInstance();
            checkSetupOwner(current, pending);
            if (!"NOT_INITIALIZED".equals(setupStatus().get("state"))) throw blockedSetup();
            if (pending == null) {
                store.jdbc().update("update enterprise_instance set setup_password_hash=? where id=1", hash);
            }
            return subjects.reserveSetup(company, account, displayName);
        });
        var mappings = List.of(setup.enterprise(), setup.root(), setup.administrator());
        for (var mapping : mappings) {
            subjects.synchronize(mapping, current -> checkSetupOwner(current, hash));
        }

        return store.tx(() -> {
            checkSetupOwner(store.lockInstance(), hash);
            if (!"NOT_INITIALIZED".equals(setupStatus().get("state"))) throw blockedSetup();
            long id = Long.parseLong(setup.administrator().subjectId());
            long rootId = Long.parseLong(setup.root().subjectId());
            var root = new org.dromara.system.domain.bo.SysDeptBo();
            root.setDeptId(rootId); root.setParentId(0L); root.setDeptCode("ENTERPRISE_ROOT"); root.setDeptName(company);
            root.setOrderNum(0); root.setStatus("0");
            departments.insertDept(root);
            store.jdbc().update("update sys_dept set create_by=?,update_by=?,create_time=now(),update_time=now() where dept_id=?", id, id, rootId);
            store.jdbc().update("""
                insert into sys_user(user_id,dept_id,user_name,nick_name,user_type,password,status,del_flag,account_status,version,auth_version,
                  credential_generation,create_by,create_time,update_by,update_time)
                values (?,?,?,?,'sys_user',?,'0','0','ACTIVE',1,1,0,?,now(),?,now())
                """, id, rootId, account, displayName, hash, id, id);
            Long roleId = store.jdbc().queryForObject("select role_id from sys_role where role_key=? and status='0' and del_flag='0'", Long.class, EnterpriseActor.ADMIN);
            store.jdbc().update("insert into sys_user_role(user_id,role_id) values (?,?)", id, roleId);
            mappings.forEach(subjects::publish);
            store.jdbc().update("update enterprise_instance set state='READY',setup_password_hash=null,first_admin_id=?,root_dept_id=?,initialized_at=now() where id=1", id, rootId);
            store.bumpOrgVersion();
            EnterpriseActor actor = new EnterpriseActor(id, account, EnterpriseActor.ADMIN, EnterpriseActor.NORMAL, 1);
            store.audit(actor, "INITIALIZE_INSTANCE", "INSTANCE", "1", Map.of("state", "NOT_INITIALIZED"), Map.of("state", "READY", "firstAdminId", String.valueOf(id), "rootDepartmentId", String.valueOf(rootId), "enterpriseName", company), "首次部署 Web 初始化");
            return Map.of("state", "READY");
        });
    }

    private Map<String, Object> setupInstance() {
        return store.jdbc().queryForMap("select state,setup_password_hash from enterprise_instance where id=1");
    }

    private Map<String, Object> requireUninitialized() {
        var instance = setupInstance();
        if (!"NOT_INITIALIZED".equals(instance.get("state"))) throw alreadyInitialized();
        return instance;
    }

    private static void checkSetupOwner(Map<String, Object> instance, String expected) {
        if (!"NOT_INITIALIZED".equals(instance.get("state"))) throw alreadyInitialized();
        if (!Objects.equals(expected, instance.get("setup_password_hash"))) throw NativeSubjectService.setupConflict();
    }

    private static EnterpriseException alreadyInitialized() {
        return new EnterpriseException("ALREADY_INITIALIZED", 409, "实例已经完成初始化");
    }

    private static EnterpriseException blockedSetup() {
        return new EnterpriseException("INITIALIZATION_BLOCKED", 503, "初始化状态无法核对，请联系部署负责人");
    }

    public Map<String, Object> login(String login, String password, String source) {
        return authenticate(login, password, source, false, false);
    }

    public Map<String, Object> resetLogin(String login, String code, String source) {
        return authenticate(login, code, source, true, false);
    }

    /** Desktop issuer is chosen by the server endpoint, never by a client audience field. */
    public Map<String, Object> desktopLogin(String login, String password, String source) {
        return authenticate(login, password, source, false, true);
    }

    public Map<String, Object> desktopResetLogin(String login, String code, String source) {
        return authenticate(login, code, source, true, true);
    }

    private Map<String, Object> authenticate(String rawLogin, String secret, String source, boolean reset, boolean desktop) {
        requireReady();
        String login = rawLogin == null ? "" : rawLogin.strip().toLowerCase(Locale.ROOT);
        if (login.length() > 64 || secret == null || secret.length() > 1024) throw invalidCredentials();
        if (RedisUtils.rateLimiter("enterprise:source:" + passwords.hashSecret(source), RateType.OVERALL, 60, 60) < 0) throw throttled(60);
        String key = "enterprise:login:" + passwords.hashSecret(login.isEmpty() ? "<empty>" : login);
        RLock lock = RedisUtils.getClient().getLock(key + ":lock");
        boolean acquired = false;
        try {
            acquired = lock.tryLock(2, 15, TimeUnit.SECONDS);
            if (!acquired) throw throttled(2);
            RMap<String, String> attempt = RedisUtils.getClient().getMap(key, StringCodec.INSTANCE);
            long now = Instant.now().getEpochSecond();
            long waitUntil = Long.parseLong(Objects.toString(attempt.get("waitUntil"), "0"));
            if (waitUntil > now) throw throttled(waitUntil - now);
            List<Long> ids = store.jdbc().queryForList("select user_id from sys_user where lower(user_name)=? and del_flag='0'", Long.class, login);
            Map<String, Object> user = ids.size() == 1 ? store.user(ids.getFirst()) : null;
            boolean valid = false;
            String purpose = EnterpriseActor.NORMAL;
            if (user != null && !"DISABLED".equals(user.get("account_status"))) {
                String kind = Objects.toString(user.get("credential_kind"), "");
                if (reset && "RESET".equals(kind) && unexpired(user)) {
                    valid = passwords.verifySecret(secret, Objects.toString(user.get("credential_hash"), ""));
                    purpose = EnterpriseActor.CHANGE_PASSWORD;
                } else if (!reset && Set.of("INITIAL", "RECOVERY").contains(kind) && unexpired(user)) {
                    valid = passwords.matches(secret, Objects.toString(user.get("credential_hash"), ""));
                    purpose = EnterpriseActor.CHANGE_PASSWORD;
                } else if (!reset && kind.isEmpty() && "ACTIVE".equals(user.get("account_status"))) {
                    valid = passwords.matches(secret, Objects.toString(user.get("password"), ""));
                } else passwords.matches(secret, dummyHash);
            } else passwords.matches(secret, dummyHash);
            if (!valid) {
                if (templateLogin != null) templateLogin.recordLoginInfo(login, org.dromara.common.core.constant.Constants.LOGIN_FAIL, "企业账号或凭据无效");
                long failures = Long.parseLong(Objects.toString(attempt.get("failures"), "0")) + 1;
                long delay = failureDelay(failures);
                attempt.put("failures", String.valueOf(failures));
                attempt.put("waitUntil", String.valueOf(now + delay));
                attempt.expire(Duration.ofMinutes(15));
                if (delay > 0) throw throttled(delay);
                throw invalidCredentials();
            }
            attempt.delete();
            Map<String, Object> authenticated = user;
            String sessionPurpose = purpose;
            // Serialize against password/role/status writes before issuing a new session.
            Map<String, Object> result = store.tx(() -> {
                store.lockInstance();
                Map<String, Object> current = store.user(EnterpriseStore.number(authenticated.get("user_id")));
                if (EnterpriseStore.number(current.get("auth_version")) != EnterpriseStore.number(authenticated.get("auth_version"))
                    || "DISABLED".equals(current.get("account_status")) || (EnterpriseActor.CHANGE_PASSWORD.equals(sessionPurpose) && !unexpired(current))) throw invalidCredentials();
                store.jdbc().update("update sys_user set login_date=now(),login_ip=? where user_id=?", source, current.get("user_id"));
                // Desktop Redis issuance happens after this transaction; its PG origin commit rechecks the account.
                return desktop ? current : sessions.issue(current, sessionPurpose);
            });
            if (desktop) result = sessions.issueDesktop(result, sessionPurpose);
            if (templateLogin != null) templateLogin.recordLoginInfo(login, org.dromara.common.core.constant.Constants.LOGIN_SUCCESS,
                EnterpriseActor.NORMAL.equals(sessionPurpose) ? "企业登录成功" : "企业临时改密会话登录成功");
            return result;
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt(); throw throttled(2);
        } finally { if (acquired && lock.isHeldByCurrentThread()) lock.unlock(); }
    }

    public void logout() {
        EnterpriseActor actor = sessions.requireActor();
        try {
            if (templateLogin != null) templateLogin.recordLoginInfo(actor.login(), org.dromara.common.core.constant.Constants.LOGOUT, "企业退出成功");
        } finally { sessions.logout(); }
    }

    public Map<String, Object> changePassword(String password, String confirmation, String commandId) {
        EnterpriseActor actor = sessions.requireActor();
        if (!EnterpriseActor.CHANGE_PASSWORD.equals(actor.purpose())) throw new EnterpriseException("PASSWORD_CHANGE_REQUIRED", 403, "请通过有效的受限改密会话操作");
        if (!Objects.equals(password, confirmation)) throw new EnterpriseException("VALIDATION_ERROR", "两次密码输入不一致");
        Map<String, Object> read = store.user(actor.userId());
        passwords.validatePersonal(password, actor.login(), read.get("nick_name").toString());
        String newHash = passwords.hash(password);
        Map<String, Object> receipt = store.command(actor, commandId, "CHANGE_PASSWORD", String.valueOf(actor.userId()),
            Map.of("password", password, "generation", read.get("credential_generation")), () -> {
                Map<String, Object> user = store.user(actor.userId());
                Map<String, Object> before = store.personSnapshot(actor.userId());
                if (!unexpired(user) || !Objects.equals(user.get("credential_generation"), read.get("credential_generation"))) throw invalidCredentials();
                String kind = user.get("credential_kind").toString();
                if (("RESET".equals(kind) && passwords.verifySecret(password, user.get("credential_hash").toString()))
                    || (!"RESET".equals(kind) && passwords.matches(password, user.get("credential_hash").toString()))) {
                    throw new EnterpriseException("PASSWORD_UNCHANGED", "个人密码须与临时凭据不同");
                }
                deliveries.invalidate(actor.userId());
                store.jdbc().update("""
                    update sys_user set password=?,account_status='ACTIVE',status='0',credential_hash=null,credential_kind=null,
                      credential_expires_at=null,auth_version=auth_version+1,version=version+1,update_by=?,update_time=now() where user_id=?
                    """, newHash, actor.userId(), actor.userId());
                store.bumpOrgVersion();
                sessions.revokeAuthorities(actor.userId());
                store.audit(actor, "CHANGE_PASSWORD", "PERSON", actor.userId(), before, store.personSnapshot(actor.userId()), "完成个人密码设置");
                return Map.of("id", String.valueOf(actor.userId()), "state", "ACTIVE", "version", EnterpriseStore.number(user.get("version")) + 1,
                    "authVersion", EnterpriseStore.number(user.get("auth_version")) + 1);
            });
        sessions.logout();
        return issueAfterPasswordChange(actor, receipt);
    }

    public Map<String, Object> changeOwnPassword(String oldPassword, String password, String commandId, long expectedVersion) {
        EnterpriseActor actor = sessions.requireActor();
        if (!EnterpriseActor.NORMAL.equals(actor.purpose())) throw new EnterpriseException("FORBIDDEN", 403, "请先完成首次密码设置");
        Map<String, Object> read = store.user(actor.userId());
        passwords.validatePersonal(password, actor.login(), read.get("nick_name").toString());
        if (oldPassword == null || oldPassword.length() > 1024) throw new EnterpriseException("OLD_PASSWORD_INVALID", "当前密码不正确");
        String hash = passwords.hash(password);
        Map<String, Object> receipt = store.command(actor, commandId, "SELF_PASSWORD", String.valueOf(actor.userId()),
            Map.of("oldPassword", oldPassword, "password", password, "expectedVersion", expectedVersion), () -> {
                Map<String, Object> user = store.user(actor.userId());
                if (EnterpriseStore.number(user.get("version")) != expectedVersion) throw new EnterpriseException("VERSION_CONFLICT", 409, "个人资料已变化，请重新读取");
                if (!passwords.matches(oldPassword, Objects.toString(user.get("password"), ""))) throw new EnterpriseException("OLD_PASSWORD_INVALID", "当前密码不正确");
                if (passwords.matches(password, Objects.toString(user.get("password"), ""))) throw new EnterpriseException("PASSWORD_UNCHANGED", "新密码不能与当前密码相同");
                Map<String, Object> before = store.personSnapshot(actor.userId());
                deliveries.invalidate(actor.userId());
                store.jdbc().update("update sys_user set password=?,auth_version=auth_version+1,version=version+1,update_by=?,update_time=now() where user_id=?", hash, actor.userId(), actor.userId());
                store.bumpOrgVersion();
                sessions.revokeAuthorities(actor.userId());
                store.audit(actor, "SELF_PASSWORD", "PERSON", actor.userId(), before, store.personSnapshot(actor.userId()), "自主修改个人密码");
                return Map.of("id", String.valueOf(actor.userId()), "changed", true,
                    "authVersion", EnterpriseStore.number(user.get("auth_version")) + 1);
            });
        sessions.logout();
        return issueAfterPasswordChange(actor, receipt);
    }

    private Map<String, Object> issueAfterPasswordChange(EnterpriseActor actor, Map<String, Object> receipt) {
        // A historical command receipt authorizes only its original committed auth version, never a later password/role change.
        if (receipt.get("authVersion") == null) throw invalidCredentials();
        long authorizedVersion = EnterpriseStore.number(receipt.get("authVersion"));
        boolean desktop = EnterpriseActor.DESKTOP.equals(actor.audience());
        Map<String, Object> result = store.tx(() -> {
            store.lockInstance();
            Map<String, Object> current = store.user(actor.userId());
            if (EnterpriseStore.number(current.get("auth_version")) != authorizedVersion
                || current.get("credential_kind") != null || !"ACTIVE".equals(current.get("account_status"))) throw invalidCredentials();
            return desktop ? current : sessions.issue(current, EnterpriseActor.NORMAL);
        });
        // Desktop issuance must not hold the PG lock; its origin commit rechecks this same frozen version.
        return desktop ? sessions.issueDesktop(result, EnterpriseActor.NORMAL) : result;
    }

    public Map<String, Object> unlock(long userId, Map<String, Object> input) {
        EnterpriseActor actor = sessions.requireEnterpriseAdmin();
        return store.command(actor, Objects.toString(input.get("commandId"), ""), "UNLOCK_PERSON", String.valueOf(userId), input, () -> {
            Map<String, Object> user = store.user(userId);
            if (EnterpriseStore.number(user.get("version")) != EnterpriseStore.number(input.get("expectedVersion"))) throw new EnterpriseException("VERSION_CONFLICT", 409, "账号已变化，请重新读取");
            String login = user.get("user_name").toString().toLowerCase(Locale.ROOT);
            String key = "enterprise:login:" + passwords.hashSecret(login);
            RLock lock = RedisUtils.getClient().getLock(key + ":lock");
            boolean acquired = false;
            try {
                acquired = lock.tryLock(2, 10, TimeUnit.SECONDS);
                if (!acquired) throw throttled(2);
                RedisUtils.deleteObject(key);
                store.audit(actor, "UNLOCK_PERSON", "PERSON", userId, Map.of(), Map.of("id", String.valueOf(userId), "loginRestrictionCleared", true), EnterpriseStore.requireReason(Objects.toString(input.get("reason"), "")));
                return Map.of("id", String.valueOf(userId), "loginRestrictionCleared", true);
            } catch (InterruptedException failure) { Thread.currentThread().interrupt(); throw throttled(2); }
            finally { if (acquired && lock.isHeldByCurrentThread()) lock.unlock(); }
        });
    }

    public Map<String, Object> issueCredential(long userId, String kind, long expectedVersion, String commandId, String reason) {
        EnterpriseActor actor = sessions.requireEnterpriseAdmin();
        EnterpriseStore.requireReason(reason);
        if (kind == null || !Set.of("INITIAL", "RESET").contains(kind)) throw new EnterpriseException("VALIDATION_ERROR", "凭据种类无效");
        if (actor.userId() == userId) throw new EnterpriseException("SELF_RESET_NOT_ALLOWED", 403, "请由另一位可用企业管理员协助恢复；全部管理员失联时使用本机恢复工具");
        return store.command(actor, commandId, "ISSUE_CREDENTIAL", String.valueOf(userId),
            Map.of("kind", kind, "expectedVersion", expectedVersion, "reason", reason), () -> {
                Map<String, Object> user = store.user(userId);
                if (EnterpriseStore.number(user.get("version")) != expectedVersion) throw new EnterpriseException("VERSION_CONFLICT", 409, "账号已被修改，请重新读取并确认");
                Map<String, Object> before = store.personSnapshot(userId);
                Map<String, Object> result = deliveries.issue(actor, userId, kind);
                store.bumpOrgVersion();
                Map<String, Object> after = store.personSnapshot(userId); after.putAll(result);
                store.audit(actor, "ISSUE_CREDENTIAL", "PERSON", userId, before, after, reason);
                return result;
            });
    }

    public static long failureDelay(long failures) {
        return failures >= 10 ? 900 : failures >= 5 ? 1L << (failures - 5) : 0;
    }

    private static boolean unexpired(Map<String, Object> user) {
        return user.get("credential_expires_at") != null && Instant.now().isBefore(EnterpriseStore.instant(user.get("credential_expires_at")));
    }
    public static String login(String value) {
        if (value == null || !value.matches("[A-Za-z0-9._-]{4,64}")) throw new EnterpriseException("VALIDATION_ERROR", "账号须为 4–64 位字母、数字、点、下划线或短横线");
        return value.toLowerCase(Locale.ROOT);
    }
    public static String name(String value) {
        if (value == null || value.isBlank() || value.codePointCount(0, value.length()) > 80) throw new EnterpriseException("VALIDATION_ERROR", "姓名须为 1–80 字");
        return value.strip();
    }
    private static Map<String, Object> blocked() { return Map.of("mode", "ENTERPRISE", "state", "BLOCKED"); }
    private static EnterpriseException invalidCredentials() { return new EnterpriseException("INVALID_CREDENTIALS", 401, "账号或凭据无效"); }
    private static EnterpriseException throttled(long seconds) {
        return new EnterpriseException("LOGIN_THROTTLED", 429, "登录尝试过于频繁，请稍后重试", Map.of("retryAfterSeconds", seconds));
    }
}
