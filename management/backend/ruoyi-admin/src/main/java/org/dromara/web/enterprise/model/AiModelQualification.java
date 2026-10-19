package org.dromara.web.enterprise.model;

import java.util.List;

/** T10's local, committed qualification evidence. No network calls or diagnostic results may grant business access. */
public interface AiModelQualification {
    record Binding(String modelId,String revision,String priceRevision,String releaseId,String configDigest,
        String providerId,String providerConfigVersion,String credentialVersion,String providerDisableEpoch,String modelDisableEpoch) { }
    List<String> blockedReasons(Binding binding);
}
