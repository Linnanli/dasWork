package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.integration.AiContentHash;
import org.dromara.web.enterprise.integration.AiJson;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.time.*;
import java.util.*;

/** Native configuration and cost observations used by integration tests and legacy history fixtures. */
public final class NativeModelCostApiAdapter {
    /** Explicit overrides only. Native fallback prices and their currency remain unverified. */
    public record ManagedObservation(NativeModelApiAdapter.ManagedIdentity identity,String commandId,Map<String,Object> overrides,Instant observedAt) {
        public String scope(){return "PROCESS_LOCAL";}
    }

    public record Catalog(String revision, String sha256, Instant loadedAt) {
        public Catalog {
            if (revision == null || !revision.matches("[0-9a-f]{40}") ||
                sha256 == null || !sha256.matches("[0-9a-f]{64}") || loadedAt == null) {
                throw NativeCostSchema.unavailable();
            }
        }
    }
    /** A local effective-price sample, never a supplier currency or whole-serving-set attestation. */
    public record ManagedSample(Map<String,Object> pricing,Map<String,String> sources,Catalog catalog,Instant observedAt) {
        public ManagedSample {pricing=NativeCostSchema.normalize(pricing);sources=Map.copyOf(sources);Objects.requireNonNull(catalog);Objects.requireNonNull(observedAt);}
        public String currencyEvidence(){return "UNVERIFIED";}
        public String scope(){return "MANAGEMENT_CHANNEL_SAMPLE";}
    }
    public record Sample(NativeModelApiAdapter.Specification specification,Catalog catalog,Map<String,Object> pricing,Instant observedAt){
        public Sample {if(specification==null || catalog==null || observedAt==null)throw NativeCostSchema.unavailable();pricing=NativeCostSchema.normalize(pricing);}
        public String pricingDigest() {
            var evidence = "LITELLM_NATIVE_OBSERVED_PRICING_V1\n" + catalog.sha256() + "\n" +
                NativeCostSchema.canonical(pricing) + "\n";
            return AiContentHash.sha256(evidence.getBytes(StandardCharsets.UTF_8));
        }
        public String scope(){return "MANAGEMENT_CHANNEL_SAMPLE";}
        public boolean catalogDeclarationMatches() {
            var declared = specification.cost();
            return NativeCostSchema.CATALOG_ID.equals(declared.catalogId()) &&
                catalog.revision().equals(declared.catalogVersion()) &&
                catalog.sha256().equals(declared.catalogDigest());
        }
        public boolean declaredRatesMatch(){return specification.cost().pricing().entrySet().stream().allMatch(e->e.getValue().equals(pricing.get(e.getKey())));}
        public List<String> undeclaredFields(){return pricing.keySet().stream().filter(key->!specification.cost().pricing().containsKey(key)).sorted().toList();}
        public Map<String,Object> evidence(){
            var result=new LinkedHashMap<String,Object>();result.put("schemaVersion","LITELLM_NATIVE_COST_SAMPLE_V1");result.put("scope",scope());result.put("catalogId",NativeCostSchema.CATALOG_ID);result.put("catalogVersion",catalog.revision());result.put("catalogSha256",catalog.sha256());
            result.put("catalogLoadedAt",catalog.loadedAt().toString());result.put("pricing",pricing);result.put("pricingDigest",pricingDigest());result.put("catalogDeclarationMatches",catalogDeclarationMatches());result.put("declaredRatesMatch",declaredRatesMatch());result.put("undeclaredFields",undeclaredFields());
            result.put("currencyEvidence","UNVERIFIED");result.put("freezeState","UNVERIFIED");return Collections.unmodifiableMap(result);
        }
    }
    private final LiteLlmAdminAdapter transport;private final Clock clock;
    public NativeModelCostApiAdapter(LiteLlmAdminAdapter transport,Clock clock){this.transport=Objects.requireNonNull(transport);this.clock=Objects.requireNonNull(clock);}
    /** Read-only reconciliation never repeats a write, including after missing/failed reads. */
    public ManagedObservation observeManaged(NativeModelApiAdapter.ManagedSpecification spec){
        if(spec==null)throw AiJson.invalid();
        var response=transport.exchange("GET","/model/info?litellm_model_id="+spec.identity().deploymentId(),null);
        try{
            var result=NativeProtocolJson.read(response.body());
            if(response.status()!=200 || !(result instanceof Map<?,?> body) || !(body.get("data") instanceof List<?> rows) || rows.size()!=1 || !(rows.getFirst() instanceof Map<?,?> row)
                || !spec.identity().route().equals(row.get("model_name")) || !(row.get("model_info") instanceof Map<?,?> info)
                || !(row.get("litellm_params") instanceof Map<?,?> params))throw unknown();
            NativeModelApiAdapter.verifyCurrentMetadata(spec,info);
            for(String forbidden:List.of("api_key","api_version","custom_llm_provider","extra_headers"))if(params.get(forbidden)!=null)throw unknown();
            for(var e:spec.parameters().entrySet()){
                Object actual=params.get(e.getKey());
                if(e.getValue()==null){if(actual!=null)throw unknown();}
                else if(NativeCostSchema.fields().contains(e.getKey())){
                    if(!Map.of(e.getKey(),e.getValue()).equals(NativeCostSchema.normalize(Map.of(e.getKey(),actual==null?"missing":actual))))throw unknown();
                }else if(!e.getValue().equals(actual))throw unknown();
            }
            var pricing=new TreeMap<String,Object>();
            for(var e:params.entrySet())if(NativeCostSchema.fields().contains(e.getKey()) && e.getValue()!=null)pricing.put(e.getKey().toString(),e.getValue());
            if(info.get("off_peak_pricing")!=null)pricing.put("off_peak_pricing",info.get("off_peak_pricing"));
            var normalized=pricing.isEmpty()?Map.<String,Object>of():NativeCostSchema.normalize(pricing);
            return new ManagedObservation(spec.identity(),spec.commandId(),normalized,clock.instant());
        }catch(RuntimeException invalid){throw unknown();}finally{Arrays.fill(response.body(),(byte)0);}
    }
    private static EnterpriseException unknown() {
        return new EnterpriseException("NATIVE_MODEL_RESULT_UNKNOWN",503,"原生模型结果尚未核验，不能重复发送写入");
    }

