package org.dromara.web.enterprise.execution;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseStore;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import java.time.Instant;
import java.util.Map;
import java.util.Objects;
import static org.dromara.web.enterprise.execution.ExecutionRuntimeQualification.*;

/** Server-owned admission scope. Main possession/business authority never becomes independent process evidence.
 * Callers must still verify the live session, signed intent, task, catalog, Key and budget before dispatch. */
@Service
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class ExecutionAdmissionPolicy {
    public enum Profile { TRUSTED_MAIN_V1, INDEPENDENT_RUNTIME_V1 }
    public record Admission(Profile profile,Scope scope,Instant checkedAt,Instant expiresAt,Evidence evidence) {
        static Admission independent(Evidence e) {
            return new Admission(Profile.INDEPENDENT_RUNTIME_V1,new Scope(e.enterpriseId(),e.actorId(),e.authVersion(),e.sessionRef(),
                e.executionInstanceId(),e.keyFingerprint(),e.qualifiedAt()),e.qualifiedAt(),e.expiresAt(),e);
        }
    }
    private final ExecutionRuntimeQualificationGate qualification;
    private final Profile profile;
    public ExecutionAdmissionPolicy(ExecutionRuntimeQualificationGate qualification,
        @Value("${enterprise.ai.execution.admission-profile:TRUSTED_MAIN_V1}") String profile) {
        this.qualification=Objects.requireNonNull(qualification);this.profile=Profile.valueOf(profile);
    }
    public Admission prepare(Scope scope,Instant identityExpiresAt) {
        transaction();
        if(scope==null||scope.asOf()==null||identityExpiresAt==null||!identityExpiresAt.isAfter(scope.asOf()))throw unavailable();
        if(profile==Profile.INDEPENDENT_RUNTIME_V1)return Admission.independent(qualification.require(scope));
        return new Admission(profile,scope,scope.asOf(),identityExpiresAt,null);
    }
    /** Recheck the frozen profile and exact current scope. A policy switch cannot upgrade an old preparation. */
    public void requireCurrent(Scope scope,Map<String,Object> original) {
        transaction();
        if(!profile.name().equals(original.get("admission_profile"))
            ||!scope.enterpriseId().equals(original.get("runtime_enterprise_id").toString())
            ||scope.actorId()!=EnterpriseStore.number(original.get("runtime_actor_id"))
            ||scope.authVersion()!=EnterpriseStore.number(original.get("runtime_auth_version"))
            ||!scope.sessionRef().equals(original.get("runtime_session_ref").toString())
            ||!scope.executionInstanceId().equals(original.get("runtime_execution_instance_id").toString())
            ||!scope.keyFingerprint().equals(original.get("runtime_key_fingerprint"))
            ||!EnterpriseStore.instant(original.get("runtime_expires_at")).isAfter(scope.asOf()))throw unavailable();
        if(profile==Profile.TRUSTED_MAIN_V1) {
            if(original.get("runtime_reference")!=null||original.get("runtime_version")!=null||original.get("runtime_qualified_at")!=null
                ||original.get("business_checked_at")==null||EnterpriseStore.instant(original.get("business_checked_at")).isAfter(scope.asOf()))throw unavailable();
            return;
        }
        var e=qualification.require(scope);
        if(!e.reference().equals(original.get("runtime_reference"))||!e.version().equals(original.get("runtime_version").toString())
            ||!e.qualifiedAt().equals(EnterpriseStore.instant(original.get("runtime_qualified_at")))
            ||!e.expiresAt().equals(EnterpriseStore.instant(original.get("runtime_expires_at"))))throw unavailable();
    }
    private static void transaction(){if(!TransactionSynchronizationManager.isActualTransactionActive())throw new IllegalStateException("Admission policy requires the control owner's transaction");}
    private static EnterpriseException unavailable(){return new EnterpriseException("RUNTIME_QUALIFICATION_UNAVAILABLE",503,"执行准入模式、原准备范围或有效期无法核对");}
}
