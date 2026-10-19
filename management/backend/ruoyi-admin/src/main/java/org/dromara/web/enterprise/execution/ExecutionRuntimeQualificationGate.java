package org.dromara.web.enterprise.execution;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import java.util.*;
import static org.dromara.web.enterprise.execution.ExecutionRuntimeQualification.*;

/** Possession proof and independently issued runtime qualification remain separate authorities. */
@Service
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class ExecutionRuntimeQualificationGate {
    private final List<ExecutionRuntimeQualification> sources;
    public ExecutionRuntimeQualificationGate(List<ExecutionRuntimeQualification> sources){this.sources=List.copyOf(sources);}
    public Evidence require(Scope scope) {
        if(!TransactionSynchronizationManager.isActualTransactionActive())throw new IllegalStateException("Runtime qualification requires a short transaction");
        if(sources.isEmpty())throw denied();
        if(sources.size()!=1)throw unavailable();
        final Optional<Evidence> result;
        try {result=sources.getFirst().current(scope);}catch(RuntimeException failure){throw unavailable();}
        if(result==null)throw unavailable();
        if(result.isEmpty())throw denied();
        var evidence=result.get();
        try {
            AiJson.version(evidence.version(),false);
            if(evidence.reference()==null||!evidence.reference().matches("[A-Za-z0-9._:/-]{1,256}")
                || !scope.enterpriseId().equals(evidence.enterpriseId()) || scope.actorId()!=evidence.actorId() || scope.authVersion()!=evidence.authVersion()
                || !scope.sessionRef().equals(evidence.sessionRef()) || !scope.executionInstanceId().equals(evidence.executionInstanceId())
                || !scope.keyFingerprint().equals(evidence.keyFingerprint()) || evidence.qualifiedAt()==null || evidence.expiresAt()==null
                || evidence.qualifiedAt().isAfter(scope.asOf()) || !evidence.expiresAt().isAfter(scope.asOf()) || !evidence.expiresAt().isAfter(evidence.qualifiedAt()))throw unavailable();
        }catch(RuntimeException failure){throw unavailable();}
        return evidence;
    }
    private static EnterpriseException denied(){return new EnterpriseException("RUNTIME_NOT_QUALIFIED",409,"执行端尚无独立可信资格");}
    private static EnterpriseException unavailable(){return new EnterpriseException("RUNTIME_QUALIFICATION_UNAVAILABLE",503,"执行端资格证据无法核对");}
}
