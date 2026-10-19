package org.dromara.web.enterprise.credential;

import org.dromara.web.enterprise.gateway.NativeCredentialApiAdapter;
import org.dromara.web.enterprise.gateway.NativeV1Contracts;
import org.dromara.web.enterprise.gateway.NativeV1Contracts.ExecutionBackend;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;
import java.util.ArrayList;
import java.util.List;

/** Local input readiness, never a gateway availability, license, adoption or deletion attestation. */
@Component
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class NativeProviderCredentialCapabilities {
    public record View(String contractVersion,ExecutionBackend executionBackend,boolean writeConfigured,boolean resubmitConfigured,
                       boolean adoptionReady,boolean deleteReady,List<String> protocolProfiles,List<String> fieldNames,List<String> blockedReasons) { }
    private final NativeSecretContentHmac hmac;private final ObjectProvider<NativeCredentialApiAdapter> api;
    public NativeProviderCredentialCapabilities(NativeSecretContentHmac hmac,ObjectProvider<NativeCredentialApiAdapter> api){this.hmac=hmac;this.api=api;}
    public View describe(){
        boolean transport=api.getIfAvailable()!=null;var blocked=new ArrayList<String>();
        if(!transport)blocked.add("NATIVE_MANAGEMENT_UNAVAILABLE");
        if(!hmac.createConfigured())blocked.add("NATIVE_CONTENT_PROOF_UNAVAILABLE");
        return new View(NativeV1Contracts.VERSION,ExecutionBackend.LITELLM_DB_API,transport && hmac.createConfigured(),transport && hmac.verificationConfigured(),
            false,false,List.of("OPENAI_CHAT_COMPLETIONS_V1"),List.of("apiKey"),List.copyOf(blocked));
    }
}
