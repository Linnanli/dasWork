package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import java.time.Instant;
import java.util.*;
import java.util.function.Supplier;
import static org.dromara.web.enterprise.model.AiCatalogContracts.*;
import static org.dromara.web.enterprise.integration.AiContracts.Page;

/** Shared model identity/display fields and read-only legacy mapping/price history. */
@Service
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public class ModelCatalogService {
    private final EnterpriseStore store;
    private final AiJson json;
    private final List<AiModelAuthorization> authorization;
    private final AiControlService control;
    public ModelCatalogService(EnterpriseStore store,AiJson json,List<AiModelAuthorization> authorization,AiControlService control){
        this.store=store;this.json=json;this.authorization=List.copyOf(authorization);this.control=control;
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
    private Map<String,Object> row(long id){var rows=store.jdbc().queryForList("select * from enterprise_ai_model where id=?",id);
        if(rows.isEmpty())throw new EnterpriseException("NOT_FOUND",404,"模型不存在");return rows.getFirst();}
    private <T>T read(EnterpriseActor actor,Supplier<T> work){return store.tx(()->{store.lockInstance();actor.requireAiAdmin();store.requireCurrentActor(actor);return work.get();});}
    private <T>T command(EnterpriseActor actor,String command,String type,String target,Object request,Class<T> result,Supplier<T> work){
        return json.read(json.write(store.command(actor,command,type,target,json.map(request),()->json.map(work.get()))),result);
    }
    private static EnterpriseException nativeContractRequired(){return new EnterpriseException("NATIVE_CONTRACT_REQUIRED",409,"请使用显式原生模型合同读取或修改此版本");}
    private void changed(){control.catalogChanged();}
}
