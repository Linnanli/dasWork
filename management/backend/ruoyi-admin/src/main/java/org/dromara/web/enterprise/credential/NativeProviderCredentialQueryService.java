package org.dromara.web.enterprise.credential;

import org.dromara.web.enterprise.EnterpriseActor;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseStore;
import org.dromara.web.enterprise.gateway.NativeV1Contracts;
import org.dromara.web.enterprise.gateway.NativeV1Contracts.ExecutionBackend;
import org.dromara.web.enterprise.integration.AiContracts;
import org.dromara.web.enterprise.integration.AiJson;
import org.dromara.web.enterprise.model.AiCatalogContracts;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import java.util.List;
import java.util.Map;
import java.util.Set;
import static org.dromara.web.enterprise.credential.NativeProviderCredentialContracts.*;

/** P05 is an independent, metadata-only read. It needs neither a secret HMAC key nor an online native management channel. */
@Service
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class NativeProviderCredentialQueryService {
    public record ProviderReferences(long credentialVersions,long businessOperations,long nativeModelMappings) { }
    private static final String METADATA_SQL="""
        select c.credential_version,c.provider_config_version,c.send_state,c.write_ack_at,c.observed_presence,c.observed_at,c.created_at,c.updated_at,
               o.id as operation_id,o.state as operation_state,o.phase as operation_phase,o.cancel_requested,
               ((select count(*) from enterprise_ai_native_model_credential m
                  where m.provider_id=c.provider_id and m.credential_version=c.credential_version)
                +(select count(*) from enterprise_ai_native_model_mapping m where m.provider_id=c.provider_id
                  and (m.credential_version=c.credential_version or m.native_credential_name=c.native_name)
                  and not exists(select 1 from enterprise_ai_native_model_credential d where d.model_id=m.model_id and d.model_revision=m.model_revision))) as native_model_mappings,
               (select count(*) from enterprise_ai_operation r where r.execution_backend='LITELLM_DB_API'
                  and r.intent->>'providerId'=c.provider_id::text
                  and (r.intent->>'credentialVersion'=c.credential_version::text or (r.kind ='CREDENTIAL_REPLACE' and r.previous_revision=c.credential_version))
                  and (r.state in ('ACCEPTED','RUNNING','UNKNOWN','RECOVERY_REQUIRED')
                       or r.cleanup_state in ('PENDING','RUNNING','UNKNOWN','FAILED'))) as business_operations
          from enterprise_ai_native_provider_credential c join enterprise_ai_operation o on o.id=c.operation_id
        """;
    private final EnterpriseStore store;
    public NativeProviderCredentialQueryService(EnterpriseStore store){this.store=store;}

    public AiContracts.Page<VersionView> list(EnterpriseActor actor,String providerId,int page,int pageSize){
        long provider=AiJson.version(providerId,false);AiJson.page(page,pageSize);
        return store.tx(()->{
            store.lockInstance();actor.requireAiAdmin();store.requireCurrentActor(actor);
            if(store.jdbc().queryForList("select id from enterprise_ai_provider where id=?",provider).isEmpty())
                throw new EnterpriseException("NOT_FOUND",404,"Provider 不存在");
            String asOf=store.jdbc().queryForObject("select clock_timestamp()",java.sql.Timestamp.class).toInstant().toString();
            Long total=store.jdbc().queryForObject("select count(*) from enterprise_ai_native_provider_credential where provider_id=?",Long.class,provider);
            // Select only public facts; never load a content HMAC, key id, native name, original session or raw native response here.
            var items=store.jdbc().queryForList(METADATA_SQL+" where c.provider_id=? order by c.credential_version desc limit ? offset ?",
                provider,pageSize,(page-1)*pageSize).stream().map(NativeProviderCredentialQueryService::view).toList();
            return new AiContracts.Page<>(items,total,page,pageSize,asOf);
        });
    }
    /** Local metadata under the caller's existing authorization and transaction; it never qualifies serving adoption. */
    public VersionView version(long provider,long credentialVersion){
        var rows=store.jdbc().queryForList(METADATA_SQL+" where c.provider_id=? and c.credential_version=?",provider,credentialVersion);
        if(rows.size()!=1)throw new EnterpriseException("CREDENTIAL_VERSION_UNAVAILABLE",409,"指定原生凭据版本不存在或无法核对");
        return view(rows.getFirst());
    }
    public AiCatalogContracts.CredentialSummary summary(long provider,Long credentialVersion){
        var deletion=store.jdbc().queryForList("""
            select d.state,p.native_credential_name from enterprise_ai_provider p join enterprise_ai_native_credential_deletion d
                on d.command_id=p.native_credential_deletion_command_id where p.id=?
            """,provider);
        if(!deletion.isEmpty()){
            String state=deletion.getFirst().get("state").toString();
            if(Set.of("SENDING","UNKNOWN").contains(state))return new AiCatalogContracts.CredentialSummary(false,"凭据删除结果待核对",null,null,List.of());
            if("DELETED".equals(state) && deletion.getFirst().get("native_credential_name")==null)
                return new AiCatalogContracts.CredentialSummary(false,"凭据已手动删除；历史记录保留",null,null,List.of());
        }
        var direct=store.jdbc().queryForList("select native_credential_saved_at from enterprise_ai_provider where id=? and native_credential_saved_at is not null",provider);
        if(!direct.isEmpty())return new AiCatalogContracts.CredentialSummary(false,"曾收到原生保存回执；当前值及模型可用性待检查",
            instant(direct.getFirst().get("native_credential_saved_at")),null,List.of("apiKey"));
        VersionView value;
        if(credentialVersion==null){
            var rows=store.jdbc().queryForList(METADATA_SQL+" where c.provider_id=? order by c.credential_version desc limit 1",provider);
            if(rows.isEmpty())return new AiCatalogContracts.CredentialSummary(false,"尚未配置凭据",null,null,List.of());
            value=view(rows.getFirst());
        }else value=version(provider,credentialVersion);
        String state=switch(value.state()){
            case NOT_SENT -> "尚未发送";
            case CANCELLED_NOT_SENT -> "已取消且未发送";
            case WRITE_UNCONFIRMED -> "写入未确认";
            case VERIFICATION_PENDING -> "等待核验";
            case ADOPTION_UNVERIFIED -> "采用未核验";
            case CLEANUP_REQUIRED -> "需要清理核对";
        };
        // The base version remains the actual current pointer, not the latest pending intent.
        String label=(credentialVersion==null?"尚未配置当前凭据；":"")+"凭据版本"+value.credentialVersion()+"，"+state;
        return new AiCatalogContracts.CredentialSummary(false,label,value.updatedAt(),credentialVersion==null?null:value.credentialVersion(),value.fieldNames());
    }
    /** History is a retained reference even after cancellation; incomplete runtime census cannot authorize deletion. */
    public ProviderReferences references(long provider){
        var row=store.jdbc().queryForMap("""
            select (select count(*) from (
                    select native_name from enterprise_ai_native_provider_credential where provider_id=?
                    union select native_credential_name from enterprise_ai_provider where id=? and native_credential_name is not null
                ) names) credential_versions,
                (select count(*) from enterprise_ai_operation where execution_backend='LITELLM_DB_API'
                  and (target_type='PROVIDER' and target_id=? or intent->>'providerId'=?::text)
                  and (state in ('ACCEPTED','RUNNING','UNKNOWN','RECOVERY_REQUIRED') or cleanup_state in ('PENDING','RUNNING','UNKNOWN','FAILED'))) business_operations,
                (select count(*) from (
                    select model_id,model_revision from enterprise_ai_native_model_credential where provider_id=?
                    union select model_id,model_revision from enterprise_ai_native_model_mapping where provider_id=?
                ) mappings) native_model_mappings
            """,provider,provider,provider,provider,provider,provider);
        return new ProviderReferences(EnterpriseStore.number(row.get("credential_versions")),EnterpriseStore.number(row.get("business_operations")),EnterpriseStore.number(row.get("native_model_mappings")));
    }
    private static VersionView view(Map<String,Object> row){
        var operationState=AiContracts.State.valueOf(row.get("operation_state").toString());
        var operationPhase=AiContracts.Phase.valueOf(row.get("operation_phase").toString());
        String sendState=row.get("send_state").toString();boolean acknowledged=row.get("write_ack_at")!=null;
        boolean cancelled=Boolean.TRUE.equals(row.get("cancel_requested"));VersionState state;
        if("NOT_STARTED".equals(sendState))state=operationState==AiContracts.State.CANCELLED?VersionState.CANCELLED_NOT_SENT:VersionState.NOT_SENT;
        else if(cancelled)state=VersionState.CLEANUP_REQUIRED;
        else if(!acknowledged)state=VersionState.WRITE_UNCONFIRMED;
        else if("PRESENT".equals(row.get("observed_presence")))state=VersionState.ADOPTION_UNVERIFIED;
        else state=VersionState.VERIFICATION_PENDING;
        return new VersionView(NativeV1Contracts.VERSION,ExecutionBackend.LITELLM_DB_API,row.get("credential_version").toString(),row.get("provider_config_version").toString(),List.of("apiKey"),
            state,row.get("operation_id").toString(),operationState,operationPhase,cancelled,sendState,acknowledged,instant(row.get("write_ack_at")),
            new Observation(row.get("observed_presence").toString(),instant(row.get("observed_at")),"CONFIGURED_ENDPOINT"),"UNVERIFIED",
            new ReferenceSummary(EnterpriseStore.number(row.get("business_operations")),EnterpriseStore.number(row.get("native_model_mappings")),null,false,"NATIVE_REFERENCE_CENSUS_UNAVAILABLE"),
            instant(row.get("created_at")),instant(row.get("updated_at")));
    }
    private static String instant(Object value){return value==null?null:EnterpriseStore.instant(value).toString();}
}
