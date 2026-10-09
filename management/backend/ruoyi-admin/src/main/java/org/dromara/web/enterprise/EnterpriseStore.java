package org.dromara.web.enterprise;

import cn.hutool.core.util.IdUtil;
import org.dromara.common.json.utils.JsonUtils;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.*;
import java.util.function.Supplier;

/** Shared transaction, concurrency and immutable business evidence boundary. */
@Service
@ConditionalOnProperty(name = "enterprise.enabled", havingValue = "true")
public class EnterpriseStore {
    private final JdbcTemplate jdbc;
    private final TransactionTemplate transaction;
    private final TransactionTemplate recoveryEvidence;
    private final byte[] commandKey;
    private org.springframework.cache.CacheManager cacheManager;
    @org.springframework.beans.factory.annotation.Autowired
    public void setTemplateCacheManager(org.springframework.cache.CacheManager cacheManager) { this.cacheManager = cacheManager; }

    public EnterpriseStore(JdbcTemplate jdbc, PlatformTransactionManager manager,
                           @Value("${sa-token.jwt-secret-key}") String commandKey) {
        this.jdbc = jdbc;
        this.transaction = new TransactionTemplate(manager);
        this.recoveryEvidence = new TransactionTemplate(manager);
        this.recoveryEvidence.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        this.commandKey = commandKey.getBytes(StandardCharsets.UTF_8);
        if (this.commandKey.length < 32) throw new IllegalStateException("企业模式需要至少 32 字节的实例密钥");
    }

    public JdbcTemplate jdbc() { return jdbc; }
    public <T> T tx(Supplier<T> work) { return transaction.execute(ignored -> work.get()); }
    public long nextId() { return IdUtil.getSnowflakeNextId(); }

    public long rootDepartmentId() {
        Long id = jdbc.queryForObject("select root_dept_id from enterprise_instance where id=1", Long.class);
        if (id == null) throw new EnterpriseException("INITIALIZATION_BLOCKED", 503, "企业根部门尚未初始化");
        return id;
    }

    public Map<String, Object> lockInstance() {
        List<Map<String, Object>> rows = jdbc.queryForList("select * from enterprise_instance where id=1 for update");
        if (rows.size() != 1) throw new EnterpriseException("INITIALIZATION_BLOCKED", 503, "初始化状态无法核对，请联系部署负责人");
        return rows.getFirst();
    }

    public long bumpOrgVersion() {
        return Objects.requireNonNull(jdbc.queryForObject(
            "update enterprise_instance set organization_version=organization_version+1,version=version+1 where id=1 returning organization_version", Long.class));
    }

    public Map<String, Object> user(long userId) {
        List<Map<String, Object>> rows = jdbc.queryForList("""
            select u.*, (select r.role_key from sys_user_role ur join sys_role r on r.role_id=ur.role_id
              where ur.user_id=u.user_id and r.del_flag='0' and r.status='0') as role_key,
              (select ur.role_id from sys_user_role ur where ur.user_id=u.user_id) as role_id
            from sys_user u where u.user_id=? and u.del_flag='0'
            """, userId);
        if (rows.isEmpty()) throw new EnterpriseException("NOT_FOUND", 404, "账号不存在");
        Map<String, Object> row = rows.getFirst();
        if (!Set.of(EnterpriseActor.ADMIN, EnterpriseActor.DEPARTMENT_ADMIN, EnterpriseActor.EMPLOYEE)
            .contains(Objects.toString(row.get("role_key"), ""))) {
            throw new EnterpriseException("ACCOUNT_CONFIGURATION_INVALID", 503, "账号权限配置需要核对");
        }
        return row;
    }

    public Map<String, Object> command(EnterpriseActor actor, String commandId, String type, String target,
                                       Map<String, Object> input, Supplier<Map<String, Object>> work) {
        requireCommandId(commandId);
        String hash = requestHash(Map.of("type", type, "target", target, "input", input));
        return tx(() -> {
            lockInstance();
            if (actor.userId() > 0) requireCurrentActor(actor);
            if (!Set.of("CHANGE_PASSWORD", "SELF_PASSWORD", "SELF_PROFILE").contains(type)) actor.requireEnterpriseAdmin();
            validateCommandClaim(actor, commandId, hash);
            List<Map<String, Object>> prior = jdbc.queryForList("select * from enterprise_command where command_id=?", commandId);
            if (!prior.isEmpty()) {
                Map<String, Object> row = prior.getFirst();
                if (number(row.get("actor_id")) != actor.userId() || !hash.equals(row.get("request_hash"))) {
                    throw new EnterpriseException("COMMAND_CONFLICT", 409, "该操作编号已用于另一项操作");
                }
                return jsonMap(row.get("result"));
            }
            Map<String, Object> result = work.get();
            assertNoCredentials(result);
            jdbc.update("""
                insert into enterprise_command(command_id,actor_id,command_type,target,request_hash,result,created_at)
                values (?,?,?,?,?,?::jsonb,now())
                """, commandId, actor.userId(), type, target, hash, JsonUtils.toJsonString(result));
            return result;
        });
    }

