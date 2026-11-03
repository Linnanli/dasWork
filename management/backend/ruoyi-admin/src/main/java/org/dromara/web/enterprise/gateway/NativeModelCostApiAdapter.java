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
    /** A local effective-price sample, never a supplier currency or whole-serving-set attestation. */
    public record ManagedSample(Map<String,Object> pricing,Map<String,String> sources,Catalog catalog,Instant observedAt) {
        public ManagedSample {pricing=NativeCostSchema.normalize(pricing);sources=Map.copyOf(sources);Objects.requireNonNull(catalog);Objects.requireNonNull(observedAt);}
        public String currencyEvidence(){return "UNVERIFIED";}
        public String scope(){return "MANAGEMENT_CHANNEL_SAMPLE";}
    }
    public record Sample(NativeModelApiAdapter.Specification specification,Catalog catalog,Map<String,Object> pricing,Instant observedAt){
        public Sample {if(specification==null || catalog==null || observedAt==null)throw NativeCostSchema.unavailable();pricing=NativeCostSchema.normalize(pricing);}
        public String pricingDigest(){return NativeCostSchema.pricingDigest(pricing);}
        public String scope(){return "MANAGEMENT_CHANNEL_SAMPLE";}
        public boolean catalogDeclarationMatches(){var c=specification.cost();return NativeCostSchema.CATALOG_ID.equals(c.catalogId()) && NativeCostSchema.CATALOG_VERSION.equals(c.catalogVersion()) && NativeCostSchema.CATALOG_SHA256.equals(c.catalogDigest());}
        public boolean declaredRatesMatch(){return specification.cost().pricing().entrySet().stream().allMatch(e->e.getValue().equals(pricing.get(e.getKey())));}
        public List<String> undeclaredFields(){return pricing.keySet().stream().filter(key->!specification.cost().pricing().containsKey(key)).sorted().toList();}
        public Map<String,Object> evidence(){
            var result=new LinkedHashMap<String,Object>();result.put("schemaVersion","LITELLM_NATIVE_COST_SAMPLE_V1");result.put("scope",scope());result.put("catalogId",NativeCostSchema.CATALOG_ID);result.put("catalogVersion",catalog.revision());result.put("catalogSha256",NativeCostSchema.CATALOG_SHA256);
            result.put("catalogLoadedAt",catalog.loadedAt().toString());result.put("pricing",pricing);result.put("pricingDigest",pricingDigest());result.put("catalogDeclarationMatches",catalogDeclarationMatches());result.put("declaredRatesMatch",declaredRatesMatch());result.put("undeclaredFields",undeclaredFields());
            result.put("currencyEvidence","UNVERIFIED");result.put("freezeState","UNVERIFIED");return Collections.unmodifiableMap(result);
        }
    }
    private final LiteLlmAdminAdapter transport;private final Clock clock;
    public NativeModelCostApiAdapter(LiteLlmAdminAdapter transport,Clock clock){this.transport=Objects.requireNonNull(transport);this.clock=Objects.requireNonNull(clock);}
    public ManagedSample observeManaged(NativeModelApiAdapter.ManagedSpecification spec,NativeModelApiAdapter.ManagedObservation configuration){
        if(spec==null || configuration==null || !spec.identity().equals(configuration.identity()) || !spec.commandId().equals(configuration.commandId()))throw AiJson.invalid();
        if(configuration.overrides().get("off_peak_pricing") instanceof Map<?,?> offPeak && offPeak.containsKey("off_peak_dates")){
            try{if(!new NativeProcessApiAdapter(transport).inspectPricingExtensions().offPeakDatesSupported())throw NativeCostSchema.unavailable();}
            catch(EnterpriseException unsupported){throw NativeCostSchema.unavailable();}
        }
        var before=source();var response=read("/utils/model_info?model="+spec.identity().deploymentId());
        if(!spec.identity().deploymentId().equals(response.get("model")) || !(response.get("model_info") instanceof Map<?,?> info)
            || !spec.identity().deploymentId().equals(info.get("key")))throw NativeCostSchema.unavailable();
        var metadata=new LinkedHashMap<Object,Object>(info);
        for(String key:List.of("dw_model_id","dw_mapping_revision"))if(info.get(key) instanceof Number value){
            try{if(new BigDecimal(value.toString()).compareTo(new BigDecimal(spec.metadata().get(key).toString()))!=0)throw NativeCostSchema.unavailable();}
            catch(NumberFormatException invalid){throw NativeCostSchema.unavailable();}metadata.put(key,spec.metadata().get(key));
        }
        try{NativeModelApiAdapter.verifyCurrentMetadata(spec,metadata);}catch(EnterpriseException mismatch){throw NativeCostSchema.unavailable();}
        var pricing=NativeCostSchema.normalize(info);var sources=new TreeMap<String,String>();
        for(var entry:pricing.entrySet()){
            boolean explicit=configuration.overrides().containsKey(entry.getKey());
            if(explicit && !entry.getValue().equals(configuration.overrides().get(entry.getKey())))throw NativeCostSchema.unavailable();
            sources.put(entry.getKey(),explicit?"EXPLICIT_OVERRIDE":"NATIVE_FALLBACK");
        }
        if(!pricing.entrySet().containsAll(configuration.overrides().entrySet()) || !before.equals(source()))throw NativeCostSchema.unavailable();
        return new ManagedSample(pricing,sources,before,clock.instant());
    }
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
