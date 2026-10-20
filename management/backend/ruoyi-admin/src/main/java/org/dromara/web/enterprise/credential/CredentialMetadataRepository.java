package org.dromara.web.enterprise.credential;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseStore;
import org.dromara.web.enterprise.integration.AiJson;
import org.dromara.web.enterprise.model.AiCatalogContracts;
import org.dromara.web.enterprise.model.AiCredentialReferences;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.time.Instant;
import java.util.*;

/** Local PG metadata only. Callers own the instance/control lock; shared native version and reference checks, with no secret-volume I/O. */
@Repository
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public class CredentialMetadataRepository implements AiCredentialReferences {
    private final JdbcTemplate jdbc;
    private final AiJson json;
    public CredentialMetadataRepository(JdbcTemplate jdbc,AiJson json) { this.jdbc=jdbc; this.json=json; }
    public enum VersionState { STAGED, AVAILABLE, DESTROYING, DESTROYED }
    public record Version(long providerId,long credentialVersion,String secretRef,List<String> fieldNames,VersionState state,
                          String originCommandId,String destructionId,Instant createdAt,Instant updatedAt) { }
    public record References(long mappings,long operations,long deployments,long checks,long tasks,long unknown,long commands) {
        public boolean inUse() { return mappings+operations+deployments+checks+tasks+commands>0; }
    }
    public Version version(long provider,long version) {
        var rows=jdbc.queryForList("select * from enterprise_ai_provider_secret_version where provider_id=? and secret_version=?",provider,version);
        if (rows.isEmpty()) throw new EnterpriseException("CREDENTIAL_VERSION_UNAVAILABLE",409,"指定凭据版本不存在或无法使用");
        return version(rows.getFirst());
    }
    public Version lock(String ref) {
        requireTransaction(); var rows=jdbc.queryForList("select * from enterprise_ai_provider_secret_version where secret_ref=? for update",ref);
        if (rows.isEmpty()) throw unavailable(); return version(rows.getFirst());
    }
    @Override public void requireMappingReference(long providerId,long credentialVersion) {
        requireTransaction(); Version version=version(providerId,credentialVersion); version=lock(version.secretRef());
        if (version.state()!=VersionState.AVAILABLE || !version.fieldNames().contains("apiKey"))
            throw new EnterpriseException("CREDENTIAL_VERSION_UNAVAILABLE",409,"指定凭据版本尚不可用于新映射");
    }
    @Override public AiCatalogContracts.CredentialSummary summary(long providerId,Long credentialVersion) {
        if (credentialVersion==null) return new AiCatalogContracts.CredentialSummary(false,"尚未配置凭据",null,null,List.of());
        Version version=version(providerId,credentialVersion);
        boolean configured=version.state()==VersionState.AVAILABLE && version.fieldNames().contains("apiKey");
        String label="凭据版本"+credentialVersion+(configured?"已配置":version.state()==VersionState.AVAILABLE?"缺少必填字段":"不可用");
        return new AiCatalogContracts.CredentialSummary(configured,label,version.updatedAt().toString(),String.valueOf(credentialVersion),version.fieldNames());
    }
    public References references(long provider,long version,String excludeOperationId) {
        return references(provider,version,excludeOperationId,null);
    }
    public References references(long provider,long version,String excludeOperationId,String excludeCommandId) {
        long mappings=count("""
            select count(*) from enterprise_ai_model_revision r where provider_id=? and credential_version=?
              and (retired_at is null or exists(select 1 from enterprise_ai_model m where m.id=r.model_id and m.active_revision=r.revision))
            """,provider,version);
        long operations=count("""
            select count(*) from enterprise_ai_operation where (?::uuid is null or id<>?::uuid) and intent->>'providerId'=?
              and (intent->>'credentialVersion'=? or (kind ='CREDENTIAL_REPLACE' and previous_revision=?))
              and (state in ('ACCEPTED','RUNNING','UNKNOWN','RECOVERY_REQUIRED') or cleanup_state in ('PENDING','RUNNING','UNKNOWN','FAILED'))
            """,excludeOperationId,excludeOperationId,String.valueOf(provider),String.valueOf(version),version);
        long deployments=count("select count(*) from enterprise_ai_secret_reference where provider_id=? and credential_version=? and reference_kind='DEPLOYMENT' and state<>'RELEASED'",provider,version);
        long checks=count("select count(*) from enterprise_ai_secret_reference where provider_id=? and credential_version=? and reference_kind='CHECK' and state<>'RELEASED'",provider,version);
        long tasks=count("select count(*) from enterprise_ai_secret_reference where provider_id=? and credential_version=? and reference_kind='TASK' and state<>'RELEASED'",provider,version);
        long unknown=count("select count(*) from enterprise_ai_secret_reference where provider_id=? and credential_version=? and state='UNKNOWN'",provider,version);
        long commands=count("""
            select count(*) from enterprise_ai_secret_staging_claim s where s.provider_id=? and (s.credential_version=? or s.base_credential_version=?) and s.operation_id is null
              and (?::text is null or s.command_id<>?)
              and (exists(select 1 from enterprise_command_claim c where c.command_id=s.command_id)
                or exists(select 1 from enterprise_command c where c.command_id=s.command_id))
            """,provider,version,version,excludeCommandId,excludeCommandId);
        return new References(mappings,operations,deployments,checks,tasks,unknown,commands);
    }
    public void requireUnused(long provider,long version,String excludeOperationId) {
        References refs=references(provider,version,excludeOperationId);
        if (refs.inUse()) throw new EnterpriseException("REFERENCE_IN_USE",409,"该凭据版本仍被映射、命令或运行资源引用");
    }
    private long count(String sql,Object... args) { return Objects.requireNonNull(jdbc.queryForObject(sql,Long.class,args)); }
    private Version version(Map<String,Object> row) {
        return new Version(EnterpriseStore.number(row.get("provider_id")),EnterpriseStore.number(row.get("secret_version")),row.get("secret_ref").toString(),
            fields(row),VersionState.valueOf(row.get("state").toString()),row.get("origin_command_id").toString(),Objects.toString(row.get("destruction_id"),null),
            EnterpriseStore.instant(row.get("created_at")),EnterpriseStore.instant(row.get("updated_at")));
    }
    private List<String> fields(Map<String,Object> row) { return Arrays.asList(json.read(row.get("field_names").toString(),String[].class)); }
    private static void requireTransaction() {
        if (!TransactionSynchronizationManager.isActualTransactionActive()) throw new IllegalStateException("秘密元数据修改必须在企业短事务中执行");
    }
    private static EnterpriseException unavailable() { return new EnterpriseException("CREDENTIAL_METADATA_UNAVAILABLE",503,"凭据引用元数据暂时无法核对"); }
}
