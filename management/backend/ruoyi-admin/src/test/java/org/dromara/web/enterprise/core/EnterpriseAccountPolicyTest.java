package org.dromara.web.enterprise.core;

import org.dromara.web.enterprise.EnterpriseActor;
import org.dromara.web.enterprise.EnterpriseAuthService;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.EnterpriseStore;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import java.time.Instant;

import static org.junit.jupiter.api.Assertions.*;

@Tag("dev")
class EnterpriseAccountPolicyTest {
    @Test void failedLoginPolicyStartsWaitingAtFiveAndLocksAtTen() {
        assertEquals(0, EnterpriseAuthService.failureDelay(4));
        assertEquals(1, EnterpriseAuthService.failureDelay(5));
        assertEquals(16, EnterpriseAuthService.failureDelay(9));
        assertEquals(900, EnterpriseAuthService.failureDelay(10));
        assertEquals(900, EnterpriseAuthService.failureDelay(100));
    }

    @Test void normalSessionExpiresExactlyAtIdleAndAbsoluteBoundaries() {
        Instant issued = Instant.parse("2026-10-08T00:00:00Z");
        Instant expires = issued.plusSeconds(8 * 3600);
        assertTrue(EnterpriseSessions.validTime(issued.plusSeconds(1799), expires, issued, EnterpriseActor.NORMAL));
        assertFalse(EnterpriseSessions.validTime(issued.plusSeconds(1800), expires, issued, EnterpriseActor.NORMAL));
        assertFalse(EnterpriseSessions.validTime(expires, expires, expires.minusSeconds(1), EnterpriseActor.NORMAL));
    }

    @Test void restrictedPasswordSessionHasNoIndependentIdleTimeout() {
        Instant issued = Instant.parse("2026-10-08T00:00:00Z");
        Instant expires = issued.plusSeconds(72 * 3600);
        assertTrue(EnterpriseSessions.validTime(expires.minusSeconds(1), expires, issued, EnterpriseActor.CHANGE_PASSWORD));
        assertFalse(EnterpriseSessions.validTime(expires, expires, issued, EnterpriseActor.CHANGE_PASSWORD));
    }

    @Test void pendingAdministratorCannotUseAdministratorWrites() {
        EnterpriseActor actor = new EnterpriseActor(1, "admin", EnterpriseActor.ADMIN, EnterpriseActor.CHANGE_PASSWORD, 1);
        EnterpriseException failure = assertThrows(EnterpriseException.class, actor::requireEnterpriseAdmin);
        assertEquals(403, failure.status());
    }

    @Test void accountsAreCaseInsensitiveAndNamesNeedNotBeUnique() {
        assertEquals("staff.001", EnterpriseAuthService.login("STAFF.001"));
        assertThrows(EnterpriseException.class, () -> EnterpriseAuthService.login("bad@account"));
        assertThrows(EnterpriseException.class, () -> EnterpriseAuthService.login("abc"));
        assertEquals("张三", EnterpriseAuthService.name(" 张三 "));
    }

    @Test void ownPasswordCommandCanBeQueriedWithoutBusinessPermission() {
        EnterpriseActor pending = new EnterpriseActor(7, "person7", EnterpriseActor.EMPLOYEE, EnterpriseActor.CHANGE_PASSWORD, 1);
        assertDoesNotThrow(() -> EnterpriseStore.requireCommandResultAccess(pending, 7, "CHANGE_PASSWORD"));
        assertThrows(EnterpriseException.class, () -> EnterpriseStore.requireCommandResultAccess(pending, 8, "CHANGE_PASSWORD"));
    }

    @Test void demotionInvalidatesHistoricalBusinessCommandAccess() {
        EnterpriseActor demoted = new EnterpriseActor(7, "person7", EnterpriseActor.DEPARTMENT_ADMIN, EnterpriseActor.NORMAL, 2);
        assertThrows(EnterpriseException.class, () -> EnterpriseStore.requireCommandResultAccess(demoted, 7, "UPDATE_PERSON"));
        assertDoesNotThrow(() -> EnterpriseStore.requireCommandResultAccess(demoted, 7, "CHANGE_PASSWORD"));
    }
}
