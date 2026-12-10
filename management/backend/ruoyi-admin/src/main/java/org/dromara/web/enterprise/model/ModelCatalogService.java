package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import java.time.Instant;
import java.util.*;
import java.util.function.Supplier;
import static org.dromara.web.enterprise.model.AiCatalogContracts.*;

/** Read-only access to historical Java model records. */
@Service
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public class ModelCatalogService {
    private final EnterpriseStore store;
    private final AiJson json;
    private final List<AiModelAuthorization> authorization;
    public ModelCatalogService(EnterpriseStore store,AiJson json,List<AiModelAuthorization> authorization){
        this.store=store;this.json=json;this.authorization=List.copyOf(authorization);
    }
    public ModelView get(EnterpriseActor actor,String id,String subjectType,String subjectId){
        if((subjectType==null)!=(subjectId==null))throw AiJson.invalid();
        return read(actor,()->view(actor,AiJson.version(id,false),subjectType,subjectId));
    }
    public ModelView view(EnterpriseActor actor,long id,String subjectType,String subjectId){
        Map<String,Object> row=row(id);boolean enabled=(Boolean)row.get("enabled");Active active=row.get("active_revision")==null?null:
            new Active(row.get("active_revision").toString(),Objects.toString(row.get("active_price_revision"),null));
        var latest=store.jdbc().queryForList("select revision,snapshot from enterprise_ai_model_revision where model_id=? and retired_at is null order by revision desc limit 1",id);
        Candidate candidate=latest.isEmpty()||(active!=null&&active.revision().equals(latest.getFirst().get("revision").toString()))?null:
            new Candidate(latest.getFirst().get("revision").toString(),null,null);
        List<String> blocked=new ArrayList<>(List.of("CHECK_EXECUTOR_NOT_CONNECTED","ONLINE_QUALIFICATION_NOT_CONNECTED"));
        if(row.get("native_deleted_at")!=null)blocked.add("MODEL_NATIVE_DELETED");
        if(latest.isEmpty())blocked.add("MAPPING_MISSING");else blocked.addAll(json.read(latest.getFirst().get("snapshot").toString(),ModelRevisionSnapshot.class).missingFields());
        if(row.get("native_configuration_command_id")==null && store.jdbc().queryForObject("select count(*) from enterprise_ai_price_revision where model_id=?",Long.class,id)==0)blocked.add("PRICE_MISSING");
        Authorization auth;boolean isDefault=false;
        if(authorization.size()==1){auth=authorization.getFirst().authorization(actor,id,subjectType,subjectId);isDefault=authorization.getFirst().isDefault(id);}
        else{
            if(subjectType!=null)throw new EnterpriseException("AUTHORIZATION_NOT_CONNECTED",503,"主体授权计算尚未接入");
            String policyEpoch=store.jdbc().queryForObject("select policy_epoch::text from enterprise_ai_control_state where instance_id=1",String.class);
            auth=new Authorization("ENTERPRISE","1","UNAVAILABLE",policyEpoch,List.of("AUTHORIZATION_NOT_CONNECTED"),Instant.now().toString());
        }
        return new ModelView(String.valueOf(id),row.get("alias").toString(),row.get("display_name").toString(),row.get("description").toString(),enabled,row.get("version").toString(),
            isDefault,active,candidate,new Configuration(row.get("native_deleted_at")!=null?"DELETED":enabled?"ENABLED":active==null?"DRAFT":"DISABLED",candidate==null?null:"DRAFT","UNKNOWN",null,List.copyOf(blocked)),
            new Availability("UNKNOWN",null,true,List.of("ONLINE_QUALIFICATION_NOT_CONNECTED")),auth,EnterpriseStore.instant(row.get("updated_at")).toString());
    }
    private Map<String,Object> row(long id){var rows=store.jdbc().queryForList("select * from enterprise_ai_model where id=?",id);
        if(rows.isEmpty())throw new EnterpriseException("NOT_FOUND",404,"模型不存在");return rows.getFirst();}
    private <T>T read(EnterpriseActor actor,Supplier<T> work){return store.tx(()->{store.lockInstance();actor.requireAiAdmin();store.requireCurrentActor(actor);return work.get();});}
}
