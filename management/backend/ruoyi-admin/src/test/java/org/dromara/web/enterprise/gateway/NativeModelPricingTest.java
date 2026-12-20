package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseException;
import org.junit.jupiter.api.Test;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.dromara.web.enterprise.gateway.NativeModelPricing.*;

class NativeModelPricingTest {
    @Test void officialDeepSeekTariffRecognizesNativeCustomModelNames() {
        String official = "https://api.deepseek.com";
        assertTrue(DeepSeekFlashPricing.configuredTarget("deepseek/deepseek-flash", official, null));
        assertTrue(DeepSeekFlashPricing.configuredTarget("deepseek-flash", official, "deepseek"));
        assertFalse(DeepSeekFlashPricing.configuredTarget("deepseek-flash", official, "openai"));
        assertFalse(DeepSeekFlashPricing.configuredTarget("deepseek-flash", official + "/beta", "deepseek"));
    }

    @Test void verifiedDeepSeekTariffRequiresExplicitRatesAndTheReviewedCalendar() {
        var params = new LinkedHashMap<String, Object>();
        var info = new LinkedHashMap<String, Object>();
        DeepSeekFlashPricing.supplyRates(params, info);
        var now = Instant.parse("2026-12-04T05:52:21Z");
        var observed = new LinkedHashMap<>(params);
        observed.putAll(info);
        assertEquals(new BigDecimal("0.000002"), params.get("input_cost_per_token"));
        assertEquals(new BigDecimal("0.000008"), params.get("output_cost_per_token"));
        assertEquals(new BigDecimal("0.00000004"), params.get("cache_read_input_token_cost"));
        assertTrue(DeepSeekFlashPricing.configuredRates(params, observed, now));
        assertFalse(DeepSeekFlashPricing.configuredRates(params, observed, Instant.parse("2026-12-31T16:00:00Z")));
        params.remove("cache_read_input_token_cost");
        assertFalse(DeepSeekFlashPricing.configuredRates(params, observed, now));
    }

