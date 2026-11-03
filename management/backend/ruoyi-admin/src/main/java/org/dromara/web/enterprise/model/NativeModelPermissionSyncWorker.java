package org.dromara.web.enterprise.model;

import jakarta.annotation.PostConstruct;
import jakarta.annotation.PreDestroy;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;

/** Bounded durable synchronization driver, independent from model requests and desktop inference. */
@Component @ConditionalOnProperty(name={"enterprise.enabled","enterprise.ai.native-management.enabled"},havingValue="true")
public class NativeModelPermissionSyncWorker implements AutoCloseable {
    private final NativeModelPermissionSyncService service;private final NativeModelPermissionEffectivenessService effectiveness;
    private enum Mode { LEGACY, SESSION }
    private final Mode mode;
    private final ScheduledExecutorService executor=Executors.newSingleThreadScheduledExecutor(r->{var thread=new Thread(r,"enterprise-native-permission-sync");thread.setDaemon(true);return thread;});
    private final ScheduledExecutorService observations;private final int observationConcurrency;
    private final AtomicBoolean started=new AtomicBoolean(),closed=new AtomicBoolean();
    public NativeModelPermissionSyncWorker(NativeModelPermissionSyncService service){this(service,null,4);}
    public NativeModelPermissionSyncWorker(NativeModelPermissionSyncService service,NativeModelPermissionEffectivenessService effectiveness){this(service,effectiveness,4);}
    public NativeModelPermissionSyncWorker(NativeModelPermissionSyncService service,NativeModelPermissionEffectivenessService effectiveness,
        int observationConcurrency){this(service,effectiveness,observationConcurrency,"");}
    @org.springframework.beans.factory.annotation.Autowired
    public NativeModelPermissionSyncWorker(NativeModelPermissionSyncService service,NativeModelPermissionEffectivenessService effectiveness,
        @org.springframework.beans.factory.annotation.Value("${enterprise.ai.native-management.permission-observation-concurrency:4}") int observationConcurrency,
        @org.springframework.beans.factory.annotation.Value("${enterprise.ai.native-credential.request-admission-profile:}") String profile){
        if(observationConcurrency<1 || observationConcurrency>16)throw new IllegalArgumentException("Permission observation concurrency must be between 1 and 16");
        this.service=service;this.effectiveness=effectiveness;this.observationConcurrency=observationConcurrency;
        mode=org.dromara.web.enterprise.gateway.NativeSessionAdmissionService.CONTRACT.equals(profile)?Mode.SESSION:Mode.LEGACY;
        var sequence=new AtomicInteger();
        observations=Executors.newScheduledThreadPool(observationConcurrency,r->{var thread=new Thread(r,"enterprise-native-permission-observation-"+sequence.incrementAndGet());thread.setDaemon(true);return thread;});
    }
    @PostConstruct void start(){
        if(closed.get() || !started.compareAndSet(false,true))return;
        executor.scheduleWithFixedDelay(this::synchronize,2,2,TimeUnit.SECONDS);
        // A fixed number of recurring jobs, with no per-department queue. PG owns selection and attempt exclusion.
        if(effectiveness!=null)for(int i=0;i<observationConcurrency;i++)
            observations.scheduleWithFixedDelay(this::observe,2000,250,TimeUnit.MILLISECONDS);
    }
    /** Explicit single-step driver. Managed scheduling keeps native writes separate from slow read-only observations. */
    public void tick(){
        synchronize();observe();
    }
    private void synchronize(){
        if(closed.get())return;
        try{if(mode==Mode.SESSION)service.observeOriginal();else service.tick();}catch(RuntimeException ignored){/* Original durable claims survive; no error body or implicit resend. */}
    }
    private void observe(){
        if(closed.get())return;
        if(effectiveness!=null)try{effectiveness.tick();}catch(RuntimeException ignored){/* No fresh evidence grants no new Key use. */}
    }
    @Override @PreDestroy public void close(){closed.set(true);executor.shutdownNow();observations.shutdownNow();}
}
