package org.dromara.web.enterprise.execution;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseStore;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import java.time.Instant;
import java.util.Map;

/** Server-owned admission scope. Main possession/business authority never becomes independent process evidence.
 * Callers must still verify the live session, signed intent, task, catalog, Key and budget before dispatch. */
@Service
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class ExecutionAdmissionPolicy {
    public enum Profile { TRUSTED_MAIN_V1 }
    public record Scope(String enterpriseId,long actorId,long authVersion,String sessionRef,String executionInstanceId,String keyFingerprint,Instant asOf) { }
    public record Admission(Profile profile,Scope scope,Instant checkedAt,Instant expiresAt) { }
    /** Reject obsolete configuration rather than silently changing an installation's trust boundary. */
    public ExecutionAdmissionPolicy(@Value("${enterprise.ai.execution.admission-profile:TRUSTED_MAIN_V1}") String profile) {
        Profile.valueOf(profile);
    }
    public Admission prepare(Scope scope,Instant identityExpiresAt) {
        transaction();
        if(scope==null||scope.asOf()==null||identityExpiresAt==null||!identityExpiresAt.isAfter(scope.asOf()))throw unavailable();
        return new Admission(Profile.TRUSTED_MAIN_V1,scope,scope.asOf(),identityExpiresAt);
    }
    /** Recheck the frozen business scope. Obsolete preparations are never upgraded. */
    public void requireCurrent(Scope scope,Map<String,Object> original) {
        transaction();
        if(!Profile.TRUSTED_MAIN_V1.name().equals(original.get("admission_profile"))
            ||!scope.enterpriseId().equals(original.get("runtime_enterprise_id").toString())
            ||scope.actorId()!=EnterpriseStore.number(original.get("runtime_actor_id"))
            ||scope.authVersion()!=EnterpriseStore.number(original.get("runtime_auth_version"))
            ||!scope.sessionRef().equals(original.get("runtime_session_ref").toString())
            ||!scope.executionInstanceId().equals(original.get("runtime_execution_instance_id").toString())
            ||!scope.keyFingerprint().equals(original.get("runtime_key_fingerprint"))
            ||!EnterpriseStore.instant(original.get("runtime_expires_at")).isAfter(scope.asOf()))throw unavailable();
        if(original.get("runtime_reference")!=null||original.get("runtime_version")!=null||original.get("runtime_qualified_at")!=null
            ||original.get("business_checked_at")==null||EnterpriseStore.instant(original.get("business_checked_at")).isAfter(scope.asOf()))throw unavailable();
    }
    private static void transaction(){if(!TransactionSynchronizationManager.isActualTransactionActive())throw new IllegalStateException("Admission policy requires the control owner's transaction");}
    private static EnterpriseException unavailable(){return new EnterpriseException("RUNTIME_QUALIFICATION_UNAVAILABLE",503,"执行准入模式、原准备范围或有效期无法核对");}
}
