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
    private final java.util.function.Supplier<NativeCatalogManagement> catalog;
    private final AtomicBoolean closed=new AtomicBoolean();
    private final ScheduledExecutorService executor=Executors.newSingleThreadScheduledExecutor(r->{
        var thread=new Thread(r,"enterprise-native-permission-calculation");thread.setDaemon(true);return thread;
    });
    public NativeModelPermissionWorker(NativeModelPermissionService service){this(service,()->null);}
    public NativeModelPermissionWorker(NativeModelPermissionService service,ObjectProvider<NativeSessionAccessService> sessionAccess){
        this(service,sessionAccess::getIfAvailable,()->null);
    }
    @org.springframework.beans.factory.annotation.Autowired
    public NativeModelPermissionWorker(NativeModelPermissionService service,ObjectProvider<NativeSessionAccessService> sessionAccess,
                                       ObjectProvider<NativeCatalogManagement> catalog){
        this(service,sessionAccess::getIfAvailable,catalog::getIfAvailable);
    }
    NativeModelPermissionWorker(NativeModelPermissionService service,java.util.function.Supplier<NativeSessionAccessService> sessionAccess){
        this(service,sessionAccess,()->null);
    }
    private NativeModelPermissionWorker(NativeModelPermissionService service,java.util.function.Supplier<NativeSessionAccessService> sessionAccess,
                                        java.util.function.Supplier<NativeCatalogManagement> catalog){
        this.service=service;this.sessionAccess=sessionAccess;this.catalog=catalog;
    }
    @PostConstruct void start(){if(!closed.get())executor.scheduleWithFixedDelay(this::tick,2,2,TimeUnit.SECONDS);}
    public void tick(){
        if(closed.get())return;
        try { var managed = catalog.get(); if (managed != null) managed.observe(); }
        catch (RuntimeException failure) { log("CATALOG_OBSERVATION",failure); }
        try{service.calculatePending();}
        catch(RuntimeException failure){log("CALCULATE",failure);return;}
        if(closed.get())return;
        try{var access=sessionAccess.get();if(access!=null)access.firstAttempt();}
        catch(RuntimeException failure){log("FIRST_ATTEMPT",failure);}
    }
    private static void log(String checkpoint,RuntimeException failure){
        Throwable cause = org.springframework.core.NestedExceptionUtils.getMostSpecificCause(failure);
        LOG.warn("Native permission checkpoint={} code={} cause={} sqlState={}", checkpoint,
            failure instanceof EnterpriseException known ? known.code() : "NATIVE_PERMISSION_INTERNAL_ERROR",
            cause.getClass().getSimpleName(), cause instanceof java.sql.SQLException sql ? sql.getSQLState() : null);
    }
    @Override @PreDestroy public void close(){closed.set(true);executor.shutdownNow();}
}
