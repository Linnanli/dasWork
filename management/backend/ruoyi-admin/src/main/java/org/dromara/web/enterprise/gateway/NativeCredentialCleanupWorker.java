package org.dromara.web.enterprise.gateway;

import jakarta.annotation.PostConstruct;
import jakarta.annotation.PreDestroy;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/** Retries original Key cleanup without requiring the former desktop session to remain logged in. */
@Component
@ConditionalOnProperty(name={"enterprise.enabled","enterprise.ai.native-credential.enabled"},havingValue="true")
public final class NativeCredentialCleanupWorker implements AutoCloseable {
    private final NativeCredentialCleanupStore cleanup;
    private final ObjectProvider<NativeCredentialRuntime> runtimes;
    private final java.util.function.Supplier<NativeSessionKeyCleanupService> sessions;
    private final AtomicBoolean closed=new AtomicBoolean();
    private static final Logger LOG=LoggerFactory.getLogger(NativeCredentialCleanupWorker.class);
    private final ScheduledExecutorService executor=Executors.newSingleThreadScheduledExecutor(r->{
        var thread=new Thread(r,"enterprise-native-credential-cleanup");thread.setDaemon(true);return thread;
    });
    public NativeCredentialCleanupWorker(NativeCredentialCleanupStore cleanup,ObjectProvider<NativeCredentialRuntime> runtimes){this(cleanup,runtimes,()->null);}
    @org.springframework.beans.factory.annotation.Autowired
    public NativeCredentialCleanupWorker(NativeCredentialCleanupStore cleanup,ObjectProvider<NativeCredentialRuntime> runtimes,
        ObjectProvider<NativeSessionKeyCleanupService> sessions){this(cleanup,runtimes,(java.util.function.Supplier<NativeSessionKeyCleanupService>)sessions::getIfAvailable);}
    private NativeCredentialCleanupWorker(NativeCredentialCleanupStore cleanup,ObjectProvider<NativeCredentialRuntime> runtimes,
        java.util.function.Supplier<NativeSessionKeyCleanupService> sessions){this.cleanup=cleanup;this.runtimes=runtimes;this.sessions=sessions;}
    @PostConstruct void start(){if(!closed.get())executor.scheduleWithFixedDelay(this::tick,2,2,TimeUnit.SECONDS);}
    @Override @PreDestroy public void close(){closed.set(true);executor.shutdownNow();}

    public void tick(){
        if(closed.get())return;
        try{legacy();}catch(RuntimeException pending){LOG.warn("Credential cleanup checkpoint=LEGACY code=NATIVE_CREDENTIAL_CLEANUP_PENDING");}
        if(closed.get())return;
        try{var service=sessions.get();if(service!=null)service.tick();}
        catch(RuntimeException pending){LOG.warn("Credential cleanup checkpoint=SESSION code=SESSION_KEY_CLEANUP_PENDING");}
    }
    private void legacy(){
        var runtime=runtimes.getIfUnique();if(runtime==null)return;
        var coordinator=runtime.coordinator();
        var work=cleanup.claim();if(work.isEmpty())return;
        try {coordinator.reconcile(work.get().credentialId());}
        finally {cleanup.release(work.get());}
    }
}
