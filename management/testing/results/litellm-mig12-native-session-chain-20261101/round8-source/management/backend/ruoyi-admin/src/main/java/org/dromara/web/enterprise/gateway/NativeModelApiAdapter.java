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
    /** Stable server-owned model identity. Editing prices keeps this same deployment and route. */
    public record ManagedIdentity(long modelId,String deploymentId,String route) {
        public ManagedIdentity {
            if(modelId<1)throw AiJson.invalid();deploymentId=AiJson.uuid(deploymentId).toString();
            if(route==null || !route.matches("dw-model-"+modelId+"(?:-r[1-9][0-9]*-p[1-9][0-9]*)?"))throw AiJson.invalid();
        }
    }
    public record ManagedSpecification(ManagedIdentity identity,long mappingRevision,String commandId,String apiBase,String upstreamModel,
        NativeCredentialApiAdapter.ManagedReference credential,NativeModelPricing.Patch pricing) {
        public ManagedSpecification {
            if(identity==null || mappingRevision<1 || credential==null || pricing==null)throw AiJson.invalid();commandId=AiJson.uuid(commandId).toString();
            if(apiBase==null || upstreamModel==null || !upstreamModel.matches("openai/[A-Za-z0-9][A-Za-z0-9._/-]{0,255}"))throw AiJson.invalid();
        }
        Map<String,Object> metadata(){
            var info=new LinkedHashMap<String,Object>();info.put("id",identity.deploymentId());info.put("dw_contract",NativeV1Contracts.VERSION);
            info.put("dw_model_id",String.valueOf(identity.modelId()));info.put("dw_mapping_revision",String.valueOf(mappingRevision));
            info.put("dw_configuration_command_id",commandId);info.put("dw_currency","CNY");info.putAll(pricing.modelInfo());return Collections.unmodifiableMap(info);
        }
        Map<String,Object> parameters(){
            var params=new LinkedHashMap<String,Object>();params.put("model",upstreamModel);params.put("api_base",apiBase);
            // This catalog declares OpenAI Chat. Let native LiteLLM bridge the app-server's Responses wire API.
            params.put("use_chat_completions_api",true);
            params.put("litellm_credential_name",credential.name());params.putAll(pricing.parameters());return Collections.unmodifiableMap(params);
        }
        Map<String,Object> body(){return Map.of("model_name",identity.route(),"litellm_params",parameters(),"model_info",metadata());}
    }
    public record ManagedWriteAcknowledgement(ManagedIdentity identity,String commandId,Instant acknowledgedAt) { }
    /** Explicit overrides only. Native fallback prices and their currency remain unverified. */
    public record ManagedObservation(ManagedIdentity identity,String commandId,Map<String,Object> overrides,Instant observedAt) {
        public String scope(){return "PROCESS_LOCAL";}
    }
    public record ManagedDeleteAcknowledgement(ManagedIdentity identity,Instant acknowledgedAt) { }
    public record ManagedDeletionObservation(ManagedIdentity identity,String visibility,Instant observedAt) {
        public String scope(){return "PROCESS_LOCAL";}
    }
    /** Manual deletion only needs the server-owned identity; prices, health and historical references are unrelated. */
    public ManagedDeleteAcknowledgement deleteManaged(ManagedIdentity identity){
        if(identity==null)throw AiJson.invalid();
        ManagedDeletionObservation observation;
        try{observation=observeManagedDeletion(identity);}
        catch(EnterpriseException failure){throw new EnterpriseException("NATIVE_MODEL_DELETE_NOT_SENT",409,
            "无法核对原生目标，尚未发送删除",Map.of("checkpoint","BEFORE_NATIVE_DELETE","causeCode",failure.code()));}
        if(!"PRESENT".equals(observation.visibility()))throw new EnterpriseException("NATIVE_MODEL_DELETE_NOT_SENT",409,
            "目标在当前原生进程中不可见，尚未发送删除，请核对原对象");
        var response=exchange("POST","/model/delete",json.write(Map.of("id",identity.deploymentId())));
        try{
            // The native implementation can fail after deleting its DB row. Even a 4xx is not a safe retry signal.
            if(response.status()!=200 || !Map.of("message","Model: "+identity.deploymentId()+" deleted successfully").equals(decode(response.body())))throw unknown();
            return new ManagedDeleteAcknowledgement(identity,clock.instant());
        }finally{Arrays.fill(response.body(),(byte)0);}
    }
    /** Targeted read only. Missing rows never fabricate an original deletion acknowledgement. */
    public ManagedDeletionObservation observeManagedDeletion(ManagedIdentity identity){
        if(identity==null)throw AiJson.invalid();
        var response=exchange("GET","/model/info?litellm_model_id="+identity.deploymentId(),null);
        try{
            var result=decode(response.body());
            if(response.status()==400 && Map.of("detail",Map.of("error","Model id = "+identity.deploymentId()+" not found on litellm proxy")).equals(result))
                return new ManagedDeletionObservation(identity,"NOT_VISIBLE",clock.instant());
            if(response.status()!=200 || !(result.get("data") instanceof List<?> rows) || rows.size()!=1 || !(rows.getFirst() instanceof Map<?,?> row)
                || !identity.route().equals(row.get("model_name")) || !(row.get("model_info") instanceof Map<?,?> info)
                || !identity.deploymentId().equals(info.get("id")) || !NativeV1Contracts.VERSION.equals(info.get("dw_contract"))
                || !String.valueOf(identity.modelId()).equals(info.get("dw_model_id")))throw unknown();
            return new ManagedDeletionObservation(identity,"PRESENT",clock.instant());
        }catch(RuntimeException invalid){throw unknown();}finally{Arrays.fill(response.body(),(byte)0);}
    }
    public ManagedWriteAcknowledgement createManaged(ManagedSpecification spec){return writeCurrent(spec,"POST","/model/new");}
    public ManagedWriteAcknowledgement updateManaged(ManagedSpecification spec){
        if(spec==null)throw AiJson.invalid();return writeCurrent(spec,"PATCH","/model/"+spec.identity().deploymentId()+"/update");
    }
    private ManagedWriteAcknowledgement writeCurrent(ManagedSpecification spec,String method,String path){
        if(spec==null || !spec.apiBase().equals(policy.endpoint(spec.apiBase())))throw AiJson.invalid();
        requirePricingExtensions(spec.pricing().modelInfo());
        var response=exchange(method,path,NativeCostSchema.writeValues(spec.body()));
        try{
            if(response.status()>=400 && response.status()<500)throw new EnterpriseException("NATIVE_MODEL_REJECTED",502,
                "原生模型接口拒绝配置，请核对权限和参数",Map.of("nativeStatus",response.status(),"checkpoint","NATIVE_WRITE"));
            if(response.status()!=200)throw unknown();var row=numericObject(response.body());
            if(!spec.identity().deploymentId().equals(row.get("model_id")) || !spec.identity().route().equals(row.get("model_name")))throw unknown();
            Object raw=row.get("model_info");Map<?,?> info=raw instanceof String text?NativeCostSchema.readEvidence(text):raw instanceof Map<?,?> map?map:null;
            verifyCurrentMetadata(spec,info);
            return new ManagedWriteAcknowledgement(spec.identity(),spec.commandId(),clock.instant());
        }catch(EnterpriseException failure){if("NATIVE_MODEL_REJECTED".equals(failure.code()))throw failure;throw unknown();}
        catch(RuntimeException invalid){throw unknown();}finally{Arrays.fill(response.body(),(byte)0);}
    }
    /** Optional extension checks never prevent ordinary native price edits or assert serving-set adoption. */
    public Map<String,Object> pricingSchema(){
        var result=new LinkedHashMap<>(NativeModelPricing.schema());
        result.put("offPeakDatesSupported",false);result.put("offPeakDatesState","UNAVAILABLE");
        try{
            boolean supported=new NativeProcessApiAdapter(transport).inspectPricingExtensions().offPeakDatesSupported();
            result.put("offPeakDatesSupported",supported);result.put("offPeakDatesState",supported?"SUPPORTED":"NOT_PRESENT");
        }catch(EnterpriseException unavailable){ /* Optional capability remains explicitly unavailable. */ }
        return Collections.unmodifiableMap(result);
    }
    void requirePricingExtensions(Map<String,Object> values){
        if(!(values.get("off_peak_pricing") instanceof Map<?,?> offPeak) || !offPeak.containsKey("off_peak_dates"))return;
        NativeProcessApiAdapter.PricingExtensions extensions;
        try{extensions=new NativeProcessApiAdapter(transport).inspectPricingExtensions();}
        catch(EnterpriseException unavailable){throw new EnterpriseException("NATIVE_PRICE_RUNTIME_UNVERIFIED",503,"无法确认目标运行时支持显式分时日期，尚未发送模型配置",Map.of("checkpoint","BEFORE_NATIVE_WRITE"));}
        if(!extensions.offPeakDatesSupported())throw new EnterpriseException("NATIVE_PRICE_RUNTIME_UNSUPPORTED",422,"目标运行时未安装已核验的显式分时日期实现，尚未发送模型配置",Map.of("checkpoint","BEFORE_NATIVE_WRITE"));
    }
    /** Read-only reconciliation never repeats a write, including after missing/failed reads. */
    public ManagedObservation observeManaged(ManagedSpecification spec){
        if(spec==null || !spec.apiBase().equals(policy.endpoint(spec.apiBase())))throw AiJson.invalid();
        var response=exchange("GET","/model/info?litellm_model_id="+spec.identity().deploymentId(),null);
        try{
            var result=numericObject(response.body());
            if(response.status()!=200 || !(result.get("data") instanceof List<?> rows) || rows.size()!=1 || !(rows.getFirst() instanceof Map<?,?> row)
                || !spec.identity().route().equals(row.get("model_name")) || !(row.get("model_info") instanceof Map<?,?> info)
                || !(row.get("litellm_params") instanceof Map<?,?> params))throw unknown();
            verifyCurrentMetadata(spec,info);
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
    static void verifyCurrentMetadata(ManagedSpecification spec,Map<?,?> info){
        if(info==null)throw unknown();
        for(var e:spec.metadata().entrySet()){
            if("off_peak_pricing".equals(e.getKey())){
                Object actual=info.get(e.getKey());if(!(actual instanceof Map<?,?> map) || !Map.of(e.getKey(),e.getValue()).equals(NativeCostSchema.normalize(Map.of(e.getKey(),map))))throw unknown();
            }else if(!e.getValue().equals(info.get(e.getKey())))throw unknown();
        }
    }
    @SuppressWarnings("unchecked") private static Map<String,Object> numericObject(byte[] body){
        Object raw=NativeProtocolJson.read(body);if(!(raw instanceof Map<?,?>))throw unknown();return (Map<String,Object>)raw;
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
    public NativeModelCostApiAdapter.ManagedSample observeEffectiveCost(ManagedSpecification specification,ManagedObservation configuration){return new NativeModelCostApiAdapter(transport,clock).observeManaged(specification,configuration);}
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
