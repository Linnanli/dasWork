package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.integration.AiJson;
import org.dromara.web.enterprise.credential.NativeSecretContentHmac;
import java.time.Duration;
import java.time.Instant;
import java.util.*;

/** Owned ASGI process control over the existing pinned management TLS channel.
 * These facts describe one process's HTTP handlers, never the serving set, Provider completion or accounting drain. */
public final class NativeProcessApiAdapter {
    private static final String PATH="/daswork/native-process";
    public static final String PROFILE="DASWORK_NATIVE_PROCESS_V1",SCOPE="PROCESS_LOCAL_HANDLERS";
    public record Observation(String processId,String state,String quiesceId,long activeNativeHandlers,long uncertainNativeHandlers,
        boolean handlerDrained,Instant observedAt) { }
    /** Runtime PID and namespace inode. These facts identify one reached worker, never a complete worker census. */
    public record ProcessIdentity(Observation observation,int namespacePid,long pidNamespaceInode,long hostStartTicks) { }
    /** One challenged process's installed extensions; no currency or fleet qualification. */
    public record PricingExtensions(ProcessIdentity process,boolean offPeakDatesSupported) { }
    /** Only the selected Router row's declared identity, not actual cost or credential qualification. */
    public record ModelAdoption(String deploymentId,String route,String contractVersion,String modelId,
        String modelRevision,String priceRevision,String effectiveCostDigest) { }
    public record ModelInspection(ProcessIdentity process,ModelAdoption adoption) { }
    /** Internal only; the content stamp never appears in public diagnostic projections. */
    public record CredentialInspection(ModelInspection model,NativeSecretContentHmac.Stamp proof) { }
    /** Reviewed installed native implementation; still requires exact prices, immutable business versions and complete serving scope. */
    public record PriceRetention(String profile,String routerSha256,String loggingSha256,String calculatorSha256) {
        public static PriceRetention expected(){return new PriceRetention("ROUTER_DEPLOYMENT_PRICING_V1",
            "0f3cf60866f68b908e6e2a6b21f1e57101f4212af4af7fa1d5981a009f6bf817",
            "8dd16caae95fbefdc9b2481c60ac3b7145605d14b8ab5c6faf85525a55038fdb",
            "4541eb4b336338b0bf33dafefe5a02a1898e52b00274377b6704d528b005e8e1");}
    }
    /** Loaded prices from one process. Declared CNY does not certify supplier settlement or a complete fleet. */
    public record CostInspection(ModelInspection model,NativeModelCostApiAdapter.Catalog catalog,
        Map<String,Object> pricing,String declaredCurrency,PriceRetention priceRetention) {
        public CostInspection(ModelInspection model,NativeModelCostApiAdapter.Catalog catalog,Map<String,Object> pricing,String declaredCurrency){this(model,catalog,pricing,declaredCurrency,null);}
    }
    private final LiteLlmAdminAdapter transport;
    public NativeProcessApiAdapter(LiteLlmAdminAdapter transport){this.transport=Objects.requireNonNull(transport);}
    /** Endpoint/pin identity only; excludes credentials and does not certify all serving processes. */
    public String channelDigest(){return transport.channelDigest();}
    /** A fresh challenge prevents accepting a cached snapshot. This never changes process admission. */
    public Observation observe(){return observe(null);}
    /** Identity drift, including a different worker behind a load balancer, remains UNKNOWN. */
    public Observation observe(String expectedProcessId){
        return inspect(expectedProcessId).observation();
    }
    /** Retain the live namespace PID for a future host-side process correlation; this call does not persist it. */
    public ProcessIdentity inspect(){return inspect(null);}
    public ProcessIdentity inspect(String expectedProcessId){
        return inspectWithin(expectedProcessId,null);
    }
    public ProcessIdentity inspectWithin(Duration timeout){return inspectWithin(null,timeout);}
    public ProcessIdentity inspectWithin(String expectedProcessId,Duration timeout){
        if(expectedProcessId!=null)AiJson.uuid(expectedProcessId);
        String request=UUID.randomUUID().toString();
        return exchange(":observe",Map.of("schemaVersion",1,"requestId",request),request,expectedProcessId,null,timeout);
    }
    public PricingExtensions inspectPricingExtensions(){
        String request=UUID.randomUUID().toString();
        var row=fetch(":observe",Map.of("schemaVersion",1,"requestId",request,"includePricingExtensions",true),null);
        Object extensions=row.get("pricingExtensions");
        if(!(extensions instanceof Map<?,?> proof) || !proof.isEmpty() && !Map.of("offPeakDatesV1",NativeCostSchema.OFF_PEAK_DATES_SOURCE_SHA256).equals(proof))throw unknown();
        var copy=new LinkedHashMap<>(row);copy.remove("pricingExtensions");
        var process=parseIdentity(copy,request,null,null);
        if(!"ACCEPTING".equals(process.observation().state()))throw unknown();
        return new PricingExtensions(process,!proof.isEmpty());
    }
    /** Challenge the same pinned process for its in-memory Router mapping. Absence remains absence. */
    public ModelInspection inspectModelWithin(String expectedProcessId,String deploymentId,Duration timeout){
        expectedProcessId=AiJson.uuid(expectedProcessId).toString();
        deploymentId=AiJson.uuid(deploymentId).toString();
        String request=UUID.randomUUID().toString();
        var payload=Map.<String,Object>of("schemaVersion",1,"requestId",request,
            "expectedProcessId",expectedProcessId,"deploymentId",deploymentId);
        var row=fetch(":model-adoption",payload,timeout);
        return parseModel(row,request,expectedProcessId,deploymentId);
    }
    /** Ask the original process to hash its native resolved api_key using the original intent's dedicated proof key. */
    public CredentialInspection inspectCredentialWithin(String expectedProcessId,String deploymentId,
        NativeSecretContentHmac.Intent intent,String keyId,Duration timeout) {
        expectedProcessId=AiJson.uuid(expectedProcessId).toString();deploymentId=AiJson.uuid(deploymentId).toString();
        if(intent==null || keyId==null || !keyId.matches("[A-Za-z0-9._-]{1,64}"))throw AiJson.invalid();
        String request=UUID.randomUUID().toString();
        var row=fetch(":credential-adoption",Map.of("schemaVersion",1,"requestId",request,
            "expectedProcessId",expectedProcessId,"deploymentId",deploymentId,"contentProof",Map.of("intent",intent,"keyId",keyId)),timeout);
        var copy=new LinkedHashMap<>(row);Object raw=copy.get("adoption");
        NativeSecretContentHmac.Stamp proof=null;
        if(raw!=null) {
            if(!(raw instanceof Map<?,?> value) || !(value.get("credentialProof") instanceof Map<?,?> stamp)
                || !stamp.keySet().equals(Set.of("keyId","algorithm","canonicalVersion","hash"))
                || !keyId.equals(stamp.get("keyId")) || !NativeSecretContentHmac.ALGORITHM.equals(stamp.get("algorithm"))
                || !NativeSecretContentHmac.CANONICAL.equals(stamp.get("canonicalVersion"))
                || !(stamp.get("hash") instanceof String hash) || !hash.matches("[0-9a-f]{64}"))throw unknown();
            proof=new NativeSecretContentHmac.Stamp(hash,keyId,NativeSecretContentHmac.ALGORITHM,NativeSecretContentHmac.CANONICAL);
            var adoption=new LinkedHashMap<>(value);adoption.remove("credentialProof");copy.put("adoption",adoption);
        }
        return new CredentialInspection(parseModel(copy,request,expectedProcessId,deploymentId),proof);
    }
    /** Read the actual native cost map through a fresh challenge to the selected process, without sending expected prices. */
    public CostInspection inspectCostWithin(String expectedProcessId,String deploymentId,Duration timeout) {
        expectedProcessId=AiJson.uuid(expectedProcessId).toString();deploymentId=AiJson.uuid(deploymentId).toString();
        String request=UUID.randomUUID().toString();
        var row=fetch(":cost-adoption",Map.of("schemaVersion",1,"requestId",request,
            "expectedProcessId",expectedProcessId,"deploymentId",deploymentId),timeout);
        try {
            var copy=new LinkedHashMap<>(row);Object raw=copy.get("adoption");
            if(raw==null)return new CostInspection(parseModel(copy,request,expectedProcessId,deploymentId),null,null,null);
            if(!(raw instanceof Map<?,?> value) || !(value.get("costObservation") instanceof Map<?,?> cost)
                || !"CNY".equals(cost.get("declaredCurrency")) || !(cost.get("catalog") instanceof Map<?,?> source)
                || !source.keySet().equals(Set.of("source","url","is_env_forced","fallback_reason","loaded_at","source_revision","etag"))
                || !"local".equals(source.get("source")) || !Boolean.TRUE.equals(source.get("is_env_forced"))
                || source.get("url")!=null || source.get("fallback_reason")!=null || source.get("etag")!=null
                || !(cost.get("pricing") instanceof Map<?,?> pricing) || pricing.isEmpty())throw unknown();
            boolean dateExtension=pricing.get("off_peak_pricing") instanceof Map<?,?> offPeak && offPeak.containsKey("off_peak_dates");
            var fields=new HashSet<String>(Set.of("catalog","pricing","declaredCurrency"));
            if(dateExtension)fields.add("pricingExtensions");
            PriceRetention retention=null;
            if(cost.containsKey("priceRetention")) {
                fields.add("priceRetention");
                if(!(cost.get("priceRetention") instanceof Map<?,?> proof)
                    || !proof.keySet().equals(Set.of("profile","routerSha256","loggingSha256","calculatorSha256")))throw unknown();
                retention=new PriceRetention(text(proof.get("profile")),text(proof.get("routerSha256")),
                    text(proof.get("loggingSha256")),text(proof.get("calculatorSha256")));
                if(!PriceRetention.expected().equals(retention))throw unknown();
            }
            if(!cost.keySet().equals(fields)
                || dateExtension && !Map.of("offPeakDatesV1",NativeCostSchema.OFF_PEAK_DATES_SOURCE_SHA256).equals(cost.get("pricingExtensions")))throw unknown();
            var catalog=new NativeModelCostApiAdapter.Catalog(text(source.get("source_revision")),Instant.parse(text(source.get("loaded_at"))));
            var adoption=new LinkedHashMap<>(value);adoption.remove("costObservation");copy.put("adoption",adoption);
            return new CostInspection(parseModel(copy,request,expectedProcessId,deploymentId),catalog,
                NativeCostSchema.normalize(pricing),"CNY",retention);
        }catch(RuntimeException invalid){throw unknown();}
    }
    private ModelInspection parseModel(Map<String,Object> row,String request,String expectedProcessId,String deploymentId) {
        if(!row.containsKey("adoption"))throw unknown();
        Object adoption=row.get("adoption");
        var identityRow=new LinkedHashMap<>(row);identityRow.remove("adoption");
        var process=parseIdentity(identityRow,request,expectedProcessId,null);
        if(!"ACCEPTING".equals(process.observation().state()))throw unknown();
        if(adoption==null)return new ModelInspection(process,null);
        try {
            if(!(adoption instanceof Map<?,?> value) || !value.keySet().equals(Set.of("deploymentId","route","contractVersion",
                "modelId","modelRevision","priceRevision","effectiveCostDigest")))throw unknown();
            String id=uuid(value.get("deploymentId")),route=text(value.get("route")),contract=text(value.get("contractVersion")),
                model=text(value.get("modelId")),revision=text(value.get("modelRevision")),price=text(value.get("priceRevision")),
                cost=text(value.get("effectiveCostDigest"));
            if(!deploymentId.equals(id) || !"LITELLM_NATIVE_V1".equals(contract)
                || !model.matches("[1-9][0-9]*") || !revision.matches("[1-9][0-9]*") || !price.matches("[1-9][0-9]*")
                || !route.equals("dw-model-"+model+"-r"+revision+"-p"+price) || !cost.matches("[0-9a-f]{64}"))throw unknown();
            return new ModelInspection(process,new ModelAdoption(id,route,contract,model,revision,price,cost));
        }catch(Exception failure){throw unknown();}
    }
    /** One-way local ingress stop. The caller must retain the original process/quiesce intent before this write.
     * A lost response permits only observe(originalProcessId); there is no retry or resume operation here. */
    public Observation quiesce(String expectedProcessId,String quiesceId){
        expectedProcessId=AiJson.uuid(expectedProcessId).toString();quiesceId=AiJson.uuid(quiesceId).toString();String request=UUID.randomUUID().toString();
        return exchange(":quiesce",Map.of("schemaVersion",1,"requestId",request,"expectedProcessId",expectedProcessId,"quiesceId",quiesceId),request,expectedProcessId,quiesceId,null).observation();
    }
    private ProcessIdentity exchange(String action,Map<String,Object> payload,String request,String expected,String quiesce,Duration timeout){
        return parseIdentity(fetch(action,payload,timeout),request,expected,quiesce);
    }
    private Map<String,Object> fetch(String action,Map<String,Object> payload,Duration timeout){
        LiteLlmAdminAdapter.Response response;
        try{
            String body=NativeProtocolJson.write(payload);
            response=timeout==null?transport.exchange("POST",PATH+action,body):transport.exchange("POST",PATH+action,body,timeout);
        }
        catch(EnterpriseException failure){throw unknown();}
        try{
            if(response.status()!=200)throw unknown();
            Object decoded=NativeProtocolJson.read(response.body());
            if(!(decoded instanceof Map<?,?>))throw unknown();
            @SuppressWarnings("unchecked") var row=(Map<String,Object>)decoded;
            return row;
        }catch(Exception failure){throw unknown();}
        finally{Arrays.fill(response.body(),(byte)0);}
    }
    private ProcessIdentity parseIdentity(Map<String,Object> row,String request,String expected,String quiesce){
        try {
            if(!row.keySet().equals(Set.of("schemaVersion","profile","scope","requestId","processId","namespacePid","pidNamespaceInode","hostStartTicks","state","quiesceId",
                "activeNativeHandlers","uncertainNativeHandlers","handlerDrained","observedAt"))
                || !Integer.valueOf(1).equals(row.get("schemaVersion")) || !PROFILE.equals(row.get("profile")) || !SCOPE.equals(row.get("scope"))
                || !request.equals(row.get("requestId")))throw unknown();
            String process=uuid(row.get("processId")),state=text(row.get("state"));Object original=row.get("quiesceId");
            long pid=count(row.get("namespacePid"));if(pid==0 || pid>Integer.MAX_VALUE)throw unknown();
            long inode=count(row.get("pidNamespaceInode"));if(inode==0)throw unknown();
            long startTicks=count(row.get("hostStartTicks"));if(startTicks==0)throw unknown();
            String retained=original==null?null:uuid(original);
            long active=count(row.get("activeNativeHandlers")),uncertain=count(row.get("uncertainNativeHandlers"));
            if(!(row.get("handlerDrained") instanceof Boolean drained) || !Set.of("STARTING","ACCEPTING","QUIESCING","STOPPED","FAILED").contains(state)
                || expected!=null && !expected.equals(process) || quiesce!=null && !quiesce.equals(retained)
                || "ACCEPTING".equals(state) && retained!=null || "QUIESCING".equals(state) && retained==null
                || drained!=("QUIESCING".equals(state) && active==0 && uncertain==0))throw unknown();
            return new ProcessIdentity(new Observation(process,state,retained,active,uncertain,drained,Instant.parse(text(row.get("observedAt")))),(int)pid,inode,startTicks);
        }catch(Exception failure){throw unknown();}
    }
    private static String uuid(Object value){String text=text(value);if(!AiJson.uuid(text).toString().equals(text))throw unknown();return text;}
    private static String text(Object value){if(value instanceof String text)return text;throw unknown();}
    private static long count(Object value){if(value instanceof Integer || value instanceof Long){long n=((Number)value).longValue();if(n>=0)return n;}throw unknown();}
    private static EnterpriseException unknown(){return new EnterpriseException("NATIVE_PROCESS_RESULT_UNKNOWN",503,"原生服务进程状态待核对");}
}
