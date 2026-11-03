package org.dromara.web.enterprise.model;

import jakarta.annotation.PostConstruct;
import jakarta.annotation.PreDestroy;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;
import org.springframework.beans.factory.ObjectProvider;
import org.dromara.web.enterprise.gateway.NativeSessionAccessService;
import org.dromara.web.enterprise.EnterpriseException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicBoolean;

/** Durable calculation and one initial session-Key pass; native effectiveness still requires independent evidence. */
@Component
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public class NativeModelPermissionWorker implements AutoCloseable {
    private final NativeModelPermissionService service;
    private static final Logger LOG=LoggerFactory.getLogger(NativeModelPermissionWorker.class);
    private final java.util.function.Supplier<NativeSessionAccessService> sessionAccess;
    private final AtomicBoolean closed=new AtomicBoolean();
    private final ScheduledExecutorService executor=Executors.newSingleThreadScheduledExecutor(r->{
        var thread=new Thread(r,"enterprise-native-permission-calculation");thread.setDaemon(true);return thread;
    });
    public NativeModelPermissionWorker(NativeModelPermissionService service){this(service,()->null);}
    @org.springframework.beans.factory.annotation.Autowired
    public NativeModelPermissionWorker(NativeModelPermissionService service,ObjectProvider<NativeSessionAccessService> sessionAccess){
        this(service,(java.util.function.Supplier<NativeSessionAccessService>)sessionAccess::getIfAvailable);
    }
    NativeModelPermissionWorker(NativeModelPermissionService service,java.util.function.Supplier<NativeSessionAccessService> sessionAccess){
        this.service=service;this.sessionAccess=sessionAccess;
    }
    @PostConstruct void start(){if(!closed.get())executor.scheduleWithFixedDelay(this::tick,2,2,TimeUnit.SECONDS);}
    public void tick(){
        if(closed.get())return;
        try{service.calculatePending();}
        catch(RuntimeException failure){log("CALCULATE",failure);return;}
        if(closed.get())return;
        try{var access=sessionAccess.get();if(access!=null)access.firstAttempt();}
        catch(RuntimeException failure){log("FIRST_ATTEMPT",failure);}
    }
    private static void log(String checkpoint,RuntimeException failure){
        LOG.warn("Native permission checkpoint={} code={}",checkpoint,failure instanceof EnterpriseException known?known.code():"NATIVE_PERMISSION_INTERNAL_ERROR");
    }
    @Override @PreDestroy public void close(){closed.set(true);executor.shutdownNow();}
}
