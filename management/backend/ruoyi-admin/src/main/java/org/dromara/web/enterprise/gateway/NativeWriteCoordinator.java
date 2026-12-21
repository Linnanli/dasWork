package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.AiJson;
import java.util.*;
import java.util.function.Consumer;
import org.springframework.transaction.support.TransactionSynchronizationManager;

/** A committed single-send claim survives crashes before and after network I/O. No retry queue owns a send claim. */
public final class NativeWriteCoordinator {
    public enum Action { CREATE_BUDGET, CREATE_ENTITY, CREATE_TEAM }
    public enum Outcome { NOT_STARTED, SEND_CLAIMED, OBSERVED, UNKNOWN }
    private final EnterpriseStore store;private final Consumer<Map<String, Object>> authority;
    public NativeWriteCoordinator(EnterpriseStore store){this(store,ignored -> {});}
    public NativeWriteCoordinator(EnterpriseStore store,Consumer<Map<String, Object>> authority){this.store=Objects.requireNonNull(store);this.authority=Objects.requireNonNull(authority);}
    /** Must be in the same short transaction as the original stable subject intent. */
    public void plan(String subject,Action action){
        AiJson.uuid(subject);Objects.requireNonNull(action);
        if(!TransactionSynchronizationManager.isActualTransactionActive())throw new IllegalStateException("Native intent requires the owner transaction");
        store.jdbc().update("insert into enterprise_ai_native_write(id,subject_ref,action) values(?::uuid,?::uuid,?) on conflict(subject_ref,action) do nothing",UUID.randomUUID().toString(),subject,action.name());
    }
    public Outcome execute(String subject,Action action,Runnable sendAndVerify){
        external();AiJson.uuid(subject);Objects.requireNonNull(action);Objects.requireNonNull(sendAndVerify);
        boolean owns=store.tx(()->{authority.accept(store.lockInstance());return store.jdbc().update("""
            update enterprise_ai_native_write set state='SEND_CLAIMED',claimed_at=clock_timestamp(),version=version+1
            where subject_ref=?::uuid and action=? and state='NOT_STARTED'
            """,subject,action.name())==1;});
        if(!owns)return state(subject,action);
        try {
            sendAndVerify.run();
        } catch (RuntimeException failure) {
            boolean unsent = failure instanceof EnterpriseException error &&
                Set.of("NATIVE_REQUEST_NOT_SENT", "NATIVE_WRITE_REJECTED_BEFORE_COMMIT").contains(error.code());
            store.tx(() -> {
                store.lockInstance();
                return store.jdbc().update("""
                    update enterprise_ai_native_write set state=?, claimed_at=case when ? then null else claimed_at end,
                      version=version+1 where subject_ref=?::uuid and action=? and state='SEND_CLAIMED'
                    """, unsent ? "NOT_STARTED" : "UNKNOWN", unsent, subject, action.name());
            });
            throw failure;
        }
        observed(subject, action);
        return Outcome.OBSERVED;
    }
    /** Query-only verification of the same frozen intent. A 404/timeout never permits another send. */
    public Outcome reconcile(String subject,Action action,Runnable queryAndVerify){
        external();
        Objects.requireNonNull(queryAndVerify);
        var before = store.tx(() -> {
            authority.accept(store.lockInstance());
            return state(subject, action);
        });
        if (before != Outcome.SEND_CLAIMED && before != Outcome.UNKNOWN) return before;
        queryAndVerify.run();
        observed(subject, action);
        return state(subject, action);
    }
    public Outcome state(String subject,Action action){
        AiJson.uuid(subject);Objects.requireNonNull(action);
        return store.tx(()->Outcome.valueOf(store.jdbc().queryForObject("select state from enterprise_ai_native_write where subject_ref=?::uuid and action=?",String.class,subject,action.name())));
    }
    private static void external(){if(TransactionSynchronizationManager.isActualTransactionActive())throw new IllegalStateException("Native I/O requires a committed send claim outside the owner transaction");}
    private void observed(String subject,Action action){store.tx(()->{authority.accept(store.lockInstance());store.jdbc().update("""
        update enterprise_ai_native_write set state='OBSERVED',observed_at=clock_timestamp(),version=version+1
        where subject_ref=?::uuid and action=? and state in ('SEND_CLAIMED','UNKNOWN')
        """,subject,action.name());return null;});}
}
