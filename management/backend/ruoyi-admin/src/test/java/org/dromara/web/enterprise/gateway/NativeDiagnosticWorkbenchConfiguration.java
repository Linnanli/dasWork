package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseStore;
import org.dromara.web.enterprise.credential.NativeCredentialIntentRepository;
import org.dromara.web.enterprise.credential.NativeSecretContentHmac;
import org.dromara.web.enterprise.integration.AiJson;
import org.dromara.web.enterprise.model.AiCatalogPolicy;

import java.math.BigDecimal;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.attribute.PosixFilePermissions;
import java.time.Clock;
import java.time.Instant;
import java.util.*;

import static org.junit.jupiter.api.Assertions.*;

/** Synthetic creation inputs, actual native named credential/model writes and process-local HMAC/price reads.
 * Local HTTP Provider setup is explicit; this is not production model command acceptance or currency review. */
final class NativeDiagnosticWorkbenchConfiguration {
    private static final String KEY_ID="workbench-content";
    private final AiJson json;
    private final NativeSecretContentHmac hmac;
    private final NativeSecretContentHmac.Intent content;
    private final NativeCredentialApiAdapter.Reference credential;
    private final NativeModelApiAdapter.Specification specification;
    private NativeCredentialIntentRepository.Plan plan;

    static NativeModelApiAdapter.CostConfiguration cost() {
        return new NativeModelApiAdapter.CostConfiguration(NativeCostSchema.CATALOG_ID,NativeCostSchema.CATALOG_VERSION,
            NativeCostSchema.CATALOG_SHA256,"CNY",Map.of("input_cost_per_token",new BigDecimal("0.000001"),
                "output_cost_per_token",new BigDecimal("0.000002")));
    }

    NativeDiagnosticWorkbenchConfiguration(AiJson json,EnterpriseStore store,String deployment,Path privateRoot) throws Exception {
        this.json=json;
        byte[] bytes=new byte[32];new java.security.SecureRandom().nextBytes(bytes);
        String proof=Base64.getEncoder().encodeToString(bytes);Arrays.fill(bytes,(byte)0);
        hmac=new NativeSecretContentHmac(KEY_ID,KEY_ID+":"+proof);
        Path file=privateRoot.resolve("content-proof.json");
        Files.createFile(file,PosixFilePermissions.asFileAttribute(PosixFilePermissions.fromString("rw-------")));
        Files.writeString(file,json.write(Map.of("schemaVersion",1,"kind","DASWORK_NATIVE_CONTENT_PROOF_KEYS_V1","keys",Map.of(KEY_ID,proof))));
        String operation=store.jdbc().queryForObject("select credential_operation_id::text from enterprise_ai_native_model_credential where model_id=100 and model_revision=1 and price_revision=1",String.class);
        credential=new NativeCredentialApiAdapter.Reference(20,1,uuid(),operation);
        content=new NativeSecretContentHmac.Intent(1,1,credential.originCommandId(),credential.operationId(),20,1,null,"1",uuid(),
            List.of(new NativeSecretContentHmac.FieldPlan("apiKey",NativeSecretContentHmac.Action.REPLACE)));
        specification=new NativeModelApiAdapter.Specification(new NativeModelApiAdapter.Identity(100,1,1,deployment,uuid(),uuid()),1,
            AiCatalogPolicy.PROTOCOL,"https://provider.invalid/v1","openai/explicit-workbench-fixture",credential,cost());
    }

    Map<String,Object> create(LiteLlmAdminAdapter transport,String localProviderBase) {
        char[] secret="explicit-local-provider-fixture".toCharArray();
        try {
            NativeSecretContentHmac.Stamp stamp;
            try(var input=new NativeSecretContentHmac.Input(Map.of("apiKey",secret))){stamp=hmac.create(content,input);}
            var adapter=new NativeCredentialApiAdapter(transport,json,Clock.systemUTC());
            Instant claimed=Instant.now();
            var ack=adapter.createApiKey(credential,secret);assertEquals(credential,ack.reference());
            var firstRead=adapter.lookup(credential);
            var observation=new LinkedHashMap<String,Object>();
            observation.put("writeAcknowledgedAt",ack.acknowledgedAt().toString());
            observation.put("firstReadObservedAt",Instant.now().toString());
            observation.put("firstReadPresent",firstRead.isPresent());
            if(firstRead.isEmpty())try {
                // Diagnostic read only. A later observation cannot satisfy the original assertion.
                observation.put("followupReadPresent",adapter.lookup(credential).isPresent());
            }catch(RuntimeException failure){observation.put("followupReadFailureType",failure.getClass().getName());}
            try{Files.writeString(Path.of("target/native-diagnostic-workbench-credential-setup.json"),json.write(observation));}
            catch(java.io.IOException ignored){System.err.println("NATIVE_CREDENTIAL_SETUP_DIAGNOSTIC_WRITE_FAILED");}
            assertTrue(firstRead.isPresent());
            Instant now=Instant.now();
            // The creation intent/claim is a fixture. The independent process must prove this exact content itself.
            plan=new NativeCredentialIntentRepository.Plan(content,stamp,1,"SEND_CLAIMED",1,uuid(),claimed,ack.acknowledgedAt(),"PRESENT",now);
            var parameters=new LinkedHashMap<String,Object>(specification.parameters());
            // The bounded local Provider runs on a random HTTP port. Production URL policy is not changed or bypassed in an adapter.
            parameters.put("api_base",localProviderBase);
            return Map.of("model_name",specification.identity().route(),"litellm_params",parameters,"model_info",specification.metadata());
        }finally{Arrays.fill(secret,'\0');}
    }

    NativeCredentialIntentRepository.Plan plan(){assertNotNull(plan);return plan;}
    NativeModelApiAdapter.Specification specification(){return specification;}
    NativeWorkerChannelService.CostExpectation expectation(){return new NativeWorkerChannelService.CostExpectation(cost().effectiveDigest(),cost().pricing());}
    private static String uuid(){return UUID.randomUUID().toString();}
}
