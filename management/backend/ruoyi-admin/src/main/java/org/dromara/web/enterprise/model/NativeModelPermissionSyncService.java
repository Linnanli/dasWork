package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.gateway.NativeV1AdminAdapter;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionSynchronizationManager;

/** Change-time native Team projection; no D01 reads, native retries, money updates or fleet-ready claims. */
@Service @ConditionalOnProperty(name={"enterprise.enabled","enterprise.ai.native-management.enabled"},havingValue="true")
public class NativeModelPermissionSyncService {
    private final NativeModelPermissionSyncRepository journal;private final NativeV1AdminAdapter api;
    public NativeModelPermissionSyncService(NativeModelPermissionSyncRepository journal,NativeV1AdminAdapter api){this.journal=journal;this.api=api;}
    public void tick(){
        external();String channel=api.channelDigest();journal.plan(channel);
        journal.claim(channel).ifPresent(work->{try{process(work);}finally{journal.release(work);}});
    }
    /** Maintenance of already-owned historical sends only; no planning or new Team mutation. */
    public void observeOriginal(){
        external();journal.claimOriginal(api.channelDigest()).ifPresent(work->{try{process(work);}finally{journal.release(work);}});
    }
    /** A restored worker only observes an already-claimed write; the permanent sender token is never reassigned. */
    public void process(NativeModelPermissionSyncRepository.Work work){
        external();var plan=journal.get(work.id());if(!plan.channelDigest().equals(api.channelDigest()))return;
        if("NOT_STARTED".equals(plan.sendState())){
            var before=api.observeProcessTeamModelAccess(api.teamPermissionWriterProcess(),plan.scope().teamId(),plan.scope().organizationId());
            if(NativeModelPermissionSyncRepository.matches(plan.scope(),before.observation())){journal.observeProcess(work,before,true);return;}
            var send=journal.start(work,api.channelDigest(),before.processId());if(send.isEmpty())return;
            try{api.sendTrackedTeamModelAccess(send.get().processId(),send.get().id(),send.get().token(),send.get().scope());journal.acknowledge(send.get());}
            catch(RuntimeException unknown){journal.observe(work,null);return;}
        } else if(!"SEND_CLAIMED".equals(plan.sendState()))return;
        else if(plan.writeAckAt()==null && plan.senderProcessId()!=null){
            try{
                if(api.observeTrackedTeamModelAccess(plan.senderProcessId(),plan.id(),plan.sendToken(),plan.scope()).succeeded())
                    journal.acknowledge(new NativeModelPermissionSyncRepository.Send(plan.id(),plan.sendToken(),plan.channelDigest(),plan.scope(),plan.senderProcessId()));
            }catch(RuntimeException unknown){/* Original process/result unavailable: retain UNKNOWN and only observe. */}
        }
        try{journal.observeProcess(work,api.observeProcessTeamModelAccess(api.teamPermissionWriterProcess(),plan.scope().teamId(),plan.scope().organizationId()),false);}
        catch(RuntimeException unknown){journal.observe(work,null);}
    }
    private static void external(){if(TransactionSynchronizationManager.isActualTransactionActive())throw new IllegalStateException("Native permission I/O must run outside PG");}
}