    /** Claims the public command before an import starts its independent row transactions. */
    public void reserveCommand(EnterpriseActor actor, String commandId, String type, String target, Map<String, Object> input) {
        requireCommandId(commandId);
        String hash = requestHash(Map.of("type", type, "target", target, "input", input));
        tx(() -> {
            lockInstance(); requireCurrentActor(actor); actor.requireEnterpriseAdmin();
            validateCommandClaim(actor, commandId, hash);
            jdbc.update("insert into enterprise_command_claim(command_id,actor_id,request_hash) values(?,?,?) on conflict do nothing",
                commandId, actor.userId(), hash);
            return null;
        });
    }

    private void validateCommandClaim(EnterpriseActor actor, String commandId, String hash) {
        List<Map<String, Object>> rows = jdbc.queryForList("""
            select actor_id,request_hash from enterprise_command where command_id=?
            union all select actor_id,request_hash from enterprise_command_claim where command_id=?
            """, commandId, commandId);
        for (Map<String, Object> row : rows) {
            if (number(row.get("actor_id")) != actor.userId() || !hash.equals(row.get("request_hash"))) {
                throw new EnterpriseException("COMMAND_CONFLICT", 409, "该操作编号已用于另一项操作");
            }
        }
    }

    public Map<String, Object> commandResult(EnterpriseActor actor, String commandId) {
        requireCommandId(commandId);
        return tx(() -> {
            lockInstance(); requireCurrentActor(actor);
            List<Map<String, Object>> rows = jdbc.queryForList("select actor_id,command_type,result from enterprise_command where command_id=?", commandId);
            if (rows.isEmpty()) throw new EnterpriseException("NOT_FOUND", 404, "操作结果不存在");
            Map<String, Object> row = rows.getFirst();
            requireCommandResultAccess(actor, number(row.get("actor_id")), row.get("command_type").toString());
            return Map.of("commandId", commandId, "result", jsonMap(row.get("result")));
        });
    }

    public static void requireCommandResultAccess(EnterpriseActor actor, long ownerId, String type) {
        if (Set.of("CHANGE_PASSWORD", "SELF_PASSWORD", "SELF_PROFILE").contains(type) && ownerId == actor.userId()) return;
        // Business results contain object snapshots. Ownership never preserves access after demotion.
        actor.requireEnterpriseAdmin();
    }

    public void requireCurrentActor(EnterpriseActor actor) {
        if (actor.userId() <= 0) return;
        Map<String, Object> current = user(actor.userId());
        boolean permittedState = actor.purpose().equals(EnterpriseActor.CHANGE_PASSWORD)
            ? Set.of("PENDING", "ACTIVE").contains(current.get("account_status")) : "ACTIVE".equals(current.get("account_status"));
        if (!permittedState
            || number(current.get("auth_version")) != actor.authVersion()
            || !Objects.equals(current.get("role_key"), actor.role())) {
            throw new EnterpriseException("AUTH_REVOKED", 401, "账号权限已改变，请重新登录");
        }
    }

    public Map<String, Object> personSnapshot(long userId) {
        Map<String, Object> user = user(userId);
        Map<String, Object> result = new LinkedHashMap<>(EnterpriseSessions.publicUser(user));
        result.put("departmentId", user.get("dept_id") == null ? null : user.get("dept_id").toString());
        if (user.get("dept_id") != null) {
            List<Map<String, Object>> departments = jdbc.queryForList("select dept_code,dept_name,ancestors from sys_dept where dept_id=?", user.get("dept_id"));
            if (!departments.isEmpty()) {
                Map<String, Object> department = departments.getFirst();
                result.put("departmentCode", department.get("dept_code"));
                result.put("departmentName", department.get("dept_name"));
                result.put("departmentAncestors", Arrays.stream(Objects.toString(department.get("ancestors"), "").split(","))
                    .filter(id -> !id.isBlank() && !"0".equals(id)).toList());
            }
        }
        return result;
    }

    public void audit(EnterpriseActor actor, String action, String objectType, Object objectId,
                      Map<String, Object> before, Map<String, Object> after, String reason) {
        assertNoCredentials(before);
        assertNoCredentials(after);
        jdbc.update("""
            insert into enterprise_audit(actor_id,actor_login,action,object_type,object_id,before_value,after_value,reason,result,created_at)
            values (?,?,?,?,?,?::jsonb,?::jsonb,?,'SUCCESS',now())
            """, actor.userId(), actor.login(), action, objectType, String.valueOf(objectId),
            JsonUtils.toJsonString(before), JsonUtils.toJsonString(after), requireReason(reason));
        jdbc.update("""
            insert into sys_oper_log(oper_id,title,business_type,method,request_method,operator_type,oper_name,user_id,oper_url,oper_param,json_result,status,oper_time)
            values(?,'企业管理',?,?, 'POST',1,?,?, '/enterprise',?, ?,0,now())
            """, nextId(), action.startsWith("CREATE") ? 1 : action.startsWith("DELETE") ? 3 : 2,
            "enterprise." + action, actor.login().substring(0, Math.min(50, actor.login().length())), actor.userId(),
            JsonUtils.toJsonString(Map.of("action", action, "objectType", objectType, "objectId", String.valueOf(objectId))),
            JsonUtils.toJsonString(Map.of("result", "SUCCESS")));
        invalidateTemplateCaches(objectType, objectId);
    }

