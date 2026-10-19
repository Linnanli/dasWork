package org.dromara.web.enterprise.execution;

import org.dromara.web.enterprise.EnterpriseStore;
import org.dromara.web.enterprise.integration.AiJson;

/** Internal component evidence only; this test helper is absent from the production artifact and supplies no trusted qualification bean. */
public final class DesktopCredentialCleanupFixture {
    private DesktopCredentialCleanupFixture() { }
    public static void prepareCommit(EnterpriseStore store,AiJson json,DesktopGenerationProof.Intent input,ExecutionRuntimeQualification.Evidence evidence) {
        new DesktopGenerationPreparationService(store,new TaskExecutionLimitService(store,"3","120","2"),json).prepareCommit(input,evidence);
    }
}
