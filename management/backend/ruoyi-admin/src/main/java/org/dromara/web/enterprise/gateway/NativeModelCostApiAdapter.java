package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.integration.AiJson;
import java.math.BigDecimal;
import java.time.*;
import java.util.*;

/** Read-only native cost sample. Three GETs cannot prove process identity, currency provenance or serving-set adoption. */
public final class NativeModelCostApiAdapter {
    public record Catalog(String revision,Instant loadedAt){
        public Catalog {if(!NativeCostSchema.CATALOG_VERSION.equals(revision) || loadedAt==null)throw NativeCostSchema.unavailable();}
    }
    public record Sample(NativeModelApiAdapter.Specification specification,Catalog catalog,Map<String,Object> pricing,Instant observedAt){
        public Sample {if(specification==null || catalog==null || observedAt==null)throw NativeCostSchema.unavailable();pricing=NativeCostSchema.normalize(pricing);}
        public String pricingDigest(){return NativeCostSchema.pricingDigest(pricing);}
        public String scope(){return "MANAGEMENT_CHANNEL_SAMPLE";}
        public boolean catalogDeclarationMatches(){var c=specification.cost();return NativeCostSchema.CATALOG_ID.equals(c.catalogId()) && NativeCostSchema.CATALOG_VERSION.equals(c.catalogVersion()) && NativeCostSchema.CATALOG_SHA256.equals(c.catalogDigest());}
        public boolean declaredRatesMatch(){return specification.cost().fields().entrySet().stream().allMatch(e->pricing.get(e.getKey()) instanceof BigDecimal actual && actual.compareTo(e.getValue())==0);}
        public List<String> undeclaredFields(){return pricing.keySet().stream().filter(key->!specification.cost().fields().containsKey(key)).sorted().toList();}
        public Map<String,Object> evidence(){
            var result=new LinkedHashMap<String,Object>();result.put("schemaVersion","LITELLM_NATIVE_COST_SAMPLE_V1");result.put("scope",scope());result.put("catalogId",NativeCostSchema.CATALOG_ID);result.put("catalogVersion",catalog.revision());result.put("catalogSha256",NativeCostSchema.CATALOG_SHA256);
            result.put("catalogLoadedAt",catalog.loadedAt().toString());result.put("pricing",pricing);result.put("pricingDigest",pricingDigest());result.put("catalogDeclarationMatches",catalogDeclarationMatches());result.put("declaredRatesMatch",declaredRatesMatch());result.put("undeclaredFields",undeclaredFields());
            result.put("currencyEvidence","UNVERIFIED");result.put("freezeState","UNVERIFIED");return Collections.unmodifiableMap(result);
        }
    }
    private final LiteLlmAdminAdapter transport;private final Clock clock;
    public NativeModelCostApiAdapter(LiteLlmAdminAdapter transport,Clock clock){this.transport=Objects.requireNonNull(transport);this.clock=Objects.requireNonNull(clock);}
    public Sample observe(NativeModelApiAdapter.Specification specification){
        if(specification==null)throw AiJson.invalid();var before=source();var response=read("/utils/model_info?model="+specification.identity().deploymentId());
        if(!specification.identity().deploymentId().equals(response.get("model")) || !(response.get("model_info") instanceof Map<?,?> info)
            || !specification.identity().deploymentId().equals(info.get("key")))throw NativeCostSchema.unavailable();
        try{verifyCostMetadata(specification,info);}catch(EnterpriseException unknown){throw NativeCostSchema.unavailable();}
        var pricing=NativeCostSchema.normalize(info);var after=source();if(!before.equals(after))throw NativeCostSchema.unavailable();
        return new Sample(specification,before,pricing,clock.instant());
    }
    /** Fixed native register_model converts numeric metadata strings to numbers in the raw cost map. */
    private static void verifyCostMetadata(NativeModelApiAdapter.Specification specification,Map<?,?> raw){
        var metadata=new LinkedHashMap<Object,Object>(raw);
        for(String key:Set.of("dw_model_id","dw_model_revision","dw_price_revision","dw_provider_id","dw_provider_config_version","dw_credential_version")){
            Object value=raw.get(key);Object expected=specification.metadata().get(key);
            if(value instanceof Number number){
                try{if(new BigDecimal(number.toString()).compareTo(new BigDecimal(expected.toString()))!=0)throw NativeCostSchema.unavailable();}
                catch(NumberFormatException invalid){throw NativeCostSchema.unavailable();}metadata.put(key,expected);
            }
        }
        NativeModelApiAdapter.verifyMetadata(specification,metadata);
    }
    private Catalog source(){
        var info=read("/model/cost_map/source");
        if(!"local".equals(info.get("source")) || !Boolean.TRUE.equals(info.get("is_env_forced")) || info.get("url")!=null || info.get("etag")!=null || info.get("fallback_reason")!=null)throw NativeCostSchema.unavailable();
        try{return new Catalog(Objects.toString(info.get("source_revision"),null),Instant.parse(info.get("loaded_at").toString()));}catch(RuntimeException invalid){throw NativeCostSchema.unavailable();}
    }
    private Map<String,Object> read(String path){
        LiteLlmAdminAdapter.Response response;
        try{response=transport.exchange("GET",path,null);}catch(EnterpriseException failure){throw NativeCostSchema.unavailable();}
        try{if(response.status()!=200)throw NativeCostSchema.unavailable();return NativeCostSchema.readEvidence(java.nio.charset.StandardCharsets.UTF_8.newDecoder().onMalformedInput(java.nio.charset.CodingErrorAction.REPORT).onUnmappableCharacter(java.nio.charset.CodingErrorAction.REPORT).decode(java.nio.ByteBuffer.wrap(response.body())).toString());}
        catch(RuntimeException | java.nio.charset.CharacterCodingException invalid){throw NativeCostSchema.unavailable();}finally{Arrays.fill(response.body(),(byte)0);}
    }
}
