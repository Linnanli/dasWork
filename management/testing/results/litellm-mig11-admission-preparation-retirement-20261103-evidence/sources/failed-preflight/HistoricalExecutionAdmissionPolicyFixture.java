package org.dromara.web.enterprise.execution;

import org.dromara.web.enterprise.EnterpriseException;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import java.time.Instant;
import static org.dromara.web.enterprise.execution.ExecutionAdmissionPolicy.*;

/** Historical preparation only. Current production retains checks of original scopes, without creating new ones. */
public final class HistoricalExecutionAdmissionPolicyFixture {
    public record Admission(Profile profile,Scope scope,Instant checkedAt,Instant expiresAt) { }
    public HistoricalExecutionAdmissionPolicyFixture(String profile) {
        Profile.valueOf(profile);
    }
    public Admission prepare(Scope scope,Instant identityExpiresAt) {
        transaction();
        if(scope==null||scope.asOf()==null||identityExpiresAt==null||!identityExpiresAt.isAfter(scope.asOf()))throw unavailable();
        return new Admission(Profile.TRUSTED_MAIN_V1,scope,scope.asOf(),identityExpiresAt);
    }

    private static void transaction(){if(!TransactionSynchronizationManager.isActualTransactionActive())throw new IllegalStateException("Admission policy requires the control owner's transaction");}

    private static EnterpriseException unavailable(){return new EnterpriseException("RUNTIME_QUALIFICATION_UNAVAILABLE",503,"执行准入模式、原准备范围或有效期无法核对");}

}
