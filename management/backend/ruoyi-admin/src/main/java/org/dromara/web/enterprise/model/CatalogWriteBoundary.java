package org.dromara.web.enterprise.model;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

import java.util.concurrent.locks.ReentrantLock;
import java.util.function.Supplier;

/** Serializes catalog changes and observations without holding a JDBC transaction during gateway calls. */
@Component
@ConditionalOnProperty(name = "enterprise.enabled", havingValue = "true")
public class CatalogWriteBoundary {
    private final ReentrantLock lock = new ReentrantLock(true);

    <T> T write(Supplier<T> action) {
        lock.lock();
        try { return action.get(); }
        finally { lock.unlock(); }
    }

    void observe(Runnable action) {
        if (!lock.tryLock()) return;
        try { action.run(); }
        finally { lock.unlock(); }
    }
}
