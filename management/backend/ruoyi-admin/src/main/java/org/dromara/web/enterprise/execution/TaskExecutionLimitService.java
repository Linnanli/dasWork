package org.dromara.web.enterprise.execution;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import java.math.BigDecimal;
import java.math.BigInteger;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Instant;
import java.time.Duration;
import java.util.*;

/** Task-wide frozen deployment limits. Counters come from original PG attempts and native holds, never Main self-report or a new login. */
@Service
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class TaskExecutionLimitService {
    public record Limits(String policyRef,long maxCalls,long maxActiveMillis,long maxConsecutiveFailures) { }
    public record Snapshot(String taskId,Limits limits,Long currentGeneration,String currentThread,long pointerVersion,
        long consumedCalls,long heldCalls,long releasedCalls,long knownFailuresAfterLastSuccess,long unresolvedConsumedCalls,
        long activeTimeUpperBoundMillis,boolean priorExecutionUnresolved,Instant asOf) { }
    public record Preparation(Snapshot snapshot,long generation,String predecessorClosureOperationId) { }
    private final EnterpriseStore store;private final Optional<Limits> configured;
    public TaskExecutionLimitService(EnterpriseStore store,
        @Value("${enterprise.ai.tasks.max-calls:}") String calls,
        @Value("${enterprise.ai.tasks.max-active-seconds:}") String seconds,
        @Value("${enterprise.ai.tasks.max-consecutive-failures:}") String failures) {
        this.store=store;this.configured=parse(calls,seconds,failures);
    }
    /** Task creation may freeze metadata limits. Missing policy keeps metadata usable but creates no execution authority. */
    public void freezeConfigured(String taskId) {
        transaction();AiJson.uuid(taskId);if(configured.isEmpty())return;control();task(taskId);
        if(!store.jdbc().queryForList("select task_id from enterprise_ai_task_execution_limit where task_id=?::uuid",taskId).isEmpty())return;
        if(!store.jdbc().queryForList("select generation from enterprise_ai_generation where task_id=?::uuid",taskId).isEmpty())throw unavailable("TASK_EXECUTION_HISTORY_UNAVAILABLE");
        var limits=configured.orElseThrow();
        store.jdbc().update("insert into enterprise_ai_task_execution_limit(task_id,policy_ref,max_calls,max_active_millis,max_consecutive_failures) values(?::uuid,?,?,?,?)",
            taskId,limits.policyRef(),limits.maxCalls(),limits.maxActiveMillis(),limits.maxConsecutiveFailures());
        store.jdbc().update("insert into enterprise_ai_task_execution_pointer(task_id) values(?::uuid)",taskId);
    }
    public Snapshot snapshot(String taskId) {AiJson.uuid(taskId);return store.tx(()->snapshotCommit(taskId));}
    /** First preparation uses the original frozen empty pointer. It cannot reset or adopt prior history. */
    public Snapshot requirePreparationCommit(String taskId) {
        var current=snapshotCommit(taskId);
        if(!"READY".equals(store.jdbc().queryForObject("select state from enterprise_ai_task where id=?::uuid",String.class,taskId)))throw denied("TASK_NOT_READY");
        if(current.currentGeneration()!=null || current.pointerVersion()!=1 || current.priorExecutionUnresolved())throw denied("TASK_PRIOR_EXECUTION_UNRESOLVED");
        if(current.consumedCalls()!=0 || current.heldCalls()!=0 || current.releasedCalls()!=0 || current.activeTimeUpperBoundMillis()!=0)throw unavailable("TASK_COUNTERS_UNAVAILABLE");
        return current;
    }
    /** A fresh signed continuation preserves the original frozen counters and requires every prior generation's accepted closure. */
    public Preparation requirePreparationCommit(String taskId,String resumeFromGeneration,String nativeThreadId) {
        if(resumeFromGeneration==null)return new Preparation(requirePreparationCommit(taskId),1,null);
        long previous=AiJson.version(resumeFromGeneration,false);var current=snapshotCommit(taskId);
        if(!"CLOSED".equals(store.jdbc().queryForObject("select state from enterprise_ai_task where id=?::uuid",String.class,taskId)))throw denied("TASK_NOT_READY");
        if(previous>=Long.MAX_VALUE-1 || current.currentGeneration()==null || current.currentGeneration()!=previous
            || current.pointerVersion()!=previous+1 || !Objects.equals(current.currentThread(),nativeThreadId))throw denied("TASK_PRIOR_EXECUTION_UNRESOLVED");
        long next=previous+1;
        if(!Boolean.TRUE.equals(store.jdbc().queryForObject("select enterprise_ai_generation_prior_closed(?::uuid,?,?)",Boolean.class,taskId,next,nativeThreadId)))throw denied("TASK_PRIOR_EXECUTION_UNRESOLVED");
        requireRoom(current,previous,true);
        String closure=store.jdbc().queryForObject("select closure_operation_id::text from enterprise_ai_task_generation_clock where task_id=?::uuid and generation=? and state='CLOSED'",String.class,taskId,previous);
        return new Preparation(current,next,closure);
    }
    /** Admission owner must require configured limits for every publicly authorized task, including diagnostic service tasks. */
    public Snapshot snapshotCommit(String taskId) {
        transaction();AiJson.uuid(taskId);control();task(taskId);
        var limits=store.jdbc().queryForList("select * from enterprise_ai_task_execution_limit where task_id=?::uuid",taskId);
        if(limits.size()!=1)throw unavailable("TASK_LIMITS_NOT_CONFIGURED");var limit=limits.getFirst();
        var pointers=store.jdbc().queryForList("select * from enterprise_ai_task_execution_pointer where task_id=?::uuid",taskId);
        if(pointers.size()!=1)throw unavailable("TASK_COUNTERS_UNAVAILABLE");var pointer=pointers.getFirst();
        var moment=EnterpriseStore.instant(store.jdbc().queryForObject("select clock_timestamp()",java.sql.Timestamp.class));
        var count=store.jdbc().queryForMap("""
            select count(*) clocks,coalesce(bool_or(state='UNKNOWN'),false) unresolved,
                ceil(coalesce(sum(extract(epoch from (coalesce(closed_at,?::timestamptz)-opened_at))*1000),0)) active_millis,
                max(generation) last_generation from enterprise_ai_task_generation_clock where task_id=?::uuid
            """,java.sql.Timestamp.from(moment),taskId);
        Long generation=pointer.get("generation")==null?null:number(pointer,"generation");
        long originalGenerations=Objects.requireNonNull(store.jdbc().queryForObject("select count(*) from enterprise_ai_generation where task_id=?::uuid",Long.class,taskId));
        if(number(count,"clocks")!=originalGenerations || !Objects.equals(pointer.get("generation"),count.get("last_generation")))throw unavailable("TASK_COUNTERS_UNAVAILABLE");
        if(generation!=null && store.jdbc().queryForList("select generation from enterprise_ai_generation where task_id=?::uuid and generation=? and thread_id=?",taskId,generation,pointer.get("native_thread_id")).size()!=1)throw unavailable("TASK_COUNTERS_UNAVAILABLE");
        var legacy=store.jdbc().queryForMap("""
            select count(*) total,count(*) filter(where r.task_id<>c.task_id or r.generation<>c.generation
                or (c.state='HELD' and a.dispatch_state<>'RESERVED')
                or (c.state='CONSUMED' and a.dispatch_state not in ('DISPATCHED','UNKNOWN','SUCCEEDED','FAILED','CANCELLED'))
                or (c.state='RELEASED' and (a.dispatch_state<>'REJECTED' or a.accounting_state<>'RELEASED'))) invalid
            from enterprise_ai_task_attempt_call c join enterprise_ai_attempt a on a.id=c.attempt_id
            join enterprise_ai_request r on r.id=a.request_id where c.task_id=?::uuid
            """,taskId);
        long originalAttempts=Objects.requireNonNull(store.jdbc().queryForObject("select count(*) from enterprise_ai_attempt a join enterprise_ai_request r on r.id=a.request_id where r.task_id=?::uuid",Long.class,taskId));
        if(number(legacy,"invalid")!=0 || number(legacy,"total")!=originalAttempts)throw unavailable("TASK_COUNTERS_UNAVAILABLE");
        var rows=store.jdbc().queryForMap("select * from enterprise_ai_task_call_counts(?::uuid,?::timestamptz)",taskId,java.sql.Timestamp.from(moment));
        long active;
        try{active=((BigDecimal)count.get("active_millis")).longValueExact();if(active<0)throw new ArithmeticException();}catch(RuntimeException invalid){throw unavailable("TASK_COUNTERS_UNAVAILABLE");}
        return new Snapshot(taskId,new Limits(limit.get("policy_ref").toString(),number(limit,"max_calls"),number(limit,"max_active_millis"),number(limit,"max_consecutive_failures")),generation,
            Objects.toString(pointer.get("native_thread_id"),null),number(pointer,"version"),number(rows,"consumed"),number(rows,"held"),number(rows,"released"),number(rows,"failures"),number(rows,"unresolved"),
            active,Boolean.TRUE.equals(count.get("unresolved")),moment);
    }
    /** Caps an existing authority deadline by the original task's remaining active time. The result never grants permission. */
    public Instant capActiveDeadlineCommit(String taskId,Instant authorityDeadline) {
        var current=snapshotCommit(taskId);
        if(current.currentGeneration()==null || current.priorExecutionUnresolved())throw denied("TASK_PRIOR_EXECUTION_UNRESOLVED");
        if(current.activeTimeUpperBoundMillis()>=current.limits().maxActiveMillis())throw denied("TASK_ACTIVE_TIME_LIMIT_EXCEEDED");
        var rows=store.jdbc().queryForList("""
            select k.opened_at,
                (select coalesce(sum(extract(epoch from (p.closed_at-p.opened_at))*1000000),0)
                    from enterprise_ai_task_generation_clock p where p.task_id=k.task_id and p.generation<>k.generation) prior_micros
            from enterprise_ai_task_generation_clock k where k.task_id=?::uuid and k.generation=? and k.state='OPEN'
                and not exists(select 1 from enterprise_ai_task_generation_clock p
                    where p.task_id=k.task_id and p.generation<>k.generation and p.state<>'CLOSED')
            """,taskId,current.currentGeneration());
        if(rows.size()!=1 || authorityDeadline==null)throw unavailable("TASK_COUNTERS_UNAVAILABLE");
        try {
            var row=rows.getFirst();Instant opened=EnterpriseStore.instant(row.get("opened_at"));
            BigInteger micros=BigDecimal.valueOf(current.limits().maxActiveMillis()).scaleByPowerOfTen(3)
                .subtract((BigDecimal)row.get("prior_micros")).toBigIntegerExact();
            var ceiling=Duration.between(opened,authorityDeadline);
            BigInteger ceilingNanos=BigInteger.valueOf(ceiling.getSeconds()).multiply(BigInteger.valueOf(1000000000L)).add(BigInteger.valueOf(ceiling.getNano()));
            if(micros.multiply(BigInteger.valueOf(1000)).compareTo(ceilingNanos)>=0)return authorityDeadline;
            var parts=micros.divideAndRemainder(BigInteger.valueOf(1000000));
            return opened.plusSeconds(parts[0].longValueExact()).plusNanos(parts[1].longValueExact()*1000);
        }catch(ArithmeticException|java.time.DateTimeException invalid){throw unavailable("TASK_COUNTERS_UNAVAILABLE");}
    }
    /** Legacy internal accounting fixtures are retained; this helper never qualifies their runtime or opens admission. */
    public void requireReservationCommit(String taskId,long generation) {
        transaction();control();task(taskId);
        boolean configuredTask=!store.jdbc().queryForList("select task_id from enterprise_ai_task_execution_limit where task_id=?::uuid",taskId).isEmpty();
        if(!configuredTask) {
            if(!store.jdbc().queryForList("select task_id from enterprise_ai_desktop_task_owner where task_id=?::uuid",taskId).isEmpty())throw denied("TASK_LIMITS_NOT_CONFIGURED");
            return;
        }
        runnable(taskId);requireRoom(snapshotCommit(taskId),generation,true);
    }
    /** A reserved slot consumes no second slot; missing/late sources still prohibit sending. No permit is returned. */
    public void requireDispatchCommit(String attemptId) {
        transaction();AiJson.uuid(attemptId);control();
        var rows=store.jdbc().queryForList("select a.dispatch_state,r.task_id,r.generation from enterprise_ai_attempt a join enterprise_ai_request r on r.id=a.request_id where a.id=?::uuid",attemptId);
        if(rows.size()!=1||!"RESERVED".equals(rows.getFirst().get("dispatch_state")))throw denied("TASK_CALL_RESERVATION_UNAVAILABLE");var row=rows.getFirst();
        String taskId=row.get("task_id").toString();task(taskId);runnable(taskId);
        requireRoom(snapshotCommit(taskId),number(row,"generation"),false);
    }
    /** Native holds use the same original frozen policy; PREPARED can reserve room without authorizing a send. */
    public void requireNativeHoldCommit(String taskId,long generation) {
        transaction();AiJson.uuid(taskId);control();task(taskId);runnable(taskId);requireRoom(snapshotCommit(taskId),generation,true);
    }
    /** No second slot is charged. Actual turn/runtime authority and one-way send ownership remain separate checks. */
    public void requireNativeDispatchCommit(String holdId) {
        transaction();AiJson.uuid(holdId);control();
        var rows=store.jdbc().queryForList("select h.task_id,h.generation from enterprise_ai_native_request_hold h join enterprise_ai_generation g on g.task_id=h.task_id and g.generation=h.generation where h.id=?::uuid and h.state='CONFIRMED' and h.expires_at>clock_timestamp() and g.state='RUNNING' and g.thread_id=h.native_thread_id",holdId);
        if(rows.size()!=1)throw denied("TASK_NATIVE_HOLD_SOURCE_UNAVAILABLE");var row=rows.getFirst();String taskId=row.get("task_id").toString();
        task(taskId);runnable(taskId);requireRoom(snapshotCommit(taskId),number(row,"generation"),false);
    }
    private static void requireRoom(Snapshot current,long generation,boolean newSlot) {
        if(current.currentGeneration()==null || current.currentGeneration()!=generation || current.priorExecutionUnresolved())throw denied("TASK_PRIOR_EXECUTION_UNRESOLVED");
        long extra=newSlot?1:0;
        if(current.consumedCalls()>current.limits().maxCalls()-current.heldCalls()-extra)throw denied("TASK_CALL_LIMIT_EXCEEDED");
        if(current.knownFailuresAfterLastSuccess()+current.unresolvedConsumedCalls()>current.limits().maxConsecutiveFailures()-current.heldCalls()-extra)throw denied("TASK_FAILURE_LIMIT_EXCEEDED");
        if(current.activeTimeUpperBoundMillis()>=current.limits().maxActiveMillis())throw denied("TASK_ACTIVE_TIME_LIMIT_EXCEEDED");
    }
    static Optional<Limits> parse(String calls,String seconds,String failures) {
        if(calls==null||seconds==null||failures==null)throw unavailable("TASK_LIMIT_POLICY_UNAVAILABLE");
        if(calls.isEmpty()&&seconds.isEmpty()&&failures.isEmpty())return Optional.empty();
        try {
            long c=positive(calls),s=positive(seconds),f=positive(failures),millis=Math.multiplyExact(s,1000);
            String canonical="{\"maxCalls\":\""+c+"\",\"maxActiveMillis\":\""+millis+"\",\"maxConsecutiveFailures\":\""+f+"\"}";
            String hash=HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(canonical.getBytes(StandardCharsets.US_ASCII)));
            return Optional.of(new Limits("TASK_LIMITS_V1:"+hash,c,millis,f));
        }catch(Exception invalid){throw unavailable("TASK_LIMIT_POLICY_UNAVAILABLE");}
    }
    private static long positive(String value){if(!value.matches("[1-9][0-9]{0,18}"))throw new IllegalArgumentException();return Long.parseLong(value);}
    private void task(String id){if(store.jdbc().queryForList("select id from enterprise_ai_task where id=?::uuid for update",id).size()!=1)throw unavailable("TASK_COUNTERS_UNAVAILABLE");}
    private void runnable(String id){if(!Set.of("READY","RUNNING").contains(store.jdbc().queryForObject("select state from enterprise_ai_task where id=?::uuid",String.class,id)))throw denied("TASK_NOT_READY");}
    private void control(){store.lockInstance();if(store.jdbc().queryForList("select instance_id from enterprise_ai_control_state where instance_id=1 for update").size()!=1)throw unavailable("TASK_COUNTERS_UNAVAILABLE");}
    private static void transaction(){if(!org.springframework.transaction.support.TransactionSynchronizationManager.isActualTransactionActive())throw new IllegalStateException("Task limits require the owner's short transaction");}
    private static long number(Map<String,Object> row,String field){return EnterpriseStore.number(row.get(field));}
    private static EnterpriseException unavailable(String code){return new EnterpriseException(code,503,"任务累计来源或固定限额尚不可核对");}
    private static EnterpriseException denied(String code){return new EnterpriseException(code,409,"任务累计限额或原执行尚不允许新调用");}
}
