package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.*;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;
import java.time.Instant;
import java.util.*;
import static org.dromara.web.enterprise.model.AiGrantContracts.*;
import static org.dromara.web.enterprise.integration.AiContracts.*;

/** Current local people/default dependencies; task/route counts stay unknown until their owners connect. */
@Component
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public class ModelControlImpactSource implements AiImpactSource {
    private final EnterpriseStore store;private final AiJson json;private final ModelGrantPolicy policy;
    public ModelControlImpactSource(EnterpriseStore store,AiJson json,ModelGrantPolicy policy) {this.store=store;this.json=json;this.policy=policy;}
    public Set<ImpactAction> actions() {return Set.of(ImpactAction.GRANT_SET,ImpactAction.DEFAULT_SET,ImpactAction.MODEL_DISABLE,ImpactAction.PROVIDER_DISABLE);}
    public Snapshot inspect(EnterpriseActor actor,PreviewRequest request) {
        var before=policy.snapshot();var after=before;var defaultRow=defaultRow();String oldDefault=text(defaultRow.get("model_id")),newDefault=oldDefault;
        Subject subject=null;String modelVersion=null,providerVersion=null,grantVersion=null;List<AncestorVersion> ancestors=List.of();
        Set<String> allowed;
        if(request.action()==ImpactAction.GRANT_SET) {
            allowed=Set.of("subjectType","subjectId","allowMode","allowModelIds","denyModelIds");subset(request,allowed);
            var proposed=request.proposed();subject=ModelGrantPolicy.subject(proposed.subjectType(),proposed.subjectId());
            if(!target(subject).equals(request.targetId()))throw AiJson.invalid();
            var view=before.view(subject);expected(view.version(),request.expectedVersion(),true);grantVersion=view.version();ancestors=view.ancestors();
            var layer=ModelGrantPolicy.input(subject,mode(proposed.allowMode()),proposed.allowModelIds(),proposed.denyModelIds(),String.valueOf(Long.parseLong(view.version())+1));
            before.validateNew(layer);after=before.withGrant(layer);
        } else if(request.action()==ImpactAction.DEFAULT_SET) {
            subset(request,Set.of("modelId"));if(!"1".equals(request.targetId()))throw AiJson.invalid();
            expected(defaultRow.get("version").toString(),request.expectedVersion(),false);grantVersion=defaultRow.get("version").toString();
            newDefault=request.proposed().modelId();if(newDefault!=null)eligible(before,newDefault);
        } else {
            subset(request,Set.of());long id=AiJson.version(request.targetId(),false);boolean model=request.action()==ImpactAction.MODEL_DISABLE;
            var row=object(model?"MODEL":"PROVIDER",id);expected(row.get("version").toString(),request.expectedVersion(),false);
            if(!model&&"ARCHIVED".equals(row.get("state")))throw new EnterpriseException("OBJECT_ARCHIVED",409,"Provider 已归档");
            if(model)modelVersion=row.get("version").toString();else providerVersion=row.get("version").toString();
            after=before.disabled(model?"MODEL":"PROVIDER",request.targetId());
            if(oldDefault!=null&&((model&&oldDefault.equals(request.targetId()))||(!model&&request.targetId().equals(before.providerIds().get(oldDefault)))))newDefault=null;
        }
        List<ImpactItem> items=new ArrayList<>();long affected=0,lost=0,gained=0,defaultLost=0;
        for(var person:before.people().values().stream().sorted(Comparator.comparingLong(ModelGrantPolicy.Person::id)).toList()) {
            if(!person.active())continue;var user=new Subject(SubjectType.USER,String.valueOf(person.id()));
            if(subject!=null&&!before.chain(user).contains(subject))continue;
            var old=before.effective(user).effective();var next=after.effective(user).effective();
            boolean loses=old.stream().anyMatch(id->!next.contains(id)),gains=next.stream().anyMatch(id->!old.contains(id));
            boolean losesDefault=oldDefault!=null&&old.contains(oldDefault)&&(newDefault==null||!next.contains(newDefault));
            if(loses||gains||losesDefault||(!Objects.equals(oldDefault,newDefault)&&newDefault!=null&&next.contains(newDefault)))affected++;
            if(loses)lost++;if(gains)gained++;if(losesDefault)defaultLost++;
            List<String> reasons=new ArrayList<>();if(loses)reasons.add("ACCESS_LOST");if(gains)reasons.add("ACCESS_GAINED");if(losesDefault)reasons.add("DEFAULT_ACCESS_LOST");
            if(!reasons.isEmpty())items.add(new ImpactItem(ImpactType.PERSON,user.id(),person.name(),List.copyOf(reasons)));
        }
        if(!Objects.equals(oldDefault,newDefault)&&oldDefault!=null)items.add(new ImpactItem(ImpactType.DEFAULT,oldDefault,before.names().get(oldDefault),List.of("DEFAULT_CLEARED_OR_CHANGED")));
        Set<String> affectedModels=new HashSet<>();
        if(request.action()==ImpactAction.PROVIDER_DISABLE) {
            store.jdbc().queryForList("select distinct model_id from enterprise_ai_model_revision where provider_id=? and retired_at is null",Long.parseLong(request.targetId()))
                .forEach(row->affectedModels.add(row.get("model_id").toString()));
        } else if(request.action()==ImpactAction.MODEL_DISABLE)affectedModels.add(request.targetId());
        else if(subject!=null) {
            var old=before.grant(subject);var next=after.grant(subject);affectedModels.addAll(old.allow());affectedModels.addAll(old.deny());affectedModels.addAll(next.allow());affectedModels.addAll(next.deny());
        } else {if(oldDefault!=null)affectedModels.add(oldDefault);if(newDefault!=null)affectedModels.add(newDefault);}
        for(String model:affectedModels.stream().sorted(Comparator.comparingLong(Long::parseLong)).toList())items.add(new ImpactItem(ImpactType.MODEL,model,before.names().get(model),List.of("CONTROL_CONFIGURATION_CHANGED")));
        return new Snapshot(new Versions(modelVersion,providerVersion,grantVersion,before.controlVersion(),before.organizationVersion(),ancestors),
            new Counts((long)affectedModels.size(),affected,lost,gained,defaultLost,null,null,Instant.now().toString()),List.copyOf(items),
            List.of("TASK_AND_DEPLOYMENT_TRACKING_NOT_CONNECTED"),List.of());
    }
    public Map<String,Object> defaultRow() {
        var rows=store.jdbc().queryForList("select * from enterprise_ai_model_default where instance_id=1");
        if(rows.size()!=1)throw new EnterpriseException("CONTROL_STATE_UNAVAILABLE",503,"默认配置状态无法核对");return rows.getFirst();
    }
    public Map<String,Object> object(String type,long id) {
        String table=switch(type){case "MODEL"->"enterprise_ai_model";case "PROVIDER"->"enterprise_ai_provider";default->throw AiJson.invalid();};
        var rows=store.jdbc().queryForList("select * from "+table+" where id=?",id);if(rows.isEmpty())throw new EnterpriseException("NOT_FOUND",404,"模型或 Provider 不存在");return rows.getFirst();
    }
    public static void eligible(ModelGrantPolicy.Snapshot snapshot,String id) {
        AiJson.version(id,false);var reasons=snapshot.universe().get(id);
        if(reasons==null||!reasons.isEmpty())throw new EnterpriseException("MODEL_NOT_ELIGIBLE",422,"默认模型必须已启用且具备真实业务资格",Map.of("modelId",id,"reasons",reasons==null?List.of("MODEL_NOT_FOUND"):reasons));
    }
    public static String target(Subject subject) {return subject.type().name()+":"+subject.id();}
    public static AllowMode mode(String value) {try{return AllowMode.valueOf(value);}catch(RuntimeException ignored){throw AiJson.invalid();}}
    public static void expected(String actual,String expected,boolean zero) {
        if(AiJson.version(actual,zero)!=AiJson.version(expected,zero))throw new EnterpriseException("VERSION_CONFLICT",409,"对象版本已改变",Map.of("currentVersion",actual));
    }
    private void subset(PreviewRequest request,Set<String> allowed) {
        if(request.proposed()==null||json.map(request.proposed()).entrySet().stream().anyMatch(e->e.getValue()!=null&&!allowed.contains(e.getKey())))throw AiJson.invalid();
    }
    private static String text(Object value) {return value==null?null:value.toString();}
}
