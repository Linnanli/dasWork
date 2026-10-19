package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.command.CommandDigest;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.*;
import java.util.function.Supplier;
import static org.dromara.web.enterprise.model.AiCatalogContracts.*;
import static org.dromara.web.enterprise.integration.AiContracts.Page;

/** Immutable mapping/price drafts. Saving snapshots never checks, activates or changes permissions. */
@Service
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public class ModelCatalogService {
    private final EnterpriseStore store; private final AiJson json; private final AiCatalogPolicy policy;
    private final CommandDigest digest; private final List<AiCredentialReferences> credentials; private final List<AiModelAuthorization> authorization;
    private final AiControlService control;
    public ModelCatalogService(EnterpriseStore store,AiJson json,AiCatalogPolicy policy,CommandDigest digest,
        List<AiCredentialReferences> credentials,List<AiModelAuthorization> authorization,AiControlService control){
        this.store=store;this.json=json;this.policy=policy;this.digest=digest;this.credentials=List.copyOf(credentials);this.authorization=List.copyOf(authorization);
        this.control=control;
    }
    public ModelView create(EnterpriseActor actor,CreateModel request){
        return command(actor,request.commandId(),"AI_MODEL_CREATE","new",request,ModelView.class,()->{
            if(request.alias()==null||!request.alias().matches("[a-z][a-z0-9-]{0,63}"))throw AiJson.invalid();
            String name=AiCatalogPolicy.text(request.displayName(),1,80),description=AiCatalogPolicy.description(request.description());
            if(store.jdbc().queryForObject("select count(*) from enterprise_ai_model where alias=?",Long.class,request.alias())>0)
                throw new EnterpriseException("ALIAS_EXISTS",409,"模型别名已被使用");
            long id=store.nextId();store.jdbc().update("insert into enterprise_ai_model(id,alias,display_name,description) values (?,?,?,?)",id,request.alias(),name,description);
            changed();ModelView result=view(actor,id,null,null);store.audit(actor,"AI_MODEL_CREATE","AI_MODEL",id,Map.of(),json.map(result),request.reason());return result;
        });
    }
    public ModelView update(EnterpriseActor actor,String id,UpdateModel request){
        long target=AiJson.version(id,false);
        return command(actor,request.commandId(),"AI_MODEL_UPDATE",id,request,ModelView.class,()->{
            ModelView before=view(actor,target,null,null);ProviderConfigurationService.version(before.version(),request.expectedVersion());
            store.jdbc().update("update enterprise_ai_model set display_name=?,description=?,version=version+1,updated_at=now() where id=?",
                AiCatalogPolicy.text(request.displayName(),1,80),AiCatalogPolicy.description(request.description()),target);
            changed();ModelView result=view(actor,target,null,null);store.audit(actor,"AI_MODEL_UPDATE","AI_MODEL",id,json.map(before),json.map(result),request.reason());return result;
        });
    }
    public RevisionResult addRevision(EnterpriseActor actor,String id,CreateRevision request){
        long target=AiJson.version(id,false);
        return command(actor,request.commandId(),"AI_MODEL_REVISION_CREATE",id,request,RevisionResult.class,()->{
            Map<String,Object> model=row(target);ProviderConfigurationService.version(model.get("version").toString(),request.expectedVersion());
            if(request.baseRevision()!=null)revision(target,AiJson.version(request.baseRevision(),false));
            long provider=AiJson.version(request.providerId(),false),config=AiJson.version(request.providerConfigVersion(),false);
            var rows=store.jdbc().queryForList("select p.state,c.protocol_profile_id,c.endpoint from enterprise_ai_provider p join enterprise_ai_provider_config_revision c on c.provider_id=p.id where p.id=? and c.revision=?",provider,config);
            if(rows.isEmpty())throw new EnterpriseException("NOT_FOUND",404,"Provider 配置版本不存在");
            var providerConfig=rows.getFirst();if("ARCHIVED".equals(providerConfig.get("state")))throw new EnterpriseException("OBJECT_ARCHIVED",409,"Provider 已归档");
            ProtocolProfile profile=policy.profile(providerConfig.get("protocol_profile_id").toString());
            Long credential=request.credentialVersion()==null?null:AiJson.version(request.credentialVersion(),false);
            if(credential!=null){if(credentials.size()!=1)throw new EnterpriseException("SECRET_STORE_NOT_CONNECTED",503,"凭据引用验证尚未接入");
                credentials.getFirst().requireMappingReference(provider,credential);}
            String upstream=request.upstreamModel()==null?null:AiCatalogPolicy.text(request.upstreamModel(),1,256);
            String upstreamVersion=request.upstreamVersionOrAlias()==null?null:AiCatalogPolicy.text(request.upstreamVersionOrAlias(),1,256);
            List<String> inputs=AiCatalogPolicy.selections(request.inputTypes(),profile.inputTypes());
            List<String> capabilities=AiCatalogPolicy.selections(request.requiredCapabilities(),profile.capabilities());
            Long context=request.contextTokens(),output=request.maxOutputTokens();
            if((context!=null&&(context<=0||context>profile.maxContextTokens()))||(output!=null&&(output<=0||output>profile.maxOutputTokens()))
                ||(context!=null&&output!=null&&output>context))throw AiJson.invalid();
            List<String> missing=new ArrayList<>();if(credential==null)missing.add("credentialVersion");if(upstream==null)missing.add("upstreamModel");
            if(upstreamVersion==null)missing.add("upstreamVersionOrAlias");if(inputs.isEmpty())missing.add("inputTypes");
            if(context==null)missing.add("contextTokens");if(output==null)missing.add("maxOutputTokens");
            long revision=EnterpriseStore.number(model.get("next_revision"));
            Map<String,Object> inference=new LinkedHashMap<>();inference.put("alias",model.get("alias"));inference.put("providerId",request.providerId());
            inference.put("providerConfigVersion",request.providerConfigVersion());inference.put("protocolProfileId",profile.id());inference.put("endpoint",providerConfig.get("endpoint"));
            inference.put("credentialVersion",request.credentialVersion());inference.put("upstreamModel",upstream);inference.put("upstreamVersionOrAlias",upstreamVersion);
            inference.put("inputTypes",inputs);inference.put("contextTokens",context);inference.put("maxOutputTokens",output);inference.put("requiredCapabilities",capabilities);
            String configDigest=hash("AI_INFERENCE_CONFIG",id,inference);
            RevisionView result=new RevisionView(id,String.valueOf(revision),request.providerId(),request.providerConfigVersion(),request.credentialVersion(),
                upstream,upstreamVersion,inputs,context,output,capabilities,configDigest,List.copyOf(missing),null);
            store.jdbc().update("insert into enterprise_ai_model_revision(model_id,revision,provider_id,provider_config_version,credential_version,config_digest,snapshot) values (?,?,?,?,?,?,?::jsonb)",
                target,revision,provider,config,credential,configDigest,json.write(result));
            store.jdbc().update("update enterprise_ai_model set next_revision=next_revision+1,version=version+1,updated_at=now() where id=?",target);
            changed();store.audit(actor,"AI_MODEL_REVISION_CREATE","AI_MODEL",id,Map.of(),json.map(result),request.reason());
            return new RevisionResult(view(actor,target,null,null),result);
        });
    }
    public PriceResult addPrice(EnterpriseActor actor,String id,CreatePrice request){
        long target=AiJson.version(id,false);
        return command(actor,request.commandId(),"AI_MODEL_PRICE_CREATE",id,request,PriceResult.class,()->{
            Map<String,Object> model=row(target);ProviderConfigurationService.version(model.get("version").toString(),request.expectedVersion());
            RevisionView mapping=revision(target,AiJson.version(request.modelRevision(),false));
            if(mapping.retiredAt()!=null)throw new EnterpriseException("REFERENCE_IN_USE",409,"映射已退役");
            List<String> missing=policy.priceMissing(request);List<SourceView> sources=new ArrayList<>();Set<String> sourceIds=new HashSet<>();
            for(SourceInput input:request.sourceRefs()){
                if(input==null)throw AiJson.invalid();SourceView source;
                if(input.sourceId()!=null){
                    if(input.title()!=null||input.text()!=null||input.sourceUrl()!=null||input.capturedAt()!=null)throw AiJson.invalid();
                    source=source(target,AiJson.version(input.sourceId(),false));
                }else{
                    String title=AiCatalogPolicy.text(input.title(),1,80),text=AiCatalogPolicy.sourceText(input.text());
                    String url=AiCatalogPolicy.sourceUrl(input.sourceUrl()),captured=AiCatalogPolicy.utc(input.capturedAt());long sourceId=store.nextId();
                    var evidence=new LinkedHashMap<String,Object>();evidence.put("title",title);evidence.put("text",text);evidence.put("sourceUrl",url);evidence.put("capturedAt",captured);
                    String sourceDigest=hash("AI_PRICE_SOURCE",id,evidence);
                    store.jdbc().update("insert into enterprise_ai_price_source(id,model_id,title,source_text,source_url,captured_at,digest) values (?,?,?,?,?,?,?)",
                        sourceId,target,title,text,url,java.sql.Timestamp.from(Instant.parse(captured)),sourceDigest);
                    source=new SourceView(String.valueOf(sourceId),title,text,url,captured,sourceDigest);
                }
                if(!sourceIds.add(source.sourceId()))throw AiJson.invalid();sources.add(source);
            }
            long priceId=store.nextId(),revision=EnterpriseStore.number(model.get("next_price_revision"));String effective=AiCatalogPolicy.utc(request.effectiveAt());
            PriceView result=new PriceView(String.valueOf(priceId),String.valueOf(revision),request.modelRevision(),request.currency(),List.copyOf(request.items()),
                List.copyOf(sources),effective,request.upperBoundProfileId(),request.upperBoundProfileVersion(),request.roundingProfile(),missing);
            store.jdbc().update("insert into enterprise_ai_price_revision(id,model_id,revision,model_revision,currency,effective_at,snapshot) values (?,?,?,?,?,?,?::jsonb)",
                priceId,target,revision,AiJson.version(request.modelRevision(),false),request.currency(),java.sql.Timestamp.from(Instant.parse(effective)),json.write(result));
            for(PriceItem item:request.items())store.jdbc().update("insert into enterprise_ai_price_item(model_id,price_revision,code,applicability,unit,unit_size,unit_price,not_applicable_reason) values (?,?,?,?,?,?,?,?)",
                target,revision,item.code(),item.applicability().name(),item.unit(),item.unitSize(),item.unitPrice()==null?null:new java.math.BigDecimal(item.unitPrice()),item.notApplicableReason());
            for(int i=0;i<sources.size();i++)store.jdbc().update("insert into enterprise_ai_price_source_ref(model_id,price_revision,source_id,ordinal) values (?,?,?,?)",
                target,revision,AiJson.version(sources.get(i).sourceId(),false),i);
            store.jdbc().update("update enterprise_ai_model set next_price_revision=next_price_revision+1,version=version+1,updated_at=now() where id=?",target);
            changed();store.audit(actor,"AI_MODEL_PRICE_CREATE","AI_MODEL",id,Map.of(),json.map(result),request.reason());return new PriceResult(view(actor,target,null,null),result);
        });
    }
    public ModelView get(EnterpriseActor actor,String id,String subjectType,String subjectId){
        if((subjectType==null)!=(subjectId==null))throw AiJson.invalid();
        return read(actor,()->view(actor,AiJson.version(id,false),subjectType,subjectId));
    }
    public Page<ModelView> list(EnterpriseActor actor,String search,String providerId,Boolean enabled,String checkStatus,String sort,String order,int page,int size){
        AiJson.page(page,size);String term=AiCatalogPolicy.search(search);Long provider=providerId==null?null:AiJson.version(providerId,false);
        String column=switch(sort){case "displayName"->"display_name";case "alias"->"alias";case "updatedAt"->"updated_at";default->throw AiJson.invalid();};
        if(!Set.of("asc","desc").contains(order))throw AiJson.invalid();
        if(checkStatus!=null&&!Set.of("DRAFT","CHECK_DEPLOYING","CHECK_READY","CHECKING","PASSED","FAILED","UNKNOWN","CANCELLED","EXPIRED").contains(checkStatus))throw AiJson.invalid();
        return read(actor,()->{
            String sql=" from enterprise_ai_model m where (m.display_name like ? escape '!' or m.alias like ? escape '!')";
            List<Object> args=new ArrayList<>(List.of(AiCatalogPolicy.literalLike(term),AiCatalogPolicy.literalLike(term)));
            if(provider!=null){sql+=" and exists (select 1 from enterprise_ai_model_revision r where r.model_id=m.id and r.provider_id=? and r.retired_at is null)";args.add(provider);}
            if(enabled!=null){sql+=" and m.enabled=?";args.add(enabled);}
            // No online checks exist in M1. A filter must not manufacture a checked record.
            if(checkStatus!=null)sql+=" and false";
            Long total=store.jdbc().queryForObject("select count(*)"+sql,Long.class,args.toArray());args.add(size);args.add((page-1)*size);
            var items=store.jdbc().queryForList("select m.id"+sql+" order by m."+column+" "+order+",m.id limit ? offset ?",args.toArray())
                .stream().map(row->view(actor,EnterpriseStore.number(row.get("id")),null,null)).toList();return new Page<>(items,total,page,size,Instant.now().toString());
        });
    }
    public Page<RevisionView> revisions(EnterpriseActor actor,String id,int page,int size){
        AiJson.page(page,size);long target=AiJson.version(id,false);return read(actor,()->{
            row(target);Long total=store.jdbc().queryForObject("select count(*) from enterprise_ai_model_revision r where r.model_id=? and not exists(select 1 from enterprise_ai_native_model_mapping m where m.model_id=r.model_id and m.model_revision=r.revision) and not exists(select 1 from enterprise_ai_native_model_revision n where n.model_id=r.model_id and n.model_revision=r.revision)",Long.class,target);
            var items=store.jdbc().queryForList("select revision from enterprise_ai_model_revision r where r.model_id=? and not exists(select 1 from enterprise_ai_native_model_mapping m where m.model_id=r.model_id and m.model_revision=r.revision) and not exists(select 1 from enterprise_ai_native_model_revision n where n.model_id=r.model_id and n.model_revision=r.revision) order by revision desc limit ? offset ?",target,size,(page-1)*size)
                .stream().map(row->revision(target,EnterpriseStore.number(row.get("revision")))).toList();return new Page<>(items,total,page,size,Instant.now().toString());
        });
    }
    public RevisionView getRevision(EnterpriseActor actor,String id,String revision){return read(actor,()->revision(AiJson.version(id,false),AiJson.version(revision,false)));}
    public Page<PriceView> prices(EnterpriseActor actor,String id,String modelRevision,int page,int size){
        AiJson.page(page,size);long target=AiJson.version(id,false);Long filter=modelRevision==null?null:AiJson.version(modelRevision,false);
        return read(actor,()->{
            row(target);if(filter!=null)revision(target,filter);String sql=" from enterprise_ai_price_revision where model_id=? and cost_source='LEGACY_JAVA'";
            List<Object> args=new ArrayList<>(List.of(target));if(filter!=null){sql+=" and model_revision=?";args.add(filter);}
            Long total=store.jdbc().queryForObject("select count(*)"+sql,Long.class,args.toArray());args.add(size);args.add((page-1)*size);
            var items=store.jdbc().queryForList("select snapshot"+sql+" order by revision desc limit ? offset ?",args.toArray()).stream()
                .map(row->json.read(row.get("snapshot").toString(),PriceView.class)).toList();return new Page<>(items,total,page,size,Instant.now().toString());
        });
    }
    public PriceView getPrice(EnterpriseActor actor,String id,String priceRevision){return read(actor,()->{
        var rows=store.jdbc().queryForList("select snapshot,cost_source from enterprise_ai_price_revision where model_id=? and revision=?",AiJson.version(id,false),AiJson.version(priceRevision,false));
        if(rows.isEmpty())throw new EnterpriseException("NOT_FOUND",404,"价格版本不存在");if(!"LEGACY_JAVA".equals(rows.getFirst().get("cost_source")))throw nativeContractRequired();return json.read(rows.getFirst().get("snapshot").toString(),PriceView.class);
    });}
    public ModelView view(EnterpriseActor actor,long id,String subjectType,String subjectId){
        Map<String,Object> row=row(id);boolean enabled=(Boolean)row.get("enabled");Active active=row.get("active_revision")==null?null:
            new Active(row.get("active_revision").toString(),row.get("active_price_revision").toString(),row.get("active_release_id").toString());
        var latest=store.jdbc().queryForList("select revision,snapshot from enterprise_ai_model_revision where model_id=? and retired_at is null order by revision desc limit 1",id);
        Candidate candidate=latest.isEmpty()||(active!=null&&active.revision().equals(latest.getFirst().get("revision").toString()))?null:
            new Candidate(latest.getFirst().get("revision").toString(),null,null);
        List<String> blocked=new ArrayList<>(List.of("CHECK_EXECUTOR_NOT_CONNECTED","DEPLOYMENT_COORDINATOR_NOT_CONNECTED"));
        if(!store.jdbc().queryForList("select model_id from enterprise_ai_billing_model_pause where model_id=?",id).isEmpty())blocked.add("BILLING_MODEL_PAUSED");
        if(latest.isEmpty())blocked.add("MAPPING_MISSING");else blocked.addAll(json.read(latest.getFirst().get("snapshot").toString(),RevisionView.class).missingFields());
        if(store.jdbc().queryForObject("select count(*) from enterprise_ai_price_revision where model_id=?",Long.class,id)==0)blocked.add("PRICE_MISSING");
        Authorization auth;boolean isDefault=false;
        if(authorization.size()==1){auth=authorization.getFirst().authorization(actor,id,subjectType,subjectId);isDefault=authorization.getFirst().isDefault(id);}
        else{
            if(subjectType!=null)throw new EnterpriseException("AUTHORIZATION_NOT_CONNECTED",503,"主体授权计算尚未接入");
            String policyEpoch=store.jdbc().queryForObject("select policy_epoch::text from enterprise_ai_control_state where instance_id=1",String.class);
            auth=new Authorization("ENTERPRISE","1","UNAVAILABLE",policyEpoch,List.of("AUTHORIZATION_NOT_CONNECTED"),Instant.now().toString());
        }
        return new ModelView(String.valueOf(id),row.get("alias").toString(),row.get("display_name").toString(),row.get("description").toString(),enabled,row.get("version").toString(),
            isDefault,active,candidate,new Configuration(enabled?"ENABLED":active==null?"DRAFT":"DISABLED",candidate==null?null:"DRAFT","NOT_DEPLOYED",null,List.copyOf(blocked)),
            new Availability("UNKNOWN",null,true,List.of("ONLINE_QUALIFICATION_NOT_CONNECTED")),auth,EnterpriseStore.instant(row.get("updated_at")).toString());
    }
    private RevisionView revision(long model,long revision){
        if(Boolean.TRUE.equals(store.jdbc().queryForObject("select exists(select 1 from enterprise_ai_native_model_mapping where model_id=? and model_revision=?) or exists(select 1 from enterprise_ai_native_model_revision where model_id=? and model_revision=?)",Boolean.class,model,revision,model,revision)))throw nativeContractRequired();
        var rows=store.jdbc().queryForList("select snapshot,retired_at from enterprise_ai_model_revision where model_id=? and revision=?",model,revision);
        if(rows.isEmpty())throw new EnterpriseException("NOT_FOUND",404,"映射版本不存在");var row=rows.getFirst();RevisionView value=json.read(row.get("snapshot").toString(),RevisionView.class);
        return row.get("retired_at")==null?value:new RevisionView(value.modelId(),value.revision(),value.providerId(),value.providerConfigVersion(),value.credentialVersion(),value.upstreamModel(),
            value.upstreamVersionOrAlias(),value.inputTypes(),value.contextTokens(),value.maxOutputTokens(),value.requiredCapabilities(),value.configDigest(),value.missingFields(),EnterpriseStore.instant(row.get("retired_at")).toString());
    }
    private SourceView source(long model,long id){
        var rows=store.jdbc().queryForList("select * from enterprise_ai_price_source where model_id=? and id=?",model,id);
        if(rows.isEmpty())throw new EnterpriseException("NOT_FOUND",404,"价格依据不存在");var row=rows.getFirst();return new SourceView(String.valueOf(id),row.get("title").toString(),row.get("source_text").toString(),
            row.get("source_url")==null?null:row.get("source_url").toString(),EnterpriseStore.instant(row.get("captured_at")).toString(),row.get("digest").toString());
    }
    private Map<String,Object> row(long id){var rows=store.jdbc().queryForList("select * from enterprise_ai_model where id=?",id);
        if(rows.isEmpty())throw new EnterpriseException("NOT_FOUND",404,"模型不存在");return rows.getFirst();}
    private <T>T read(EnterpriseActor actor,Supplier<T> work){return store.tx(()->{store.lockInstance();actor.requireAiAdmin();store.requireCurrentActor(actor);return work.get();});}
    private <T>T command(EnterpriseActor actor,String command,String type,String target,Object request,Class<T> result,Supplier<T> work){
        return json.read(json.write(store.command(actor,command,type,target,json.map(request),()->json.map(work.get()))),result);
    }
    private static EnterpriseException nativeContractRequired(){return new EnterpriseException("NATIVE_CONTRACT_REQUIRED",409,"请使用显式原生模型合同读取或修改此版本");}
    private void changed(){control.catalogChanged();}
    private String hash(String type,String target,Map<String,Object> fields){
        try{return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(digest.canonicalBytes(type,target,fields,CommandDigest.CURRENT)));}
        catch(java.security.NoSuchAlgorithmException impossible){throw new IllegalStateException(impossible);}
    }
}