    private void invalidateTemplateCaches(String type, Object id) {
        if (!Set.of("PERSON", "USER", "DEPARTMENT").contains(type)) return;
        // Tests construct this store without a Spring cache context; production always has one.
        if (cacheManager == null) return;
        org.springframework.transaction.support.TransactionSynchronizationManager.registerSynchronization(
            new org.springframework.transaction.support.TransactionSynchronization() {
                @Override public void afterCommit() {
                    if ("DEPARTMENT".equals(type)) {
                        committedCache(org.dromara.common.core.constant.CacheNames.SYS_DEPT).clear();
                        committedCache(org.dromara.common.core.constant.CacheNames.SYS_DEPT_AND_CHILD).clear();
                    } else committedCache(org.dromara.common.core.constant.CacheNames.SYS_NICKNAME).evict(Long.parseLong(id.toString()));
                }
            });
    }

    private org.springframework.cache.Cache committedCache(String name) {
        org.springframework.cache.Cache cache = java.util.Objects.requireNonNull(cacheManager.getCache(name));
        // This callback already runs after commit. A transaction-aware decorator would defer again and never execute.
        return cache instanceof org.springframework.cache.transaction.TransactionAwareCacheDecorator decorated ? decorated.getTargetCache() : cache;
    }

    /** Called after a failed recovery transaction has rolled back, never inside it. */
    public void auditRecoveryFailure(EnterpriseActor operator, String objectId, Map<String, Object> before,
                                     Map<String, Object> details, String reason) {
        if (operator.userId() >= 0 || !operator.login().startsWith("os:")) {
            throw new EnterpriseException("OS_AUTHORIZATION_REQUIRED", 403, "仅已核对的本机运维身份可记录恢复失败");
        }
        assertNoCredentials(before); assertNoCredentials(details);
        recoveryEvidence.executeWithoutResult(ignored -> jdbc.update("""
            insert into enterprise_audit(actor_id,actor_login,action,object_type,object_id,before_value,after_value,reason,result,created_at)
            values (?,?,'RECOVER_ADMIN','PERSON',?,?::jsonb,?::jsonb,?,'FAILED',now())
            """, operator.userId(), operator.login(), objectId, JsonUtils.toJsonString(before),
            JsonUtils.toJsonString(details), requireReason(reason)));
    }

    public static String requireReason(String reason) {
        if (reason == null || reason.isBlank() || reason.codePointCount(0, reason.length()) > 500) {
            throw new EnterpriseException("VALIDATION_ERROR", "请填写 1–500 字的操作原因");
        }
        return reason.strip();
    }

    public static void requireCommandId(String commandId) {
        if (commandId == null || !commandId.matches("[A-Za-z0-9._:-]{8,128}")) {
            throw new EnterpriseException("VALIDATION_ERROR", "操作编号格式错误");
        }
    }

    public static long number(Object value) {
        return value instanceof Number n ? n.longValue() : Long.parseLong(String.valueOf(value));
    }

    public static Instant instant(Object value) {
        if (value instanceof java.sql.Timestamp time) return time.toInstant();
        if (value instanceof java.time.OffsetDateTime time) return time.toInstant();
        if (value instanceof Instant time) return time;
        return Instant.parse(String.valueOf(value));
    }

    @SuppressWarnings("unchecked")
    public static Map<String, Object> jsonMap(Object value) {
        return (Map<String, Object>) JsonUtils.parseObject(String.valueOf(value), Map.class);
    }

    private String requestHash(Object input) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(commandKey, "HmacSHA256"));
            return HexFormat.of().formatHex(mac.doFinal(JsonUtils.toJsonString(canonical(input)).getBytes(StandardCharsets.UTF_8)));
        } catch (java.security.GeneralSecurityException failure) {
            throw new IllegalStateException("操作摘要不可用", failure);
        }
    }

    private Object canonical(Object input) {
        if (input instanceof Map<?, ?> map) {
            SortedMap<String, Object> ordered = new TreeMap<>();
            map.forEach((key, value) -> ordered.put(String.valueOf(key), canonical(value)));
            return ordered;
        }
        if (input instanceof List<?> list) return list.stream().map(this::canonical).toList();
        return input;
    }

    private static void assertNoCredentials(Object input) {
        if (input instanceof Map<?, ?> map) {
            map.forEach((key, value) -> {
                String name = key.toString().replace("_", "").toLowerCase(Locale.ROOT);
                if (Set.of("password", "confirmpassword", "credential", "credentialhash", "hash", "token", "code", "resetcode", "secret").contains(name)) {
                    // Department code is a business identifier, so only deny generic code alongside an auth credential object.
                    if (!"code".equals(name)) throw new IllegalStateException("凭据禁止进入普通操作结果或审计");
                }
                assertNoCredentials(value);
            });
        } else if (input instanceof Collection<?> list) {
            list.forEach(EnterpriseStore::assertNoCredentials);
        }
    }
}
