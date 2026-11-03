package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.model.*;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import java.util.Optional;
import java.util.function.BiFunction;

/** One initial pass after committed changes; failed authorization writes require administrator reconciliation. */
public final class NativeSessionAccessService {
    private static final Logger LOG=LoggerFactory.getLogger(NativeSessionAccessService.class);
    private final NativeSessionAccessRepository journal;private final NativeModelPermissionService calculation;
    private final NativeV1AdminAdapter api;private final String profile;
    public NativeSessionAccessService(NativeSessionAccessRepository journal,NativeModelPermissionService calculation,
                                      NativeV1AdminAdapter api,String profile){
        this.journal=journal;this.calculation=calculation;this.api=api;this.profile=profile;
    }
    public NativeSessionAccessRepository.View view(EnterpriseActor actor,String type,String id){
        external();return journal.view(actor,ModelGrantPolicy.subject(type,id));
    }
    /** At most eight Keys per explicit call. Remaining/unknown results stay visible for the next administrator action. */
    public NativeSessionAccessRepository.View reconcile(EnterpriseActor actor,String type,String id){
        external();var subject=ModelGrantPolicy.subject(type,id);journal.requireAdministrator(actor);
        calculation.recalculate();String channel=api.channelDigest();
        for(String session:journal.candidates(actor,subject,8)){
            var plan=journal.plan(actor,session,channel);process(plan,(p,owner)->journal.start(actor,p,owner));
        }
        return journal.view(actor,subject);
    }
    /** Called by the existing calculation worker, never by a request or a new retry timer. */
    public void firstAttempt(){
        if(!NativeSessionAdmissionService.CONTRACT.equals(profile))return;
        external();var claimed=journal.claimFirstAttempt();if(claimed.isEmpty())return;
        var attempt=claimed.get();String after="00000000-0000-0000-0000-000000000000",channel=api.channelDigest();
        while(!Thread.currentThread().isInterrupted()){
            var sessions=journal.firstCandidates(attempt,after);if(sessions.isEmpty())return;
            for(String session:sessions){
                if(Thread.currentThread().isInterrupted())return;
                try{journal.firstPlan(attempt,session,channel).ifPresent(plan->process(plan,journal::startFirstAttempt));}
                catch(RuntimeException failure){
                    LOG.warn("Session access checkpoint=PLAN_FIRST_ATTEMPT batch={} session={} code={}",attempt.batchId(),session,code(failure));
                }
            }
            after=sessions.getLast();
        }
    }
    private void process(NativeSessionAccessRepository.Plan plan,
                         BiFunction<NativeSessionAccessRepository.Plan,String,Optional<NativeSessionAccessRepository.Plan>> claim){
        String checkpoint="READ_ORIGINAL_RESULT";
        try{
            if(!plan.channel().equals(api.channelDigest())){
                journal.observed(plan,"UNKNOWN","SESSION_ACCESS_CHANNEL_CHANGED");return;
            }
            if("NOT_STARTED".equals(plan.state())){
                checkpoint="READ_NATIVE_KEY";var before=api.observeSessionAccess(plan.update());
                if(before.isEmpty()){journal.observed(plan,"ABSENT","SESSION_ACCESS_KEY_ABSENT");return;}
                if(before.get().matches(plan.update().target())){journal.observed(plan,"MATCHED",null);return;}
                checkpoint="CLAIM_NATIVE_WRITE";String process=api.sessionAccessWriterProcess();
                var owned=claim.apply(plan,process);if(owned.isEmpty())return;plan=owned.get();
                checkpoint="SEND_NATIVE_WRITE";
                plan=journal.receipt(plan,api.sendTrackedSessionAccessUpdate(plan.process(),plan.id(),plan.token(),plan.update()));
            }else if("SEND_CLAIMED".equals(plan.state())){
                plan=journal.receipt(plan,api.observeTrackedSessionAccessUpdate(plan.process(),plan.id(),plan.token(),plan.update()));
            }
            if("SEND_CLAIMED".equals(plan.state())||"REJECTED".equals(plan.state()))return;
            checkpoint="READ_NATIVE_KEY";var after=api.observeSessionAccess(plan.update());
            journal.observed(plan,after.isEmpty()?"ABSENT":after.get().matches(plan.update().target())?"MATCHED":"MISMATCH",
                after.isEmpty()?"SESSION_ACCESS_KEY_ABSENT":null);
        }catch(RuntimeException failure){
            String reason=code(failure);
            LOG.warn("Session access checkpoint={} intent={} code={}",checkpoint,plan.id(),reason);
            journal.observed(plan,"UNKNOWN",reason);
        }
    }
    private static String code(RuntimeException failure){return failure instanceof EnterpriseException known?known.code():"SESSION_ACCESS_INTERNAL_ERROR";}
    private void external(){
        if(TransactionSynchronizationManager.isActualTransactionActive())throw new IllegalStateException("Session authorization I/O must run outside PG");
        if(!NativeSessionAdmissionService.CONTRACT.equals(profile))throw new EnterpriseException("SESSION_ACCESS_PROFILE_REQUIRED",409,"当前部署尚未切换到会话 Key 授权同步合同");
    }
}
