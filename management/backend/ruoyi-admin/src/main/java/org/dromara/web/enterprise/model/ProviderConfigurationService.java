package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.*;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import java.time.Instant;
import java.util.*;
import java.util.function.Supplier;
import static org.dromara.web.enterprise.model.AiCatalogContracts.*;
import static org.dromara.web.enterprise.integration.AiContracts.*;

/** Stable Provider objects, immutable endpoint/protocol versions and archive without cascading history. */
@Service
@ConditionalOnProperty(name="enterprise.enabled", havingValue="true")
public class ProviderConfigurationService {
    private final EnterpriseStore store;
    private final AiJson json;
    private final AiCatalogPolicy policy;
    private final AiImpactService impacts;
    private final List<AiCredentialReferences> credentials;
    private final AiControlService control;
    public ProviderConfigurationService(EnterpriseStore store, AiJson json, AiCatalogPolicy policy, AiImpactService impacts,
                                        List<AiCredentialReferences> credentials, AiControlService control) {
        this.store=store; this.json=json; this.policy=policy; this.impacts=impacts; this.credentials=List.copyOf(credentials);
        this.control=control;
    }
    public ProviderView create(EnterpriseActor actor, CreateProvider request) {
        return command(actor, request.commandId(), "AI_PROVIDER_CREATE", "new", request, () -> {
            String name=AiCatalogPolicy.text(request.name(),1,80), description=AiCatalogPolicy.description(request.description());
            policy.profile(request.protocolProfileId()); String endpoint=policy.endpoint(request.endpoint());
            long id=store.nextId();
            store.jdbc().update("insert into enterprise_ai_provider(id,name,description,current_config_version) values (?,?,?,1)",id,name,description);
            store.jdbc().update("insert into enterprise_ai_provider_config_revision(provider_id,revision,protocol_profile_id,endpoint) values (?,1,?,?)",
                id,request.protocolProfileId(),endpoint);
            changed(); ProviderView result=view(id);
            store.audit(actor,"AI_PROVIDER_CREATE","AI_PROVIDER",id,Map.of(),json.map(result),request.reason());
            return result;
        });
    }
    public ProviderView update(EnterpriseActor actor,String id,UpdateProvider request) {
        long target=AiJson.version(id,false);
        return command(actor,request.commandId(),"AI_PROVIDER_UPDATE",id,request,()->{
            ProviderView before=view(target); mutable(before); version(before.version(),request.expectedVersion());
            String name=AiCatalogPolicy.text(request.name(),1,80), description=AiCatalogPolicy.description(request.description());
            policy.profile(request.protocolProfileId()); String endpoint=policy.endpoint(request.endpoint());
            boolean configChanged=!before.protocolProfileId().equals(request.protocolProfileId()) || !before.endpoint().equals(endpoint);
            long revision=AiJson.version(before.providerConfigVersion(),false);
            if (configChanged) {
                if (pending(target)>0) throw new EnterpriseException("OPERATION_IN_PROGRESS",409,"Provider 仍有未决操作");
                impacts.confirm(actor,request.previewId(),configPreview(id,request.expectedVersion(),request.protocolProfileId(),endpoint));
                revision++;
                store.jdbc().update("insert into enterprise_ai_provider_config_revision(provider_id,revision,protocol_profile_id,endpoint) values (?,?,?,?)",
                    target,revision,request.protocolProfileId(),endpoint);
            } else if (request.previewId()!=null) throw AiJson.invalid();
            store.jdbc().update("update enterprise_ai_provider set name=?,description=?,current_config_version=?,version=version+1,updated_at=now() where id=?",
                name,description,revision,target);
            changed(); ProviderView result=view(target);
            store.audit(actor,"AI_PROVIDER_UPDATE","AI_PROVIDER",id,json.map(before),json.map(result),request.reason()); return result;
        });
    }
    public ProviderView archive(EnterpriseActor actor,String id,DeleteProvider request) {
        long target=AiJson.version(id,false);
        return command(actor,request.commandId(),"AI_PROVIDER_DELETE",id,request,()->{
            ProviderView before=view(target); mutable(before); version(before.version(),request.expectedVersion());
            // Recompute references before confirmation to retain the contract's specific conflict code.
            if (references(target)>0 || pending(target)>0 || before.credentialSummary().credentialVersion()!=null)
                throw new EnterpriseException("REFERENCE_IN_USE",409,"Provider 仍有映射、秘密或未决操作引用");
            impacts.confirm(actor,request.previewId(),deletePreview(id,request.expectedVersion()));
            store.jdbc().update("update enterprise_ai_provider set state='ARCHIVED',version=version+1,updated_at=now() where id=?",target);
            changed(); ProviderView result=view(target);
            store.audit(actor,"AI_PROVIDER_DELETE","AI_PROVIDER",id,json.map(before),json.map(result),request.reason()); return result;
        });
    }
    public ProviderView get(EnterpriseActor actor,String id) { return read(actor,()->view(AiJson.version(id,false))); }
    public Page<ProviderView> list(EnterpriseActor actor,String search,ProviderState state,String profile,int page,int size) {
        AiJson.page(page,size); String term=AiCatalogPolicy.search(search); if(profile!=null)policy.profile(profile);
        return read(actor,()->{
            String sql=" from enterprise_ai_provider p join enterprise_ai_provider_config_revision c on c.provider_id=p.id and c.revision=p.current_config_version where p.name like ? escape '!'";
            List<Object> args=new ArrayList<>(List.of(AiCatalogPolicy.literalLike(term)));
            if(state!=null){sql+=" and p.state=?";args.add(state.name());}
            if(profile!=null){sql+=" and c.protocol_profile_id=?";args.add(profile);}
            Long total=store.jdbc().queryForObject("select count(*)"+sql,Long.class,args.toArray());
            args.add(size);args.add((page-1)*size);
            var items=store.jdbc().queryForList("select p.id"+sql+" order by p.name,p.id limit ? offset ?",args.toArray()).stream()
                .map(row->view(EnterpriseStore.number(row.get("id")))).toList();
            return new Page<>(items,total,page,size,Instant.now().toString());
        });
    }
    public Page<ProviderConfigView> configs(EnterpriseActor actor,String id,int page,int size) {
        AiJson.page(page,size);long target=AiJson.version(id,false);
        return read(actor,()->{
            row(target);Long total=store.jdbc().queryForObject("select count(*) from enterprise_ai_provider_config_revision where provider_id=?",Long.class,target);
            var items=store.jdbc().queryForList("select * from enterprise_ai_provider_config_revision where provider_id=? order by revision desc limit ? offset ?",
                target,size,(page-1)*size).stream().map(r->new ProviderConfigView(id,r.get("revision").toString(),r.get("protocol_profile_id").toString(),
                    r.get("endpoint").toString(),EnterpriseStore.instant(r.get("created_at")).toString())).toList();
            return new Page<>(items,total,page,size,Instant.now().toString());
        });
    }
    public ProviderView view(long id) {
        Map<String,Object> row=row(id);
        Long credential=row.get("current_credential_version")==null?null:EnterpriseStore.number(row.get("current_credential_version"));
        CredentialSummary summary;
        if(credential==null)summary=new CredentialSummary(false,"尚未配置凭据",null,null,List.of());
        else {
            if(credentials.size()!=1)throw new EnterpriseException("SECRET_STORE_NOT_CONNECTED",503,"凭据摘要尚未接入");
            summary=credentials.getFirst().summary(id,credential);
        }
        long total=store.jdbc().queryForObject("select count(distinct model_id) from enterprise_ai_model_revision where provider_id=? and retired_at is null",Long.class,id);
        long enabled=store.jdbc().queryForObject("select count(*) from enterprise_ai_model m join enterprise_ai_model_revision r on r.model_id=m.id and r.revision=m.active_revision where r.provider_id=? and m.enabled",Long.class,id);
        return new ProviderView(String.valueOf(id),row.get("name").toString(),row.get("description").toString(),row.get("protocol_profile_id").toString(),
            row.get("current_config_version").toString(),row.get("endpoint").toString(),summary,ProviderState.valueOf(row.get("state").toString()),
            row.get("version").toString(),new ModelCounts(total,enabled),EnterpriseStore.instant(row.get("updated_at")).toString());
    }
    private Map<String,Object> row(long id) {
        var rows=store.jdbc().queryForList("select p.*,c.protocol_profile_id,c.endpoint from enterprise_ai_provider p join enterprise_ai_provider_config_revision c on c.provider_id=p.id and c.revision=p.current_config_version where p.id=?",id);
        if(rows.isEmpty())throw new EnterpriseException("NOT_FOUND",404,"Provider 不存在");return rows.getFirst();
    }
    public static PreviewRequest configPreview(String id,String version,String profile,String endpoint) {
        return new PreviewRequest(ImpactAction.PROVIDER_CONFIG,id,version,
            new Proposed(profile,endpoint,null,null,null,null,null,null,null,null,null,null,null,null,null,null,null,null,null,null,null));
    }
    public static PreviewRequest deletePreview(String id,String version) {
        return new PreviewRequest(ImpactAction.PROVIDER_DELETE,id,version,
            new Proposed(null,null,null,null,null,null,null,null,null,null,null,null,null,null,null,null,null,null,null,null,null));
    }
    private <T>T read(EnterpriseActor actor,Supplier<T> work){return store.tx(()->{store.lockInstance();actor.requireAiAdmin();store.requireCurrentActor(actor);return work.get();});}
    private ProviderView command(EnterpriseActor actor,String command,String type,String target,Object request,Supplier<ProviderView> work){
        return json.read(json.write(store.command(actor,command,type,target,json.map(request),()->json.map(work.get()))),ProviderView.class);
    }
    private long references(long id){return store.jdbc().queryForObject("select count(*) from enterprise_ai_model_revision where provider_id=? and retired_at is null",Long.class,id);}
    private long pending(long id){return store.jdbc().queryForObject("select count(*) from enterprise_ai_operation where target_type='PROVIDER' and target_id=? and (state in ('ACCEPTED','RUNNING','UNKNOWN','RECOVERY_REQUIRED') or cleanup_state in ('PENDING','RUNNING','UNKNOWN','FAILED'))",Long.class,id);}
    public void changed(){control.catalogChanged();}
    public static void version(String actual,String expected){if(AiJson.version(actual,false)!=AiJson.version(expected,false))throw new EnterpriseException("VERSION_CONFLICT",409,"对象版本已改变");}
    private static void mutable(ProviderView view){if(view.state()==ProviderState.ARCHIVED)throw new EnterpriseException("OBJECT_ARCHIVED",409,"Provider 已归档");}
}
