package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.execution.ExecutionInstanceService;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import java.util.*;

/** Actual Desktop control authentication. The hold Authority rechecks the configured admission profile, request ownership and actual turn. */
@Service
@ConditionalOnProperty(name={"enterprise.enabled","enterprise.ai.gateway.enabled"},havingValue="true")
public final class DesktopRequestHoldService {
    private final EnterpriseStore store;private final EnterpriseSessions sessions;private final ExecutionInstanceService instances;private final GatewayRequestHoldStore holds;
    public DesktopRequestHoldService(EnterpriseStore store,EnterpriseSessions sessions,ExecutionInstanceService instances,GatewayRequestHoldStore holds){this.store=store;this.sessions=sessions;this.instances=instances;this.holds=holds;}
    public Map<String,Object> discover(GatewayRequestHoldStore.DiscoveryScope scope){
        for(String id:List.of(scope.taskId(),scope.credentialId(),scope.bindingId(),scope.leaseId(),scope.executionInstanceId()))AiJson.uuid(id);
        AiJson.version(scope.generation(),false);
        for(String id:List.of(scope.nativeThreadId(),scope.nativeTurnId()))if(!id.matches("[A-Za-z0-9._:-]{1,128}"))throw AiJson.invalid();
        var origin=live();return store.tx(()->{
            var current=commit(origin);
            instances.requireCurrentProofCommit(current.userId(),current.authVersion(),current.reference(),scope.executionInstanceId());
            var found=holds.desktopDiscoverCommit(scope,current);
            return Map.of("schemaVersion",1,"profile","NATIVE_REQUEST_HOLD_DISCOVERY_V1","holds",found.stream().map(DesktopRequestHoldService::view).toList());
        });
    }
    public Map<String,Object> get(String id){
        id=AiJson.uuid(id).toString();var origin=live();String original=id;
        return store.tx(()->view(holds.desktopGetCommit(original,commit(origin))));
    }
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
    static Map<String,Object> view(GatewayRequestHoldStore.Hold hold){
        var out=new LinkedHashMap<String,Object>();out.put("schemaVersion",1);out.put("profile",GatewayRequestHoldStore.PROFILE);
        out.put("id",hold.id());out.put("serviceId",hold.serviceId());out.put("gatewayId",hold.gatewayId());out.put("owner",hold.owner());
        out.put("nativeTurnId",hold.nativeTurnId());out.put("requestDigest",hold.requestDigest());out.put("ownerHash",hold.ownerHash());out.put("nonce",hold.nonce());
        out.put("issuedAt",hold.issuedAt().toString());out.put("expiresAt",hold.expiresAt().toString());out.put("state",hold.state());out.put("version",Long.toString(hold.version()));
        out.put("confirmationHash",hold.confirmationHash());out.put("sendClaimedAt",hold.sendClaimedAt()==null?null:hold.sendClaimedAt().toString());return out;
    }
}
