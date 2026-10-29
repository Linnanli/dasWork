package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.integration.AiJson;
import org.dromara.web.enterprise.model.AiCatalogPolicy;
import java.math.BigDecimal;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.*;
import java.util.*;

/** Fixed-source model API boundary. A database ACK and a process-local observation are independent evidence.
 * The caller must persist a once-send claim before each write; this adapter neither retries nor grants activation/retirement. */
public final class NativeModelApiAdapter {
    public record Identity(long modelId,long modelRevision,long priceRevision,String deploymentId,String originCommandId,String operationId) {
        public Identity {
            if(modelId<1 || modelRevision<1 || priceRevision<1)throw AiJson.invalid();
            deploymentId=AiJson.uuid(deploymentId).toString();originCommandId=AiJson.uuid(originCommandId).toString();operationId=AiJson.uuid(operationId).toString();
        }
        public String route(){return "dw-model-"+modelId+"-r"+modelRevision+"-p"+priceRevision;}
    }
    /** Values are already denominated in CNY per token. No currency conversion or Java fee calculation occurs here.
     * Catalog provenance and completeness must be established by the resolver before a business candidate can qualify. */
    public record CostConfiguration(String catalogId,String catalogVersion,String catalogDigest,String currency,Map<String,BigDecimal> fields,
        @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_EMPTY) Map<String,Object> offPeakPricing) {
        private static final Set<String> REQUIRED=Set.of("input_cost_per_token","output_cost_per_token");
        private static final Set<String> SUPPORTED=Set.of("input_cost_per_token","output_cost_per_token","cache_read_input_token_cost");
        public CostConfiguration(String catalogId,String catalogVersion,String catalogDigest,String currency,Map<String,BigDecimal> fields){
            this(catalogId,catalogVersion,catalogDigest,currency,fields,Map.of());
        }
        public CostConfiguration {
            token(catalogId,200);token(catalogVersion,128);digest(catalogDigest);
            if(!NativeV1Contracts.CURRENCY.equals(currency) || fields==null || !fields.keySet().containsAll(REQUIRED))throw AiJson.invalid();
            if(!SUPPORTED.containsAll(fields.keySet()))throw new EnterpriseException("REQUIREMENT_GAP",422,"该原生成本字段尚未核验");
            var copy=new TreeMap<String,BigDecimal>();
            for(var field:fields.entrySet()){
                var value=field.getValue();
                if(value==null || value.signum()<0 || value.precision()>38 || value.scale()>18
                    || !Double.isFinite(value.doubleValue()) || BigDecimal.valueOf(value.doubleValue()).compareTo(value)!=0)throw AiJson.invalid();
                copy.put(field.getKey(),value.stripTrailingZeros());
            }
            fields=Collections.unmodifiableMap(copy);
            if(offPeakPricing==null)throw AiJson.invalid();
            if(!offPeakPricing.isEmpty()){
                var required=Set.of("input_cost_per_token","output_cost_per_token","cache_read_input_token_cost","windows");
                if(!offPeakPricing.keySet().containsAll(required)
                    || !Set.of("input_cost_per_token","output_cost_per_token","cache_read_input_token_cost","windows","weekday_timezone","off_peak_dates").containsAll(offPeakPricing.keySet()))throw AiJson.invalid();
                for(String key:SUPPORTED){
                    Object raw=offPeakPricing.get(key);if(!(raw instanceof BigDecimal value) || value.signum()<0 || value.precision()>38 || value.scale()>18
                        || !Double.isFinite(value.doubleValue()) || BigDecimal.valueOf(value.doubleValue()).compareTo(value)!=0)throw AiJson.invalid();
                }
                if(!(offPeakPricing.get("windows") instanceof List<?> windows) || windows.isEmpty() || windows.size()>64)throw AiJson.invalid();
                for(Object raw:windows){
                    if(!(raw instanceof Map<?,?> window) || !window.keySet().equals(Set.of("hours_utc","weekdays"))
                        || !(window.get("hours_utc") instanceof List<?> hours) || hours.isEmpty() || hours.size()>64 || new HashSet<>(hours).size()!=hours.size()
                        || !(window.get("weekdays") instanceof List<?> days) || days.isEmpty() || new HashSet<>(days).size()!=days.size())throw AiJson.invalid();
                }
                offPeakPricing=offPeakValues(offPeakPricing);
            }else offPeakPricing=Map.of();
        }
        @SuppressWarnings("unchecked") private static Map<String,Object> offPeakValues(Map<String,Object> values){
            try{return (Map<String,Object>)NativeCostSchema.normalize(Map.of("off_peak_pricing",values)).get("off_peak_pricing");}
            catch(EnterpriseException invalid){throw AiJson.invalid();}
        }
        /** The full immutable native configuration, including the schedule; no charge is evaluated here. */
        public Map<String,Object> pricing(){
            var values=new TreeMap<String,Object>(fields);if(!offPeakPricing.isEmpty())values.put("off_peak_pricing",offPeakPricing);
            return Collections.unmodifiableMap(values);
        }
        /** Versioned canonical metadata fingerprint, not an accounting formula or proof of the source currency. */
        public String effectiveDigest(){
            var text=new StringBuilder("LITELLM_NATIVE_COST_FIELDS_V1\nCNY\n");
            fields.forEach((key,value)->text.append(key).append('=').append(value.toPlainString()).append('\n'));
            String canonical=offPeakPricing.isEmpty()?text.toString():"LITELLM_NATIVE_COST_FIELDS_V2\nCNY\n"+NativeCostSchema.canonical(pricing())+"\n";
            try{return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(canonical.getBytes(StandardCharsets.UTF_8)));}
            catch(java.security.NoSuchAlgorithmException failure){throw new IllegalStateException(failure);}
        }
    }
    /** Server-owned immutable snapshots only. Never construct this from a desktop-provided native identifier or secret. */
    public record Specification(Identity identity,long providerConfigVersion,String protocolProfileId,String apiBase,String upstreamModel,
        NativeCredentialApiAdapter.Reference credential,CostConfiguration cost) {
        public Specification {
            if(identity==null || providerConfigVersion<1 || credential==null || cost==null)throw AiJson.invalid();
            if(!AiCatalogPolicy.PROTOCOL.equals(protocolProfileId))throw new EnterpriseException("PROTOCOL_NOT_SUPPORTED",400,"协议尚未支持");
            try {
                var endpoint=URI.create(apiBase);
                if(!"https".equals(endpoint.getScheme()) || endpoint.getHost()==null || endpoint.getRawUserInfo()!=null
                    || endpoint.getRawQuery()!=null || endpoint.getRawFragment()!=null || endpoint.getPort()!=-1 && endpoint.getPort()!=443
                    || apiBase.length()>2048 || apiBase.codePoints().anyMatch(Character::isISOControl))throw AiJson.invalid();
            }catch(IllegalArgumentException | NullPointerException failure){throw AiJson.invalid();}
            if(upstreamModel==null || !upstreamModel.matches("openai/[A-Za-z0-9][A-Za-z0-9._/-]{0,255}"))throw AiJson.invalid();
        }
        Map<String,Object> metadata(){
            var info=new LinkedHashMap<String,Object>();info.put("id",identity.deploymentId());info.put("dw_contract",NativeV1Contracts.VERSION);
            info.put("dw_model_id",String.valueOf(identity.modelId()));info.put("dw_model_revision",String.valueOf(identity.modelRevision()));
            info.put("dw_price_revision",String.valueOf(identity.priceRevision()));info.put("dw_origin_command_id",identity.originCommandId());info.put("dw_operation_id",identity.operationId());
            info.put("dw_provider_id",String.valueOf(credential.providerId()));info.put("dw_provider_config_version",String.valueOf(providerConfigVersion));
            info.put("dw_credential_version",String.valueOf(credential.credentialVersion()));info.put("dw_credential_origin_command_id",credential.originCommandId());
            info.put("dw_credential_operation_id",credential.operationId());info.put("dw_currency",cost.currency());info.put("dw_cost_catalog_id",cost.catalogId());
            info.put("dw_cost_catalog_version",cost.catalogVersion());info.put("dw_cost_catalog_digest",cost.catalogDigest());info.put("dw_effective_cost_digest",cost.effectiveDigest());
            if(!cost.offPeakPricing().isEmpty())info.put("off_peak_pricing",cost.offPeakPricing());
            return Collections.unmodifiableMap(info);
        }
        Map<String,Object> parameters(){
            var parameters=new LinkedHashMap<String,Object>();parameters.put("model",upstreamModel);parameters.put("api_base",apiBase);
            parameters.put("litellm_credential_name",credential.name());parameters.putAll(cost.fields());return Collections.unmodifiableMap(parameters);
        }
        Map<String,Object> body(){return Map.of("model_name",identity.route(),"litellm_params",parameters(),"model_info",metadata());}
    }
    /** Only the original create caller may persist this ACK. A GET cannot reconstruct it. */
    public record WriteAcknowledgement(Identity identity,String effectiveCostDigest,Instant acknowledgedAt) { }
    /** This proves only the receiving process's visible mapping, not all workers, source completeness or serving adoption. */
    public record Observation(Identity identity,String effectiveCostDigest,Instant observedAt) {
        public String scope(){return "PROCESS_LOCAL";}
    }
    /** Only the original delete sender may persist this ACK; a later GET cannot reconstruct it. */
    public record DeleteAcknowledgement(Identity identity,String effectiveCostDigest,Instant acknowledgedAt) { }
    /** A missing targeted row can also be hidden by native callbacks. NOT_VISIBLE is never deletion or drain proof. */
    public record DeletionObservation(Identity identity,String effectiveCostDigest,String visibility,Instant observedAt) {
        public String scope(){return "PROCESS_LOCAL";}
    }
    private final LiteLlmAdminAdapter transport;private final AiJson json;private final AiCatalogPolicy policy;private final Clock clock;
    public NativeModelApiAdapter(LiteLlmAdminAdapter transport,AiJson json,AiCatalogPolicy policy,Clock clock){
        this.transport=Objects.requireNonNull(transport);this.json=Objects.requireNonNull(json);this.policy=Objects.requireNonNull(policy);this.clock=Objects.requireNonNull(clock);
    }
    /** Sends one request outside a business transaction, after a durable once-send claim. Never PATCH a used deployment. */
    public WriteAcknowledgement create(Specification specification){
        if(specification==null)throw AiJson.invalid();
        if(!specification.apiBase().equals(policy.endpoint(specification.apiBase())))throw AiJson.invalid();
        var response=exchange("POST","/model/new",NativeCostSchema.writeValues(specification.body()));
        try {
            if(response.status()!=200)throw unknown();var row=decode(response.body());
            if(!specification.identity().deploymentId().equals(row.get("model_id")) || !specification.identity().route().equals(row.get("model_name")))throw unknown();
            // The fixed source has canonical object and Prisma JSON-string row forms. Never decode/retain encrypted params.
            Object info=row.get("model_info");
            if(info instanceof String text)verifyMetadata(specification,decodeJson(text));
            else if(info instanceof Map<?,?> metadata)verifyMetadata(specification,metadata);
            else throw unknown();
            return new WriteAcknowledgement(specification.identity(),specification.cost().effectiveDigest(),clock.instant());
        }finally{Arrays.fill(response.body(),(byte)0);}
    }
    /** A failed/missing targeted GET stays UNKNOWN and never permits repeating the original POST. */
    public Observation lookup(Specification specification){
        if(specification==null)throw AiJson.invalid();
        var response=exchange("GET","/model/info?litellm_model_id="+specification.identity().deploymentId(),null);
        try {
            if(response.status()!=200)throw unknown();verifyVisibleMapping(specification,response.body());
            return new Observation(specification.identity(),specification.cost().effectiveDigest(),clock.instant());
        }finally{Arrays.fill(response.body(),(byte)0);}
    }
    /** Sends only the original deployment ID after exact readback. Caller must durably claim deletion and exclude
     * active, candidate and in-flight references first; native DELETE has no conditional metadata match. */
    public DeleteAcknowledgement delete(Specification specification){
        lookup(specification);
        var response=exchange("POST","/model/delete",json.write(Map.of("id",specification.identity().deploymentId())));
        try {
            if(response.status()!=200 || !Map.of("message","Model: "+specification.identity().deploymentId()+" deleted successfully").equals(decode(response.body())))throw unknown();
            return new DeleteAcknowledgement(specification.identity(),specification.cost().effectiveDigest(),clock.instant());
        }finally{Arrays.fill(response.body(),(byte)0);}
    }
    /** Read-only recovery: never issues DELETE or turns local invisibility into a deletion ACK. */
    public DeletionObservation observeDeletion(Specification specification){
        if(specification==null)throw AiJson.invalid();
        var response=exchange("GET","/model/info?litellm_model_id="+specification.identity().deploymentId(),null);
        try {
            if(response.status()==400 && Map.of("detail",Map.of("error","Model id = "+specification.identity().deploymentId()+" not found on litellm proxy")).equals(decode(response.body())))
                return new DeletionObservation(specification.identity(),specification.cost().effectiveDigest(),"NOT_VISIBLE",clock.instant());
            if(response.status()!=200)throw unknown();verifyVisibleMapping(specification,response.body());
            return new DeletionObservation(specification.identity(),specification.cost().effectiveDigest(),"PRESENT",clock.instant());
        }finally{Arrays.fill(response.body(),(byte)0);}
    }
    private void verifyVisibleMapping(Specification specification,byte[] body){
        var result=decode(body);
        if(!(result.get("data") instanceof List<?> rows) || rows.size()!=1 || !(rows.getFirst() instanceof Map<?,?> row)
            || !specification.identity().route().equals(row.get("model_name")) || !(row.get("model_info") instanceof Map<?,?> info)
            || !(row.get("litellm_params") instanceof Map<?,?> parameters))throw unknown();
        verifyMetadata(specification,info);
        if(specification.cost().offPeakPricing().isEmpty() && info.get("off_peak_pricing")!=null)throw unknown();
        try{if(!specification.cost().fields().equals(NativeCostSchema.normalize(parameters)))throw unknown();}
        catch(EnterpriseException invalid){throw unknown();}
        for(var expected:specification.parameters().entrySet()){
            if(specification.cost().pricing().containsKey(expected.getKey()))continue;
            var actual=parameters.get(expected.getKey());
            if(expected.getValue() instanceof BigDecimal price){if(!sameNumber(price,actual))throw unknown();}
            else if(!expected.getValue().equals(actual))throw unknown();
        }
        // Reject visible competing prices or credential sources instead of silently accepting configuration drift.
        for(var entry:parameters.entrySet())if(entry.getValue()!=null && !specification.parameters().containsKey(entry.getKey())
            && (entry.getKey().toString().contains("cost") || Set.of("api_key","api_version","custom_llm_provider","extra_headers").contains(entry.getKey())))throw unknown();
    }
    static void verifyMetadata(Specification specification,Map<?,?> actual){
        for(var expected:specification.metadata().entrySet()){
            if("off_peak_pricing".equals(expected.getKey())){
                if(!(actual.get(expected.getKey()) instanceof Map<?,?> values))throw unknown();
                try{if(!expected.getValue().equals(NativeCostSchema.normalize(Map.of("off_peak_pricing",values)).get("off_peak_pricing")))throw unknown();}
                catch(EnterpriseException invalid){throw unknown();}
            }else if(!expected.getValue().equals(actual.get(expected.getKey())))throw unknown();
        }
        for(var key:actual.keySet())if(key.toString().startsWith("dw_") && !specification.metadata().containsKey(key))throw unknown();
    }
    public NativeModelCostApiAdapter.Sample observeEffectiveCost(Specification specification){return new NativeModelCostApiAdapter(transport,clock).observe(specification);}
    private static boolean sameNumber(BigDecimal expected,Object actual){
        if(!(actual instanceof Number value))return false;
        try{return expected.compareTo(new BigDecimal(value.toString()))==0;}catch(NumberFormatException failure){return false;}
    }
    private LiteLlmAdminAdapter.Response exchange(String method,String path,String body){
        try{return transport.exchange(method,path,body);}catch(EnterpriseException unavailable){throw unknown();}
    }
    private Map<String,Object> decode(byte[] bytes){try{return transport.decode(bytes);}catch(RuntimeException invalid){throw unknown();}}
    @SuppressWarnings("unchecked") private Map<String,Object> decodeJson(String text){try{return json.read(text,Map.class);}catch(RuntimeException invalid){throw unknown();}}
    private static void digest(String value){if(value==null || !value.matches("[0-9a-f]{64}"))throw AiJson.invalid();}
    private static void token(String value,int maximum){if(value==null || !value.matches("[A-Za-z0-9][A-Za-z0-9._:/-]{0,"+(maximum-1)+"}"))throw AiJson.invalid();}
    private static EnterpriseException unknown(){return new EnterpriseException("NATIVE_MODEL_RESULT_UNKNOWN",503,"原生模型结果尚未核验，不能重复发送写入");}
}
