package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.model.*;
import org.junit.jupiter.api.*;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import java.time.Instant;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

/** Orchestration fixtures only; native enforcement is independently unverified. */
class NativeSessionAccessServiceTest {
    private final NativeSessionAccessRepository journal=mock(NativeSessionAccessRepository.class);
    private final NativeModelPermissionService calculation=mock(NativeModelPermissionService.class);
    private final NativeV1AdminAdapter api=mock(NativeV1AdminAdapter.class);
    private final EnterpriseActor actor=new EnterpriseActor(0,"fixture",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.WEB);
    private final AiGrantContracts.Subject subject=ModelGrantPolicy.subject("USER","2");
    private final String channel="c".repeat(64),process=UUID.randomUUID().toString(),session=UUID.randomUUID().toString();
    private final NativeV1Contracts.KeyBinding binding=new NativeV1Contracts.KeyBinding("dw-org","dw-user","dw-team",List.of("dw-tag"),1,1);
    private final NativeSessionKeyContract.Specification original=new NativeSessionKeyContract.Specification(session,86400,binding,List.of("dw-model-1-r1-p1"));
    private final NativeSessionKeyContract.AccessUpdate update=new NativeSessionKeyContract.AccessUpdate(original,
        new LiteLlmAdminAdapter.NativeKey("a".repeat(64),original.alias(),Instant.now().plusSeconds(86405)),binding,List.of());
    private final NativeSessionAccessService service=new NativeSessionAccessService(journal,calculation,api,NativeSessionAdmissionService.CONTRACT);
    private NativeSessionAccessRepository.Plan unsent,sent,success;
    @BeforeEach void setup(){
        unsent=plan("NOT_STARTED",null,null);sent=plan("SEND_CLAIMED",UUID.randomUUID().toString(),process);success=plan("SUCCEEDED",sent.token(),process);
        when(api.channelDigest()).thenReturn(channel);when(journal.candidates(actor,subject,8)).thenReturn(List.of(session));
        when(journal.plan(actor,session,channel)).thenReturn(unsent);when(api.sessionAccessWriterProcess()).thenReturn(process);
        when(journal.start(actor,unsent,process)).thenReturn(Optional.of(sent));
    }
    private NativeSessionAccessRepository.Plan plan(String state,String token,String owner){
        return new NativeSessionAccessRepository.Plan(session,session,channel,state,token,owner,update,"UNOBSERVED");
    }
    private NativeV1AdminAdapter.SessionAccessObservation read(boolean target){
        return new NativeV1AdminAdapter.SessionAccessObservation(update.key(),binding,target?List.of():original.routes(),target,Instant.now());
    }
    @Test void writesOnceThenConfirmsActualTargetUsingOriginalKey(){
        when(api.observeSessionAccess(update)).thenReturn(Optional.of(read(false)),Optional.of(read(true)));
        var receipt=new NativeV1AdminAdapter.SessionAccessWriteReceipt("SUCCEEDED",200,Instant.now());
        when(api.sendTrackedSessionAccessUpdate(process,sent.id(),sent.token(),update)).thenReturn(receipt);
        when(journal.receipt(sent,receipt)).thenReturn(success);
        service.reconcile(actor,"USER","2");
        var order=inOrder(journal,calculation,api);order.verify(journal).requireAdministrator(actor);order.verify(calculation).recalculate();
        verify(api).sendTrackedSessionAccessUpdate(process,sent.id(),sent.token(),update);
        verify(journal).observed(success,"MATCHED",null);verify(api,never()).sendSessionAccessUpdate(any());
    }
    @Test void alreadyMatchedNativeTargetNeedsNoWriteOrNewKey(){
        when(api.observeSessionAccess(update)).thenReturn(Optional.of(read(true)));service.reconcile(actor,"USER","2");
        verify(journal).observed(unsent,"MATCHED",null);verify(journal,never()).start(any(),any(),any());
        verify(api,never()).sessionAccessWriterProcess();verify(api,never()).sendTrackedSessionAccessUpdate(any(),any(),any(),any());
    }
    @Test void missingNativeKeyRemainsAbsentAndNeverCreatesReplacement(){
        when(api.observeSessionAccess(update)).thenReturn(Optional.empty());service.reconcile(actor,"USER","2");
        verify(journal).observed(unsent,"ABSENT","SESSION_ACCESS_KEY_ABSENT");
        verify(api,never()).sessionAccessWriterProcess();verify(api,never()).generateSession(any(),any());
    }
    @Test void staleSourceAtFinalClaimPreventsSend(){
        when(api.observeSessionAccess(update)).thenReturn(Optional.of(read(false)));
        when(journal.start(actor,unsent,process)).thenReturn(Optional.empty());service.reconcile(actor,"USER","2");
        verify(api,never()).sendTrackedSessionAccessUpdate(any(),any(),any(),any());
    }
    @Test void unknownOriginalOnlyQueriesSameProcessIntentAndTokenEvenWhenTargetLooksCurrent(){
        when(journal.plan(actor,session,channel)).thenReturn(sent);
        var receipt=new NativeV1AdminAdapter.SessionAccessWriteReceipt("NOT_FOUND",null,Instant.now());
        when(api.observeTrackedSessionAccessUpdate(process,sent.id(),sent.token(),update)).thenReturn(receipt);
        when(journal.receipt(sent,receipt)).thenReturn(sent);service.reconcile(actor,"USER","2");
        verify(api).observeTrackedSessionAccessUpdate(process,sent.id(),sent.token(),update);
        verify(api,never()).observeSessionAccess(any());verify(api,never()).sendTrackedSessionAccessUpdate(any(),any(),any(),any());
        verify(journal,never()).start(any(),any(),any());
    }
    @Test void lostSendReplyLeavesUnknownEvidenceForManualOriginalQuery(){
        when(api.observeSessionAccess(update)).thenReturn(Optional.of(read(false)));
        when(api.sendTrackedSessionAccessUpdate(process,sent.id(),sent.token(),update)).thenThrow(new EnterpriseException("NATIVE_RESULT_UNKNOWN",409,"private"));
        service.reconcile(actor,"USER","2");verify(journal).observed(sent,"UNKNOWN","NATIVE_RESULT_UNKNOWN");
        verify(api,never()).observeTrackedSessionAccessUpdate(any(),any(),any(),any());
    }
    @Test void completedRejectionDoesNotClaimSuccessOrRetryWithinSameAction(){
        when(api.observeSessionAccess(update)).thenReturn(Optional.of(read(false)));
        var receipt=new NativeV1AdminAdapter.SessionAccessWriteReceipt("REJECTED",403,Instant.now());
        when(api.sendTrackedSessionAccessUpdate(process,sent.id(),sent.token(),update)).thenReturn(receipt);
        when(journal.receipt(sent,receipt)).thenReturn(plan("REJECTED",sent.token(),process));
        service.reconcile(actor,"USER","2");verify(api,times(1)).observeSessionAccess(update);
        verify(journal,never()).observed(any(),eq("MATCHED"),any());
    }
    @Test void changedChannelDoesNotQueryOrSendToAnotherNativeDeployment(){
        var other=new NativeSessionAccessRepository.Plan(unsent.id(),unsent.batchId(),"d".repeat(64),sent.state(),sent.token(),process,update,"UNKNOWN");
        when(journal.plan(actor,session,channel)).thenReturn(other);service.reconcile(actor,"USER","2");
        verify(journal).observed(other,"UNKNOWN","SESSION_ACCESS_CHANNEL_CHANGED");
        verify(api,never()).observeSessionAccess(any());verify(api,never()).observeTrackedSessionAccessUpdate(any(),any(),any(),any());
    }
    @Test void administratorIsCheckedBeforeD01Calculation(){
        doThrow(new EnterpriseException("FORBIDDEN",403,"revoked")).when(journal).requireAdministrator(actor);
        assertThrows(EnterpriseException.class,()->service.reconcile(actor,"USER","2"));verifyNoInteractions(api,calculation);
    }
    @Test void legacyProfileAndAmbientTransactionRejectBeforeAnyWork(){
        var legacy=new NativeSessionAccessService(journal,calculation,api,"LITELLM_NATIVE_V1");
        assertThrows(EnterpriseException.class,()->legacy.reconcile(actor,"USER","2"));
        TransactionSynchronizationManager.setActualTransactionActive(true);
        try{assertThrows(IllegalStateException.class,()->service.reconcile(actor,"USER","2"));}
        finally{TransactionSynchronizationManager.setActualTransactionActive(false);}
        verifyNoInteractions(journal,calculation,api);
    }
    @Test void initialPassTraversesPagesWithoutRecalculatingOrGrantingWebAuthority(){
        var initial=new NativeSessionAccessRepository.FirstAttempt(session,Instant.now());
        when(journal.claimFirstAttempt()).thenReturn(Optional.of(initial));
        when(journal.firstCandidates(initial,"00000000-0000-0000-0000-000000000000")).thenReturn(List.of(session));
        when(journal.firstCandidates(initial,session)).thenReturn(List.of());
        when(journal.firstPlan(initial,session,channel)).thenReturn(Optional.of(unsent));
        when(api.observeSessionAccess(update)).thenReturn(Optional.of(read(false)));
        when(journal.startFirstAttempt(unsent,process)).thenReturn(Optional.of(sent));
        var rejection=new NativeV1AdminAdapter.SessionAccessWriteReceipt("REJECTED",403,Instant.now());
        when(api.sendTrackedSessionAccessUpdate(process,sent.id(),sent.token(),update)).thenReturn(rejection);
        when(journal.receipt(sent,rejection)).thenReturn(plan("REJECTED",sent.token(),process));
        service.firstAttempt();
        verify(journal).firstCandidates(initial,session);verify(journal).startFirstAttempt(unsent,process);
        verify(journal,never()).requireAdministrator(any());verify(journal,never()).start(any(),any(),any());
        verifyNoInteractions(calculation);
    }
    @Test void initialClaimAlreadyConsumedDoesNoNativeWorkAndLegacyDoesNotConsumeEvents(){
        when(journal.claimFirstAttempt()).thenReturn(Optional.empty());service.firstAttempt();
        verify(api,never()).channelDigest();
        clearInvocations(journal,api);
        new NativeSessionAccessService(journal,calculation,api,"LITELLM_NATIVE_V1").firstAttempt();
        verifyNoInteractions(journal,api,calculation);
    }
    @Test void failurePlanningOneInitialKeyDoesNotPreventTheRemainingKeys(){
        String second=UUID.randomUUID().toString();var initial=new NativeSessionAccessRepository.FirstAttempt(session,Instant.now());
        when(journal.claimFirstAttempt()).thenReturn(Optional.of(initial));
        when(journal.firstCandidates(initial,"00000000-0000-0000-0000-000000000000")).thenReturn(List.of(session,second));
        when(journal.firstCandidates(initial,second)).thenReturn(List.of());
        when(journal.firstPlan(initial,session,channel)).thenThrow(new EnterpriseException("NATIVE_KEY_BINDING_UNAVAILABLE",409,"private"));
        when(journal.firstPlan(initial,second,channel)).thenReturn(Optional.of(unsent));
        when(api.observeSessionAccess(update)).thenReturn(Optional.of(read(true)));
        service.firstAttempt();verify(journal).observed(unsent,"MATCHED",null);
        verify(api,never()).sendTrackedSessionAccessUpdate(any(),any(),any(),any());
    }
}
