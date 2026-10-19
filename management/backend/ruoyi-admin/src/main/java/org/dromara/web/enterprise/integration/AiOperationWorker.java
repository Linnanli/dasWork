package org.dromara.web.enterprise.integration;

import jakarta.annotation.PostConstruct;
import jakarta.annotation.PreDestroy;
import org.dromara.web.enterprise.EnterpriseException;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;
import org.springframework.context.annotation.Profile;

import java.util.UUID;
import java.util.concurrent.*;
import static org.dromara.web.enterprise.integration.AiContracts.*;

/** Persistent outbox driver. A dedicated daemon isolates integration failures from ordinary chat/admin traffic. */
@Component
@Profile("!secret-maintenance")
@ConditionalOnProperty(name = "enterprise.enabled", havingValue = "true")
public class AiOperationWorker implements AutoCloseable {
    private final AiOperationService operations;
    private final UUID workerId = UUID.randomUUID();
    private final ScheduledExecutorService executor = Executors.newSingleThreadScheduledExecutor(r -> {
        Thread thread = new Thread(r, "enterprise-ai-operation"); thread.setDaemon(true); return thread;
    });
    private final ScheduledExecutorService heartbeat = Executors.newSingleThreadScheduledExecutor(r -> {
        Thread thread = new Thread(r, "enterprise-ai-operation-lease"); thread.setDaemon(true); return thread;
    });
    public AiOperationWorker(AiOperationService operations) { this.operations = operations; }
    @PostConstruct void start() { executor.scheduleWithFixedDelay(this::tick, 2, 2, TimeUnit.SECONDS); }
    @Override @PreDestroy public void close() { executor.shutdownNow(); heartbeat.shutdownNow(); }
    public void tick() {
        try { operations.claim(workerId).ifPresent(this::process); }
        catch (RuntimeException ignored) { /* A failed dependency cannot kill the scheduler or expose its error body. */ }
    }
    public void process(AiOperationService.Work work) {
        var handler = operations.findHandler(work.operation().kind(), work.operation().executionBackend());
        if (handler.isEmpty()) { operations.interrupted(work, "WORKER_UNAVAILABLE", true); return; }
        var lease = new AiOperationHandler.LeaseControl() {
            public void requireCurrent() { operations.requireLease(work); }
            public boolean renew() { return operations.renew(work); }
        };
        ScheduledFuture<?> renewal = heartbeat.scheduleWithFixedDelay(() -> {
            try { lease.renew(); } catch (RuntimeException ignored) { }
        }, 10, 10, TimeUnit.SECONDS);
        try {
            lease.requireCurrent();
            if (handler.get().requiresOrigin(work)) operations.requireOrigin(work);
            var transition = handler.get().perform(work, lease);
            operations.finish(work, transition, () -> handler.get().commit(work, transition));
        } catch (EnterpriseException failure) {
            boolean revoked = failure.status() == 401 || failure.status() == 403;
            operations.interrupted(work, revoked ? "ORIGIN_AUTHORIZATION_REVOKED" : "DEPENDENCY_RESULT_UNKNOWN", revoked);
        } catch (RuntimeException failure) {
            operations.interrupted(work, "DEPENDENCY_RESULT_UNKNOWN", false);
        } finally { renewal.cancel(false); }
    }
}
