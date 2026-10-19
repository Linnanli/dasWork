package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.AiJson;
import org.dromara.web.enterprise.model.AiCatalogContracts.*;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;
import java.time.Instant;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;

class GatewayPricingTest {
    private static final Instant NOW=Instant.parse("2026-10-12T09:00:00Z");
    private final AiJson json=new AiJson(JsonMapper.builder().build());
    @Test void completeInputWorstRateAndOutputLimitsProvideConservativeUpperBound(){
        assertEquals("0.017072000000",GatewayPricing.upperBound(price("2","8","0.04"),"CNY",NOW,4440,1024));
        assertEquals("0.177608000000",GatewayPricing.upperBound(price("2","8","40"),"CNY",NOW,4440,1));
    }
    @Test void responseCacheAndReasoningAreSubsetsAndNeverChargedTwice(){
        var usage=GatewayPricing.usage(json,GatewayPricing.RESPONSES,"{\"input_tokens\":1000,\"input_tokens_details\":{\"cached_tokens\":250},\"output_tokens\":100,\"output_tokens_details\":{\"reasoning_tokens\":80},\"total_tokens\":1100}");
        assertEquals("0.002310000000",GatewayPricing.price(price("2","8","0.04"),"CNY",NOW,usage));assertEquals(80L,usage.reasoningTokens());
    }
    @Test void chatPartitionsAndCacheAliasMustAgree(){
        var usage=GatewayPricing.usage(json,GatewayPricing.CHAT,"{\"prompt_tokens\":1000,\"prompt_cache_hit_tokens\":250,\"prompt_cache_miss_tokens\":750,\"prompt_tokens_details\":{\"cached_tokens\":250},\"completion_tokens\":100,\"total_tokens\":1100}");
        assertNull(usage.reasoningTokens());assertEquals("0.002310000000",GatewayPricing.price(price("2","8","0.04"),"CNY",NOW,usage));
        code("USAGE_INCOMPLETE",()->GatewayPricing.usage(json,GatewayPricing.CHAT,"{\"prompt_tokens\":10,\"prompt_cache_hit_tokens\":5,\"prompt_cache_miss_tokens\":6,\"completion_tokens\":0,\"total_tokens\":10}"));
        code("USAGE_INCOMPLETE",()->GatewayPricing.usage(json,GatewayPricing.CHAT,"{\"prompt_tokens\":10,\"prompt_cache_hit_tokens\":5,\"prompt_cache_miss_tokens\":5,\"prompt_tokens_details\":{\"cached_tokens\":4},\"completion_tokens\":0,\"total_tokens\":10}"));
    }
    @Test void missingBillableCountsAreUnknownAndRealZeroIsAccepted(){
        for(String raw:List.of("{}","{\"input_tokens\":10,\"output_tokens\":0,\"total_tokens\":10}","{\"input_tokens\":10,\"input_tokens_details\":{},\"output_tokens\":0,\"total_tokens\":10}"))code("USAGE_INCOMPLETE",()->GatewayPricing.usage(json,GatewayPricing.RESPONSES,raw));
        var zero=GatewayPricing.usage(json,GatewayPricing.RESPONSES,"{\"input_tokens\":0,\"input_tokens_details\":{\"cached_tokens\":0},\"output_tokens\":0,\"total_tokens\":0}");
        assertEquals("0.000000000000",GatewayPricing.price(price("2","8","0.04"),"CNY",NOW,zero));
    }
    @Test void unsupportedOrInconsistentUsageAndNumericCoercionsCannotBecomeSettledCosts(){
        String valid="{\"input_tokens\":10,\"input_tokens_details\":{\"cached_tokens\":0},\"output_tokens\":1,\"total_tokens\":11}";
        for(String raw:List.of(valid.replace("\"input_tokens\":10","\"input_tokens\":10.0"),valid.replace("\"input_tokens\":10","\"input_tokens\":\"10\""),valid.replace("\"cached_tokens\":0","\"cached_tokens\":11"),valid.replace("\"total_tokens\":11","\"total_tokens\":12"),valid.replace("\"output_tokens\":1","\"output_tokens\":-1"),valid.replace("\"output_tokens\":1","\"output_tokens\":1,\"output_tokens_details\":{\"reasoning_tokens\":2}"),valid.replace("\"input_tokens\":10","\"input_tokens\":10,\"input_tokens\":10"),valid.replace("\"total_tokens\":11","\"total_tokens\":11,\"audio_tokens\":3")))code("USAGE_INCOMPLETE",()->GatewayPricing.usage(json,GatewayPricing.RESPONSES,raw));
        code("USAGE_PROFILE_UNSUPPORTED",()->GatewayPricing.usage(json,"UNKNOWN_PROVIDER",valid));
    }
    @Test void priceV1SumsExactlyBeforeCeilingReservationAndHalfUpSettlement(){
        var tiny=price("0.0000004","0.0000004","0.0000004");
        assertEquals("0.000000000001",GatewayPricing.upperBound(tiny,"CNY",NOW,1,1));
        var usage=GatewayPricing.usage(json,GatewayPricing.RESPONSES,"{\"input_tokens\":1,\"input_tokens_details\":{\"cached_tokens\":0},\"output_tokens\":1,\"total_tokens\":2}");
        assertEquals("0.000000000001",GatewayPricing.price(tiny,"CNY",NOW,usage));
        assertEquals("0.000000000001",GatewayPricing.upperBound(price("0.000000000000000001","0","0"),"CNY",NOW,1,1));
        var half=price("0.00000025","0.00000025","0");assertEquals("0.000000000001",GatewayPricing.price(half,"CNY",NOW,usage));
    }
    @Test void futureIncompleteCurrencyAndUnqualifiedProfilesRefusePricing(){
        var p=price("2","8","0.04");code("PRICE_NOT_EFFECTIVE",()->GatewayPricing.upperBound(p,"CNY",NOW.minusSeconds(1),10,10));
        code("PRICE_CONTRACT_INCOMPLETE",()->GatewayPricing.upperBound(p,"USD",NOW,10,10));
        var missing=new PriceView(p.id(),p.revision(),p.modelRevision(),p.currency(),p.items(),p.sourceRefs(),p.effectiveAt(),p.upperBoundProfileId(),p.upperBoundProfileVersion(),p.roundingProfile(),List.of("extraFeeEvidence"));
        code("PRICE_CONTRACT_INCOMPLETE",()->GatewayPricing.upperBound(missing,"CNY",NOW,10,10));
        var duplicate=new PriceView(p.id(),p.revision(),p.modelRevision(),p.currency(),List.of(p.items().getFirst(),p.items().getFirst(),p.items().getLast()),p.sourceRefs(),p.effectiveAt(),p.upperBoundProfileId(),p.upperBoundProfileVersion(),p.roundingProfile(),List.of());
        code("PRICE_CONTRACT_INCOMPLETE",()->GatewayPricing.upperBound(duplicate,"CNY",NOW,10,10));
        code("PRICE_BOUND_UNAVAILABLE",()->GatewayPricing.upperBound(p,"CNY",NOW,0,10));
    }
    @Test void monetaryInputsRejectExcessPrecisionAndAmountsOutsidePriceV1Range(){
        for(String value:List.of("0.0000000000001","100000000000000000000000000","-1","1e-12","01","0.2 "))code("VALIDATION_ERROR",()->GatewayPricing.money(value));
        assertEquals("0.000000000001",GatewayPricing.money("0.000000000001").toPlainString());
        code("PRICE_AMOUNT_OUT_OF_RANGE",()->GatewayPricing.upperBound(price("99999999999999999999","99999999999999999999","0"),"CNY",NOW,Long.MAX_VALUE,Long.MAX_VALUE));
    }
    private static PriceView price(String input,String output,String cache){return new PriceView("1","1","1","CNY",List.of(item("INPUT_TOKENS",input),item("OUTPUT_TOKENS",output),item("CACHE_READ_TOKENS",cache)),
        List.of(new SourceView("1","Frozen test tariff","Explicit fixture, not Provider acceptance","https://api-docs.deepseek.com/zh-cn/quick_start/pricing/",NOW.toString(),"a".repeat(64))),NOW.toString(),"TOKEN_LIMIT_V1","1","PRICE_V1",List.of());}
    private static PriceItem item(String code,String rate){return new PriceItem(code,Applicability.APPLICABLE,"TOKEN",1_000_000L,rate,null);}
    private static void code(String expected,Runnable action){assertEquals(expected,assertThrows(EnterpriseException.class,action::run).code());}
}
