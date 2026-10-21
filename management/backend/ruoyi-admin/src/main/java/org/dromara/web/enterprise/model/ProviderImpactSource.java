package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.credential.NativeProviderCredentialQueryService;
import org.dromara.web.enterprise.integration.*;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;
import java.time.Instant;
import java.util.*;
import static org.dromara.web.enterprise.integration.AiContracts.*;

/** Local Provider dependencies. Task/deployment counts remain unknown until their real owners connect. */
@Component
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public class ProviderImpactSource implements AiImpactSource {
    private final EnterpriseStore store;private final AiJson json;private final AiCatalogPolicy policy;private final NativeProviderCredentialQueryService credentials;
    public ProviderImpactSource(EnterpriseStore store,AiJson json,AiCatalogPolicy policy,NativeProviderCredentialQueryService credentials){this.store=store;this.json=json;this.policy=policy;this.credentials=credentials;}
    public Set<ImpactAction> actions(){return Set.of(ImpactAction.PROVIDER_CONFIG,ImpactAction.PROVIDER_DELETE);}
    public Snapshot inspect(EnterpriseActor actor,PreviewRequest request){
        long id=AiJson.version(request.targetId(),false);var rows=store.jdbc().queryForList("select * from enterprise_ai_provider where id=?",id);
        if(rows.isEmpty())throw new EnterpriseException("NOT_FOUND",404,"Provider 不存在");var row=rows.getFirst();
        ProviderConfigurationService.version(row.get("version").toString(),request.expectedVersion());
        if("ARCHIVED".equals(row.get("state")))throw new EnterpriseException("OBJECT_ARCHIVED",409,"Provider 已归档");
        Set<String> allowed=request.action()==ImpactAction.PROVIDER_CONFIG?Set.of("protocolProfileId","endpoint"):Set.of();
        if(json.map(request.proposed()).entrySet().stream().anyMatch(e->e.getValue()!=null&&!allowed.contains(e.getKey())))throw AiJson.invalid();
        if(request.action()==ImpactAction.PROVIDER_CONFIG){policy.profile(request.proposed().protocolProfileId());
            if(!policy.endpoint(request.proposed().endpoint()).equals(request.proposed().endpoint()))throw AiJson.invalid();}
        var models=store.jdbc().queryForList("select distinct m.id,m.display_name from enterprise_ai_model_revision r join enterprise_ai_model m on m.id=r.model_id where r.provider_id=? and r.retired_at is null order by m.id",id);
        List<ImpactItem> items=models.stream().map(m->new ImpactItem(ImpactType.MODEL,m.get("id").toString(),m.get("display_name").toString(),
            List.of(request.action()==ImpactAction.PROVIDER_CONFIG?"EXISTING_MAPPING_REMAINS_FROZEN":"REFERENCE_IN_USE"))).toList();
        long pending=store.jdbc().queryForObject("select count(*) from enterprise_ai_operation where target_type='PROVIDER' and target_id=? and (state in ('ACCEPTED','RUNNING','UNKNOWN','RECOVERY_REQUIRED') or cleanup_state in ('PENDING','RUNNING','UNKNOWN','FAILED'))",Long.class,id);
        List<String> blocked=new ArrayList<>();
        var nativeReferences=credentials.references(id);
        if(pending>0||nativeReferences.businessOperations()>0)blocked.add("OPERATION_IN_PROGRESS");
        if(request.action()==ImpactAction.PROVIDER_DELETE&&(!models.isEmpty()||nativeReferences.credentialVersions()>0||nativeReferences.nativeModelMappings()>0))blocked.add("REFERENCE_IN_USE");
        String control=store.jdbc().queryForObject("select version::text from enterprise_ai_control_state where instance_id=1",String.class);
        String org=store.jdbc().queryForObject("select organization_version::text from enterprise_instance where id=1",String.class);
        return new Snapshot(new Versions(null,row.get("version").toString(),null,control,org,List.of()),
            new Counts((long)models.size(),null,null,null,null,null,null,Instant.now().toString()),items,
            List.of("NATIVE_REFERENCE_CENSUS_UNAVAILABLE"),List.copyOf(blocked));
    }
}
