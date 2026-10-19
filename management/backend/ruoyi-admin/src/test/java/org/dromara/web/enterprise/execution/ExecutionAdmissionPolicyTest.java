package org.dromara.web.enterprise.execution;

import org.dromara.web.enterprise.EnterpriseException;
import org.junit.jupiter.api.Test;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import java.time.Instant;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.dromara.web.enterprise.execution.ExecutionRuntimeQualification.*;

class ExecutionAdmissionPolicyTest {
    private final Instant now=Instant.parse("2026-10-16T01:00:00Z");
    private final Scope scope=new Scope("enterprise",42,3,"session","instance","a".repeat(64),now);
    private ExecutionAdmissionPolicy business(){return new ExecutionAdmissionPolicy(new ExecutionRuntimeQualificationGate(List.of(s->{throw new AssertionError("Independent source is deferred");})),"TRUSTED_MAIN_V1");}
    @Test void businessScopeNeverCallsIndependentIssuerOrFabricatesEvidence(){transaction(()->{
        var admission=business().prepare(scope,now.plusSeconds(300));
        assertEquals(ExecutionAdmissionPolicy.Profile.TRUSTED_MAIN_V1,admission.profile());assertNull(admission.evidence());
        assertEquals(scope,admission.scope());assertEquals(now,admission.checkedAt());assertEquals(now.plusSeconds(300),admission.expiresAt());
        assertDoesNotThrow(()->business().requireCurrent(scope,original()));
    });}
    @Test void currentBusinessScopeRejectsProfileScopeExpiryAndFabricatedEvidence(){transaction(()->{
        for(var change:List.of(Map.entry("admission_profile","INDEPENDENT_RUNTIME_V1"),Map.entry("runtime_enterprise_id","foreign"),
            Map.entry("runtime_actor_id",43L),Map.entry("runtime_auth_version",4L),Map.entry("runtime_session_ref","replacement"),
            Map.entry("runtime_execution_instance_id","other"),Map.entry("runtime_key_fingerprint","b".repeat(64)),
            Map.entry("runtime_expires_at",now),Map.entry("business_checked_at",now.plusSeconds(1)),
            Map.entry("runtime_reference","forged"),Map.entry("runtime_version",1L),Map.entry("runtime_qualified_at",now))){
            var original=original();original.put(change.getKey(),change.getValue());
            assertEquals("RUNTIME_QUALIFICATION_UNAVAILABLE",assertThrows(EnterpriseException.class,()->business().requireCurrent(scope,original)).code(),change.getKey());
        }
        assertThrows(EnterpriseException.class,()->business().prepare(scope,now));
    });}
    @Test void independentModeRemainsClosedAndCannotUpgradeBusinessPreparation(){transaction(()->{
        var policy=new ExecutionAdmissionPolicy(new ExecutionRuntimeQualificationGate(List.of()),"INDEPENDENT_RUNTIME_V1");
        assertEquals("RUNTIME_NOT_QUALIFIED",assertThrows(EnterpriseException.class,()->policy.prepare(scope,now.plusSeconds(300))).code());
        assertThrows(EnterpriseException.class,()->policy.requireCurrent(scope,original()));
    });}
    @Test void unknownServerConfigurationAndCallsOutsideTransactionAreRejected(){
        assertThrows(IllegalArgumentException.class,()->new ExecutionAdmissionPolicy(new ExecutionRuntimeQualificationGate(List.of()),"true"));
        assertThrows(IllegalStateException.class,()->business().prepare(scope,now.plusSeconds(300)));
    }
    private Map<String,Object> original(){var result=new HashMap<String,Object>();result.put("admission_profile","TRUSTED_MAIN_V1");result.put("runtime_enterprise_id",scope.enterpriseId());result.put("runtime_actor_id",42L);result.put("runtime_auth_version",3L);result.put("runtime_session_ref",scope.sessionRef());result.put("runtime_execution_instance_id",scope.executionInstanceId());result.put("runtime_key_fingerprint",scope.keyFingerprint());result.put("business_checked_at",now);result.put("runtime_expires_at",now.plusSeconds(300));return result;}
    private void transaction(Runnable work){TransactionSynchronizationManager.setActualTransactionActive(true);try{work.run();}finally{TransactionSynchronizationManager.setActualTransactionActive(false);}}
}
