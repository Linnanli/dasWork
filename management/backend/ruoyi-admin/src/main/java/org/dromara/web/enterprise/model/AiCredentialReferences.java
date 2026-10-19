package org.dromara.web.enterprise.model;

/** T06's local metadata boundary. No secret values or store paths are returned to the catalog. */
public interface AiCredentialReferences {
    void requireMappingReference(long providerId, long credentialVersion);
    AiCatalogContracts.CredentialSummary summary(long providerId, Long credentialVersion);
}
