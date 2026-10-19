package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.AiContracts.Page;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import java.util.*;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;
import static org.dromara.web.enterprise.gateway.NativeSubjectManagementContracts.*;
import static org.dromara.web.enterprise.gateway.NativeV1Contracts.*;

/** Current Web administrator commands. Metadata reads perform no native I/O and remain available while management is disabled. */
@Service
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class NativeSubjectManagementService {
    private final EnterpriseStore store;private final AiJson json;private final ObjectProvider<NativeSubjectService> subjects;
    public NativeSubjectManagementService(EnterpriseStore store,AiJson json,ObjectProvider<NativeSubjectService> subjects){this.store=store;this.json=json;this.subjects=subjects;}
    public NativeSubjectService.Mapping create(EnterpriseActor actor,Create input){
        var amount=validate(input);return runtime().plan(actor,input.commandId(),input.subject(),AiJson.version(input.subjectId(),false),amount,input.reason());
    }
    public Page<View> list(EnterpriseActor actor,Subject subject,String subjectId,int page,int pageSize){
        AiJson.page(page,pageSize);if(subjectId!=null && subject==null)throw AiJson.invalid();
        Long businessId=subjectId==null?null:AiJson.version(subjectId,false);
        return store.tx(()->{store.lockInstance();authorize(actor);
            String where=" where instance_id=1";var params=new ArrayList<Object>();
            if(subject!=null){where+=" and subject_type=?";params.add(subject.name());}
            if(businessId!=null){where+=" and subject_id=?";params.add(businessId);}
            long total=store.jdbc().queryForObject("select count(*) from enterprise_ai_native_subject"+where,Long.class,params.toArray());
            params.add(pageSize);params.add((page-1)*pageSize);
            var ids=store.jdbc().queryForList("select id::text from enterprise_ai_native_subject"+where+" order by created_at,id limit ? offset ?",String.class,params.toArray());
            return new Page<>(ids.stream().map(this::view).toList(),total,page,pageSize,EnterpriseStore.instant(store.jdbc().queryForObject("select clock_timestamp()",java.sql.Timestamp.class)).toString());
        });
    }
    public View get(EnterpriseActor actor,String id){AiJson.uuid(id);return store.tx(()->{store.lockInstance();authorize(actor);return view(id);});}
    /** The command is committed before I/O. Replaying its receipt cannot resume a send or even issue a native query. */
    public Receipt act(EnterpriseActor actor,String id,Action action,Mutation input){
        AiJson.uuid(id);Objects.requireNonNull(action);validate(input);var owns=new AtomicBoolean();var executor=new AtomicReference<NativeSubjectService>();
        var body=new LinkedHashMap<String,Object>();body.put("contractVersion",VERSION);body.put("executionBackend",ExecutionBackend.LITELLM_DB_API);
        body.put("action",action);body.put("expectedVersion",input.expectedVersion());body.put("reason",input.reason());
        var result=store.command(actor,input.commandId(),"AI_NATIVE_SUBJECT_"+action,id,body,()->{
            var current=view(id).subject();
            if(!input.expectedVersion().equals(current.version()))throw new EnterpriseException("VERSION_CONFLICT",409,"主体版本已变化，请刷新后重试");
            executor.set(runtime());
            var receipt=new Receipt(VERSION,ExecutionBackend.LITELLM_DB_API,input.commandId(),id,action,input.expectedVersion(),"ACCEPTED");
            store.audit(actor,"NATIVE_SUBJECT_"+action,"NATIVE_SUBJECT",id,json.map(current),json.map(receipt),input.reason());
            owns.set(true);return json.map(receipt);
        });
        var receipt=json.read(json.write(result),Receipt.class);
        if(owns.get()){
            if(action==Action.PROVISION)executor.get().provision(actor,id);
            else executor.get().reconcile(actor,id);
        }
        return receipt;
    }
    private View view(String id){
        var rows=store.jdbc().queryForList("select * from enterprise_ai_native_subject where instance_id=1 and id=?::uuid",id);
        if(rows.isEmpty())throw new EnterpriseException("NOT_FOUND",404,"原生预算主体不存在");
        var mapping=NativeSubjectService.mapping(rows.getFirst());
        var steps=store.jdbc().queryForList("select * from enterprise_ai_native_write where subject_ref=?::uuid order by case action when 'CREATE_BUDGET' then 1 when 'CREATE_ENTITY' then 2 else 3 end",id)
            .stream().map(row->new Step(NativeWriteCoordinator.Action.valueOf(row.get("action").toString()),NativeWriteCoordinator.Outcome.valueOf(row.get("state").toString()),
                row.get("version").toString(),instant(row.get("claimed_at")),instant(row.get("observed_at")))).toList();
        return new View(VERSION,ExecutionBackend.LITELLM_DB_API,CURRENCY,mapping,steps);
    }
    private void authorize(EnterpriseActor actor){actor.requireAiAdmin();store.requireCurrentActor(actor);}
    private NativeSubjectService runtime(){var service=subjects.getIfAvailable();if(service==null)throw new EnterpriseException("NATIVE_MANAGEMENT_UNAVAILABLE",503,"原生管理通道未配置");return service;}
    private static String instant(Object value){return value==null?null:EnterpriseStore.instant(value).toString();}
}
