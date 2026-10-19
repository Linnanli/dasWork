package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import java.util.Objects;

/** Internal, explicitly invoked control-plane stop; no public command, scheduled caller or retirement worker is registered.
 * A future authorized workflow must establish its complete serving set and impact authority before invoking this service. */
public final class NativeProcessQuiescenceService {
    private final NativeProcessQuiescenceRepository journal;private final NativeProcessApiAdapter api;
    public NativeProcessQuiescenceService(NativeProcessQuiescenceRepository journal,NativeProcessApiAdapter api){
        this.journal=Objects.requireNonNull(journal);this.api=Objects.requireNonNull(api);
    }
    /** Persist original endpoint/process/intent before exactly one write. Existing and post-crash records only read back. */
    public NativeProcessQuiescenceRepository.Journal begin(String expectedProcessId){
        external();String expected=AiJson.uuid(expectedProcessId).toString();
        var reservation=journal.reserve(api.channelDigest(),api.observe(expected));var original=reservation.intent();
        if(!reservation.sendOnce())return reconcile(original.id());
        try{journal.acknowledge(original.id(),api.quiesce(original.processId(),original.quiesceId()));}
        catch(EnterpriseException unavailable){journal.unknown(original.id());}
        return journal.get(original.id());
    }
    /** Original channel and process only. Missing, changed, restarted or lost responses stay UNKNOWN without another POST. */
    public NativeProcessQuiescenceRepository.Journal reconcile(String id){
        external();var original=journal.get(id).intent();
        if(!original.channelDigest().equals(api.channelDigest()))journal.unknown(id);
        else{
            try{journal.observe(id,api.observe(original.processId()));}
            catch(EnterpriseException unavailable){journal.unknown(id);}
        }
        return journal.get(id);
    }
    private static void external(){if(TransactionSynchronizationManager.isActualTransactionActive())throw new IllegalStateException("原生停流不能持有业务事务");}
}
