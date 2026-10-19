package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.*;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import java.util.Map;
import java.util.Objects;
import static org.dromara.web.enterprise.model.AiGrantContracts.*;
import static org.dromara.web.enterprise.integration.AiContracts.*;

/** Immediate business disable. No external calls or cleanup success claims occur in this transaction. */
@Service
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public class ModelControlService {
    private final EnterpriseStore store;private final AiJson json;private final AiControlService control;private final AiImpactService impacts;
    private final AiOperationService operations;private final ModelControlImpactSource dependencies;private final ModelGrantPolicy policy;
    private final ProviderConfigurationService providers;private final ModelCatalogService models;
    public ModelControlService(EnterpriseStore store,AiJson json,AiControlService control,AiImpactService impacts,AiOperationService operations,
        ModelControlImpactSource dependencies,ModelGrantPolicy policy,ProviderConfigurationService providers,ModelCatalogService models) {
        this.store=store;this.json=json;this.control=control;this.impacts=impacts;this.operations=operations;this.dependencies=dependencies;this.policy=policy;this.providers=providers;this.models=models;
    }
    public ProviderDisabled provider(EnterpriseActor actor,String id,Disable input) {return disable(actor,"PROVIDER",id,input,ProviderDisabled.class);}
    public ModelDisabled model(EnterpriseActor actor,String id,Disable input) {return disable(actor,"MODEL",id,input,ModelDisabled.class);}
    private <T>T disable(EnterpriseActor actor,String type,String id,Disable input,Class<T> resultType) {
        if(input==null)throw AiJson.invalid();long target=AiJson.version(id,false);
        ModelGrantService.validate(input.commandId(),input.reason(),input.expectedVersion(),false);AiJson.uuid(input.previewId());
        var result=store.command(actor,input.commandId(),"AI_"+type+"_DISABLE",id,json.map(input),()->{
            var before=dependencies.object(type,target);ModelControlImpactSource.expected(before.get("version").toString(),input.expectedVersion(),false);
            impacts.confirm(actor,input.previewId(),ModelGrantService.disablePreview(type,id,input.expectedVersion()));
            var snapshot=policy.snapshot();var oldDefault=dependencies.defaultRow();String defaultId=Objects.toString(oldDefault.get("model_id"),null);
            String sql=type.equals("MODEL")?"update enterprise_ai_model set enabled=false,disable_epoch=disable_epoch+1,version=version+1,updated_at=now() where id=?":
                "update enterprise_ai_provider set state='DISABLED',disable_epoch=disable_epoch+1,version=version+1,updated_at=now() where id=?";
            store.jdbc().update(sql,target);
            if(defaultId!=null&&((type.equals("MODEL")&&id.equals(defaultId))||(type.equals("PROVIDER")&&id.equals(snapshot.providerIds().get(defaultId)))))
                store.jdbc().update("update enterprise_ai_model_default set model_id=null,version=version+1,updated_at=now() where instance_id=1");
            operations.invalidateForDisable(actor,TargetType.valueOf(type),id,input.reason());
            control.change(type.equals("MODEL")?"MODEL_DISABLED":"PROVIDER_DISABLED",type,target,Long.parseLong(input.expectedVersion())+1,true,true);
            Object after=type.equals("MODEL")?new ModelDisabled(models.view(actor,target,null,null),control.epoch(),null):new ProviderDisabled(providers.get(actor,id),control.epoch(),null);
            var beforeEvidence=new java.util.LinkedHashMap<String,Object>();beforeEvidence.put("version",before.get("version").toString());beforeEvidence.put("disableEpoch",before.get("disable_epoch").toString());beforeEvidence.put("default",oldDefault.get("model_id"));
            store.audit(actor,"AI_"+type+"_DISABLE",type,id,beforeEvidence,json.map(after),input.reason());return json.map(after);
        });
        return json.read(json.write(result),resultType);
    }
}
