package org.dromara.web.enterprise.execution;

import org.dromara.web.enterprise.EnterpriseException;
import org.junit.jupiter.api.Test;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import java.time.Instant;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;

/** Port validation only; these isolated callbacks are never registered as production qualification sources. */
class ExecutionRuntimeQualificationGateTest {
    private final ExecutionRuntimeQualification.Scope scope=new ExecutionRuntimeQualification.Scope("enterprise",42,3,"session","instance","a".repeat(64),Instant.parse("2026-10-13T06:00:00Z"));
    @Test void absentOrAmbiguousSourcesRemainClosedAndRequireOriginalTransaction() {
        assertThrows(IllegalStateException.class,()->new ExecutionRuntimeQualificationGate(List.of()).require(scope));
        transaction(()-> {
            assertEquals("RUNTIME_NOT_QUALIFIED",assertThrows(EnterpriseException.class,()->new ExecutionRuntimeQualificationGate(List.of()).require(scope)).code());
            ExecutionRuntimeQualification never=s->{throw new AssertionError("Ambiguous sources cannot be consulted");};
            assertEquals("RUNTIME_QUALIFICATION_UNAVAILABLE",assertThrows(EnterpriseException.class,()->new ExecutionRuntimeQualificationGate(List.of(never,never)).require(scope)).code());
        });
    }
    @Test void emptyNullFailedOrMismatchedLocalEvidenceNeverQualifies() {
        transaction(()-> {
            assertEquals("RUNTIME_NOT_QUALIFIED",assertThrows(EnterpriseException.class,()->new ExecutionRuntimeQualificationGate(List.of(s->Optional.empty())).require(scope)).code());
            for(ExecutionRuntimeQualification source:List.<ExecutionRuntimeQualification>of(s->null,s->{throw new IllegalStateException("private source detail");},
                s->Optional.of(new ExecutionRuntimeQualification.Evidence("ref","1","foreign",42,3,"session","instance","a".repeat(64),s.asOf(),s.asOf().plusSeconds(300))))) {
                var error=assertThrows(EnterpriseException.class,()->new ExecutionRuntimeQualificationGate(List.of(source)).require(scope));
                assertEquals("RUNTIME_QUALIFICATION_UNAVAILABLE",error.code());assertFalse(error.getMessage().contains("private"));
            }
        });
    }
    private void transaction(Runnable work){TransactionSynchronizationManager.setActualTransactionActive(true);try{work.run();}finally{TransactionSynchronizationManager.setActualTransactionActive(false);}}
}
