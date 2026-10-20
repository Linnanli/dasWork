package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.command.CommandDigest;
import org.dromara.web.enterprise.credential.NativeModelCredentialReferences;
import org.dromara.web.enterprise.gateway.*;
import org.dromara.web.enterprise.integration.*;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import java.math.BigDecimal;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.*;
import java.util.function.Supplier;
import static org.dromara.web.enterprise.model.NativeModelCatalogContracts.*;
import static org.dromara.web.enterprise.gateway.NativeV1Contracts.ExecutionBackend.LITELLM_DB_API;

/** Native metadata and candidate commands. Declared evidence is never promoted to verified runtime pricing or adoption. */
@Service
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class NativeModelCatalogService {
    private static final String VERSION=NativeV1Contracts.VERSION;
    /** Internal mapping identity used only to challenge the deployed Router; no provider material leaves the store. */
    public record DeploymentReference(String deploymentId,String route,String effectiveCostDigest) { }
    private final EnterpriseStore store;private final EnterpriseSessions sessions;private final AiJson json;private final AiCatalogPolicy policy;
    private final CommandDigest digest;private final AiControlService control;private final NativeModelRegistrationService registration;
    private final NativeModelCredentialReferences references;
    public NativeModelCatalogService(EnterpriseStore store,EnterpriseSessions sessions,AiJson json,AiCatalogPolicy policy,CommandDigest digest,
        AiControlService control,NativeModelRegistrationService registration,NativeModelCredentialReferences references){
        this.store=store;this.sessions=sessions;this.json=json;this.policy=policy;this.digest=digest;this.control=control;this.registration=registration;this.references=references;
    }
    public RevisionResult addRevision(EnterpriseActor actor,String origin,String id,CreateRevision request){
        if(request==null)throw AiJson.invalid();requireVersion(request.contractVersion(),request.executionBackend());
        actor.requireAiAdmin();AiJson.uuid(request.commandId());long model=AiJson.version(id,false);sessions.requireAiOrigin(actor.userId(),actor.authVersion(),origin);
        return json.read(json.write(store.command(actor,request.commandId(),"AI_NATIVE_MODEL_REVISION_CREATE",id,json.map(request),()->{
            sessions.requireAiOriginCommit(actor.userId(),actor.authVersion(),origin);var current=model(model);ProviderConfigurationService.version(current.get("version").toString(),request.expectedVersion());
            if(request.baseRevision()!=null){long base=AiJson.version(request.baseRevision(),false);if(store.jdbc().queryForList("select revision from enterprise_ai_model_revision where model_id=? and revision=? and retired_at is null",model,base).isEmpty())throw notFound();}
            long provider=AiJson.version(request.providerId(),false),config=AiJson.version(request.providerConfigVersion(),false),credential=AiJson.version(request.credentialVersion(),false);
            var source=credential(provider,config,credential);var configRows=store.jdbc().queryForList("select protocol_profile_id,endpoint from enterprise_ai_provider_config_revision where provider_id=? and revision=?",provider,config);
            if(configRows.size()!=1)throw notFound();var configuration=configRows.getFirst();var profile=policy.profile(configuration.get("protocol_profile_id").toString());
            String endpoint=policy.endpoint(configuration.get("endpoint").toString());
            String upstream=request.upstreamModel()==null?null:AiCatalogPolicy.text(request.upstreamModel(),1,256);
            String upstreamVersion=request.upstreamVersionOrAlias()==null?null:AiCatalogPolicy.text(request.upstreamVersionOrAlias(),1,256);
            var inputs=AiCatalogPolicy.selections(request.inputTypes(),profile.inputTypes());var capabilities=AiCatalogPolicy.selections(request.requiredCapabilities(),profile.capabilities());
            Long context=request.contextTokens(),output=request.maxOutputTokens();
            if((context!=null&&(context<=0||context>profile.maxContextTokens())) || (output!=null&&(output<=0||output>profile.maxOutputTokens())) || (context!=null&&output!=null&&output>context))throw AiJson.invalid();
            var missing=new ArrayList<String>();if(upstream==null)missing.add("upstreamModel");if(upstreamVersion==null)missing.add("upstreamVersionOrAlias");if(inputs.isEmpty())missing.add("inputTypes");if(context==null)missing.add("contextTokens");if(output==null)missing.add("maxOutputTokens");
            long revision=number(current,"next_revision");var inference=new LinkedHashMap<>(json.map(request));
            for(String key:List.of("commandId","reason","expectedVersion","baseRevision"))inference.remove(key);
            inference.put("alias",current.get("alias"));inference.put("endpoint",endpoint);inference.put("credentialOriginCommandId",source.originCommandId());inference.put("credentialOperationId",source.operationId());
            inference.put("upstreamModel",upstream);inference.put("upstreamVersionOrAlias",upstreamVersion);inference.put("inputTypes",inputs);inference.put("requiredCapabilities",capabilities);
            String hash=hash("AI_NATIVE_INFERENCE_CONFIG",id,inference);
            var snapshot=new AiCatalogContracts.ModelRevisionSnapshot(id,String.valueOf(revision),request.providerId(),request.providerConfigVersion(),null,upstream,upstreamVersion,inputs,context,output,capabilities,hash,List.copyOf(missing),null);
            store.jdbc().update("insert into enterprise_ai_model_revision(model_id,revision,provider_id,provider_config_version,credential_version,config_digest,snapshot) values(?,?,?,?,null,?,?::jsonb)",model,revision,provider,config,hash,json.write(snapshot));
            store.jdbc().update("insert into enterprise_ai_native_model_mapping(model_id,model_revision,provider_id,credential_version,credential_operation_id,origin_command_id,actor_id) values(?,?,?,?,?::uuid,?,?)",model,revision,provider,credential,source.operationId(),request.commandId(),actor.userId());
            store.jdbc().update("update enterprise_ai_model set next_revision=next_revision+1,version=version+1,updated_at=now() where id=?",model);control.catalogChanged();
            var result=new RevisionResult(VERSION,LITELLM_DB_API,String.valueOf(number(current,"version")+1),revision(model,revision));
            store.audit(actor,"AI_NATIVE_MODEL_REVISION_CREATE","AI_MODEL",id,Map.of(),json.map(result),request.reason());return json.map(result);
        })),RevisionResult.class);
    }
    public AiContracts.Accepted addPrice(EnterpriseActor actor,String origin,String id,CreatePrice request){
        if(request==null)throw AiJson.invalid();requireVersion(request.contractVersion(),request.executionBackend());
        actor.requireAiAdmin();AiJson.uuid(request.commandId());long model=AiJson.version(id,false);sessions.requireAiOrigin(actor.userId(),actor.authVersion(),origin);
        return json.read(json.write(store.command(actor,request.commandId(),"AI_NATIVE_MODEL_PRICE_CREATE",id,json.map(request),()->{
            sessions.requireAiOriginCommit(actor.userId(),actor.authVersion(),origin);var current=model(model);ProviderConfigurationService.version(current.get("version").toString(),request.expectedVersion());
            long mapping=AiJson.version(request.modelRevision(),false);var revision=revision(model,mapping);
            if(!"ACKNOWLEDGED_ADOPTION_UNVERIFIED".equals(revision.credentialSourceState()) || revision.retiredAt()!=null)throw sourceUnavailable();
            if(!revision.missingFields().isEmpty())throw new EnterpriseException("DRAFT_INCOMPLETE",409,"请先补齐原生映射草稿");
            var source=credential(AiJson.version(revision.providerId(),false),AiJson.version(revision.providerConfigVersion(),false),AiJson.version(revision.credentialVersion(),false));
            if(!"CNY".equals(request.currency()))throw gap();
            var sources=sources(model,request.sourceRefs());var fields=new TreeMap<String,BigDecimal>();var views=new ArrayList<CostFieldView>();
            if(request.fields()==null || request.fields().isEmpty() || request.fields().size()>32)throw AiJson.invalid();
            for(var field:request.fields()){
                if(field==null || field.name()==null || !"CNY_PER_TOKEN".equals(field.unit()) || field.sourceIndex()==null || field.sourceIndex()<0 || field.sourceIndex()>=sources.size() || fields.containsKey(field.name()))throw AiJson.invalid();
                if(!Set.of("input_cost_per_token","output_cost_per_token","cache_read_input_token_cost").contains(field.name()))throw gap();
                var amount=new BigDecimal(AiCatalogPolicy.price(field.amount()));String zero=field.zeroPriceReason();
                if(amount.signum()==0)zero=AiCatalogPolicy.text(zero,1,500);else if(zero!=null)throw AiJson.invalid();
                fields.put(field.name(),amount);views.add(new CostFieldView(field.name(),field.unit(),amount.stripTrailingZeros().toPlainString(),sources.get(field.sourceIndex()).sourceId(),zero));
            }
            if(!fields.keySet().containsAll(Set.of("input_cost_per_token","output_cost_per_token","cache_read_input_token_cost")))throw new EnterpriseException("NATIVE_COST_FIELDS_INCOMPLETE",409,"请明确提供输入、输出及缓存读取成本和对应依据，未知不能当作零");
            var cost=new NativeModelApiAdapter.CostConfiguration(request.costCatalogId(),request.costCatalogVersion(),request.costCatalogDigest(),request.currency(),fields);
            long priceId=store.nextId(),price=number(current,"next_price_revision"),version=number(current,"version")+1;String effective=AiCatalogPolicy.utc(request.effectiveAt());
            var snapshot=new PriceView(VERSION,LITELLM_DB_API,String.valueOf(priceId),id,String.valueOf(price),request.modelRevision(),"CNY",cost.catalogId(),cost.catalogVersion(),cost.catalogDigest(),"DECLARED_UNVERIFIED",cost.effectiveDigest(),views.stream().sorted(Comparator.comparing(CostFieldView::name)).toList(),sources,effective,"PROVIDED_UNVERIFIED",List.of("NATIVE_EFFECTIVE_COST_FREEZE_UNVERIFIED","NATIVE_CNY_SOURCE_UNVERIFIED"),null);
            store.jdbc().update("insert into enterprise_ai_price_revision(id,model_id,revision,model_revision,currency,effective_at,snapshot,cost_source) values(?,?,?,?,?,?::timestamptz,?::jsonb,'LITELLM_NATIVE')",priceId,model,price,mapping,"CNY",effective,json.write(snapshot));
            for(int i=0;i<sources.size();i++)store.jdbc().update("insert into enterprise_ai_price_source_ref(model_id,price_revision,source_id,ordinal) values(?,?,?,?)",model,price,AiJson.version(sources.get(i).sourceId(),false),i);
            store.jdbc().update("insert into enterprise_ai_native_model_revision(model_id,model_revision,price_revision,deployment_id,route,cost_catalog_id,cost_catalog_version,cost_catalog_digest,effective_cost_digest,effective_cost_snapshot,currency) values(?,?,?,?::uuid,?,?,?,?,?,?::jsonb,'CNY')",model,mapping,price,UUID.randomUUID().toString(),"dw-model-"+model+"-r"+mapping+"-p"+price,cost.catalogId(),cost.catalogVersion(),cost.catalogDigest(),cost.effectiveDigest(),NativeCostSchema.writeValues(cost.fields()));
            references.bind(model,mapping,price,source);
            store.jdbc().update("update enterprise_ai_model set next_price_revision=next_price_revision+1,version=version+1,updated_at=now() where id=?",model);control.catalogChanged();
            var accepted=registration.acceptInCommand(actor,origin,model,mapping,price,version,request.commandId(),request.reason());
            store.audit(actor,"AI_NATIVE_MODEL_PRICE_CREATE","AI_MODEL",id,Map.of(),json.map(snapshot),request.reason());return json.map(accepted);
        })),AiContracts.Accepted.class);
    }
    public RevisionView getRevision(EnterpriseActor actor,String model,String revision){return read(actor,()->revision(AiJson.version(model,false),AiJson.version(revision,false)));}
    public DeploymentReference findDeployment(EnterpriseActor actor,String model,String revision,String price){
        long id=AiJson.version(model,false),mapping=AiJson.version(revision,false),pricing=AiJson.version(price,false);
        return read(actor,()->{
            var rows=store.jdbc().queryForList("select deployment_id,route,effective_cost_digest from enterprise_ai_native_model_revision where model_id=? and model_revision=? and price_revision=?",id,mapping,pricing);
            if(rows.isEmpty())return null;
            if(rows.size()!=1)throw sourceUnavailable();
            var row=rows.getFirst();
            String deployment=row.get("deployment_id").toString(),route=row.get("route").toString(),cost=row.get("effective_cost_digest").toString();
            if(!("dw-model-"+id+"-r"+mapping+"-p"+pricing).equals(route) || !cost.matches("[0-9a-f]{64}"))throw sourceUnavailable();
            return new DeploymentReference(deployment,route,cost);
        });
    }
    public AiContracts.Page<RevisionView> revisions(EnterpriseActor actor,String id,int page,int size){
        AiJson.page(page,size);long model=AiJson.version(id,false);return read(actor,()->{
            model(model);String filter=" from enterprise_ai_model_revision r where r.model_id=? and (exists(select 1 from enterprise_ai_native_model_mapping m where m.model_id=r.model_id and m.model_revision=r.revision) or exists(select 1 from enterprise_ai_native_model_revision n where n.model_id=r.model_id and n.model_revision=r.revision))";
            long total=store.jdbc().queryForObject("select count(*)"+filter,Long.class,model);
            var items=store.jdbc().queryForList("select revision"+filter+" order by revision desc limit ? offset ?",model,size,(page-1)*size).stream().map(row->revision(model,number(row,"revision"))).toList();return new AiContracts.Page<>(items,total,page,size,Instant.now().toString());
        });
    }
    public PriceView getPrice(EnterpriseActor actor,String model,String price){return read(actor,()->price(AiJson.version(model,false),AiJson.version(price,false)));}
    public AiContracts.Page<PriceView> prices(EnterpriseActor actor,String id,String mapping,int page,int size){
        AiJson.page(page,size);long model=AiJson.version(id,false);Long revision=mapping==null?null:AiJson.version(mapping,false);return read(actor,()->{
            model(model);String filter=" from enterprise_ai_price_revision where model_id=? and cost_source='LITELLM_NATIVE'";var args=new ArrayList<Object>(List.of(model));if(revision!=null){filter+=" and model_revision=?";args.add(revision);}
            long total=store.jdbc().queryForObject("select count(*)"+filter,Long.class,args.toArray());args.add(size);args.add((page-1)*size);
            var items=store.jdbc().queryForList("select revision"+filter+" order by revision desc limit ? offset ?",args.toArray()).stream().map(row->price(model,number(row,"revision"))).toList();return new AiContracts.Page<>(items,total,page,size,Instant.now().toString());
        });
    }
    private RevisionView revision(long model,long revision){
        var rows=store.jdbc().queryForList("""
            select r.snapshot,r.retired_at,m.credential_version,o.cancel_requested,o.state as operation_state,p.state as provider_state,
             exists(select 1 from enterprise_ai_native_credential_reference_fence f where f.provider_id=m.provider_id and f.credential_version=m.credential_version) as source_closed
            from enterprise_ai_model_revision r left join enterprise_ai_native_model_mapping m on m.model_id=r.model_id and m.model_revision=r.revision
            left join enterprise_ai_operation o on o.id=m.credential_operation_id
            left join enterprise_ai_provider p on p.id=m.provider_id
            where r.model_id=? and r.revision=? and (m.model_id is not null or exists(select 1 from enterprise_ai_native_model_revision n where n.model_id=r.model_id and n.model_revision=r.revision))
            """,model,revision);
        if(rows.isEmpty())throw notFound();var row=rows.getFirst();var value=json.read(row.get("snapshot").toString(),AiCatalogContracts.ModelRevisionSnapshot.class);
        String state=row.get("credential_version")==null?"UNRECONCILED":Boolean.TRUE.equals(row.get("cancel_requested")) || Boolean.TRUE.equals(row.get("source_closed")) || List.of("FAILED","CANCELLED").contains(row.get("operation_state")) || "ARCHIVED".equals(row.get("provider_state"))?"CLOSED":"ACKNOWLEDGED_ADOPTION_UNVERIFIED";
        return new RevisionView(VERSION,LITELLM_DB_API,value.modelId(),value.revision(),value.providerId(),value.providerConfigVersion(),Objects.toString(row.get("credential_version"),null),value.upstreamModel(),value.upstreamVersionOrAlias(),value.inputTypes(),value.contextTokens(),value.maxOutputTokens(),value.requiredCapabilities(),value.configDigest(),value.missingFields(),row.get("retired_at")==null?null:EnterpriseStore.instant(row.get("retired_at")).toString(),state);
    }
    private PriceView price(long model,long price){
        var rows=store.jdbc().queryForList("select * from enterprise_ai_price_revision where model_id=? and revision=? and cost_source='LITELLM_NATIVE'",model,price);
        if(rows.isEmpty())throw notFound();var row=rows.getFirst();var snapshot=json.read(row.get("snapshot").toString(),Map.class);
        if(VERSION.equals(snapshot.get("contractVersion"))){
            var samples=store.jdbc().queryForList("select snapshot,observed_at,recorded_at from enterprise_ai_native_model_cost_sample where model_id=? and model_revision=? and price_revision=? order by recorded_at desc,id desc limit 1",model,row.get("model_revision"),price);
            if(!samples.isEmpty()){
                var sample=samples.getFirst();var evidence=NativeCostSchema.readEvidence(sample.get("snapshot").toString());
                evidence.put("pricing",NativeCostSchema.display(evidence.get("pricing")));
                evidence.put("observedAt",EnterpriseStore.instant(sample.get("observed_at")).toString());evidence.put("recordedAt",EnterpriseStore.instant(sample.get("recorded_at")).toString());snapshot.put("nativeCostObservation",evidence);
            }
            return json.read(json.write(snapshot),PriceView.class);
        }
        return new PriceView(VERSION,LITELLM_DB_API,row.get("id").toString(),String.valueOf(model),String.valueOf(price),row.get("model_revision").toString(),row.get("currency").toString(),null,null,null,"UNKNOWN",null,List.of(),List.of(),EnterpriseStore.instant(row.get("effective_at")).toString(),"UNKNOWN",List.of("NATIVE_PRICE_SOURCE_UNRECONCILED"),null);
    }
    private NativeCredentialApiAdapter.Reference credential(long provider,long config,long version){
        var rows=store.jdbc().queryForList("""
            select c.origin_command_id,c.operation_id from enterprise_ai_native_provider_credential c
             join enterprise_ai_operation o on o.id=c.operation_id join enterprise_ai_provider p on p.id=c.provider_id
            where c.provider_id=? and c.provider_config_version=? and c.credential_version=? and c.write_ack_at is not null and c.send_state='SEND_CLAIMED'
             and not o.cancel_requested and o.state not in ('FAILED','CANCELLED') and p.state<>'ARCHIVED'
             and not exists(select 1 from enterprise_ai_native_credential_reference_fence f where f.provider_id=c.provider_id and f.credential_version=c.credential_version)
            """,provider,config,version);
        if(rows.size()!=1)throw sourceUnavailable();var row=rows.getFirst();return new NativeCredentialApiAdapter.Reference(provider,version,row.get("origin_command_id").toString(),row.get("operation_id").toString());
    }
    private List<AiCatalogContracts.SourceView> sources(long model,List<AiCatalogContracts.SourceInput> inputs){
        if(inputs==null || inputs.isEmpty() || inputs.size()>20)throw AiJson.invalid();var result=new ArrayList<AiCatalogContracts.SourceView>();var seen=new HashSet<String>();
        for(var input:inputs){if(input==null)throw AiJson.invalid();AiCatalogContracts.SourceView source;
            if(input.sourceId()!=null){
                if(input.title()!=null || input.text()!=null || input.sourceUrl()!=null || input.capturedAt()!=null)throw AiJson.invalid();
                var rows=store.jdbc().queryForList("select * from enterprise_ai_price_source where model_id=? and id=?",model,AiJson.version(input.sourceId(),false));if(rows.isEmpty())throw notFound();var row=rows.getFirst();
                source=new AiCatalogContracts.SourceView(row.get("id").toString(),row.get("title").toString(),row.get("source_text").toString(),Objects.toString(row.get("source_url"),null),EnterpriseStore.instant(row.get("captured_at")).toString(),row.get("digest").toString());
            }else{
                String title=AiCatalogPolicy.text(input.title(),1,80),text=AiCatalogPolicy.sourceText(input.text()),url=AiCatalogPolicy.sourceUrl(input.sourceUrl()),captured=AiCatalogPolicy.utc(input.capturedAt());long id=store.nextId();
                var fields=new LinkedHashMap<String,Object>();fields.put("title",title);fields.put("text",text);fields.put("sourceUrl",url);fields.put("capturedAt",captured);String hash=hash("AI_NATIVE_PRICE_SOURCE",String.valueOf(model),fields);
                store.jdbc().update("insert into enterprise_ai_price_source(id,model_id,title,source_text,source_url,captured_at,digest) values(?,?,?,?,?,?::timestamptz,?)",id,model,title,text,url,captured,hash);
                source=new AiCatalogContracts.SourceView(String.valueOf(id),title,text,url,captured,hash);
            }
            if(!seen.add(source.sourceId()))throw AiJson.invalid();result.add(source);
        }return List.copyOf(result);
    }
    private Map<String,Object> model(long id){var rows=store.jdbc().queryForList("select * from enterprise_ai_model where id=?",id);if(rows.isEmpty())throw notFound();return rows.getFirst();}
    private <T>T read(EnterpriseActor actor,Supplier<T> work){return store.tx(()->{store.lockInstance();actor.requireAiAdmin();store.requireCurrentActor(actor);return work.get();});}
    private String hash(String type,String target,Map<String,Object> fields){try{return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(digest.canonicalBytes(type,target,fields,CommandDigest.CURRENT)));}catch(java.security.NoSuchAlgorithmException impossible){throw new IllegalStateException(impossible);}}
    private static long number(Map<String,Object> row,String key){return EnterpriseStore.number(row.get(key));}
    private static EnterpriseException notFound(){return new EnterpriseException("NOT_FOUND",404,"原生模型版本或价格依据不存在");}
    private static EnterpriseException sourceUnavailable(){return new EnterpriseException("NATIVE_CREDENTIAL_SOURCE_UNAVAILABLE",409,"原生凭据来源尚未确认或已关闭，不能使用旧卷凭据替代");}
}
