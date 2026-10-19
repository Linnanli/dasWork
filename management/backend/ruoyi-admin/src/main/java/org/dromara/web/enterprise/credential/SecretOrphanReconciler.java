package org.dromara.web.enterprise.credential;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.sql.Timestamp;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.*;
import static org.dromara.web.enterprise.credential.SecretVersionStore.*;

/** Bounded host-side reconciliation. Neither a scan nor age is a destruction permit. */
@Service
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public class SecretOrphanReconciler {
    private final EnterpriseStore store;
    private final CredentialMetadataRepository metadata;
    private final SecretVersionStore secrets;
    private final AiJson json;
    public SecretOrphanReconciler(EnterpriseStore store,CredentialMetadataRepository metadata,SecretVersionStore secrets,AiJson json) {
        this.store=store;this.metadata=metadata;this.secrets=secrets;this.json=json;
    }
    public record Result(int scanned,int protectedCount,int destroyedCount,String nextCursor) { }
    private record Reservation(DestroyPermit permit,boolean metadataPresent,boolean completed) { }

    /** Resume a failed page with the same cursor; each record keeps its original durable destruction identity. */
    public Result reconcile(String reconciliationId,String cursor,int limit,EnterpriseActor operator,String reason) {
        if(TransactionSynchronizationManager.isActualTransactionActive()) throw new IllegalStateException("孤儿核对不能在数据库事务内执行卷 I/O");
        String id=AiJson.uuid(reconciliationId).toString(),entered=EnterpriseStore.requireReason(reason);
        if(operator==null || operator.userId()>=0 || !operator.login().startsWith("os:"))
            throw new EnterpriseException("OS_AUTHORIZATION_REQUIRED",403,"孤儿清理仅限已核对的本机运维身份");
        Inventory page=secrets.inventory(cursor,limit);int protectedCount=0,destroyedCount=0;
        try {
            for(Metadata candidate:page.records()) {
                Reservation reserved=store.tx(()->reserve(candidate,id,operator,entered));
                if(reserved==null) {protectedCount++;continue;}
                // This is outside PG locks. A maintenance pause or a lost result leaves the reservation recoverable.
                Metadata physical=secrets.destroy(reserved.permit());
                if(physical.state()!=State.DESTROYED || !sameStamp(candidate,physical)
                    || !reserved.permit().destructionId().equals(physical.destructionId())) throw unavailable();
                if(!reserved.completed()) store.tx(()-> {
                    store.lockInstance();
                    var rows=store.jdbc().queryForList("select * from enterprise_ai_secret_orphan where secret_ref=? for update",candidate.secretRef());
                    if(rows.size()!=1 || !reserved.permit().destructionId().equals(rows.getFirst().get("destruction_id").toString())) throw unavailable();
                    if("DESTROYED".equals(rows.getFirst().get("state"))) return null;
                    if(reserved.metadataPresent()) metadata.destroyed(reserved.permit());
                    store.jdbc().update("update enterprise_ai_secret_orphan set state='DESTROYED',destroyed_at=now() where secret_ref=? and state='RESERVED'",candidate.secretRef());
                    audit(operator,"DESTROYED",candidate,reserved.permit().destructionId(),entered);return null;
                });
                destroyedCount++;
            }
        } catch(org.springframework.dao.DataAccessException | org.springframework.transaction.TransactionException failure) {
            throw unavailable();
        }
        return new Result(page.records().size(),protectedCount,destroyedCount,page.nextCursor());
    }
    private Reservation reserve(Metadata candidate,String destructionId,EnterpriseActor operator,String reason) {
        store.lockInstance();
        var prior=store.jdbc().queryForList("select * from enterprise_ai_secret_orphan where secret_ref=? for update",candidate.secretRef());
        if(!prior.isEmpty()) {
            var row=prior.getFirst();if(!sameStamp(candidate,original(row))) throw unavailable();
            return new Reservation(new DestroyPermit(candidate.secretRef(),candidate.providerId(),candidate.credentialVersion(),row.get("destruction_id").toString()),
                Boolean.TRUE.equals(row.get("metadata_present")),"DESTROYED".equals(row.get("state")));
        }
        if(candidate.state()!=State.STAGED) return null;
        // Protect even an unaccepted public claim indefinitely; there is no TTL-based abandonment contract.
        if(count("select count(*) from enterprise_command_claim where command_id=?",candidate.commandId())>0
            || count("select count(*) from enterprise_command where command_id=?",candidate.commandId())>0
            || count("select count(*) from enterprise_ai_operation where origin_command_id=? or intent->>'secretRef'=? or intent->>'cleanupOf'=?",
                candidate.commandId(),candidate.secretRef(),candidate.secretRef())>0
            || count("select count(*) from enterprise_ai_provider where id=? and current_credential_version=?",candidate.providerId(),candidate.credentialVersion())>0
            || metadata.references(candidate.providerId(),candidate.credentialVersion(),null).inUse()) return null;
        var claim=metadata.stagingClaim(candidate.commandId()).orElse(null);
        if(claim!=null) {
            if(!sameStamp(candidate,claim.metadata())) throw unavailable();
            if(!"STAGED".equals(claim.state()) || claim.operationId()!=null || claim.receiptExists()
                || claim.versionState()!=CredentialMetadataRepository.VersionState.STAGED) return null;
        }
        var volumes=store.jdbc().queryForList("select volume_id,state from enterprise_ai_secret_volume where instance_id=1 for share");
        if(volumes.size()!=1 || !"OPEN".equals(volumes.getFirst().get("state"))) throw unavailable();
        store.jdbc().update("""
            insert into enterprise_ai_secret_orphan(secret_ref,instance_id,volume_id,command_id,actor_id,provider_id,
                base_credential_version,credential_version,secret_fingerprint,fingerprint_key_id,algorithm,canonical_version,
                field_names,material_created_at,destruction_id,metadata_present)
              values(?,?,?::uuid,?,?,?,?,?,?,?,?,?,?::jsonb,?,?::uuid,?)
            """,candidate.secretRef(),candidate.instanceId(),volumes.getFirst().get("volume_id").toString(),candidate.commandId(),candidate.actorId(),candidate.providerId(),
            candidate.baseCredentialVersion(),candidate.credentialVersion(),candidate.fingerprint().hash(),candidate.fingerprint().keyId(),candidate.fingerprint().algorithm(),
            candidate.fingerprint().canonicalVersion(),json.write(candidate.fieldNames()),Timestamp.from(Instant.parse(candidate.createdAt())),destructionId,claim!=null);
        DestroyPermit permit=claim==null?new DestroyPermit(candidate.secretRef(),candidate.providerId(),candidate.credentialVersion(),destructionId):metadata.reserveDestruction(candidate.secretRef(),destructionId);
        audit(operator,"RESERVED",candidate,destructionId,reason);return new Reservation(permit,claim!=null,false);
    }
    private Metadata original(Map<String,Object> row) {
        return new Metadata(EnterpriseStore.number(row.get("instance_id")),EnterpriseStore.number(row.get("actor_id")),row.get("command_id").toString(),
            EnterpriseStore.number(row.get("provider_id")),row.get("base_credential_version")==null?null:EnterpriseStore.number(row.get("base_credential_version")),
            EnterpriseStore.number(row.get("credential_version")),row.get("secret_ref").toString(),
            new Fingerprint(row.get("secret_fingerprint").toString(),row.get("fingerprint_key_id").toString(),row.get("algorithm").toString(),row.get("canonical_version").toString()),
            Arrays.asList(json.read(row.get("field_names").toString(),String[].class)),State.STAGED,EnterpriseStore.instant(row.get("material_created_at")).toString(),null,null);
    }
    private static boolean sameStamp(Metadata left,Metadata right) {
        return left.instanceId()==right.instanceId() && left.actorId()==right.actorId() && left.commandId().equals(right.commandId())
            && left.providerId()==right.providerId() && Objects.equals(left.baseCredentialVersion(),right.baseCredentialVersion())
            && left.credentialVersion()==right.credentialVersion() && left.secretRef().equals(right.secretRef())
            && left.fingerprint().equals(right.fingerprint()) && left.fieldNames().equals(right.fieldNames())
            && pgPrecision(left.createdAt()).equals(pgPrecision(right.createdAt()));
    }
    private static Instant pgPrecision(String value) {return Instant.parse(value).plusNanos(500).truncatedTo(ChronoUnit.MICROS);}
    private long count(String query,Object... parameters) {return Objects.requireNonNull(store.jdbc().queryForObject(query,Long.class,parameters));}
    private void audit(EnterpriseActor operator,String action,Metadata candidate,String destructionId,String reason) {
        store.audit(operator,"AI_SECRET_ORPHAN_"+action,"SECRET_ORPHAN",candidate.secretRef(),Map.of(),
            Map.of("providerId",String.valueOf(candidate.providerId()),"credentialVersion",String.valueOf(candidate.credentialVersion()),"destructionId",destructionId),reason);
    }
    private static EnterpriseException unavailable() {return new EnterpriseException("SECRET_ORPHAN_RECONCILIATION_UNAVAILABLE",503,"孤儿清理结果暂时无法核对；保留原扫描游标和固定销毁记录后重试");}
}
