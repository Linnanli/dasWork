package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.integration.AiJson;
import org.dromara.web.enterprise.model.AiCatalogContracts.*;
import org.dromara.web.enterprise.model.AiCatalogPolicy;
import java.math.*;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.*;

/** TOKEN_LIMIT_V1 / PRICE_V1 arithmetic. Parsed usage must still be authenticated and tied to an actual attempt by its owner. */
public final class GatewayPricing {
    public static final String RESPONSES="DEEPSEEK_RESPONSES_USAGE_V1",CHAT="DEEPSEEK_CHAT_USAGE_V1";
    public record Usage(String profile,long inputTokens,long cacheReadTokens,long outputTokens,Long reasoningTokens,String rawHash) { }
    private GatewayPricing(){ }

    /** Uses complete input and output bounds supplied by a qualified owner, never a prompt length estimate. */
    public static String upperBound(PriceView price,String currency,Instant receivedAt,long completeInputBound,long completeOutputBound) {
        var rates=rates(price,currency,receivedAt);if(completeInputBound<1 || completeOutputBound<1)throw denied("PRICE_BOUND_UNAVAILABLE");
        var total=rates.get("INPUT_TOKENS").max(rates.get("CACHE_READ_TOKENS")).multiply(BigDecimal.valueOf(completeInputBound))
            .add(rates.get("OUTPUT_TOKENS").multiply(BigDecimal.valueOf(completeOutputBound))).movePointLeft(6);
        return rounded(total,RoundingMode.CEILING);
    }
    /** Cache hits partition input; reasoning is already part of output. Missing billable totals never become zero. */
    public static String price(PriceView price,String currency,Instant receivedAt,Usage usage) {
        var rates=rates(price,currency,receivedAt);
        if(usage==null || !Set.of(RESPONSES,CHAT).contains(usage.profile()) || usage.inputTokens()<0 || usage.cacheReadTokens()<0
            || usage.cacheReadTokens()>usage.inputTokens() || usage.outputTokens()<0 || (usage.reasoningTokens()!=null
            && (usage.reasoningTokens()<0 || usage.reasoningTokens()>usage.outputTokens())) || usage.rawHash()==null || !usage.rawHash().matches("[0-9a-f]{64}"))throw denied("USAGE_INCOMPLETE");
        var total=rates.get("INPUT_TOKENS").multiply(BigDecimal.valueOf(usage.inputTokens()-usage.cacheReadTokens()))
            .add(rates.get("CACHE_READ_TOKENS").multiply(BigDecimal.valueOf(usage.cacheReadTokens())))
            .add(rates.get("OUTPUT_TOKENS").multiply(BigDecimal.valueOf(usage.outputTokens()))).movePointLeft(6);
        return rounded(total,RoundingMode.HALF_UP);
    }
    /** Parses only the usage object from a verified DeepSeek response. No response/body/session field supplies a price or identity. */
    @SuppressWarnings("unchecked")
    public static Usage usage(AiJson json,String profile,String raw) {
        if(raw==null || raw.length()>16384)throw denied("USAGE_INCOMPLETE");
        try {
            Map<String,Object> fields=json.read(raw,Map.class);long input,cache,output,total;Long reasoning;
            if(RESPONSES.equals(profile)) {
                only(fields,Set.of("input_tokens","input_tokens_details","output_tokens","output_tokens_details","total_tokens"));
                input=quantity(fields.get("input_tokens"));output=quantity(fields.get("output_tokens"));total=quantity(fields.get("total_tokens"));
                var details=object(fields.get("input_tokens_details"));only(details,Set.of("cached_tokens"));cache=quantity(details.get("cached_tokens"));
                reasoning=reasoning(fields.get("output_tokens_details"));
            }else if(CHAT.equals(profile)) {
                only(fields,Set.of("prompt_tokens","prompt_cache_hit_tokens","prompt_cache_miss_tokens","prompt_tokens_details","completion_tokens","completion_tokens_details","total_tokens"));
                input=quantity(fields.get("prompt_tokens"));cache=quantity(fields.get("prompt_cache_hit_tokens"));long miss=quantity(fields.get("prompt_cache_miss_tokens"));
                if(input!=Math.addExact(cache,miss))throw denied("USAGE_INCOMPLETE");
                if(fields.containsKey("prompt_tokens_details")){var details=object(fields.get("prompt_tokens_details"));only(details,Set.of("cached_tokens"));if(cache!=quantity(details.get("cached_tokens")))throw denied("USAGE_INCOMPLETE");}
                output=quantity(fields.get("completion_tokens"));total=quantity(fields.get("total_tokens"));reasoning=reasoning(fields.get("completion_tokens_details"));
            }else throw denied("USAGE_PROFILE_UNSUPPORTED");
            if(cache>input || total!=Math.addExact(input,output) || (reasoning!=null && reasoning>output))throw denied("USAGE_INCOMPLETE");
            return new Usage(profile,input,cache,output,reasoning,org.dromara.web.enterprise.integration.AiContentHash.sha256(raw.getBytes(StandardCharsets.UTF_8)));
        }catch(EnterpriseException failure){if("USAGE_PROFILE_UNSUPPORTED".equals(failure.code()))throw failure;throw denied("USAGE_INCOMPLETE");}
        catch(RuntimeException failure){throw denied("USAGE_INCOMPLETE");}
    }
    /** Strict accounting input; PostgreSQL's matching domain rejects excess scale instead of silently rounding. */
    static BigDecimal money(String value) {
        if(value==null || !value.matches("(?:0|[1-9][0-9]{0,25})(?:\\.[0-9]{1,12})?"))throw AiJson.invalid();
        return new BigDecimal(value).stripTrailingZeros();
    }
    private static String rounded(BigDecimal value,RoundingMode mode){BigDecimal amount=value.setScale(12,mode);if(amount.precision()>38)throw denied("PRICE_AMOUNT_OUT_OF_RANGE");return amount.toPlainString();}
    private static Map<String,BigDecimal> rates(PriceView price,String currency,Instant receivedAt) {
        if(price==null || !Objects.equals(currency,price.currency()) || !"TOKEN_LIMIT_V1".equals(price.upperBoundProfileId())
            || !"1".equals(price.upperBoundProfileVersion()) || !"PRICE_V1".equals(price.roundingProfile()) || price.missingFields()==null
            || !price.missingFields().isEmpty() || price.items()==null || price.items().size()!=3 || price.sourceRefs()==null || price.sourceRefs().isEmpty())throw denied("PRICE_CONTRACT_INCOMPLETE");
        try{if(receivedAt==null || Instant.parse(AiCatalogPolicy.utc(price.effectiveAt())).isAfter(receivedAt))throw denied("PRICE_NOT_EFFECTIVE");}
        catch(EnterpriseException failure){if("PRICE_NOT_EFFECTIVE".equals(failure.code()))throw failure;throw denied("PRICE_CONTRACT_INCOMPLETE");}
        var result=new HashMap<String,BigDecimal>();
        for(var source:price.sourceRefs()){if(source==null || source.sourceId()==null || source.title()==null || source.title().isBlank()
            || source.text()==null || source.text().isBlank() || source.digest()==null || !source.digest().matches("[0-9a-f]{64}"))throw denied("PRICE_CONTRACT_INCOMPLETE");}
        for(var item:price.items()) {
            if(item==null || !AiCatalogPolicy.PRICE_CODES.contains(item.code()) || result.containsKey(item.code()) || !"TOKEN".equals(item.unit())
                || item.unitSize()==null || item.unitSize()!=1_000_000L || item.applicability()==null)throw denied("PRICE_CONTRACT_INCOMPLETE");
            if(item.applicability()==Applicability.NOT_APPLICABLE){if(item.unitPrice()!=null || item.notApplicableReason()==null || item.notApplicableReason().isBlank())throw denied("PRICE_CONTRACT_INCOMPLETE");result.put(item.code(),BigDecimal.ZERO);}
            else {try {if(item.notApplicableReason()!=null)throw AiJson.invalid();result.put(item.code(),new BigDecimal(AiCatalogPolicy.price(item.unitPrice())));}catch(EnterpriseException failure){throw denied("PRICE_CONTRACT_INCOMPLETE");}}
        }
        return result;
    }
    private static long quantity(Object value){if(!(value instanceof Integer || value instanceof Long || value instanceof BigInteger))throw denied("USAGE_INCOMPLETE");long amount=new BigInteger(value.toString()).longValueExact();if(amount<0)throw denied("USAGE_INCOMPLETE");return amount;}
    @SuppressWarnings("unchecked") private static Map<String,Object> object(Object value){if(!(value instanceof Map<?,?>))throw denied("USAGE_INCOMPLETE");return (Map<String,Object>)value;}
    private static Long reasoning(Object value){if(value==null)return null;var details=object(value);only(details,Set.of("reasoning_tokens"));return details.containsKey("reasoning_tokens")?quantity(details.get("reasoning_tokens")):null;}
    private static void only(Map<String,Object> value,Set<String> allowed){if(!allowed.containsAll(value.keySet()))throw denied("USAGE_INCOMPLETE");}
    private static EnterpriseException denied(String code){return new EnterpriseException(code,409,"冻结价格、完整用量或费用上界尚不可核定");}
}
