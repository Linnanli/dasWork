package org.dromara.web.enterprise.execution;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.AiJson;
import java.math.BigDecimal;
import java.math.BigInteger;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Instant;
import java.time.Duration;
import java.util.*;

import static org.dromara.web.enterprise.execution.TaskExecutionLimitService.*;

/** Explicit old limit initialization only; all original observations and guards delegate to production. */
public final class HistoricalTaskExecutionLimitFixture {
    private final EnterpriseStore store;private final Optional<Limits> configured;private final TaskExecutionLimitService current;
    public HistoricalTaskExecutionLimitFixture(EnterpriseStore store,String calls,String seconds,String failures){this.store=store;this.configured=parse(calls,seconds,failures);this.current=new TaskExecutionLimitService(store);}
    public TaskExecutionLimitService currentService(){return current;}
    public void freezeConfigured(String taskId) {
        transaction();AiJson.uuid(taskId);if(configured.isEmpty())return;control();task(taskId);
        if(!store.jdbc().queryForList("select task_id from enterprise_ai_task_execution_limit where task_id=?::uuid",taskId).isEmpty())return;
        if(!store.jdbc().queryForList("select generation from enterprise_ai_generation where task_id=?::uuid",taskId).isEmpty())throw unavailable("TASK_EXECUTION_HISTORY_UNAVAILABLE");
        var limits=configured.orElseThrow();
        store.jdbc().update("insert into enterprise_ai_task_execution_limit(task_id,policy_ref,max_calls,max_active_millis,max_consecutive_failures) values(?::uuid,?,?,?,?)",
            taskId,limits.policyRef(),limits.maxCalls(),limits.maxActiveMillis(),limits.maxConsecutiveFailures());
        store.jdbc().update("insert into enterprise_ai_task_execution_pointer(task_id) values(?::uuid)",taskId);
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
    private void control(){store.lockInstance();if(store.jdbc().queryForList("select instance_id from enterprise_ai_control_state where instance_id=1 for update").size()!=1)throw unavailable("TASK_COUNTERS_UNAVAILABLE");}
    private static void transaction(){if(!org.springframework.transaction.support.TransactionSynchronizationManager.isActualTransactionActive())throw new IllegalStateException("Task limits require the owner's short transaction");}
    private void task(String id){if(store.jdbc().queryForList("select id from enterprise_ai_task where id=?::uuid for update",id).size()!=1)throw unavailable("TASK_COUNTERS_UNAVAILABLE");}
    public Snapshot snapshot(String id){return current.snapshot(id);}
    public Snapshot snapshotCommit(String id){return current.snapshotCommit(id);}
    public Snapshot requirePreparationCommit(String id){return current.requirePreparationCommit(id);}
    public Preparation requirePreparationCommit(String id,String resume,String thread){return current.requirePreparationCommit(id,resume,thread);}
    public Instant capActiveDeadlineCommit(String id,Instant deadline){return current.capActiveDeadlineCommit(id,deadline);}
    public Instant readActiveDeadlineCommit(String id,long generation,String thread,String policy,Instant deadline){return current.readActiveDeadlineCommit(id,generation,thread,policy,deadline);}
    public void requireNativeHoldCommit(String id,long generation){current.requireNativeHoldCommit(id,generation);}
    public void requireNativeDispatchCommit(String id){current.requireNativeDispatchCommit(id);}
}
