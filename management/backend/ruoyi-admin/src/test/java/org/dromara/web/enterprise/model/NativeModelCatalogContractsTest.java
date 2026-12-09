package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.integration.AiJson;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;
import static org.dromara.web.enterprise.model.NativeModelCatalogContracts.*;
import static org.junit.jupiter.api.Assertions.*;

class NativeModelCatalogContractsTest {
    private final AiJson json=new AiJson(JsonMapper.builder().build());
    @Test void currentMappingAcceptsNamedCredentialAndRejectsLegacyIdentityAndSecrets() {
        var value = json.read("""
            {"providerId":"42","providerConfigVersion":"1","inputTypes":["TEXT"],
             "providerType":"openai","credentialName":"catalog-key"}
            """, SaveMapping.class);
        assertEquals("42", value.providerId());
        assertEquals("openai", value.providerType());
        assertEquals("catalog-key", value.credentialName());
        assertFalse(json.map(value).containsKey("credentialVersion"));
        for (String field : java.util.List.of("credentialVersion", "nativeCredentialName", "credentialOperationId",
            "operationId", "credential_values", "apiKey", "secretRef")) {
            assertInvalid("{\"" + field + "\":\"never-persist\"}", SaveMapping.class);
        }
        assertInvalid("{\"contextTokens\":\"1024\"}", SaveMapping.class);
    }
    @Test void revisionRejectsNativeNamesSecretsAndLegacyInputs(){
        for(String field:java.util.List.of("credentialName","credential_values","apiKey","secretRef","priceRevision"))
            assertInvalid("{\""+field+"\":\"never-persist\"}",CreateRevision.class);
    }
    @Test void priceRejectsLegacyPricingAndNumberCoercion(){
        for(String input:java.util.List.of("{\"items\":[]}","{\"roundingProfile\":\"PRICE_V1\"}","{\"fields\":[{\"amount\":0.1}]}","{\"fields\":[{\"sourceIndex\":\"0\"}]}"))assertInvalid(input,CreatePrice.class);
    }
    @Test void duplicateFieldsAndTrailingValuesNeverEnterCommandDeduplication(){
        assertInvalid("{\"currency\":\"CNY\",\"currency\":\"USD\"}",CreatePrice.class);
        assertInvalid("{} {}",CreateRevision.class);
    }
    @Test void offPeakInputIsTypedAndAbsentScheduleKeepsOriginalCommandPayload(){
        var old=json.read("{\"currency\":\"CNY\"}",CreatePrice.class);assertFalse(json.map(old).containsKey("offPeakPricing"));
        var legacy=new OffPeakPricing(java.util.List.of(),java.util.List.of(),0);
        assertFalse(json.map(legacy).containsKey("weekdayTimezone"));
        assertFalse(json.map(legacy).containsKey("offPeakDates"));
        var zoned=json.read("{\"offPeakPricing\":{\"weekdayTimezone\":\"Asia/Shanghai\"}}",CreatePrice.class);
        assertEquals("Asia/Shanghai",zoned.offPeakPricing().weekdayTimezone());
        var dated=json.read("{\"offPeakPricing\":{\"weekdayTimezone\":\"Asia/Shanghai\",\"offPeakDates\":[\"2026-10-01\"]}}",CreatePrice.class);
        assertEquals(java.util.List.of("2026-10-01"),dated.offPeakPricing().offPeakDates());
        for(String input:java.util.List.of("{\"offPeakPricing\":{\"windows\":[{\"weekdays\":[\"1\"]}]}}",
            "{\"offPeakPricing\":{\"fields\":[{\"amount\":0.1}]}}","{\"offPeakPricing\":{\"holidayCalendar\":\"CN\"}}",
            "{\"offPeakPricing\":{\"windows\":[{\"hoursUtc\":[\"00:00-06:00\"],\"timezone\":\"Asia/Shanghai\"}]}}"))assertInvalid(input,CreatePrice.class);
    }
    @Test void publicWriteNeedsBothExactNativeContractAndBackend(){
        requireVersion("LITELLM_NATIVE_V1",org.dromara.web.enterprise.gateway.NativeV1Contracts.ExecutionBackend.LITELLM_DB_API);
        assertThrows(EnterpriseException.class,()->requireVersion(null,null));
        assertThrows(EnterpriseException.class,()->requireVersion("PRICE_V1",org.dromara.web.enterprise.gateway.NativeV1Contracts.ExecutionBackend.LITELLM_DB_API));
    }
    @Test void nativeValuesKeepExactNumbersWhilePublicDecimalsStayTextual(){
        var application=new AiJson(JsonMapper.builder().addModule(new org.dromara.common.json.config.JacksonConfig().registerJavaTimeModule()).build());
        var amount=new java.math.BigDecimal("0.000000000000000001");
        var values=java.util.Map.<String,Object>of("input_cost_per_token",amount,"output_cost_per_token",new java.math.BigDecimal("12345678901234567890.123456789012345678"));
        assertInstanceOf(String.class,application.read(application.write(values),java.util.Map.class).get("input_cost_per_token"));
        var retained=org.dromara.web.enterprise.gateway.NativeCostSchema.readEvidence(org.dromara.web.enterprise.gateway.NativeCostSchema.writeValues(values));
        assertEquals(amount,retained.get("input_cost_per_token"));assertEquals(values.get("output_cost_per_token"),retained.get("output_cost_per_token"));
        assertEquals(org.dromara.web.enterprise.gateway.NativeCostSchema.pricingDigest(org.dromara.web.enterprise.gateway.NativeCostSchema.normalize(values)),
            org.dromara.web.enterprise.gateway.NativeCostSchema.pricingDigest(org.dromara.web.enterprise.gateway.NativeCostSchema.normalize(retained)));
        assertThrows(EnterpriseException.class,()->org.dromara.web.enterprise.gateway.NativeCostSchema.normalize(java.util.Map.of("input_cost_per_token","0.1")));
    }
    private <T>void assertInvalid(String input,Class<T> type){assertEquals("VALIDATION_ERROR",assertThrows(EnterpriseException.class,()->json.read(input,type)).code());}
}
