package org.dromara.web.enterprise.execution;

import org.dromara.web.enterprise.EnterpriseException;
import org.junit.jupiter.api.Test;
import java.util.UUID;
import static org.junit.jupiter.api.Assertions.*;

class TaskExecutionLimitServiceTest {
    @Test void missingAllPolicyValuesIsNotAnImplicitExecutionDefault() {
        assertTrue(HistoricalTaskExecutionLimitFixture.parse("","","").isEmpty());
    }
    @Test void freezesCanonicalTaskWidePolicyWithoutClientOrSessionInputs() {
        var limits=HistoricalTaskExecutionLimitFixture.parse("3","120","2").orElseThrow();
        assertEquals(3,limits.maxCalls());assertEquals(120000,limits.maxActiveMillis());assertEquals(2,limits.maxConsecutiveFailures());
        assertEquals(limits,HistoricalTaskExecutionLimitFixture.parse("3","120","2").orElseThrow());
        assertNotEquals(limits.policyRef(),HistoricalTaskExecutionLimitFixture.parse("3","121","2").orElseThrow().policyRef());
    }
    @Test void partialPolicyInvalidPrecisionAndOverflowNeverBecomeDefaults() {
        for(String[] values:new String[][]{{"3","","2"},{"0","120","2"},{"03","120","2"},{"3"," 120","2"},{"3","1.2","2"},{"3","9223372036854775807","2"},{"9223372036854775808","120","2"},{"3","120","0"}}) {
            var error=assertThrows(EnterpriseException.class,()->HistoricalTaskExecutionLimitFixture.parse(values[0],values[1],values[2]));assertEquals("TASK_LIMIT_POLICY_UNAVAILABLE",error.code());
        }
    }
    @Test void mutationAndCurrentAuthorityChecksRequireOriginalShortTransaction() {
        var service=new HistoricalTaskExecutionLimitFixture(null,"","","");String id=UUID.randomUUID().toString();
        assertThrows(IllegalStateException.class,()->service.freezeConfigured(id));
        assertThrows(IllegalStateException.class,()->service.snapshotCommit(id));
        assertThrows(IllegalStateException.class,()->service.requireNativeHoldCommit(id,1));
        assertThrows(IllegalStateException.class,()->service.requireNativeDispatchCommit(id));
        assertThrows(IllegalStateException.class,()->service.readActiveDeadlineCommit(id,1,"thread","policy",java.time.Instant.now()));
    }
}
