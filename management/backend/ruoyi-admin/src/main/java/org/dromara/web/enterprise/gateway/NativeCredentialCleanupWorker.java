package org.dromara.web.enterprise.gateway;

import jakarta.annotation.PostConstruct;
import jakarta.annotation.PreDestroy;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;

/** Retries original Key cleanup without requiring the former desktop session to remain logged in. */
@Component
@ConditionalOnProperty(name={"enterprise.enabled","enterprise.ai.native-credential.enabled"},havingValue="true")
public final class NativeCredentialCleanupWorker implements AutoCloseable {
    private final NativeCredentialCleanupStore cleanup;
    private final ObjectProvider<NativeCredentialRuntime> runtimes;
    private final ScheduledExecutorService executor=Executors.newSingleThreadScheduledExecutor(r->{
        var thread=new Thread(r,"enterprise-native-credential-cleanup");thread.setDaemon(true);return thread;
    });
    public NativeCredentialCleanupWorker(NativeCredentialCleanupStore cleanup,ObjectProvider<NativeCredentialRuntime> runtimes){this.cleanup=cleanup;this.runtimes=runtimes;}
    @PostConstruct void start(){executor.scheduleWithFixedDelay(this::tick,2,2,TimeUnit.SECONDS);}
    @Override @PreDestroy public void close(){executor.shutdownNow();}

    public void tick(){
        try {
            var runtime=runtimes.getIfUnique();if(runtime==null)return;
            var coordinator=runtime.coordinator();
            var work=cleanup.claim();if(work.isEmpty())return;
            try {coordinator.reconcile(work.get().credentialId());}
            finally {cleanup.release(work.get());}
        }catch(RuntimeException pending){/* Dependencies and interrupted cleanup cannot stop this daemon or ordinary chat. */}
    }
}
