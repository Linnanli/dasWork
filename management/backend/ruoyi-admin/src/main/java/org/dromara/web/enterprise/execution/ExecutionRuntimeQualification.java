package org.dromara.web.enterprise.execution;

import java.time.Instant;
import java.util.Optional;

/** Independent, locally committed platform/build evidence. Implementations must not trust Main's declarations or perform network I/O here. */
public interface ExecutionRuntimeQualification {
    record Scope(String enterpriseId,long actorId,long authVersion,String sessionRef,String executionInstanceId,String keyFingerprint,Instant asOf) { }
    record Evidence(String reference,String version,String enterpriseId,long actorId,long authVersion,String sessionRef,String executionInstanceId,
        String keyFingerprint,Instant qualifiedAt,Instant expiresAt) { }
    /** Called under the original Desktop/control transaction. Empty means unqualified; there is deliberately no affirmative default implementation. */
    Optional<Evidence> current(Scope scope);
}
