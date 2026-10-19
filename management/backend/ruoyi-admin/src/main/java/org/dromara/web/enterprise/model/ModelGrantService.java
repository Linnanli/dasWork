package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.*;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import java.time.Instant;
import java.util.*;
import java.util.function.Supplier;
import static org.dromara.web.enterprise.model.AiGrantContracts.*;
import static org.dromara.web.enterprise.integration.AiContracts.*;

/** T05 grant/default authority. Receipts deduplicate before preview/version rechecks. */
@Service
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public class ModelGrantService implements AiModelAuthorization {
    private final EnterpriseStore store;private final AiJson json;private final ModelGrantPolicy policy;
    private final AiImpactService impacts;private final AiControlService control;private final ModelControlImpactSource dependencies;
    public ModelGrantService(EnterpriseStore store,AiJson json,ModelGrantPolicy policy,AiImpactService impacts,AiControlService control,ModelControlImpactSource dependencies) {
        this.store=store;this.json=json;this.policy=policy;this.impacts=impacts;this.control=control;this.dependencies=dependencies;
    }
    public GrantView get(EnterpriseActor actor,String type,String id) {var subject=ModelGrantPolicy.subject(type,id);return read(actor,()->policy.snapshot().view(subject));}
    public GrantPreview preview(EnterpriseActor actor,GrantPreviewRequest input) {
        if(input==null||input.subjectType()==null)throw AiJson.invalid();var subject=ModelGrantPolicy.subject(input.subjectType().name(),input.subjectId());
        var layer=ModelGrantPolicy.input(subject,input.allowMode(),input.allowModelIds(),input.denyModelIds(),input.expectedVersion());
        return read(actor,()->{
            var request=grantPreview(subject,input.expectedVersion(),layer);var preview=impacts.preview(actor,request);
            var snapshot=policy.snapshot();var before=snapshot.view(subject);
            var after=snapshot.withGrant(new ModelGrantEvaluator.Layer(subject,layer.mode(),layer.allow(),layer.deny(),String.valueOf(Long.parseLong(before.version())+1))).view(subject);
            return new GrantPreview(preview.previewId(),preview.expiresAt(),preview.action(),preview.targetId(),preview.versions(),preview.counts(),preview.samples(),preview.warnings(),preview.blockedReasons(),before,after);
        });
    }
    public GrantView save(EnterpriseActor actor,String type,String id,SaveGrant input) {
        if(input==null)throw AiJson.invalid();var subject=ModelGrantPolicy.subject(type,id);
        var layer=ModelGrantPolicy.input(subject,input.allowMode(),input.allowModelIds(),input.denyModelIds(),input.expectedVersion());
        var normalized=new SaveGrant(input.commandId(),input.reason(),input.expectedVersion(),input.previewId(),layer.mode(),layer.allow(),layer.deny());
        validate(input.commandId(),input.reason(),input.expectedVersion(),true);AiJson.uuid(input.previewId());
        return command(actor,input.commandId(),"AI_SUBJECT_GRANT_SET",ModelControlImpactSource.target(subject),normalized,GrantView.class,()->{
            var before=policy.snapshot().view(subject);ModelControlImpactSource.expected(before.version(),input.expectedVersion(),true);
            impacts.confirm(actor,input.previewId(),grantPreview(subject,input.expectedVersion(),layer));
            long version=Long.parseLong(before.version())+1;
            store.jdbc().update("delete from enterprise_ai_model_grant_item where subject_type=? and subject_id=?",type,Long.parseLong(id));
            store.jdbc().update("""
                insert into enterprise_ai_model_grant(subject_type,subject_id,allow_mode,version) values (?,?,?,?)
                on conflict(subject_type,subject_id) do update set allow_mode=excluded.allow_mode,version=excluded.version,updated_at=now()
                """,type,Long.parseLong(id),layer.mode().name(),version);
            items(subject,layer.allow(),"ALLOW");items(subject,layer.deny(),"DENY");
            control.change("GRANT_CHANGED",type,Long.parseLong(id),version,true,false);
            var after=policy.snapshot().view(subject);store.audit(actor,"AI_SUBJECT_GRANT_SET",type,id,json.map(before),json.map(after),input.reason());return after;
        });
    }
    public DefaultView getDefault(EnterpriseActor actor) {return read(actor,this::defaultView);}
    public DefaultView saveDefault(EnterpriseActor actor,SaveDefault input) {
        if(input==null)throw AiJson.invalid();validate(input.commandId(),input.reason(),input.expectedVersion(),false);AiJson.uuid(input.previewId());
        if(input.modelId()!=null)AiJson.version(input.modelId(),false);
        return command(actor,input.commandId(),"AI_DEFAULT_GRANT_SET","1",input,DefaultView.class,()->{
            var before=defaultView();ModelControlImpactSource.expected(before.version(),input.expectedVersion(),false);
            impacts.confirm(actor,input.previewId(),defaultPreview(input.expectedVersion(),input.modelId()));
            store.jdbc().update("update enterprise_ai_model_default set model_id=?,version=version+1,updated_at=now() where instance_id=1",input.modelId()==null?null:Long.valueOf(input.modelId()));
            control.change("DEFAULT_CHANGED","INSTANCE",1,Long.parseLong(before.version())+1,true,false);
            var after=defaultView();store.audit(actor,"AI_DEFAULT_GRANT_SET","INSTANCE","1",json.map(before),json.map(after),input.reason());return after;
        });
    }
    public AiCatalogContracts.Authorization authorization(EnterpriseActor actor,long modelId,String type,String id) {
        actor.requireAiAdmin();store.requireCurrentActor(actor);
        if((type==null)!=(id==null))throw AiJson.invalid();var subject=ModelGrantPolicy.subject(type==null?"ENTERPRISE":type,id==null?"1":id);
        var snapshot=policy.snapshot();var result=snapshot.effective(subject);
        var denied=result.denied().stream().filter(item->item.modelId().equals(String.valueOf(modelId))).findFirst();
        return new AiCatalogContracts.Authorization(subject.type().name(),subject.id(),result.effective().contains(String.valueOf(modelId))?"ALLOWED":"DENIED",snapshot.epoch(),
            denied.map(item->item.reasons().stream().map(DenialReason::code).distinct().toList()).orElse(List.of()),Instant.now().toString());
    }
    public boolean isDefault(long modelId) {return String.valueOf(modelId).equals(defaultView().modelId());}
    private DefaultView defaultView() {var row=dependencies.defaultRow();return new DefaultView(row.get("model_id")==null?null:row.get("model_id").toString(),row.get("version").toString(),control.epoch(),Instant.now().toString());}
    private void items(Subject subject,List<String> ids,String permission) {for(String id:ids)store.jdbc().update("insert into enterprise_ai_model_grant_item(subject_type,subject_id,model_id,permission) values (?,?,?,?)",subject.type().name(),Long.parseLong(subject.id()),Long.parseLong(id),permission);}
    private <T>T read(EnterpriseActor actor,Supplier<T> work) {return store.tx(()->{store.lockInstance();actor.requireAiAdmin();store.requireCurrentActor(actor);return work.get();});}
    private <T>T command(EnterpriseActor actor,String command,String type,String target,Object request,Class<T> result,Supplier<T> work) {
        return json.read(json.write(store.command(actor,command,type,target,json.map(request),()->json.map(work.get()))),result);
    }
    public static void validate(String command,String reason,String version,boolean zero) {AiJson.uuid(command);EnterpriseStore.requireReason(reason);AiJson.version(version,zero);}
    public static PreviewRequest grantPreview(Subject subject,String version,ModelGrantEvaluator.Layer layer) {
        return new PreviewRequest(ImpactAction.GRANT_SET,ModelControlImpactSource.target(subject),version,new Proposed(null,null,null,null,null,null,null,null,null,null,
            subject.type().name(),subject.id(),layer.mode().name(),layer.allow(),layer.deny(),null,null,null,null,null,null));
    }
    public static PreviewRequest defaultPreview(String version,String id) {return new PreviewRequest(ImpactAction.DEFAULT_SET,"1",version,new Proposed(null,null,null,null,null,null,null,null,null,id,null,null,null,null,null,null,null,null,null,null,null));}
    public static PreviewRequest disablePreview(String type,String id,String version) {return new PreviewRequest(type.equals("MODEL")?ImpactAction.MODEL_DISABLE:ImpactAction.PROVIDER_DISABLE,id,version,
        new Proposed(null,null,null,null,null,null,null,null,null,null,null,null,null,null,null,null,null,null,null,null,null));}
}
