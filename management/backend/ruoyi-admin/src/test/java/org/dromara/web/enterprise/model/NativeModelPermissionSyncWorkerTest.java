package org.dromara.web.enterprise.model;

import org.junit.jupiter.api.Test;
import org.dromara.web.enterprise.EnterpriseStore;
import org.dromara.web.enterprise.gateway.NativeDirectIngressService;
import org.dromara.web.enterprise.gateway.NativeWorkerChannelService;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.jdbc.core.JdbcTemplate;
import java.util.List;
import java.util.function.Supplier;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class NativeModelPermissionSyncWorkerTest {
    @Test void sessionProfileOnlyMaintainsOriginalWritesAndDoesNotStartLegacyAuthorizationUpdates(){
        var writes=mock(NativeModelPermissionSyncService.class);
        try(var worker=new NativeModelPermissionSyncWorker(writes,null,1,"LITELLM_SESSION_ADMISSION_V1")){
            worker.tick();verify(writes).observeOriginal();verify(writes,never()).tick();
        }
    }
    @Test void slowObservationsAreBoundedAndDoNotStopNativeWriteScheduling() throws Exception {
        var writes=mock(NativeModelPermissionSyncService.class);var reads=mock(NativeModelPermissionEffectivenessService.class);
        var entered=new CountDownLatch(4);var exited=new CountDownLatch(4);var secondWrite=new CountDownLatch(2);
        var active=new AtomicInteger();var peak=new AtomicInteger();var calls=new AtomicInteger();
        doAnswer(call->{secondWrite.countDown();return null;}).when(writes).tick();
        doAnswer(call->{
            calls.incrementAndGet();peak.accumulateAndGet(active.incrementAndGet(),Math::max);entered.countDown();
            try{new CountDownLatch(1).await();}catch(InterruptedException interrupted){Thread.currentThread().interrupt();}
            finally{active.decrementAndGet();exited.countDown();}return null;
        }).when(reads).tick();
        var worker=new NativeModelPermissionSyncWorker(writes,reads,4);
        try{
            worker.start();worker.start();assertTrue(entered.await(5,TimeUnit.SECONDS));
            assertTrue(secondWrite.await(5,TimeUnit.SECONDS));assertEquals(4,peak.get());assertEquals(4,calls.get());
        }finally{worker.close();}
        assertTrue(exited.await(2,TimeUnit.SECONDS));assertEquals(0,active.get());
        worker.tick();assertEquals(4,calls.get());
    }
    @Test void aFailedObservationDoesNotKillItsRecurringJob() throws Exception {
        var writes=mock(NativeModelPermissionSyncService.class);var reads=mock(NativeModelPermissionEffectivenessService.class);
        var calls=new AtomicInteger();var recovered=new CountDownLatch(1);
        doAnswer(call->{if(calls.incrementAndGet()==1)throw new IllegalStateException("explicit observation failure");recovered.countDown();return null;}).when(reads).tick();
        try(var worker=new NativeModelPermissionSyncWorker(writes,reads,1)){
            worker.start();assertTrue(recovered.await(5,TimeUnit.SECONDS));assertTrue(calls.get()>=2);
        }
    }
    @Test void invalidConcurrencyCannotStartUnboundedBackgroundWork(){
        var writes=mock(NativeModelPermissionSyncService.class);var reads=mock(NativeModelPermissionEffectivenessService.class);
        for(int concurrency:new int[]{0,-1,17,Integer.MAX_VALUE})assertThrows(IllegalArgumentException.class,()->new NativeModelPermissionSyncWorker(writes,reads,concurrency));
        verifyNoInteractions(writes,reads);
    }
    @Test void closingBeforeStartPreventsAnyWork(){
        var writes=mock(NativeModelPermissionSyncService.class);var reads=mock(NativeModelPermissionEffectivenessService.class);
        var worker=new NativeModelPermissionSyncWorker(writes,reads,4);worker.close();worker.start();worker.tick();verifyNoInteractions(writes,reads);
    }
    @Test void explicitDriverWithoutObservationRetainsOriginalWriteFailureHandling(){
        var writes=mock(NativeModelPermissionSyncService.class);doThrow(new IllegalStateException("explicit unavailable native channel")).when(writes).tick();
        try(var worker=new NativeModelPermissionSyncWorker(writes)){assertDoesNotThrow(worker::tick);verify(writes).tick();}
    }
    @Test void idleObservationJobsShareOneDatabasePollAndResumeAfterTheOriginalInterval() throws Exception {
        var store=mock(EnterpriseStore.class);var jdbc=mock(JdbcTemplate.class);when(store.jdbc()).thenReturn(jdbc);
        when(store.tx(any())).thenAnswer(call->call.<Supplier<Object>>getArgument(0).get());
        when(jdbc.queryForList(anyString())).thenReturn(List.of());
        var ingress=mock(NativeDirectIngressService.class);when(ingress.configured()).thenReturn(true);
        var gate=new NativeModelPermissionEffectivenessService(store,mock(AiJson.class),mock(NativeWorkerChannelService.class),ingress);
        for(int i=0;i<64;i++)gate.tick();verify(jdbc,times(1)).queryForList(anyString());
        Thread.sleep(2100);gate.tick();verify(jdbc,times(2)).queryForList(anyString());
        verify(store,never()).lockInstance();
    }
}
