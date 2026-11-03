package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.execution.ExecutionInstanceService;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import java.util.*;

import static org.dromara.web.enterprise.gateway.DesktopRequestHoldService.view;

/** Test-only original Main confirmation; current reads use the production service. */
public final class HistoricalDesktopRequestHoldServiceFixture {
    private final EnterpriseStore store;private final EnterpriseSessions sessions;private final ExecutionInstanceService instances;private final HistoricalGatewayRequestHoldFixture holds;private final DesktopRequestHoldService current;
    public HistoricalDesktopRequestHoldServiceFixture(EnterpriseStore store,EnterpriseSessions sessions,ExecutionInstanceService instances,HistoricalGatewayRequestHoldFixture holds){
        this.store=store;this.sessions=sessions;this.instances=instances;this.holds=holds;this.current=new DesktopRequestHoldService(store,sessions,instances,holds.currentStore());
    }
    public Map<String,Object> discover(GatewayRequestHoldStore.DiscoveryScope scope){return current.discover(scope);}
    public Map<String,Object> get(String id){return current.get(id);}
    public Map<String,Object> confirm(String id,String signature){
        id=AiJson.uuid(id).toString();var origin=live();String original=id;
        return store.tx(()->{
            var current=commit(origin);var held=holds.desktopGetCommit(original,current);
            if(!held.owner().sessionRef().equals(current.reference())||!held.owner().authVersion().equals(Long.toString(current.authVersion())))
                throw new EnterpriseException("REQUEST_HOLD_SCOPE_CONFLICT",409,"原暂扣请求的完整归属不可更换");
            instances.requireCurrentProofCommit(current.userId(),current.authVersion(),current.reference(),held.owner().executionInstanceId());
            return view(holds.desktopConfirmCommit(original,signature,current));
        });
    }
    private EnterpriseSessions.DesktopOrigin live(){
        if(TransactionSynchronizationManager.isActualTransactionActive())throw new IllegalStateException("Desktop hold control must commit its own transaction");
        var actor=sessions.requireDesktop();return sessions.requireDesktopOrigin(actor.userId(),actor.authVersion(),sessions.desktopOriginReference());
    }
    private EnterpriseSessions.DesktopOrigin commit(EnterpriseSessions.DesktopOrigin origin){return sessions.requireDesktopOriginCommit(origin.userId(),origin.authVersion(),origin.reference());}
}
