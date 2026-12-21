package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.AiJson;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.util.function.Consumer;
import org.dromara.web.enterprise.integration.AiContentHash;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import java.time.*;
import java.util.*;
import static org.dromara.web.enterprise.gateway.NativeV1Contracts.*;
import static org.dromara.web.enterprise.gateway.NativeWriteCoordinator.*;

/** Stable enterprise/department/user mappings. This service neither creates keys nor grants desktop execution authority. */
public final class NativeSubjectService {
    public record Mapping(String contractVersion,String id,Subject subject,String subjectId,String nativeId,String organizationId,
                          String budgetId,String teamId,BigDecimal initialLimit,String initialResetAt,String createdAt,String state,String version) { }
    private final EnterpriseStore store;private final AiJson json;private final NativeV1AdminAdapter nativeApi;
    public NativeSubjectService(EnterpriseStore store,AiJson json,NativeV1AdminAdapter nativeApi){this.store=store;this.json=json;this.nativeApi=nativeApi;}

    public record Setup(Mapping enterprise, Mapping root, Mapping administrator) { }

    public static NativeSubjectService requireConfigured(NativeSubjectService service) {
        if (service == null) throw new EnterpriseException("NATIVE_MANAGEMENT_UNAVAILABLE", 503,
            "LiteLLM 管理服务未配置，无法完成创建");
        return service;
    }

    public void checkDepartmentAccess() {
        nativeApi.requireDepartmentManagementReady();
    }

    /** The caller holds the instance lock. Pending mappings carry no execution authority. */
    public Setup reserveSetup(String company, String login, String name) {
        String key = digest(json.write(List.of(company, login, name)));
        var existing = store.jdbc().queryForList("select creation_key from enterprise_ai_native_subject where subject_type='ORGANIZATION' and subject_id=1", String.class);
        if (!existing.isEmpty() && !key.equals(existing.getFirst())) throw setupConflict();
        var enterprise = reserve(Subject.ORGANIZATION, key, null);
        var root = reserve(Subject.DEPARTMENT, "ENTERPRISE_ROOT", enterprise.nativeId());
        var admin = reserve(Subject.USER, digest(login.toLowerCase(Locale.ROOT)), enterprise.nativeId());
        return new Setup(enterprise, root, admin);
    }

    public static EnterpriseException setupConflict() {
        return new EnterpriseException("INITIALIZATION_CONFLICT", 409, "初始化已开始，请使用首次提交的企业和管理员信息重试");
    }

    public Mapping reserveMember(Subject type, String key) {
        if (type == Subject.ORGANIZATION) throw AiJson.invalid();
        return reserve(type, digest(type == Subject.USER ? key.toLowerCase(Locale.ROOT) : key),
            verified(Subject.ORGANIZATION, 1).nativeId());
    }

    private static String digest(String key) {
        return AiContentHash.sha256(key.getBytes(StandardCharsets.UTF_8));
    }

    private Mapping reserve(Subject type, String key, String organization) {
        var pending = store.jdbc().queryForList("""
            select * from enterprise_ai_native_subject
            where instance_id=1 and subject_type=? and creation_key=? and state='PLANNED'
            """, type.name(), key);
        if (!pending.isEmpty()) return mapping(pending.getFirst());
        long id = type == Subject.ORGANIZATION ? 1 : store.nextId();
        return insert(type, id, key, organization, null);
    }

    Mapping insert(Subject type, long subjectId, String key, String organization, BigDecimal limit) {
        requireTransaction();
        String id = UUID.randomUUID().toString();
        String nativeId = "dw-" + type.name().toLowerCase(Locale.ROOT) + "-" + id;
        String budget = type == Subject.USER ? null : "dw-budget-" + id;
        String team = type == Subject.DEPARTMENT ? "dw-team-" + id : null;
        var row = store.jdbc().queryForMap("""
            insert into enterprise_ai_native_subject(id,subject_type,subject_id,native_id,organization_id,budget_id,
              team_id,initial_limit,initial_reset_at,creation_key)
            values(?::uuid,?,?,?,?,?,?,?,(date_trunc('month',clock_timestamp() at time zone 'Asia/Shanghai')
              + interval '1 month') at time zone 'Asia/Shanghai',?) returning *
            """, id, type.name(), subjectId, nativeId, type == Subject.ORGANIZATION ? nativeId : organization,
            budget, team, limit, key);
        var writes = new NativeWriteCoordinator(store);
        if (budget != null) writes.plan(id, Action.CREATE_BUDGET);
        writes.plan(id, Action.CREATE_ENTITY);
        if (team != null) writes.plan(id, Action.CREATE_TEAM);
        return mapping(row);
    }

