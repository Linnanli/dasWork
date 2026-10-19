package org.dromara.web.enterprise.credential;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseStore;
import org.dromara.web.enterprise.command.CommandDigest;
import org.dromara.web.enterprise.integration.AiContracts;
import org.dromara.web.enterprise.integration.AiJson;
import org.dromara.web.enterprise.model.AiCatalogContracts;
import org.dromara.web.enterprise.model.AiCredentialReferences;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.*;
import static org.dromara.web.enterprise.credential.HistoricalCredentialMetadata.*;

/** Local PG metadata only. Callers own the instance/control lock; historical compatibility only, with no secret-volume I/O. */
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
    /** Public P05 row deliberately excludes secretRef and both command fingerprints. */
    public record VersionView(String credentialVersion,List<String> fieldNames,String state,String createdAt,References references) { }
    public record StagingClaim(Metadata metadata,String state,String operationId,VersionState versionState,boolean receiptExists) {
        public UnboundClaim requireUnbound() {
            if (!"STAGED".equals(state) || operationId!=null || versionState!=VersionState.STAGED || receiptExists)
                throw new EnterpriseException("CREDENTIAL_CLAIM_NOT_UNBOUND",409,"原凭据占用已受理或进入清理，必须核对原操作");
            return new UnboundClaim(metadata);
        }
    }
    /** Read original immutable stamp after current authorization, before any external I/O. */
    public Optional<StagingClaim> stagingClaim(String commandId) {
        requireTransaction(); AiJson.uuid(commandId);
        var rows=jdbc.queryForList("""
            select s.*,v.state as version_state,exists(select 1 from enterprise_command c where c.command_id=s.command_id) as receipt_exists
              from enterprise_ai_secret_staging_claim s join enterprise_ai_provider_secret_version v
                on v.provider_id=s.provider_id and v.secret_version=s.credential_version and v.secret_ref=s.secret_ref
              where s.instance_id=1 and s.command_id=? for update of s,v
            """,commandId);
        if (rows.isEmpty()) return Optional.empty(); Map<String,Object> row=rows.getFirst();
        Metadata original=new Metadata(EnterpriseStore.number(row.get("instance_id")),EnterpriseStore.number(row.get("actor_id")),commandId,
            EnterpriseStore.number(row.get("provider_id")),nullableNumber(row.get("base_credential_version")),EnterpriseStore.number(row.get("credential_version")),
            row.get("secret_ref").toString(),new Fingerprint(row.get("secret_fingerprint").toString(),row.get("fingerprint_key_id").toString(),
                row.get("algorithm").toString(),row.get("canonical_version").toString()),fields(row),"DESTROYED".equals(row.get("state"))?State.DESTROYED:State.STAGED,
            EnterpriseStore.instant(row.get("created_at")).toString(),row.get("destroyed_at")==null?null:EnterpriseStore.instant(row.get("destroyed_at")).toString(),
            Objects.toString(row.get("destruction_id"),null));
        return Optional.of(new StagingClaim(original,row.get("state").toString(),Objects.toString(row.get("operation_id"),null),
            VersionState.valueOf(row.get("version_state").toString()),Boolean.TRUE.equals(row.get("receipt_exists"))));
    }

    /** Registers durable staging (or a recovered encrypted orphan) without changing any Provider pointer. */
    public void register(Metadata metadata) {
        requireTransaction();
        if (metadata==null || metadata.state()!=State.STAGED) throw unavailable();
        if (!jdbc.queryForList("select secret_ref from enterprise_ai_secret_orphan where command_id=? or secret_ref=?",metadata.commandId(),metadata.secretRef()).isEmpty())
            throw new EnterpriseException("CREDENTIAL_STAGING_DESTROYING",409,"原凭据暂存已进入孤儿清理，请核对历史命令");
        var prior=jdbc.queryForList("select * from enterprise_ai_secret_staging_claim where instance_id=? and command_id=? for update",
            metadata.instanceId(),metadata.commandId());
        if (!prior.isEmpty()) {
            Map<String,Object> row=prior.getFirst();
            if (EnterpriseStore.number(row.get("actor_id"))!=metadata.actorId() || EnterpriseStore.number(row.get("provider_id"))!=metadata.providerId()) throw CommandDigest.conflict();
            if (!row.get("secret_ref").equals(metadata.secretRef()) || EnterpriseStore.number(row.get("credential_version"))!=metadata.credentialVersion()
                || !row.get("secret_fingerprint").equals(metadata.fingerprint().hash()) || !row.get("fingerprint_key_id").equals(metadata.fingerprint().keyId())
                || !row.get("algorithm").equals(metadata.fingerprint().algorithm()) || !row.get("canonical_version").equals(metadata.fingerprint().canonicalVersion())
                || !Objects.equals(nullableNumber(row.get("base_credential_version")),metadata.baseCredentialVersion())
                || !fields(row).equals(metadata.fieldNames())) throw CommandDigest.unavailable();
            if (!Set.of("STAGED","BOUND").contains(row.get("state"))) throw new EnterpriseException("CREDENTIAL_STAGING_DESTROYING",409,"原凭据暂存已进入清理，请核对原操作");
            return;
        }
        jdbc.update("""
            insert into enterprise_ai_provider_secret_version(provider_id,secret_version,secret_ref,origin_command_id,instance_id,field_names,created_at)
              values (?,?,?,?,?,?::jsonb,?)
            """,metadata.providerId(),metadata.credentialVersion(),metadata.secretRef(),metadata.commandId(),metadata.instanceId(),
            json.write(metadata.fieldNames()),Timestamp.from(Instant.parse(metadata.createdAt())));
        jdbc.update("""
            insert into enterprise_ai_secret_staging_claim(instance_id,command_id,actor_id,provider_id,base_credential_version,credential_version,
                secret_ref,secret_fingerprint,fingerprint_key_id,algorithm,canonical_version,field_names,created_at)
              values (?,?,?,?,?,?,?,?,?,?,?,?::jsonb,?)
            """,metadata.instanceId(),metadata.commandId(),metadata.actorId(),metadata.providerId(),metadata.baseCredentialVersion(),metadata.credentialVersion(),
            metadata.secretRef(),metadata.fingerprint().hash(),metadata.fingerprint().keyId(),metadata.fingerprint().algorithm(),metadata.fingerprint().canonicalVersion(),
            json.write(metadata.fieldNames()),Timestamp.from(Instant.parse(metadata.createdAt())));
    }
    public void bind(String commandId,String operationId) {
        requireTransaction();
        int changed=jdbc.update("""
            update enterprise_ai_secret_staging_claim set state='BOUND',operation_id=?::uuid,updated_at=now()
              where instance_id=1 and command_id=? and state='STAGED' and operation_id is null
            """,AiJson.uuid(operationId).toString(),commandId);
        if (changed!=1) {
            var rows=jdbc.queryForList("select state,operation_id from enterprise_ai_secret_staging_claim where instance_id=1 and command_id=?",commandId);
            if (rows.size()!=1 || !"BOUND".equals(rows.getFirst().get("state")) || !operationId.equals(Objects.toString(rows.getFirst().get("operation_id"),null))) throw unavailable();
        }
    }
    public void available(String ref,String operationId) {
        requireTransaction(); Version version=lock(ref);
        Integer bound=jdbc.queryForObject("select count(*) from enterprise_ai_secret_staging_claim where secret_ref=? and state='BOUND' and operation_id=?::uuid",
            Integer.class,ref,AiJson.uuid(operationId));
        if (!Integer.valueOf(1).equals(bound) || !Set.of(VersionState.STAGED,VersionState.AVAILABLE).contains(version.state())) throw unavailable();
        if (version.state()==VersionState.STAGED)
            jdbc.update("update enterprise_ai_provider_secret_version set state='AVAILABLE',updated_at=now() where secret_ref=? and state='STAGED'",ref);
    }
    /** Must precede external destruction. PG triggers independently block racing new references and existing owners. */
    public DestroyPermit reserveDestruction(String ref,String destructionId) {
        requireTransaction(); String id=AiJson.uuid(destructionId).toString(); Version version=lock(ref);
        if (version.state()==VersionState.DESTROYED || version.state()==VersionState.DESTROYING) {
            if (!id.equals(version.destructionId())) throw new EnterpriseException("CREDENTIAL_DESTRUCTION_IN_PROGRESS",409,"该版本已有固定销毁操作");
            return new DestroyPermit(ref,version.providerId(),version.credentialVersion(),id);
        }
        requireUnused(version.providerId(),version.credentialVersion(),id);
        jdbc.update("update enterprise_ai_provider_secret_version set state='DESTROYING',destruction_id=?::uuid,updated_at=now() where secret_ref=?",id,ref);
        jdbc.update("update enterprise_ai_secret_staging_claim set state='ORPHAN_RESERVED',destruction_id=?::uuid,updated_at=now() where secret_ref=?",id,ref);
        return new DestroyPermit(ref,version.providerId(),version.credentialVersion(),id);
    }
    public void destroyed(DestroyPermit permit) {
        requireTransaction(); Version version=lock(permit.secretRef());
        if (version.providerId()!=permit.providerId() || version.credentialVersion()!=permit.credentialVersion()
            || !Objects.equals(version.destructionId(),permit.destructionId()) || !Set.of(VersionState.DESTROYING,VersionState.DESTROYED).contains(version.state())) throw unavailable();
        if (version.state()==VersionState.DESTROYED) return;
        jdbc.update("update enterprise_ai_provider_secret_version set state='DESTROYED',destroyed_at=now(),updated_at=now() where secret_ref=?",permit.secretRef());
        jdbc.update("update enterprise_ai_secret_staging_claim set state='DESTROYED',destroyed_at=now(),updated_at=now() where secret_ref=?",permit.secretRef());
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
    public AiContracts.Page<VersionView> list(long providerId,int page,int pageSize) {
        AiJson.page(page,pageSize);
        Long total=jdbc.queryForObject("select count(*) from enterprise_ai_provider_secret_version where provider_id=?",Long.class,providerId);
        var items=jdbc.queryForList("select * from enterprise_ai_provider_secret_version where provider_id=? order by secret_version desc limit ? offset ?",
            providerId,pageSize,(page-1)*pageSize).stream().map(row -> {
                Version version=version(row); return new VersionView(String.valueOf(version.credentialVersion()),version.fieldNames(),version.state().name(),
                    version.createdAt().toString(),references(providerId,version.credentialVersion(),null));
            }).toList();
        return new AiContracts.Page<>(items,total,page,pageSize,Instant.now().toString());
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
              and (intent->>'credentialVersion'=? or (kind in ('CREDENTIAL_REPLACE','CREDENTIAL_DELETE') and previous_revision=?))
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
    /** A restore census must be taken while writers are stopped; pending destruction is never restored as live material. */
    public Set<String> destroyedReferences() {
        return Set.copyOf(jdbc.queryForList("select secret_ref from enterprise_ai_provider_secret_version where state in ('DESTROYING','DESTROYED') union select secret_ref from enterprise_ai_secret_orphan",String.class));
    }
    private long count(String sql,Object... args) { return Objects.requireNonNull(jdbc.queryForObject(sql,Long.class,args)); }
    private Version version(Map<String,Object> row) {
        return new Version(EnterpriseStore.number(row.get("provider_id")),EnterpriseStore.number(row.get("secret_version")),row.get("secret_ref").toString(),
            fields(row),VersionState.valueOf(row.get("state").toString()),row.get("origin_command_id").toString(),Objects.toString(row.get("destruction_id"),null),
            EnterpriseStore.instant(row.get("created_at")),EnterpriseStore.instant(row.get("updated_at")));
    }
    private List<String> fields(Map<String,Object> row) { return Arrays.asList(json.read(row.get("field_names").toString(),String[].class)); }
    private static Long nullableNumber(Object value) { return value==null?null:EnterpriseStore.number(value); }
    private static void requireTransaction() {
        if (!TransactionSynchronizationManager.isActualTransactionActive()) throw new IllegalStateException("秘密元数据修改必须在企业短事务中执行");
    }
    private static EnterpriseException unavailable() { return new EnterpriseException("CREDENTIAL_METADATA_UNAVAILABLE",503,"凭据引用元数据暂时无法核对"); }
}
