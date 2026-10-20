package org.dromara.web.enterprise.credential;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.command.CommandDigest;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.*;
import static org.dromara.web.enterprise.credential.HistoricalCredentialMetadata.*;

/** Test-only writer for immutable migration/reference regressions; no production secret-volume lifecycle. */
public final class HistoricalCredentialMetadataRepository extends CredentialMetadataRepository {
    private final JdbcTemplate jdbc;
    private final AiJson json;
    public HistoricalCredentialMetadataRepository(JdbcTemplate jdbc,AiJson json){super(jdbc,json);this.jdbc=jdbc;this.json=json;}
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
    /** A restore census must be taken while writers are stopped; pending destruction is never restored as live material. */
    public Set<String> destroyedReferences() {
        return Set.copyOf(jdbc.queryForList("select secret_ref from enterprise_ai_provider_secret_version where state in ('DESTROYING','DESTROYED') union select secret_ref from enterprise_ai_secret_orphan",String.class));
    }
    private List<String> fields(Map<String,Object> row){return Arrays.asList(json.read(row.get("field_names").toString(),String[].class));}
    private static Long nullableNumber(Object value){return value==null?null:EnterpriseStore.number(value);}
    private static void requireTransaction(){if(!TransactionSynchronizationManager.isActualTransactionActive())throw new IllegalStateException("Test metadata requires an enterprise transaction");}
    private static EnterpriseException unavailable(){return new EnterpriseException("CREDENTIAL_METADATA_UNAVAILABLE",503,"凭据引用元数据暂时无法核对");}
}