    public void synchronize(Mapping item, Consumer<Map<String, Object>> authority) {
        var writes = new NativeWriteCoordinator(store, authority);
        Instant now = Instant.now();
        Instant reset = nextReset(now);
        if (item.budgetId() != null) {
            step(writes, item, Action.CREATE_BUDGET,
                () -> nativeApi.createBudget(item.budgetId(), item.initialLimit(), item.subject(), now),
                () -> nativeApi.verifyBudget(item.budgetId(), item.initialLimit(), reset));
        }
        step(writes, item, Action.CREATE_ENTITY, () -> {
            switch (item.subject()) {
                case ORGANIZATION -> nativeApi.createOrganization(item.nativeId(), item.budgetId());
                case DEPARTMENT -> nativeApi.createDepartment(item.nativeId(), item.budgetId());
                case USER -> nativeApi.createUser(item.nativeId());
            }
        }, () -> {
            var observed = nativeApi.observeBudget(item.subject(), item.nativeId());
            if (!Objects.equals(item.budgetId(), observed.budgetId()) || !"1mo".equals(observed.duration())
                || !reset.equals(observed.resetAt()) || !sameLimit(item.initialLimit(), observed.limit())) {
                throw new EnterpriseException("NATIVE_RESULT_UNKNOWN", 503, "LiteLLM 关联或预算不一致");
            }
        });
        if (item.teamId() != null) {
            step(writes, item, Action.CREATE_TEAM, () -> nativeApi.createTeam(item.teamId(), item.organizationId()),
                () -> nativeApi.verifyTeam(item.teamId(), item.organizationId()));
        }
    }

    private static boolean sameLimit(BigDecimal expected, BigDecimal observed) {
        return expected == null ? observed == null : observed != null && expected.compareTo(observed) == 0;
    }

    private void step(NativeWriteCoordinator writes, Mapping item, Action action, Runnable send, Runnable query) {
        Outcome state = writes.state(item.id(), action);
        if (state == Outcome.OBSERVED) return;
        try {
            state = state == Outcome.NOT_STARTED ? writes.execute(item.id(), action, send)
                : writes.reconcile(item.id(), action, query);
        } catch (EnterpriseException error) {
            if (!error.code().startsWith("NATIVE_")) throw error;
            throw failure(item, action, error.code());
        }
        if (state != Outcome.OBSERVED) throw failure(item, action, "NATIVE_RESULT_UNKNOWN");
    }

    private static EnterpriseException failure(Mapping item, Action action, String cause) {
        String step = switch (action) {
            case CREATE_BUDGET -> "预算";
            case CREATE_TEAM -> "部门团队";
            case CREATE_ENTITY -> switch (item.subject()) {
                case ORGANIZATION -> "企业";
                case DEPARTMENT -> "部门";
                case USER -> "员工";
            };
        };
        return new EnterpriseException("NATIVE_CREATION_FAILED", 503,
            "LiteLLM " + step + "同步失败，创建未完成。请核对服务后重新提交。编号 " + item.id(),
            Map.of("checkpoint", action.name(), "causeCode", cause, "subjectRef", item.id()));
    }

    /** The database checks every write receipt before the business object can become visible. */
    public void publish(Mapping item) {
        requireTransaction();
        int changed = store.jdbc().update("""
            update enterprise_ai_native_subject set state='VERIFIED',verified_at=clock_timestamp(),version=version+1
            where id=?::uuid and state='PLANNED'
            """, item.id());
        if (changed != 1) throw new EnterpriseException("CREATION_CONFLICT", 409, "创建已完成，请刷新后核对");
    }

    private static void requireTransaction() {
        if (!TransactionSynchronizationManager.isActualTransactionActive()) throw new IllegalStateException("Creation requires a transaction");
    }

    /** Caller already owns enterprise/control serialization; used by trusted Key binding resolution. */
    public Mapping verified(Subject subject,long subjectId){
        var rows=store.jdbc().queryForList("select * from enterprise_ai_native_subject where instance_id=1 and subject_type=? and subject_id=? and state='VERIFIED'",subject.name(),subjectId);
        if(rows.size()!=1)throw new EnterpriseException("NATIVE_SUBJECT_NOT_READY",503,"原生预算主体尚未核验");return mapping(rows.getFirst());
    }
    static List<Long> departmentPath(EnterpriseStore store,long leaf){
        long root=store.rootDepartmentId(),current=leaf;var reversed=new ArrayList<Long>();var seen=new HashSet<Long>();
        while(true){if(!seen.add(current))throw AiJson.invalid();var rows=store.jdbc().queryForList("select parent_id,status,del_flag from sys_dept where dept_id=?",current);
            if(rows.size()!=1 || !"0".equals(rows.getFirst().get("status")) || !"0".equals(rows.getFirst().get("del_flag")))throw AiJson.invalid();
            reversed.add(current);if(current==root)break;current=EnterpriseStore.number(rows.getFirst().get("parent_id"));if(current<=0 || reversed.size()>1000)throw AiJson.invalid();
        }
        Collections.reverse(reversed);return List.copyOf(reversed);
    }
    static Mapping mapping(Map<String,Object> row){return new Mapping(VERSION,row.get("id").toString(),Subject.valueOf(row.get("subject_type").toString()),row.get("subject_id").toString(),
        row.get("native_id").toString(),row.get("organization_id").toString(),(String)row.get("budget_id"),(String)row.get("team_id"),(BigDecimal)row.get("initial_limit"),
        EnterpriseStore.instant(row.get("initial_reset_at")).toString(),EnterpriseStore.instant(row.get("created_at")).toString(),row.get("state").toString(),row.get("version").toString());}
}
