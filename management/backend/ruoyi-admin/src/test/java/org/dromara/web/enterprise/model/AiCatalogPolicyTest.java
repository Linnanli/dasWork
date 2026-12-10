package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.integration.AiJson;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;
import java.util.List;
import static org.junit.jupiter.api.Assertions.*;
import static org.dromara.web.enterprise.model.AiCatalogContracts.*;

class AiCatalogPolicyTest {
    private final AiCatalogPolicy policy=new AiCatalogPolicy("api.provider.test","USD");
    @Test void providerEndpointsRequireExactHttpsHostWithoutSecretsOrRedirectAllowance(){
        assertEquals("https://api.provider.test/v1",policy.endpoint("https://api.provider.test/v1"));
        for(String bad:List.of("http://api.provider.test/v1","https://user:secret@api.provider.test/v1","https://api.provider.test/?apiKey=secret",
            "https://api.provider.test/#fragment","https://api.provider.test.evil.test/v1","https://127.0.0.1/v1","https://api.provider.test:9443/v1","https://api.provider.test/%0d%0a"))
            assertThrows(EnterpriseException.class,()->policy.endpoint(bad));
        assertThrows(EnterpriseException.class,()->policy.profile("generic"));
        assertFalse(new AiCatalogPolicy("","").capabilities().readiness().configurationReady());
        assertFalse(policy.capabilities().readiness().checkReady());
    }
    @Test void nativeChatDefaultsStillPassThroughEnterpriseEgressPolicy(){
        var catalog = new NativeProviderCatalogService(null, null, new AiCatalogPolicy("api.deepseek.com,api.provider.test", "CNY"));
        assertEquals("https://api.deepseek.com/beta", catalog.endpoint(NativeProviderCatalogService.DEEPSEEK, null));
        assertEquals("https://api.provider.test/v1", catalog.endpoint(NativeProviderCatalogService.COMPATIBLE, "https://api.provider.test/v1"));
        assertThrows(EnterpriseException.class, () -> catalog.endpoint(NativeProviderCatalogService.COMPATIBLE, null));
        var blocked = new NativeProviderCatalogService(null, null, policy);
        assertThrows(EnterpriseException.class, () -> blocked.endpoint(NativeProviderCatalogService.DEEPSEEK, null));
    }
    @Test void decimalValidationKeepsExactZeroAndTinyAmountsAndRejectsRounding(){
        for(String valid:List.of("0","0.000000000000000001","99999999999999999999.999999999999999999"))assertEquals(valid,AiCatalogPolicy.price(valid));
        for(String bad:List.of("-1","1e-8","NaN","01.0","0.0000000000000000001","100000000000000000000"," 1 "))
            assertThrows(EnterpriseException.class,()->AiCatalogPolicy.price(bad));
        var json=new AiJson(JsonMapper.builder().build());
    }
    @Test void evidenceIsLiteralAndReadinessDoesNotAssertQualification(){
        assertEquals("https://docs.provider.test/prices?locale=zh",AiCatalogPolicy.sourceUrl("https://docs.provider.test/prices?locale=zh"));
        assertThrows(EnterpriseException.class,()->AiCatalogPolicy.sourceUrl("https://docs.provider.test/prices?access_token=secret"));
        assertEquals("第一行\n第二行",AiCatalogPolicy.sourceText("第一行\n第二行"));
        assertThrows(EnterpriseException.class,()->AiCatalogPolicy.utc("2026-10-11T12:00:00+08:00"));
        assertEquals(List.of("STREAMING","TOOLS"),AiCatalogPolicy.selections(List.of("TOOLS","STREAMING"),policy.profile(AiCatalogPolicy.PROTOCOL).capabilities()));
        assertThrows(EnterpriseException.class,()->AiCatalogPolicy.selections(List.of("TOOLS","TOOLS"),policy.profile(AiCatalogPolicy.PROTOCOL).capabilities()));
        assertTrue(policy.capabilities().checkSuites().isEmpty());
        assertEquals("DRAFT_ONLY",policy.capabilities().protocolProfiles().getFirst().supportState());
    }
}
