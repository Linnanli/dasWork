package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.gateway.NativeV1Contracts;

/** Historical request payload only. New commands use current configuration; legacy producers have exited. */
public final class NativeModelActivationService {
    public record Request(String contractVersion,NativeV1Contracts.ExecutionBackend executionBackend,String commandId,String reason,
        String expectedVersion,String modelRevision,String priceRevision,String checkId,String previewId) { }
    private NativeModelActivationService() { }
}
