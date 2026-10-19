package org.dromara.web.enterprise;

import org.dromara.common.core.constant.CacheNames;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.cache.concurrent.ConcurrentMapCacheManager;
import org.springframework.cache.transaction.TransactionAwareCacheManagerProxy;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.support.AbstractPlatformTransactionManager;
import org.springframework.transaction.support.DefaultTransactionStatus;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.test.util.ReflectionTestUtils;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.mock;

/** Regression: clearing a transaction-aware cache inside afterCommit must not defer a second time. */
@Tag("dev")
class EnterpriseTemplateCacheTest {
    @Test
    void departmentCacheClearsAfterCommitAndSurvivesRollback() {
        var caches = new ConcurrentMapCacheManager(CacheNames.SYS_DEPT, CacheNames.SYS_DEPT_AND_CHILD);
        var cache = caches.getCache(CacheNames.SYS_DEPT);
        var manager = new AbstractPlatformTransactionManager() {
            @Override protected Object doGetTransaction() { return new Object(); }
            @Override protected void doBegin(Object transaction, TransactionDefinition definition) { }
            @Override protected void doCommit(DefaultTransactionStatus status) { }
            @Override protected void doRollback(DefaultTransactionStatus status) { }
        };
        var store = new EnterpriseStore(mock(JdbcTemplate.class), manager, mock(org.dromara.web.enterprise.command.CommandDigest.class));
        store.setTemplateCacheManager(new TransactionAwareCacheManagerProxy(caches));
        cache.put(9L, "old");
        store.tx(() -> {
            ReflectionTestUtils.invokeMethod(store, "invalidateTemplateCaches", "DEPARTMENT", 9L);
            assertNotNull(cache.get(9L));
            return null;
        });
        assertNull(cache.get(9L));
        cache.put(9L, "current");
        assertThrows(IllegalStateException.class, () -> store.tx(() -> {
            ReflectionTestUtils.invokeMethod(store, "invalidateTemplateCaches", "DEPARTMENT", 9L);
            throw new IllegalStateException("rollback");
        }));
        assertEquals("current", cache.get(9L).get());
    }
}
