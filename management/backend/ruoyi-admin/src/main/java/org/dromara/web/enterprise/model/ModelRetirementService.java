package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.*;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import java.util.List;
import static org.dromara.web.enterprise.integration.AiContracts.*;
import static org.dromara.web.enterprise.model.AiCatalogContracts.RetireRevision;

/** Metadata retirement is accepted only after current execution, accounting and physical dependencies are complete. */
@Service
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class ModelRetirementService {
    private final EnterpriseStore store;private final AiJson json;private final AiImpactService impacts;
    private final AiOperationService operations;private final ModelRetirementDependencies dependencies;
    public ModelRetirementService(EnterpriseStore store,AiJson json,AiImpactService impacts,AiOperationService operations,ModelRetirementDependencies dependencies) {
        this.store=store;this.json=json;this.impacts=impacts;this.operations=operations;this.dependencies=dependencies;
    }
    public Accepted retire(EnterpriseActor actor,String origin,String id,String revision,RetireRevision input) {
        if(input==null)throw AiJson.invalid();long model=AiJson.version(id,false),mapping=AiJson.version(revision,false);
        ModelGrantService.validate(input.commandId(),input.reason(),input.expectedVersion(),false);AiJson.uuid(input.previewId());
        var result=store.command(actor,input.commandId(),"AI_REVISION_RETIRE",id+":"+revision,json.map(input),()->{
            var census=dependencies.census(model,mapping,null);
            ModelControlImpactSource.expected(census.model().get("version").toString(),input.expectedVersion(),false);
            dependencies.requireReady(census);
            impacts.confirm(actor,input.previewId(),preview(id,revision,input.expectedVersion()));
            var intent=new AiOperationService.Intent(census.revision().get("provider_id").toString(),id,revision,null,
                census.revision().get("credential_version")==null?null:census.revision().get("credential_version").toString(),
                census.revision().get("provider_config_version").toString(),null,List.of(),null,input.expectedVersion(),null);
            return json.map(operations.accept(actor,origin,input.commandId(),Kind.REVISION_RETIRE,TargetType.MODEL,id,Phase.VALIDATING,intent,
                census.model().get("active_revision")==null?null:census.model().get("active_revision").toString(),input.reason()));
        });
        return json.read(json.write(result),Accepted.class);
    }
    public static PreviewRequest preview(String id,String revision,String version) {
        return new PreviewRequest(ImpactAction.REVISION_RETIRE,id,version,new Proposed(null,null,null,null,null,null,revision,
            null,null,null,null,null,null,null,null,null,null,null,null,null,null));
    }
}
