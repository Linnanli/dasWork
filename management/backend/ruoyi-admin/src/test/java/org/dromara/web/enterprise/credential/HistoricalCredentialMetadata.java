package org.dromara.web.enterprise.credential;

import java.util.List;

/** Test metadata for immutable migration/reference regressions. No production secret storage or I/O API. */
public final class HistoricalCredentialMetadata {
    private HistoricalCredentialMetadata() { }
    public enum State { STAGED, DESTROYED }
    public record Fingerprint(String hash, String keyId, String algorithm, String canonicalVersion) { }
    public record Metadata(long instanceId, long actorId, String commandId, long providerId, Long baseCredentialVersion,
                           long credentialVersion, String secretRef, Fingerprint fingerprint, List<String> fieldNames,
                           State state, String createdAt, String destroyedAt, String destructionId) { }
    public record DestroyPermit(String secretRef, long providerId, long credentialVersion, String destructionId) { }
    public record UnboundClaim(Metadata metadata) { }
}
