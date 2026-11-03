package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.integration.AiJson;
import java.math.BigDecimal;
import java.util.*;

/** Price edit intents for the pinned native PATCH contract. No amount is charged or converted between currencies. */
public final class NativeModelPricing {
    public enum Action { KEEP, SET, CLEAR, INHERIT_INPUT }
    public enum Unit { CNY_PER_MILLION_TOKENS, CNY_PER_SECOND, NATIVE }
    public record Change(Action action,Unit unit,String amount,Object value) { }
    public record Edit(String currency,Map<String,Change> changes) { }
    public record Patch(Map<String,Object> parameters,Map<String,Object> modelInfo,Map<String,String> sources) {
        public Patch {
            if(parameters==null || modelInfo==null || sources==null || !Set.of("off_peak_pricing").containsAll(modelInfo.keySet()))throw AiJson.invalid();
            var normalized=new TreeMap<String,Object>();
            for(var e:parameters.entrySet()){
                if(!NativeCostSchema.fields().contains(e.getKey()) || "off_peak_pricing".equals(e.getKey()))throw AiJson.invalid();
                if(e.getValue()==null){if(!CLEARABLE.contains(e.getKey()))throw AiJson.invalid();normalized.put(e.getKey(),null);}
                else {var value=NativeCostSchema.normalize(Map.of(e.getKey(),e.getValue())).get(e.getKey());structure(e.getKey(),value);normalized.put(e.getKey(),value);}
            }
            parameters=Collections.unmodifiableMap(normalized);
            modelInfo=modelInfo.isEmpty()?Map.of():NativeCostSchema.normalize(modelInfo);sources=Map.copyOf(sources);
            parameters.values().forEach(NativeModelPricing::finite);modelInfo.values().forEach(NativeModelPricing::finite);
        }
    }
    private static final Set<String> TOKEN=Set.of("input_cost_per_token","output_cost_per_token","cache_read_input_token_cost","cache_creation_input_token_cost");
    private static final Set<String> SECOND=Set.of("input_cost_per_second","output_cost_per_second");
    // Fixed source update_db_model removes explicit nulls only for MirroredPricingParams.
    private static final Set<String> CLEARABLE=Set.of("input_cost_per_token","output_cost_per_token","input_cost_per_character","output_cost_per_character","cache_read_input_token_cost","cache_creation_input_token_cost","tiered_pricing");
    private NativeModelPricing(){ }
    public static Map<String,Object> schema(){
        return Map.of("catalogId",NativeCostSchema.CATALOG_ID,"catalogVersion",NativeCostSchema.CATALOG_VERSION,
            "catalogSha256",NativeCostSchema.CATALOG_SHA256,"fields",NativeCostSchema.fields().stream().sorted().toList(),
            "clearableFields",CLEARABLE.stream().sorted().toList());
    }
    public static Patch resolve(Edit edit,Map<String,Object> currentOverrides){
        if(edit==null || !"CNY".equals(edit.currency()) || edit.changes()==null || currentOverrides==null
            || edit.changes().size()>NativeCostSchema.fields().size())throw AiJson.invalid();
        var params=new TreeMap<String,Object>();var info=new TreeMap<String,Object>();var sources=new TreeMap<String,String>();
        for(var entry:edit.changes().entrySet()){
            String name=entry.getKey();var change=entry.getValue();
            if(name==null || !NativeCostSchema.fields().contains(name) || change==null || change.action()==null)throw AiJson.invalid();
            if(change.action()==Action.KEEP){empty(change);continue;}
            if(change.action()==Action.INHERIT_INPUT){
                empty(change);if(!"cache_read_input_token_cost".equals(name))throw AiJson.invalid();continue;
            }
            if(change.action()==Action.CLEAR){
                empty(change);if(!CLEARABLE.contains(name))throw new EnterpriseException("NATIVE_PRICE_CLEAR_UNSUPPORTED",422,"固定原生接口不支持清空此价格覆盖值",Map.of("field",name));
                params.put(name,null);sources.put(name,"NATIVE_FALLBACK_UNVERIFIED");continue;
            }
            Object value;
            if(TOKEN.contains(name) || SECOND.contains(name)){
                Unit expected=TOKEN.contains(name)?Unit.CNY_PER_MILLION_TOKENS:Unit.CNY_PER_SECOND;
                if(change.unit()!=expected || change.value()!=null)throw AiJson.invalid();
                BigDecimal amount=decimal(change.amount());value=TOKEN.contains(name)?amount.movePointLeft(6):amount;
            }else{
                if(change.unit()!=Unit.NATIVE || change.amount()!=null || change.value()==null)throw AiJson.invalid();value=numbers(change.value());
            }
            Object normalized;
            try{normalized=NativeCostSchema.normalize(Map.of(name,value)).get(name);}catch(EnterpriseException invalid){throw AiJson.invalid();}
            structure(name,normalized);
            finite(normalized);
            if("off_peak_pricing".equals(name))info.put(name,normalized);else params.put(name,normalized);
            sources.put(name,"EXPLICIT_CNY_DECLARATION");
        }
        var inherit=edit.changes().get("cache_read_input_token_cost");
        if(inherit!=null && inherit.action()==Action.INHERIT_INPUT){
            Object input=params.containsKey("input_cost_per_token")?params.get("input_cost_per_token"):currentOverrides.get("input_cost_per_token");
            if(!(input instanceof Number))throw new EnterpriseException("NATIVE_PRICE_INHERITANCE_UNRESOLVED",409,"继承需要已明确配置的输入价格，不能使用未知默认价格");
            var rate=new BigDecimal(input.toString());if(rate.signum()<0)throw AiJson.invalid();finite(rate);params.put("cache_read_input_token_cost",rate);sources.put("cache_read_input_token_cost","INPUT_OVERRIDE");
        }
        return new Patch(params,info,sources);
    }
    private static void empty(Change c){if(c.unit()!=null || c.amount()!=null || c.value()!=null)throw AiJson.invalid();}
    private static void structure(String field,Object value){
        if("tiered_pricing".equals(field) && value instanceof List<?> tiers){
            for(Object tier:tiers){
                Object raw=((Map<?,?>)tier).get("range");
                if(!(raw instanceof List<?> range) || range.size()!=2 || !(range.get(0) instanceof Number from) || !(range.get(1) instanceof Number to)
                    || new BigDecimal(to.toString()).compareTo(new BigDecimal(from.toString()))<=0)
                    throw new EnterpriseException("NATIVE_PRICE_STRUCTURE_UNSUPPORTED",422,"固定原生阶梯价格要求明确的起止数值，不能使用 null 无界范围",Map.of("field",field));
            }
        }
    }
    private static BigDecimal decimal(String text){
        if(text==null || !text.matches("(?:0|[1-9][0-9]{0,31})(?:\\.[0-9]{1,24})?"))throw AiJson.invalid();
        var n=new BigDecimal(text);if(n.precision()>38)throw AiJson.invalid();return n.stripTrailingZeros();
    }
    private static Object numbers(Object raw){
        if(raw instanceof String text && text.matches("(?:0|[1-9][0-9]{0,31})(?:\\.[0-9]{1,24})?"))return decimal(text);
        if(raw instanceof Map<?,?> map){var out=new TreeMap<String,Object>();for(var e:map.entrySet()){if(!(e.getKey() instanceof String name))throw AiJson.invalid();out.put(name,numbers(e.getValue()));}return out;}
        if(raw instanceof List<?> list)return list.stream().map(NativeModelPricing::numbers).toList();return raw;
    }
    private static void finite(Object raw){
        if(raw instanceof Number number){var n=new BigDecimal(number.toString());if(!Double.isFinite(n.doubleValue()) || BigDecimal.valueOf(n.doubleValue()).compareTo(n)!=0)throw new EnterpriseException("NATIVE_PRICE_PRECISION_UNSUPPORTED",422,"价格超过固定原生浮点表示范围");}
        else if(raw instanceof Map<?,?> map)map.values().forEach(NativeModelPricing::finite);
        else if(raw instanceof List<?> list)list.forEach(NativeModelPricing::finite);
    }
}