    private static Change token(String amount){return new Change(Action.SET,Unit.CNY_PER_MILLION_TOKENS,amount,null);}
    private static Patch resolve(Map<String,Change> changes){return NativeModelPricing.resolve(new Edit("CNY",changes),Map.of());}
    @Test void tokenPricesConvertOnceExactlyAndZeroStaysExplicit(){
        var result=resolve(Map.of("input_cost_per_token",token("2"),"output_cost_per_token",token("0"),"cache_creation_input_token_cost",token("3.456789")));
        assertEquals(new BigDecimal("0.000002"),result.parameters().get("input_cost_per_token"));
        assertEquals(BigDecimal.ZERO,result.parameters().get("output_cost_per_token"));
        assertEquals(new BigDecimal("0.000003456789"),result.parameters().get("cache_creation_input_token_cost"));
        var body=NativeCostSchema.writeValues(result.parameters());assertTrue(body.contains("0.000002"));assertFalse(body.contains("\"0.000002\""));
    }
    @Test void keepClearAndUnsetHaveDifferentWireValues(){
        var patch=resolve(Map.of("input_cost_per_token",new Change(Action.KEEP,null,null,null),"cache_creation_input_token_cost",new Change(Action.CLEAR,null,null,null)));
        assertFalse(patch.parameters().containsKey("input_cost_per_token"));assertFalse(patch.parameters().containsKey("output_cost_per_token"));
        assertTrue(patch.parameters().containsKey("cache_creation_input_token_cost"));assertNull(patch.parameters().get("cache_creation_input_token_cost"));
        assertTrue(NativeCostSchema.writeValues(patch.parameters()).contains("\"cache_creation_input_token_cost\":null"));
        assertEquals("NATIVE_FALLBACK_UNVERIFIED",patch.sources().get("cache_creation_input_token_cost"));
    }
    @Test void inheritanceUsesExplicitNewOrCurrentInputAndNeverUnknownNativeFallback(){
        var inherit=new Change(Action.INHERIT_INPUT,null,null,null);
        var request=new Edit("CNY",Map.of("cache_read_input_token_cost",inherit));
        assertEquals(new BigDecimal("0.000002"),NativeModelPricing.resolve(request,Map.of("input_cost_per_token",new BigDecimal("0.000002"))).parameters().get("cache_read_input_token_cost"));
        assertEquals(BigDecimal.ZERO,resolve(Map.of("input_cost_per_token",token("0"),"cache_read_input_token_cost",inherit)).parameters().get("cache_read_input_token_cost"));
        assertEquals("NATIVE_PRICE_INHERITANCE_UNRESOLVED",assertThrows(EnterpriseException.class,()->resolve(request.changes())).code());
        assertThrows(EnterpriseException.class,()->resolve(Map.of("input_cost_per_token",new Change(Action.CLEAR,null,null,null),"cache_read_input_token_cost",inherit)));
    }
    @Test void secondsStayPerSecondAndCannotBeConfusedWithTokens(){
        var patch=resolve(Map.of("input_cost_per_second",new Change(Action.SET,Unit.CNY_PER_SECOND,"0.25",null)));
        assertEquals(new BigDecimal("0.25"),patch.parameters().get("input_cost_per_second"));
        assertThrows(EnterpriseException.class,()->resolve(Map.of("input_cost_per_second",token("2"))));
        assertEquals("NATIVE_PRICE_CLEAR_UNSUPPORTED",assertThrows(EnterpriseException.class,()->resolve(Map.of("input_cost_per_second",new Change(Action.CLEAR,null,null,null)))).code());
    }
    @Test void advancedPricingUsesExistingSchemaAndOffPeakGoesToModelInfo(){
        var offPeak=Map.of("windows",List.of(Map.of("hours_utc",List.of("00:00-06:00"))),"cache_creation_input_token_cost","0.000001","output_cost_per_reasoning_token","0.000002");
        var tiers=List.of(Map.of("range",Arrays.asList(0,128000),"input_cost_per_token","0.000003"));
        var patch=resolve(Map.of("off_peak_pricing",new Change(Action.SET,Unit.NATIVE,null,offPeak),"tiered_pricing",new Change(Action.SET,Unit.NATIVE,null,tiers)));
        assertFalse(patch.parameters().containsKey("off_peak_pricing"));assertTrue(patch.modelInfo().containsKey("off_peak_pricing"));
        assertEquals(new BigDecimal("0.000001"),((Map<?,?>)patch.modelInfo().get("off_peak_pricing")).get("cache_creation_input_token_cost"));
        assertTrue(patch.parameters().containsKey("tiered_pricing"));
        assertThrows(EnterpriseException.class,()->resolve(Map.of("off_peak_pricing",new Change(Action.SET,Unit.NATIVE,null,Map.of("api_key","never-pass")))));
    }
    @Test void nativeSearchQueryPriceAcceptsAFlatRateOrContextSizeRates() {
        String field = "search_queries_cost_per_query";
        var rate = new BigDecimal("0.005");
        assertEquals(rate, resolve(Map.of(field, new Change(Action.SET, Unit.NATIVE, null, "0.005"))).parameters().get(field));
        var bySize = new Change(Action.SET, Unit.NATIVE, null, Map.of("search_context_size_low", "0.005"));
        assertEquals(Map.of("search_context_size_low", rate), resolve(Map.of(field, bySize)).parameters().get(field));
        var unknownSize = new Change(Action.SET, Unit.NATIVE, null, Map.of("other_size", "0.005"));
        assertThrows(EnterpriseException.class, () -> resolve(Map.of(field, unknownSize)));
    }
    @Test void rejectsSecretsUnknownPricesInvalidNumbersAndConflictingActions(){
        for(String name:List.of("api_key","dw_currency","made_up_cost"))assertThrows(EnterpriseException.class,()->resolve(Map.of(name,token("2"))));
        for(String amount:List.of("", "-1", "NaN", "Infinity", "1e-6", " 2", "01"))assertThrows(EnterpriseException.class,()->resolve(Map.of("input_cost_per_token",token(amount))));
        assertThrows(EnterpriseException.class,()->resolve(Map.of("input_cost_per_token",new Change(Action.KEEP,Unit.CNY_PER_MILLION_TOKENS,"2",null))));
        assertThrows(EnterpriseException.class,()->NativeModelPricing.resolve(new Edit("USD",Map.of()),Map.of()));
        assertThrows(EnterpriseException.class,()->new Patch(Map.of("api_key","secret"),Map.of(),Map.of()));
    }
    @Test void fixedNativeTierRangesRequireFiniteOrderedBounds(){
        for(var range:List.of(Arrays.asList(0,null),List.of(128000,128000),List.of(128000,0))){
            var failure=assertThrows(EnterpriseException.class,()->resolve(Map.of("tiered_pricing",new Change(Action.SET,Unit.NATIVE,null,List.of(Map.of("range",range,"input_cost_per_token","0.000002"))))));
            assertEquals("NATIVE_PRICE_STRUCTURE_UNSUPPORTED",failure.code());
        }
    }
    @Test void nativeFloatRoundingCannotSilentlyChangeAnExactDecimal(){
        var e=assertThrows(EnterpriseException.class,()->resolve(Map.of("input_cost_per_token",token("12345678901234567890.123456"))));
        assertEquals("NATIVE_PRICE_PRECISION_UNSUPPORTED",e.code());
    }
    @Test void returnedPricingIsDeeplyImmutable(){
        var patch=resolve(Map.of("off_peak_pricing",new Change(Action.SET,Unit.NATIVE,null,Map.of("hours_utc","00:00-06:00","input_cost_per_token","0.000001"))));
        assertThrows(UnsupportedOperationException.class,()->patch.modelInfo().clear());
        assertThrows(UnsupportedOperationException.class,()->((Map<?,?>)patch.modelInfo().get("off_peak_pricing")).clear());
    }
}
