package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.*;
import org.springframework.transaction.support.TransactionSynchronizationManager;

/** Existing denial records still prevent reuse of their original generation. */
final class GatewayAuthenticationTermination {
    private GatewayAuthenticationTermination(){ }
    static void requireOpenCommit(EnterpriseStore store,String taskId,long generation) {
        transaction();
        if(Boolean.TRUE.equals(store.jdbc().queryForObject("select enterprise_ai_native_authentication_is_terminated(?::uuid,?)",Boolean.class,taskId,generation)))
            throw new EnterpriseException("NATIVE_AUTHENTICATION_TERMINATED",409,"当前调用因认证失败终止，请修复认证后重新发起");
    }
    private static void transaction(){if(!TransactionSynchronizationManager.isActualTransactionActive())throw new IllegalStateException("Authentication denial requires a short transaction");}
}
