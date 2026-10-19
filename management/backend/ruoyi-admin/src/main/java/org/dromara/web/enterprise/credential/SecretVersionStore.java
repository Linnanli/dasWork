package org.dromara.web.enterprise.credential;

import java.nio.file.Path;
import java.util.List;
import java.util.Set;

/** Dedicated persistent secret boundary. No method returns secret material to ordinary services. */
public interface SecretVersionStore {
    enum Action { KEEP, REPLACE, DELETE }
    enum Mutation { REPLACE, DELETE_FIELDS }
    enum State { STAGED, DESTROYED }
    record Field(String field, Action action, String value) {
        @Override public String toString() { return "Field[" + field + "," + action + ",value=<redacted>]"; }
    }
    record Base(String secretRef, long credentialVersion) { }
    record Request(long instanceId, long actorId, String commandId, long providerId, Base base,
                   long credentialVersion, Mutation mutation, List<Field> fields) {
        @Override public String toString() { return "SecretRequest[commandId=" + commandId + ",fields=<redacted>]"; }
    }
    record Fingerprint(String hash, String keyId, String algorithm, String canonicalVersion) { }
    record Metadata(long instanceId, long actorId, String commandId, long providerId, Long baseCredentialVersion,
                    long credentialVersion, String secretRef, Fingerprint fingerprint, List<String> fieldNames,
                    State state, String createdAt, String destroyedAt, String destructionId) { }
    /** The domain must persist its no-new-references tombstone before issuing this permit. */
    record DestroyPermit(String secretRef, long providerId, long credentialVersion, String destructionId) { }
    record Inventory(List<Metadata> records, String nextCursor) { }
    /** Issued only after PG proves this original claim has never been bound/accepted or reserved for destruction. */
    record UnboundClaim(Metadata metadata) { }
    /** Restore is offline; a committed PG reference census must supply all destroyed references. */
    record RestoreAuthority(String backupId, Set<String> destroyedRefs) { }
    /** Durable PG maintenance ownership, issued while draining the physical volume lock. */
    record Maintenance(String id, String volumeId) { }

    /** Reads and verifies the original stamp, or computes a candidate without staging a new snapshot. */
    Metadata prepare(Request request);
    /** Atomic durable staging; the winner's original reference, version and stamp are returned on retransmission. */
    Metadata stage(Request request);
    /** Only-claim recovery keeps its original fingerprint/version; never use this to recreate accepted or unknown material. */
    Metadata prepareClaimed(Request request, UnboundClaim claim);
    Metadata stageClaimed(Request request, UnboundClaim claim);
    /** Verifies persisted history without reading/recreating material; accepted retransmission still verifies the outer command separately. */
    void verifyClaim(Request request, Metadata original);
    /** Reads only authenticated metadata, including a tombstone; missing content remains distinguishable from destruction. */
    Metadata inspect(String secretRef);
    /** Confirms the exact owner/version and authenticated persistent content. Never resolves latest. */
    boolean confirm(String secretRef, long providerId, long credentialVersion);
    /** Idempotent destruction keeps immutable retransmission evidence and removes the live secret content. */
    Metadata destroy(DestroyPermit permit);
    /** Bounded recovery scan. Age alone never authorizes destruction. */
    Inventory inventory(String cursor, int limit);
    boolean ready();
    /** Creates a sealed, authenticated backup. Encryption keys are provisioned and backed up separately. */
    String backup(Path destination);
    /** Merges immutable records; requires matching backup identity and retains every local/PG tombstone. */
    void restore(Path source, RestoreAuthority authority);
}
