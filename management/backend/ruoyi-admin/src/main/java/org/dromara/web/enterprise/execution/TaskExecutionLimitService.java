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

/** Task-wide frozen limits. Counters come from native holds and generation clocks, never Main self-report or a new login. */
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
        // Read one current database snapshot after acquiring the original locks. The materialized
        // clock is shared by active time and hold expiry; no cached authority crosses calls.
        var snapshots=store.jdbc().queryForList("""
            with moment as materialized(select clock_timestamp() as observed_at)
            select l.policy_ref,l.max_calls,l.max_active_millis,l.max_consecutive_failures,
                p.task_id as pointer_task_id,p.generation,p.native_thread_id,p.version,
                moment.observed_at,k.clocks,k.clock_unresolved,k.active_millis,k.last_generation,
                g.original_generations,
                exists(select 1 from enterprise_ai_generation current_generation where current_generation.task_id=l.task_id
                    and current_generation.generation=p.generation and current_generation.thread_id=p.native_thread_id) as generation_matches,
                c.consumed,c.held,c.released,c.failures,c.unresolved
            from enterprise_ai_task_execution_limit l cross join moment
            left join enterprise_ai_task_execution_pointer p on p.task_id=l.task_id
            cross join lateral (
                select count(*) clocks,coalesce(bool_or(state='UNKNOWN'),false) clock_unresolved,
                    ceil(coalesce(sum(extract(epoch from (coalesce(closed_at,moment.observed_at)-opened_at))*1000),0)) active_millis,
                    max(generation) last_generation from enterprise_ai_task_generation_clock where task_id=l.task_id
            ) k
            cross join lateral (select count(*) original_generations from enterprise_ai_generation where task_id=l.task_id) g
            cross join lateral enterprise_ai_task_call_counts(l.task_id,moment.observed_at) c
            where l.task_id=?::uuid
            """,taskId);
        if(snapshots.size()!=1)throw unavailable("TASK_LIMITS_NOT_CONFIGURED");var rows=snapshots.getFirst();
        if(rows.get("pointer_task_id")==null)throw unavailable("TASK_COUNTERS_UNAVAILABLE");
        var moment=EnterpriseStore.instant(rows.get("observed_at"));
        Long generation=rows.get("generation")==null?null:number(rows,"generation");
        if(number(rows,"clocks")!=number(rows,"original_generations") || !Objects.equals(rows.get("generation"),rows.get("last_generation"))
            || generation!=null && !Boolean.TRUE.equals(rows.get("generation_matches")))throw unavailable("TASK_COUNTERS_UNAVAILABLE");
        long active;
        try{active=((BigDecimal)rows.get("active_millis")).longValueExact();if(active<0)throw new ArithmeticException();}catch(RuntimeException invalid){throw unavailable("TASK_COUNTERS_UNAVAILABLE");}
        return new Snapshot(taskId,new Limits(rows.get("policy_ref").toString(),number(rows,"max_calls"),number(rows,"max_active_millis"),number(rows,"max_consecutive_failures")),generation,
            Objects.toString(rows.get("native_thread_id"),null),number(rows,"version"),number(rows,"consumed"),number(rows,"held"),number(rows,"released"),number(rows,"failures"),number(rows,"unresolved"),
            active,Boolean.TRUE.equals(rows.get("clock_unresolved")),moment);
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
        return capDeadline(current.limits().maxActiveMillis(),rows.getFirst(),authorityDeadline);
    }
    /** Read observation for an already sent request; no call ledger, task/control lock, renewal or new execution authority. */
    public Instant readActiveDeadlineCommit(String taskId,long generation,String nativeThreadId,String policyRef,Instant authorityDeadline) {
        transaction();AiJson.uuid(taskId);
        var rows=store.jdbc().queryForList("""
            with moment as materialized(select clock_timestamp() as observed_at)
            select l.policy_ref,l.max_active_millis,k.opened_at,p.generation,p.native_thread_id,
                history.clocks,history.last_generation,history.prior_unresolved,history.prior_micros,
                (select count(*) from enterprise_ai_generation g where g.task_id=l.task_id) original_generations,
                ceil((history.prior_micros+extract(epoch from (moment.observed_at-k.opened_at))*1000000)/1000) active_millis
            from enterprise_ai_task_execution_limit l
            join enterprise_ai_task_execution_pointer p on p.task_id=l.task_id
            join enterprise_ai_generation g on g.task_id=p.task_id and g.generation=p.generation
                and g.thread_id=p.native_thread_id and g.state='RUNNING'
            join enterprise_ai_task_generation_clock k on k.task_id=p.task_id and k.generation=p.generation and k.state='OPEN'
            cross join moment
            cross join lateral (
                select count(*) clocks,max(h.generation) last_generation,
                    coalesce(bool_or(h.generation<>p.generation and h.state<>'CLOSED'),false) prior_unresolved,
                    coalesce(sum(extract(epoch from (h.closed_at-h.opened_at))*1000000)
                        filter(where h.generation<>p.generation),0) prior_micros
                from enterprise_ai_task_generation_clock h where h.task_id=l.task_id
            ) history where l.task_id=?::uuid
            """,taskId);
        if(rows.size()!=1||authorityDeadline==null)throw unavailable("TASK_COUNTERS_UNAVAILABLE");var row=rows.getFirst();
        if(number(row,"generation")!=generation||!Objects.equals(row.get("native_thread_id"),nativeThreadId)
            ||!Objects.equals(row.get("policy_ref"),policyRef)||number(row,"clocks")!=number(row,"original_generations")
            ||number(row,"last_generation")!=generation||Boolean.TRUE.equals(row.get("prior_unresolved")))throw denied("TASK_PRIOR_EXECUTION_UNRESOLVED");
        long active;try{active=((BigDecimal)row.get("active_millis")).longValueExact();if(active<0)throw new ArithmeticException();}
        catch(RuntimeException invalid){throw unavailable("TASK_COUNTERS_UNAVAILABLE");}
        long maximum=number(row,"max_active_millis");if(active>=maximum)throw denied("TASK_ACTIVE_TIME_LIMIT_EXCEEDED");
        return capDeadline(maximum,row,authorityDeadline);
    }
    private static Instant capDeadline(long maximum,Map<String,Object> row,Instant authorityDeadline) {
        try {
            Instant opened=EnterpriseStore.instant(row.get("opened_at"));
            BigInteger micros=BigDecimal.valueOf(maximum).scaleByPowerOfTen(3)
                .subtract((BigDecimal)row.get("prior_micros")).toBigIntegerExact();
            var ceiling=Duration.between(opened,authorityDeadline);
            BigInteger ceilingNanos=BigInteger.valueOf(ceiling.getSeconds()).multiply(BigInteger.valueOf(1000000000L)).add(BigInteger.valueOf(ceiling.getNano()));
            if(micros.multiply(BigInteger.valueOf(1000)).compareTo(ceilingNanos)>=0)return authorityDeadline;
            var parts=micros.divideAndRemainder(BigInteger.valueOf(1000000));
            return opened.plusSeconds(parts[0].longValueExact()).plusNanos(parts[1].longValueExact()*1000);
        }catch(ArithmeticException|java.time.DateTimeException invalid){throw unavailable("TASK_COUNTERS_UNAVAILABLE");}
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
