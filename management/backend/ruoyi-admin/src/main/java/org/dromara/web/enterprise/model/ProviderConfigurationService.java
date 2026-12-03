package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.credential.NativeProviderCredentialQueryService;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import java.time.Instant;
import java.util.*;
import java.util.function.Supplier;
import static org.dromara.web.enterprise.model.AiCatalogContracts.*;
import static org.dromara.web.enterprise.integration.AiContracts.Page;

/** Read-only access to historical Java provider records and endpoint versions. */
@Service
@ConditionalOnProperty(name="enterprise.enabled", havingValue="true")
public class ProviderConfigurationService {
    private final EnterpriseStore store;
    private final NativeProviderCredentialQueryService credentials;

    public ProviderConfigurationService(EnterpriseStore store, NativeProviderCredentialQueryService credentials) {
        this.store = store;
        this.credentials = credentials;
    }

    public ProviderView get(EnterpriseActor actor,String id) { return read(actor,()->view(AiJson.version(id,false))); }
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
        CredentialSummary summary=credentials.summary(id,credential);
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
    private <T>T read(EnterpriseActor actor,Supplier<T> work){return store.tx(()->{store.lockInstance();actor.requireAiAdmin();store.requireCurrentActor(actor);return work.get();});}
    public static void version(String actual,String expected){if(AiJson.version(actual,false)!=AiJson.version(expected,false))throw new EnterpriseException("VERSION_CONFLICT",409,"对象版本已改变");}
}
