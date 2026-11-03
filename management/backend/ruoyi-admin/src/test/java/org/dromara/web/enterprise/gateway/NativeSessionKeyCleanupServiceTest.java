package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseException;
import org.junit.jupiter.api.*;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import java.time.Instant;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

/** Orchestration fixtures; actual native authentication/cache adoption needs separate acceptance. */
class NativeSessionKeyCleanupServiceTest {
    private final NativeSessionKeyCleanupRepository cleanup=mock(NativeSessionKeyCleanupRepository.class);
    private final NativeSessionKeyRepository keys=mock(NativeSessionKeyRepository.class);
    private final NativeSessionAccessRepository access=mock(NativeSessionAccessRepository.class);
    private final NativeV1AdminAdapter api=mock(NativeV1AdminAdapter.class);
    private final GatewayCredentialDeliveryStore copies=mock(GatewayCredentialDeliveryStore.class);
    private final String session=UUID.randomUUID().toString(),channel="c".repeat(64);
    private final Instant now=Instant.now(),deadline=now.plusSeconds(86400);
    private final NativeV1Contracts.KeyBinding binding=new NativeV1Contracts.KeyBinding("dw-org","dw-user","dw-team",List.of("dw-tag"),1,1);
    private final NativeSessionKeyContract.Specification spec=new NativeSessionKeyContract.Specification(session,86400,binding,List.of("dw-model-1-r1-p1"));
    private final LiteLlmAdminAdapter.NativeKey key=new LiteLlmAdminAdapter.NativeKey("a".repeat(64),spec.alias(),deadline.plusSeconds(5));
    private final NativeSessionKeyCleanupService service=new NativeSessionKeyCleanupService(cleanup,keys,access,api,copies,NativeSessionAdmissionService.CONTRACT);
    private NativeSessionKeyCleanupRepository.Work work;
    private NativeSessionKeyCleanupRepository.Work work(LiteLlmAdminAdapter.NativeKey identity){
        return new NativeSessionKeyCleanupRepository.Work(session,UUID.randomUUID().toString(),new NativeSessionKeyRepository.Association(spec,now,identity,null),deadline,now);
    }
    @BeforeEach void setup(){
        work=work(key);when(cleanup.claim()).thenReturn(Optional.of(work));when(cleanup.canDelete(work)).thenReturn(true);
        when(api.deleteSession(spec,key)).thenReturn(true);when(api.channelDigest()).thenReturn(channel);
    }
    @AfterEach void resetTransaction(){TransactionSynchronizationManager.setActualTransactionActive(false);}
    private NativeSessionAccessRepository.Plan pending(String state){
        return new NativeSessionAccessRepository.Plan(UUID.randomUUID().toString(),UUID.randomUUID().toString(),channel,state,
            UUID.randomUUID().toString(),UUID.randomUUID().toString(),new NativeSessionKeyContract.AccessUpdate(spec,key,binding,List.of()),"UNKNOWN");
    }
    @Test void exactOriginalDeletionRequiresFinalClaimAndCopyInvalidation(){
        service.tick();var order=inOrder(copies,cleanup,api);order.verify(cleanup).claim();order.verify(copies).revokeSession(session,deadline);
        order.verify(cleanup).pendingAccess(work);order.verify(cleanup).canDelete(work);order.verify(api).deleteSession(spec,key);
        order.verify(cleanup).finish(work,"CONFIRMED",null);verify(api,never()).generateSession(any(),any());
    }
    @Test void unknownCreationAbsenceNeverCreatesOrPretendsNaturalExpiry(){
        work=work(null);when(cleanup.claim()).thenReturn(Optional.of(work));when(api.lookupSession(spec)).thenReturn(Optional.empty());
        service.tick();verify(cleanup).finish(work,"PENDING","SESSION_KEY_CREATE_RESULT_UNKNOWN");
        verify(api,never()).generateSession(any(),any());verify(api,never()).deleteSession(any(),any());verify(cleanup,never()).canDelete(any());
    }
    @Test void lateCreationFactsAreRetainedForExactCleanupAfterLogout(){
        var association=work.association();work=work(null);when(cleanup.claim()).thenReturn(Optional.of(work));
        when(api.lookupSession(spec)).thenReturn(Optional.of(key));when(keys.observe(session,key)).thenReturn(association);when(cleanup.canDelete(work)).thenReturn(true);
        service.tick();var order=inOrder(keys,cleanup,api);order.verify(api).lookupSession(spec);order.verify(keys).observe(session,key);
        order.verify(cleanup).pendingAccess(work);order.verify(cleanup).canDelete(work);order.verify(api).deleteSession(spec,key);
        verify(cleanup).finish(work,"CONFIRMED",null);
    }
    @Test void unknownAuthorizationWriterIsOnlyObservedAndNeverOvertaken(){
        var original=pending("SEND_CLAIMED");var result=new NativeV1AdminAdapter.SessionAccessWriteReceipt("NOT_FOUND",null,now);
        when(cleanup.pendingAccess(work)).thenReturn(Optional.of(original));when(api.observeTrackedSessionAccessUpdate(original.process(),original.id(),original.token(),original.update())).thenReturn(result);
        when(access.receipt(original,result)).thenReturn(original);service.tick();
        verify(cleanup).finish(work,"PENDING","SESSION_ACCESS_ORIGINAL_PENDING");verify(cleanup,never()).canDelete(any());
        verify(api,never()).deleteSession(any(),any());verify(api,never()).sendTrackedSessionAccessUpdate(any(),any(),any(),any());
    }
    @Test void completedOriginalRejectionAllowsCleanupWithoutResendingAuthorization(){
        var original=pending("SEND_CLAIMED");var result=new NativeV1AdminAdapter.SessionAccessWriteReceipt("REJECTED",403,now);
        when(cleanup.pendingAccess(work)).thenReturn(Optional.of(original));when(api.observeTrackedSessionAccessUpdate(original.process(),original.id(),original.token(),original.update())).thenReturn(result);
        when(access.receipt(original,result)).thenReturn(pending("REJECTED"));service.tick();
        verify(cleanup).finish(work,"CONFIRMED",null);verify(api).deleteSession(spec,key);verify(api,never()).sendTrackedSessionAccessUpdate(any(),any(),any(),any());
    }
    @Test void changedNativeDeploymentDoesNotQueryAnotherOriginalWriter(){
        when(cleanup.pendingAccess(work)).thenReturn(Optional.of(pending("SEND_CLAIMED")));when(api.channelDigest()).thenReturn("d".repeat(64));service.tick();
        verify(cleanup).finish(work,"PENDING","SESSION_ACCESS_CHANNEL_CHANGED");verify(api,never()).observeTrackedSessionAccessUpdate(any(),any(),any(),any());verify(api,never()).deleteSession(any(),any());
    }
    @Test void onlyActualNativeExpiryClosesWithoutNativeIo(){
        var expired=new LiteLlmAdminAdapter.NativeKey(key.fingerprint(),key.alias(),now.minusSeconds(1));work=work(expired);when(cleanup.claim()).thenReturn(Optional.of(work));
        service.tick();verify(copies).revokeSession(session,expired.expiresAt());verify(cleanup).finish(work,"EXPIRED",null);verifyNoInteractions(api,keys,access);
    }
    @Test void copyFailureDoesNotPreventNativeRevocationButRequiresAnotherCleanupPass(){
        doThrow(new EnterpriseException("SESSION_COPY_UNAVAILABLE",503,"private")).when(copies).revokeSession(session,deadline);service.tick();
        verify(api).deleteSession(spec,key);verify(cleanup).finish(work,"PENDING","SESSION_COPY_UNAVAILABLE");
    }
    @Test void lostNativeDeleteReplyIsPendingAndLogsOnlySafeClassification(){
        when(api.deleteSession(spec,key)).thenThrow(new IllegalStateException("sk-private"));service.tick();
        verify(cleanup).finish(work,"PENDING","SESSION_KEY_CLEANUP_INTERNAL_ERROR");verify(api,times(1)).deleteSession(spec,key);
    }
    @Test void lostLeasePreventsNativeDelete(){
        when(cleanup.canDelete(work)).thenReturn(false);service.tick();verify(api,never()).deleteSession(any(),any());verify(cleanup).finish(work,"PENDING","SESSION_KEY_CLEANUP_CLAIM_CHANGED");
    }
    @Test void inactiveProfileEmptyQueueAndAmbientTransactionDoNoExternalWork(){
        new NativeSessionKeyCleanupService(cleanup,keys,access,api,copies,"LITELLM_NATIVE_V1").tick();verifyNoInteractions(cleanup,copies,api);
        when(cleanup.claim()).thenReturn(Optional.empty());service.tick();verifyNoInteractions(copies,api);
        clearInvocations(cleanup);TransactionSynchronizationManager.setActualTransactionActive(true);
        assertThrows(IllegalStateException.class,service::tick);verifyNoInteractions(cleanup,copies,api);
    }
}