    public ManagedSample observeManaged(NativeModelApiAdapter.ManagedSpecification spec,ManagedObservation configuration){
        if(spec==null || configuration==null || !spec.identity().equals(configuration.identity()) || !spec.commandId().equals(configuration.commandId()))throw AiJson.invalid();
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
        var revision = Objects.toString(info.get("source_revision"), null);
        if (!NativeCostSchema.CATALOG_VERSION.equals(revision)) throw NativeCostSchema.unavailable();
        try {
            return new Catalog(revision, NativeCostSchema.CATALOG_SHA256, Instant.parse(info.get("loaded_at").toString()));
        } catch (RuntimeException invalid) {
            throw NativeCostSchema.unavailable();
        }
    }
    private Map<String,Object> read(String path){
        LiteLlmAdminAdapter.Response response;
        try{response=transport.exchange("GET",path,null);}catch(EnterpriseException failure){throw NativeCostSchema.unavailable();}
        try{if(response.status()!=200)throw NativeCostSchema.unavailable();return NativeCostSchema.readEvidence(java.nio.charset.StandardCharsets.UTF_8.newDecoder().onMalformedInput(java.nio.charset.CodingErrorAction.REPORT).onUnmappableCharacter(java.nio.charset.CodingErrorAction.REPORT).decode(java.nio.ByteBuffer.wrap(response.body())).toString());}
        catch(RuntimeException | java.nio.charset.CharacterCodingException invalid){throw NativeCostSchema.unavailable();}finally{Arrays.fill(response.body(),(byte)0);}
    }
}
