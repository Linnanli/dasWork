package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.*;
import org.springframework.transaction.support.TransactionSynchronizationManager;

/** Denial only. Neither a failed Key nor a retained receipt proves native authentication or turn provenance. */
final class GatewayAuthenticationTermination {
    private GatewayAuthenticationTermination(){ }
    static void requireOpenCommit(EnterpriseStore store,String taskId,long generation) {
        transaction();
        if(Boolean.TRUE.equals(store.jdbc().queryForObject("select enterprise_ai_native_authentication_is_terminated(?::uuid,?)",Boolean.class,taskId,generation)))
            throw new EnterpriseException("NATIVE_AUTHENTICATION_TERMINATED",409,"当前调用因认证失败终止，请修复认证后重新发起");
    }
    static void rejectPendingCommit(EnterpriseStore store,String taskId,long generation) {
        transaction();store.jdbc().update("""
            update enterprise_ai_native_request_hold set state=case when state in ('HELD','CONFIRMED') then 'REJECTED' else 'UNKNOWN' end,version=version+1
            where task_id=?::uuid and generation=? and state in ('HELD','CONFIRMED','SEND_CLAIMED')
            """,taskId,generation);
    }
    private static void transaction(){if(!TransactionSynchronizationManager.isActualTransactionActive())throw new IllegalStateException("Authentication denial requires a short transaction");}
}
