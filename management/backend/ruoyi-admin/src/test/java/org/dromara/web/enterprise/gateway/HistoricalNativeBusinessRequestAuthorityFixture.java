package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.execution.*;
import org.dromara.web.enterprise.integration.AiJson;
import org.dromara.web.enterprise.model.DesktopModelCatalogService;
import org.springframework.transaction.support.*;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.*;
import static org.dromara.web.enterprise.gateway.GatewayRequestHoldStore.*;

/** Historical scope/confirmation/adoption only; original sent-deadline reads delegate production. */
public final class HistoricalNativeBusinessRequestAuthorityFixture implements Authority {
    private final EnterpriseStore store;private final HistoricalNativeTurnActivationFixture activation;private final AiJson json;
    private final org.dromara.web.enterprise.model.NativeModelPermissionEffectivenessService permissions;
    private final NativeBusinessRequestAuthority current;
    private final HistoricalNativeBusinessRequestScopeFixture historical;
    public HistoricalNativeBusinessRequestAuthorityFixture(EnterpriseStore store,EnterpriseSessions sessions,ExecutionInstanceService instances,
        ExecutionAdmissionPolicy admission,DesktopModelCatalogService catalog,TaskExecutionLimitService limits,
        HistoricalNativeTurnActivationFixture activation,AiJson json){this(store,sessions,instances,admission,catalog,limits,activation,json,null);}
    public HistoricalNativeBusinessRequestAuthorityFixture(EnterpriseStore store,EnterpriseSessions sessions,ExecutionInstanceService instances,
        ExecutionAdmissionPolicy admission,DesktopModelCatalogService catalog,TaskExecutionLimitService limits,
        HistoricalNativeTurnActivationFixture activation,AiJson json,org.dromara.web.enterprise.model.NativeModelPermissionEffectivenessService permissions){
        this.store=store;this.activation=activation;this.json=json;this.permissions=permissions;
        this.current=new NativeBusinessRequestAuthority(store,sessions,instances,admission,catalog,limits,json);
        this.historical=new HistoricalNativeBusinessRequestScopeFixture(store,sessions,instances,admission,catalog,limits,json);
    }
    NativeBusinessRequestAuthority currentAuthority(){return current;}
    HistoricalNativeBusinessRequestScopeFixture historicalScope(){return historical;}
    @Override public Owner currentCommit(String credentialId,String logicalRequestId,Phase phase){return historical.currentCommit(credentialId,logicalRequestId,phase);}
    @Override public Owner authenticatedObserveCommit(String credentialId,String logicalRequestId){return historical.authenticatedObserveCommit(credentialId,logicalRequestId);}
    @Override public void confirmTurnCommit(Hold original){
        activation.activateCommit(original);adoptCommit(original,false);
    }
    void confirmRegisteredTurnCommit(Hold original){
        activation.activateRegisteredCommit(original);adoptCommit(original,true);
    }
    private void adoptCommit(Hold original,boolean finalAdmission){
        var replacements=store.jdbc().queryForList("""
            select r.replaces_credential_id,c.delivery_id,p.runtime_actor_id,u.user_name
            from enterprise_ai_native_credential_replacement r
            join enterprise_ai_native_credential c on c.id=r.replaces_credential_id
            join enterprise_ai_generation_preparation p on p.binding_id=r.binding_id and p.lease_id=r.lease_id
            join sys_user u on u.user_id=p.runtime_actor_id
            where r.credential_id=?::uuid and not exists(select 1 from enterprise_ai_native_credential_adoption a where a.credential_id=r.credential_id)
            """,original.owner().credentialId());
        if(replacements.isEmpty())return;if(replacements.size()!=1)throw denied();var source=replacements.getFirst();
        if(permissions==null)throw denied();
        var candidate=store.jdbc().queryForMap("select native_user_id,route,native_binding from enterprise_ai_native_credential where id=?::uuid",original.owner().credentialId());
        long user=EnterpriseStore.number(candidate.get("native_user_id"));String route=candidate.get("route").toString();
        var binding=json.read(candidate.get("native_binding").toString(),NativeV1Contracts.KeyBinding.class);
        // V2 publishes no result until all DB-only adoption, withdrawal and send facts pass beforeCommit.
        if(finalAdmission)permissions.requireCurrentBeforeCommit(user,route,binding);
        else permissions.requireCurrentCommit(user,route,binding);
        store.jdbc().update("""
            insert into enterprise_ai_native_credential_adoption(credential_id,replaces_credential_id,hold_id,task_id,generation,binding_id,lease_id,lease_sequence,native_key_fingerprint,confirmation_hash)
            values(?::uuid,?::uuid,?::uuid,?::uuid,?,?::uuid,?::uuid,?,?,?)
            """,original.owner().credentialId(),source.get("replaces_credential_id").toString(),original.id(),original.owner().taskId(),
            AiJson.version(original.owner().generation(),false),original.owner().bindingId(),original.owner().leaseId(),AiJson.version(original.owner().leaseSequence(),false),original.owner().nativeKeyFingerprint(),original.confirmationHash());
        new GatewayCredentialRevocationService(store).revokeCommit(source.get("replaces_credential_id").toString(),source.get("delivery_id").toString());
        var actor=new EnterpriseActor(EnterpriseStore.number(source.get("runtime_actor_id")),source.get("user_name").toString(),EnterpriseActor.EMPLOYEE,EnterpriseActor.NORMAL,AiJson.version(original.owner().authVersion(),false),EnterpriseActor.DESKTOP);
        store.audit(actor,"ADOPT_NATIVE_CREDENTIAL","AI_TASK",original.owner().taskId(),null,
            Map.of("holdId",original.id(),"nativeCredentialId",original.owner().credentialId(),"replacesNativeCredentialId",source.get("replaces_credential_id").toString(),"state","ADOPTED"),"Main 签名确认实际原生认证的候选，原子撤销旧 Key 新请求权限");
    }
    @Override public void requireDispatchCommit(Hold original){activation.requireDispatchCommit(original);}
    HistoricalNativeBusinessRequestScopeFixture.ReplacementScope requireReplacementSourceCommit(String credentialId,long expectedLeaseSequence){return historical.requireReplacementSourceCommit(credentialId,expectedLeaseSequence);}
    NativeRequestAdmissionStore.ExecutionDeadline registeredExecutionDeadlineCommit(Hold original){return current.registeredExecutionDeadlineCommit(original);}
    @Override public ExecutionDeadline executionDeadlineCommit(Hold original){return current.executionDeadlineCommit(original);}
    private static EnterpriseException denied(){return new EnterpriseException("REQUEST_HOLD_BUSINESS_SOURCE_UNAVAILABLE",409,"当前业务归属、授权或原准备来源无法核对");}
}
