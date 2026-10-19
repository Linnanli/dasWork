package org.dromara.web.enterprise.credential;

import java.util.List;
import org.dromara.web.enterprise.integration.AiContracts.Accepted;
import org.dromara.web.enterprise.model.AiCatalogContracts.ProviderView;

/** Dedicated write DTOs. Never serialize a secret write request into ordinary command or audit input. */
public final class ProviderCredentialContracts {
    private ProviderCredentialContracts() { }
    public record Replace(String commandId,String reason,String expectedVersion,String baseCredentialVersion,
                          List<SecretVersionStore.Field> fields,String previewId) {
        @Override public String toString() { return "ReplaceCredential[commandId="+commandId+",fields=<redacted>]"; }
    }
    public record Delete(String commandId,String reason,String expectedVersion,String credentialVersion,
                         List<String> fieldNames,String scope,String previewId) { }
    public record Unchanged(boolean changed,ProviderView provider) { }
    /** Internal return discriminator; HTTP exposes the Accepted or Unchanged contract directly. */
    public record ReplaceOutcome(Accepted accepted,Unchanged unchanged) { }
}
