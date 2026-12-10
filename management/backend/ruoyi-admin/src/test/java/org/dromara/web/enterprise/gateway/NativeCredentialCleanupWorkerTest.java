package org.dromara.web.enterprise.gateway;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;

import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.mockito.Mockito.*;

class NativeCredentialCleanupWorkerTest {
    @SuppressWarnings("unchecked") @Test void sessionCleanupUsesExistingSchedulerEvenWhenLegacyCleanupFails(){
        var cleanup=mock(NativeCredentialCleanupStore.class);var runtime=mock(NativeCredentialRuntime.class);
        when(runtime.coordinator()).thenThrow(new IllegalStateException("legacy unavailable"));
        var sessions=mock(NativeSessionKeyCleanupService.class);ObjectProvider<NativeSessionKeyCleanupService> provider=mock(ObjectProvider.class);
        when(provider.getIfAvailable()).thenReturn(sessions);
        try(var worker=new NativeCredentialCleanupWorker(cleanup,provider(runtime),provider)){assertDoesNotThrow(worker::tick);verify(sessions).tick();worker.close();worker.tick();}
        verifyNoMoreInteractions(sessions);
    }
    @SuppressWarnings("unchecked") @Test void sessionCleanupRemainsAvailableWithoutLegacyRuntime(){
        var cleanup=mock(NativeCredentialCleanupStore.class);var sessions=mock(NativeSessionKeyCleanupService.class);
        ObjectProvider<NativeSessionKeyCleanupService> provider=mock(ObjectProvider.class);when(provider.getIfAvailable()).thenReturn(sessions);
        try(var worker=new NativeCredentialCleanupWorker(cleanup,provider(null),provider)){worker.tick();}
        verify(sessions).tick();verifyNoInteractions(cleanup);
    }
    @Test void lifecycleStartsTheBackgroundScheduler(){
        var cleanup=mock(NativeCredentialCleanupStore.class);var coordinator=mock(GatewayCredentialService.class);when(cleanup.claim()).thenReturn(Optional.empty());
        try(var worker=new NativeCredentialCleanupWorker(cleanup,provider(()->coordinator))){worker.start();verify(cleanup,timeout(5000)).claim();}
    }
    @Test void absentRuntimeLeavesDurableWorkUnclaimed(){
        var cleanup=mock(NativeCredentialCleanupStore.class);var runtimes=provider(null);
        try(var worker=new NativeCredentialCleanupWorker(cleanup,runtimes)){worker.tick();}
        verifyNoInteractions(cleanup);
    }
    @Test void closedRuntimeCannotClaimCleanupWork(){
        var cleanup=mock(NativeCredentialCleanupStore.class);var runtime=mock(NativeCredentialRuntime.class);
        when(runtime.coordinator()).thenThrow(new IllegalStateException());
        try(var worker=new NativeCredentialCleanupWorker(cleanup,provider(runtime))){assertDoesNotThrow(worker::tick);}
        verifyNoInteractions(cleanup);
    }
    @Test void emptyQueueDoesNotCallNativeCoordinator(){
        var cleanup=mock(NativeCredentialCleanupStore.class);var coordinator=mock(GatewayCredentialService.class);
        when(cleanup.claim()).thenReturn(Optional.empty());
        try(var worker=new NativeCredentialCleanupWorker(cleanup,provider(()->coordinator))){worker.tick();}
        verifyNoInteractions(coordinator);verify(cleanup,never()).release(any());
    }
    @Test void processingOnlyReconcilesTheClaimedOriginalCredential(){
        var cleanup=mock(NativeCredentialCleanupStore.class);var coordinator=mock(GatewayCredentialService.class);
        var work=new NativeCredentialCleanupStore.Work("original-credential","original-claim");when(cleanup.claim()).thenReturn(Optional.of(work));
        try(var worker=new NativeCredentialCleanupWorker(cleanup,provider(()->coordinator))){worker.tick();}
        var order=inOrder(cleanup,coordinator);order.verify(cleanup).claim();order.verify(coordinator).reconcile(work.credentialId());order.verify(cleanup).release(work);
        verifyNoMoreInteractions(coordinator);
    }
    @Test void failedReconciliationReleasesClaimAndDoesNotKillNextTick(){
        var cleanup=mock(NativeCredentialCleanupStore.class);var coordinator=mock(GatewayCredentialService.class);
        var work=new NativeCredentialCleanupStore.Work("original-credential","original-claim");when(cleanup.claim()).thenReturn(Optional.of(work),Optional.empty());
        when(coordinator.reconcile(work.credentialId())).thenThrow(new IllegalStateException());
        try(var worker=new NativeCredentialCleanupWorker(cleanup,provider(()->coordinator))){assertDoesNotThrow(worker::tick);assertDoesNotThrow(worker::tick);}
        verify(cleanup).release(work);verify(cleanup,times(2)).claim();verify(coordinator).reconcile(work.credentialId());verifyNoMoreInteractions(coordinator);
    }
    @Test void failedReleaseRetainsClaimForExpiryAndDoesNotEscapeScheduler(){
        var cleanup=mock(NativeCredentialCleanupStore.class);var coordinator=mock(GatewayCredentialService.class);
        var work=new NativeCredentialCleanupStore.Work("original-credential","original-claim");when(cleanup.claim()).thenReturn(Optional.of(work));doThrow(new IllegalStateException()).when(cleanup).release(work);
        try(var worker=new NativeCredentialCleanupWorker(cleanup,provider(()->coordinator))){assertDoesNotThrow(worker::tick);}
        verify(coordinator).reconcile(work.credentialId());verify(cleanup).release(work);
    }
    @SuppressWarnings("unchecked") private static ObjectProvider<NativeCredentialRuntime> provider(NativeCredentialRuntime runtime){
        var provider=mock(ObjectProvider.class);when(provider.getIfUnique()).thenReturn(runtime);return provider;
    }
}
