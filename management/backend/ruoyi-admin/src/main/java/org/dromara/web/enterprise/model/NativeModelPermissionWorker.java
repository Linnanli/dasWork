package org.dromara.web.enterprise.model;

import jakarta.annotation.PostConstruct;
import jakarta.annotation.PreDestroy;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;
import java.util.concurrent.*;

/** Durable calculation consumer only. Native synchronization must independently prove effectiveness. */
@Component
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public class NativeModelPermissionWorker implements AutoCloseable {
    private final NativeModelPermissionService service;
    private final ScheduledExecutorService executor=Executors.newSingleThreadScheduledExecutor(r->{
        var thread=new Thread(r,"enterprise-native-permission-calculation");thread.setDaemon(true);return thread;
    });
    public NativeModelPermissionWorker(NativeModelPermissionService service){this.service=service;}
    @PostConstruct void start(){executor.scheduleWithFixedDelay(this::tick,2,2,TimeUnit.SECONDS);}
    public void tick(){
        try{service.calculatePending();}
        catch(RuntimeException ignored){/* Leave durable work unacknowledged; dependency failure must not kill the scheduler or expose its body. */}
    }
    @Override @PreDestroy public void close(){executor.shutdownNow();}
}
