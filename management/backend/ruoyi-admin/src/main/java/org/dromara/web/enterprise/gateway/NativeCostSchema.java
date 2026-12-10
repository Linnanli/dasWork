package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.integration.AiJson;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.*;

/** Fixed native schema and content identity only. This class never evaluates a price or currency conversion. */
public final class NativeCostSchema {
    /** Immutable configured pricing authority; not currency provenance, fee settlement or fleet completeness. */
    public record CostExpectation(String effectiveCostDigest,Map<String,Object> pricing) {
        public CostExpectation {
            if(effectiveCostDigest==null || !effectiveCostDigest.matches("[0-9a-f]{64}"))throw AiJson.invalid();
            pricing=NativeCostSchema.normalize(pricing);
            if(pricing.isEmpty())throw AiJson.invalid();
        }
    }

    /** Catalog identity and supported pricing field names from the pinned gateway source. */
    private static final Map<String,Object> MANIFEST=load();
    public static final String CATALOG_ID=MANIFEST.get("catalogId").toString();
    public static final String CATALOG_VERSION=MANIFEST.get("catalogVersion").toString();
    public static final String CATALOG_SHA256=MANIFEST.get("catalogSha256").toString();
    private static final Set<String> FIELDS=Set.copyOf((List<String>)MANIFEST.get("pricingFields"));
    private NativeCostSchema(){ }
    public static Set<String> fields(){return FIELDS;}
    public static Map<String, Object> pricingFields(Map<?, ?> source) {
        var pricing = new LinkedHashMap<String, Object>();
        for (String field : FIELDS) if (source.get(field) != null) pricing.put(field, source.get(field));
        return pricing;
    }
    /** Native requests and frozen values keep numeric JSON types independently of public decimal presentation. */
    public static String writeValues(Map<String,?> values){return NativeProtocolJson.write(values);}
    @SuppressWarnings("unchecked") public static Map<String,Object> readEvidence(String text){return NativeProtocolJson.read(text,Map.class);}
    /** Public decimal values stay textual so browser number conversion cannot alter the retained evidence. */
    public static Object display(Object value){
        if(value instanceof Number n)return new BigDecimal(n.toString()).toPlainString();
        if(value instanceof Map<?,?> map){var result=new LinkedHashMap<String,Object>();map.forEach((k,v)->result.put(k.toString(),display(v)));return result;}
        if(value instanceof List<?> list)return list.stream().map(NativeCostSchema::display).toList();return value;
    }
    public static Map<String,Object> normalize(Map<?,?> raw){
        if(raw==null)throw unavailable();var result=new TreeMap<String,Object>();
        for(var entry:raw.entrySet()){
            if(!(entry.getKey() instanceof String name))throw unavailable();Object value=entry.getValue();if(value==null || name.startsWith("dw_"))continue;
            if(!FIELDS.contains(name)){if(pricingName(name))throw unavailable();continue;}
            result.put(name,normalizeField(name,value));
        }
        if(result.isEmpty())throw unavailable();return Collections.unmodifiableMap(result);
    }
    private static boolean pricingName(String name){return List.of("cost","pricing","price","billing","multiplier","discount","fee").stream().anyMatch(name::contains);}
    private static Object normalizeField(String name,Object value){
        if("tiered_pricing".equals(name)){
            if(!(value instanceof List<?> tiers) || tiers.size()>256)throw unavailable();var result=new ArrayList<Object>();
            for(Object tier:tiers){if(!(tier instanceof Map<?,?> row) || row.isEmpty() || row.size()>FIELDS.size())throw unavailable();var normalized=new TreeMap<String,Object>();
                for(var e:row.entrySet()){
                    if(!(e.getKey() instanceof String key))throw unavailable();
                    if(Set.of("range","max_results_range").contains(key)){
                        if(!(e.getValue() instanceof List<?> bounds) || bounds.size()!=2)throw unavailable();
                        var range=new ArrayList<Object>();for(Object bound:bounds)range.add(bound==null?null:number(bound));normalized.put(key,Collections.unmodifiableList(range));
                    }else{if(!FIELDS.contains(key) || Set.of("tiered_pricing","off_peak_pricing","web_search_billing_unit","search_context_cost_per_query").contains(key))throw unavailable();normalized.put(key,number(e.getValue()));}
                }result.add(Collections.unmodifiableMap(normalized));
            }return List.copyOf(result);
        }
        if("off_peak_pricing".equals(name)){
            if(!(value instanceof Map<?,?> row) || row.isEmpty() || row.size()>10)throw unavailable();var result=new TreeMap<String,Object>();
            for(var e:row.entrySet()){
                if("hours_utc".equals(e.getKey())){
                    if(e.getValue() instanceof String text)result.put("hours_utc",hours(text));
                    else if(e.getValue() instanceof List<?> list && list.size()<=64){var times=new ArrayList<String>();for(Object h:list){if(!(h instanceof String text))throw unavailable();times.add(hours(text));}result.put("hours_utc",List.copyOf(times));}else throw unavailable();
                }else if("windows".equals(e.getKey())){
                    if(!(e.getValue() instanceof List<?> windows) || windows.size()>64)throw unavailable();var normalized=new ArrayList<Object>();
                    for(Object window:windows){if(!(window instanceof Map<?,?> map) || !Set.of("hours_utc","weekdays").containsAll(map.keySet()))throw unavailable();var w=new TreeMap<String,Object>();
                        if(map.containsKey("hours_utc")){
                            Object hours=map.get("hours_utc");if(hours instanceof String text)w.put("hours_utc",hours(text));
                            else if(hours instanceof List<?> list && list.size()<=64){var times=new ArrayList<String>();for(Object h:list){if(!(h instanceof String text))throw unavailable();times.add(hours(text));}w.put("hours_utc",List.copyOf(times));}else throw unavailable();
                        }
                        if(map.containsKey("weekdays")){if(!(map.get("weekdays") instanceof List<?> days) || days.size()>7)throw unavailable();var selected=new ArrayList<BigDecimal>();for(Object day:days){var n=number(day);if(n.scale()>0 || n.compareTo(BigDecimal.ONE)<0 || n.compareTo(BigDecimal.valueOf(7))>0)throw unavailable();selected.add(n);}w.put("weekdays",List.copyOf(selected));}
                        normalized.add(Collections.unmodifiableMap(w));
                    }result.put("windows",List.copyOf(normalized));
                }else if("off_peak_dates".equals(e.getKey())){
                    if(!(e.getValue() instanceof List<?> dates) || dates.isEmpty() || dates.size()>366
                        || !(row.get("weekday_timezone") instanceof String calendar) || !Set.of("UTC","Asia/Shanghai").contains(calendar))throw unavailable();
                    var selected=new TreeSet<String>();
                    for(Object valueDate:dates){
                        if(!(valueDate instanceof String date) || !date.matches("[0-9]{4}-[0-9]{2}-[0-9]{2}")
                            || date.startsWith("0000") || !selected.add(date))throw unavailable();
                        try{if(!java.time.LocalDate.parse(date).toString().equals(date))throw unavailable();}
                        catch(java.time.DateTimeException invalid){throw unavailable();}
                    }
                    result.put("off_peak_dates",List.copyOf(selected));
                }else if("weekday_timezone".equals(e.getKey())){
                    if(!(e.getValue() instanceof String zone) || !Set.of("UTC","Asia/Shanghai").contains(zone))throw unavailable();
                    result.put("weekday_timezone",e.getValue());
                }else if(Set.of("input_cost_per_token","output_cost_per_token","output_cost_per_reasoning_token","cache_read_input_token_cost","cache_creation_input_token_cost").contains(e.getKey()))result.put(e.getKey().toString(),number(e.getValue()));else throw unavailable();
            }return Collections.unmodifiableMap(result);
        }
        boolean searchCostTable = "search_context_cost_per_query".equals(name)
            || ("search_queries_cost_per_query".equals(name) && value instanceof Map<?,?>);
        if(searchCostTable || "guardrail_cost_per_unit".equals(name)){
            Set<String> keys=searchCostTable?Set.of("search_context_size_low","search_context_size_medium","search_context_size_high"):Set.of("automatedReasoningPolicyUnits","contentPolicyImageUnits","contentPolicyUnits","contextualGroundingPolicyUnits","sensitiveInformationPolicyFreeUnits","sensitiveInformationPolicyUnits","topicPolicyUnits","wordPolicyUnits");
            if(!(value instanceof Map<?,?> table) || table.isEmpty() || !keys.containsAll(table.keySet()))throw unavailable();var result=new TreeMap<String,Object>();
            for(var e:table.entrySet())result.put(e.getKey().toString(),number(e.getValue()));return Collections.unmodifiableMap(result);
        }
        if("web_search_billing_unit".equals(name)){if(!"per_query".equals(value))throw unavailable();return value;}
        return number(value);
    }
    private static String hours(String text){if(!text.matches("(?:[01][0-9]|2[0-3]):[0-5][0-9]-(?:[01][0-9]|2[0-3]):[0-5][0-9]"))throw unavailable();return text;}
    private static BigDecimal number(Object value){
        if(!(value instanceof Number number))throw unavailable();
        try{var decimal=new BigDecimal(number.toString());if(decimal.signum()<0 || decimal.precision()>38 || Math.abs(decimal.scale())>128)throw unavailable();return decimal.stripTrailingZeros();}
        catch(NumberFormatException failure){throw unavailable();}
    }
    /** Canonical native values, including all retained nested fee structures. It is a fingerprint, never a charge. */
    public static String pricingDigest(Map<String,Object> pricing){return sha256("LITELLM_NATIVE_OBSERVED_PRICING_V1\n"+CATALOG_SHA256+"\n"+canonical(pricing)+"\n");}
    static String canonical(Object value){
        if(value==null)return "null";if(value instanceof BigDecimal n)return n.toPlainString();if(value instanceof String s)return NativeProtocolJson.write(s);
        if(value instanceof Map<?,?> map){var parts=new ArrayList<String>();var sorted=new TreeMap<String,Object>();map.forEach((k,v)->sorted.put(k.toString(),v));sorted.forEach((k,v)->parts.add(NativeProtocolJson.write(k)+":"+canonical(v)));return "{"+String.join(",",parts)+"}";}
        if(value instanceof List<?> list)return "["+String.join(",",list.stream().map(NativeCostSchema::canonical).toList())+"]";throw unavailable();
    }
    private static String sha256(String text){try{return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(text.getBytes(StandardCharsets.UTF_8)));}catch(java.security.NoSuchAlgorithmException impossible){throw new IllegalStateException(impossible);}}
    @SuppressWarnings("unchecked") private static Map<String,Object> load(){try(var input=NativeCostSchema.class.getResourceAsStream("/native/litellm-pricing-schema-v1.json")){if(input==null)throw new IllegalStateException("Native pricing manifest unavailable");return NativeProtocolJson.read(new String(input.readAllBytes(),StandardCharsets.UTF_8),Map.class);}catch(java.io.IOException failure){throw new IllegalStateException("Native pricing manifest unavailable");}}
    public static EnterpriseException unavailable(){return new EnterpriseException("NATIVE_MODEL_COST_UNVERIFIED",503,"原生成本或目录来源尚未核验");}
}
