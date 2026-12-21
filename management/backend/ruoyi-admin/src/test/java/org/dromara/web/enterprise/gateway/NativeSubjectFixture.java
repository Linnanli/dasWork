package org.dromara.web.enterprise.gateway;

import java.math.BigDecimal;
import org.dromara.web.enterprise.EnterpriseStore;
import org.dromara.web.enterprise.gateway.NativeSubjectService.Mapping;
import org.dromara.web.enterprise.gateway.NativeV1Contracts.Subject;

/** Existing business IDs and historical budget values for isolated subsystem tests. */
public final class NativeSubjectFixture {
    private NativeSubjectFixture() {}

    public static Mapping pending(EnterpriseStore store, NativeSubjectService subjects, Subject type, long id, BigDecimal limit) {
        return store.tx(() -> {
            store.lockInstance();
            String organization = type == Subject.ORGANIZATION ? null : subjects.verified(Subject.ORGANIZATION, 1).nativeId();
            return subjects.insert(type, id, null, organization, limit);
        });
    }

    public static Mapping ready(EnterpriseStore store, NativeSubjectService subjects, Subject type, long id, BigDecimal limit) {
        var mapping = pending(store, subjects, type, id, limit);
        subjects.synchronize(mapping, ignored -> {});
        return store.tx(() -> {
            store.lockInstance();
            subjects.publish(mapping);
            return subjects.verified(type, id);
        });
    }
}
