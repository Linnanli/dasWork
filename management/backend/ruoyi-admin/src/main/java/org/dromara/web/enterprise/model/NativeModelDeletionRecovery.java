package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.gateway.NativeModelApiAdapter;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionSynchronizationManager;

/** Read-only reconciliation of an original claimed deletion. No write, origin renewal or retirement permission is inferred. */
@Component
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class NativeModelDeletionRecovery {
    private final NativeModelDeletionRepository deletions;private final ObjectProvider<NativeModelApiAdapter> api;
    public NativeModelDeletionRecovery(NativeModelDeletionRepository deletions,ObjectProvider<NativeModelApiAdapter> api){this.deletions=deletions;this.api=api;}
    public NativeModelDeletionRepository.Target reconcile(String operationId,long priceRevision){
        if(TransactionSynchronizationManager.isActualTransactionActive())throw new IllegalStateException("原删除只读查询不能持有业务事务");
        var target=deletions.get(operationId,priceRevision);
        if(target.claimedAt()==null)throw new EnterpriseException("NATIVE_MODEL_DELETE_NOT_CLAIMED",409,"原目标尚未取得删除发送记录");
        var adapter=api.getIfAvailable();
        if(adapter==null)deletions.observeUnknown(operationId,priceRevision);
        else{
            try{deletions.observe(operationId,priceRevision,adapter.observeDeletion(target.original().specification()));}
            catch(EnterpriseException unavailable){deletions.observeUnknown(operationId,priceRevision);}
        }
        return deletions.get(operationId,priceRevision);
    }
}
