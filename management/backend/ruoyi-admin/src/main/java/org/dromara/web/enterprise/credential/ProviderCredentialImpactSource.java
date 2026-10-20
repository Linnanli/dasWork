package org.dromara.web.enterprise.credential;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.*;
import org.dromara.web.enterprise.model.*;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;
import java.time.Instant;
import java.util.*;
import static org.dromara.web.enterprise.integration.AiContracts.*;

/** Secret previews accept actions and names only. Runtime dependencies remain owned by the fixed-version registry. */
@Component
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public class ProviderCredentialImpactSource implements AiImpactSource {
    private final EnterpriseStore store;
    private final AiJson json;
    private final AiCatalogPolicy policy;
    private final CredentialMetadataRepository metadata;
    public ProviderCredentialImpactSource(EnterpriseStore store,AiJson json,AiCatalogPolicy policy,CredentialMetadataRepository metadata) {
        this.store=store;this.json=json;this.policy=policy;this.metadata=metadata;
    }
    public Set<ImpactAction> actions(){return Set.of(ImpactAction.CREDENTIAL_REPLACE);}
    public Snapshot inspect(EnterpriseActor actor,PreviewRequest request) {
        long id=AiJson.version(request.targetId(),false);
        var rows=store.jdbc().queryForList("select p.*,c.protocol_profile_id from enterprise_ai_provider p join enterprise_ai_provider_config_revision c on c.provider_id=p.id and c.revision=p.current_config_version where p.id=?",id);
        if(rows.isEmpty())throw new EnterpriseException("NOT_FOUND",404,"Provider 不存在");var row=rows.getFirst();
        ProviderConfigurationService.version(row.get("version").toString(),request.expectedVersion());
        if("ARCHIVED".equals(row.get("state")))throw new EnterpriseException("OBJECT_ARCHIVED",409,"Provider 已归档");
        if(request.action()!=ImpactAction.CREDENTIAL_REPLACE || request.proposed()==null)throw AiJson.invalid();
        Proposed proposed=request.proposed();
        Set<String> allowed=Set.of("credentialVersion","fields");
        if(json.map(proposed).entrySet().stream().anyMatch(e->e.getValue()!=null&&!allowed.contains(e.getKey())))throw AiJson.invalid();
        Long version=proposed.credentialVersion()==null?null:AiJson.version(proposed.credentialVersion(),false);
        if(proposed.fields()==null || proposed.fields().isEmpty() || proposed.fields().size()>32)throw AiJson.invalid();
        if(proposed.fields().stream().anyMatch(field->field==null || field.name()==null || field.action()==null))throw AiJson.invalid();
        List<String> names=proposed.fields().stream().map(FieldChange::name).toList();
        if(new HashSet<>(names).size()!=names.size())throw AiJson.invalid();
        Long current=row.get("current_credential_version")==null?null:EnterpriseStore.number(row.get("current_credential_version"));
        if(!Objects.equals(current,version))throw new EnterpriseException("VERSION_CONFLICT",409,"当前凭据版本已改变");
        var profile=policy.profile(row.get("protocol_profile_id").toString());
        if(!profile.credentialFields().stream().map(AiCatalogContracts.CredentialField::name).toList().containsAll(names))
            throw new EnterpriseException("UNSUPPORTED_FIELD",400,"该协议未声明此凭据字段");
        CredentialMetadataRepository.References references=null;
        if(version!=null) {
            var existing=metadata.version(id,version);
            if(existing.state()!=CredentialMetadataRepository.VersionState.AVAILABLE)throw new EnterpriseException("CREDENTIAL_VERSION_UNAVAILABLE",409,"指定凭据版本尚不可使用");
            references=metadata.references(id,version,null);
        }
        long pending=store.jdbc().queryForObject("select count(*) from enterprise_ai_operation where target_type='PROVIDER' and target_id=? and kind='CREDENTIAL_REPLACE' and state in ('ACCEPTED','RUNNING','UNKNOWN','RECOVERY_REQUIRED')",Long.class,id);
        List<String> blocked=new ArrayList<>();if(pending>0)blocked.add("OPERATION_IN_PROGRESS");
        var items=new ArrayList<ImpactItem>();
        if(version!=null)items.add(new ImpactItem(ImpactType.CREDENTIAL,String.valueOf(version),"凭据版本"+version,List.of("EXISTING_MAPPING_REMAINS_FROZEN")));
        String control=store.jdbc().queryForObject("select version::text from enterprise_ai_control_state where instance_id=1",String.class);
        String organization=store.jdbc().queryForObject("select organization_version::text from enterprise_instance where id=1",String.class);
        return new Snapshot(new Versions(null,row.get("version").toString(),null,control,organization,List.of()),
            new Counts(references==null?0L:references.mappings(),null,null,null,null,references==null?0L:references.tasks(),references==null?0L:references.unknown(),Instant.now().toString()),
            List.copyOf(items),List.of(),List.copyOf(blocked));
    }
}
