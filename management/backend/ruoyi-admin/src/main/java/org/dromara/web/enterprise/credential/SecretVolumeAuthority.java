package org.dromara.web.enterprise.credential;

import org.dromara.web.enterprise.EnterpriseActor;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseStore;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.util.*;
import static org.dromara.web.enterprise.credential.SecretVersionStore.*;

/** PG identity and a durable stop-writing barrier. It never accesses the volume or saved key material. */
@Repository
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public class SecretVolumeAuthority {
    private final EnterpriseStore store;
    private final AiJson json;
    private static final EnterpriseActor SYSTEM=new EnterpriseActor(0,"secret-volume",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,0,EnterpriseActor.WEB);
    public SecretVolumeAuthority(EnterpriseStore store,AiJson json) { this.store=store; this.json=json; }
    public record Registration(String volumeId,long version,String state,String maintenanceId) { }
    public enum Evidence { BACKUP, RESTORE }

    public Registration current() {
        outsideTransaction(); return read(false);
    }
    public boolean databaseEmpty() {
        outsideTransaction(); return countVersions()==0;
    }
    public void requireOpen(Registration known,String local) {
        if (known==null || !"OPEN".equals(known.state())) throw unavailable("SECRET_VOLUME_MAINTENANCE");
        if (local==null || !known.volumeId().equals(local)) throw unavailable("SECRET_VOLUME_IDENTITY_UNAVAILABLE");
    }
    /** Only a genuinely new database can bind a volume automatically. Legacy metadata requires offline validation. */
    public void initialize(String volumeId) {
        outsideTransaction(); String id=AiJson.uuid(volumeId).toString();
        store.tx(() -> {
            store.lockInstance(); Registration existing=read(true);
            if (existing!=null) { requireOpen(existing,id); return null; }
            if (countVersions()!=0) throw unavailable("SECRET_VOLUME_REGISTRATION_REQUIRED");
            store.jdbc().update("insert into enterprise_ai_secret_volume(instance_id,volume_id,state) values (1,?::uuid,'OPEN')",id);
            audit("REGISTER",id,null); return null;
        });
    }
    /** Caller holds the physical volume lock. Missing material is allowed here solely to enter recovery maintenance. */
    public Maintenance pause(String localIdentity,String requestId) {
        return pause(localIdentity,requestId,SYSTEM,"凭据卷身份与维护状态");
    }
    public Maintenance pause(String localIdentity,String requestId,EnterpriseActor operator,String reason) {
        outsideTransaction(); String command=AiJson.uuid(requestId).toString();
        String entered=EnterpriseStore.requireReason(reason); Objects.requireNonNull(operator);
        return store.tx(() -> {
            store.lockInstance(); Registration known=read(true);
            var history=store.jdbc().queryForList("select * from enterprise_ai_secret_maintenance where id=?::uuid for update",command);
            if (!history.isEmpty() && "COMPLETED".equals(history.getFirst().get("state")))
                throw new EnterpriseException("SECRET_VOLUME_MAINTENANCE_COMPLETED",409,"该维护操作已经完成，不能复用编号重新停写");
            if (known==null) {
                if (localIdentity==null) throw unavailable("SECRET_VOLUME_REGISTRATION_REQUIRED");
                String id=AiJson.uuid(localIdentity).toString();
                store.jdbc().update("insert into enterprise_ai_secret_volume(instance_id,volume_id,state,maintenance_id) values(1,?::uuid,'FROZEN',?::uuid)",id,command);
                history(command,id,1);
                audit(operator,"PAUSE",id,command,entered); return new Maintenance(command,id);
            }
            if (localIdentity!=null && !known.volumeId().equals(localIdentity)) throw unavailable("SECRET_VOLUME_IDENTITY_UNAVAILABLE");
            if ("FROZEN".equals(known.state())) {
                if (!command.equals(known.maintenanceId())) throw new EnterpriseException("SECRET_VOLUME_MAINTENANCE_IN_PROGRESS",409,"凭据卷已由另一维护操作停写");
                return new Maintenance(command,known.volumeId());
            }
            store.jdbc().update("update enterprise_ai_secret_volume set state='FROZEN',maintenance_id=?::uuid,version=version+1,updated_at=now() where instance_id=1",command);
            history(command,known.volumeId(),known.version()+1);
            audit(operator,"PAUSE",known.volumeId(),command,entered); return new Maintenance(command,known.volumeId());
        });
    }
    public Registration requireMaintenance(Maintenance permit) {
        outsideTransaction(); return verify(read(false),permit);
    }
    /** A lost resume response may be read back without freezing the volume again. */
    public boolean completed(Maintenance permit) {
        outsideTransaction(); if (permit==null) return false;
        return Boolean.TRUE.equals(store.jdbc().queryForObject("select exists(select 1 from enterprise_ai_secret_maintenance where id=?::uuid and volume_id=?::uuid and state='COMPLETED')",Boolean.class,
            AiJson.uuid(permit.id()),AiJson.uuid(permit.volumeId())));
    }
    /** External file effects are already durable. A failed audit leaves maintenance frozen for explicit reconciliation. */
    public void evidence(Maintenance permit,EnterpriseActor operator,Evidence action,String backupId,String reason) {
        outsideTransaction();String id=AiJson.uuid(backupId).toString(),entered=EnterpriseStore.requireReason(reason);
        Objects.requireNonNull(operator);Objects.requireNonNull(action);
        try {
            store.tx(() -> {
                store.lockInstance();Registration known=verify(read(true),permit);
                store.audit(operator,"AI_SECRET_VOLUME_"+action,"SECRET_VOLUME",known.volumeId(),Map.of(),
                    Map.of("volumeId",known.volumeId(),"maintenanceId",permit.id(),"backupId",id),entered);return null;
            });
        } catch(org.springframework.dao.DataAccessException | org.springframework.transaction.TransactionException failure) {
            throw unavailable("SECRET_VOLUME_AUDIT_UNAVAILABLE");
        }
    }
    /** All accepted/live records are required. An unaccepted only-claim may legitimately await its first material write. */
    public List<Metadata> requiredRecords(Maintenance permit) {
        requireMaintenance(permit);
        var rows=store.jdbc().queryForList("""
            select s.* from enterprise_ai_secret_staging_claim s join enterprise_ai_provider_secret_version v
              on v.secret_ref=s.secret_ref where v.state='AVAILABLE' or (v.state='STAGED' and
                (s.operation_id is not null or exists(select 1 from enterprise_command c where c.command_id=s.command_id)))
            order by s.secret_ref limit 100001
            """);
        if (rows.size()>100000) throw unavailable("SECRET_VOLUME_CENSUS_TOO_LARGE");
        return rows.stream().map(row -> new Metadata(EnterpriseStore.number(row.get("instance_id")),EnterpriseStore.number(row.get("actor_id")),
                row.get("command_id").toString(),EnterpriseStore.number(row.get("provider_id")),row.get("base_credential_version")==null?null:EnterpriseStore.number(row.get("base_credential_version")),
                EnterpriseStore.number(row.get("credential_version")),row.get("secret_ref").toString(),
                new Fingerprint(row.get("secret_fingerprint").toString(),row.get("fingerprint_key_id").toString(),row.get("algorithm").toString(),row.get("canonical_version").toString()),
                Arrays.asList(json.read(row.get("field_names").toString(),String[].class)),State.STAGED,EnterpriseStore.instant(row.get("created_at")).toString(),null,null)).toList();
    }
    public Set<String> destroyedReferences(Maintenance permit) {
        requireMaintenance(permit);
        return Set.copyOf(store.jdbc().queryForList("select secret_ref from enterprise_ai_provider_secret_version where state in ('DESTROYING','DESTROYED') union select secret_ref from enterprise_ai_secret_orphan",String.class));
    }
    /** A restored tombstone must retain the original PG destruction identity, including an interrupted orphan cleanup. */
    public Map<String,String> destructionIds(Maintenance permit) {
        requireMaintenance(permit);var result=new HashMap<String,String>();
        for(var row:store.jdbc().queryForList("select secret_ref,destruction_id from enterprise_ai_provider_secret_version where state in ('DESTROYING','DESTROYED') union select secret_ref,destruction_id from enterprise_ai_secret_orphan")) {
            String ref=row.get("secret_ref").toString(),id=row.get("destruction_id").toString();
            String prior=result.putIfAbsent(ref,id);if(prior!=null && !prior.equals(id)) throw unavailable("SECRET_VOLUME_CENSUS_UNAVAILABLE");
        }
        return Map.copyOf(result);
    }
    /** Caller has authenticated every required record while holding the same physical lock used by writers. */
    public void resume(Maintenance permit,long frozenVersion) {
        resume(permit,frozenVersion,SYSTEM,"凭据卷身份与维护状态");
    }
    public void resume(Maintenance permit,long frozenVersion,EnterpriseActor operator,String reason) {
        outsideTransaction();
        String entered=EnterpriseStore.requireReason(reason); Objects.requireNonNull(operator);
        store.tx(() -> {
            store.lockInstance(); Registration known=verify(read(true),permit);
            if (known.version()!=frozenVersion) throw unavailable("SECRET_VOLUME_MAINTENANCE_CHANGED");
            store.jdbc().update("update enterprise_ai_secret_volume set state='OPEN',maintenance_id=null,version=version+1,updated_at=now() where instance_id=1");
            store.jdbc().update("update enterprise_ai_secret_maintenance set state='COMPLETED',completed_at=now() where id=?::uuid and state='FROZEN'",permit.id());
            audit(operator,"RESUME",known.volumeId(),permit.id(),entered); return null;
        });
    }
    private Registration read(boolean lock) {
        var rows=store.jdbc().queryForList("select * from enterprise_ai_secret_volume where instance_id=1"+(lock?" for update":""));
        if (rows.isEmpty()) return null;var row=rows.getFirst();
        return new Registration(row.get("volume_id").toString(),EnterpriseStore.number(row.get("version")),row.get("state").toString(),Objects.toString(row.get("maintenance_id"),null));
    }
    private long countVersions() { return Objects.requireNonNull(store.jdbc().queryForObject("select count(*) from enterprise_ai_provider_secret_version",Long.class)); }
    private void history(String id,String volumeId,long version) {
        store.jdbc().update("insert into enterprise_ai_secret_maintenance(id,volume_id,frozen_version) values (?::uuid,?::uuid,?)",id,volumeId,version);
    }
    private Registration verify(Registration known,Maintenance permit) {
        if (permit==null || known==null || !"FROZEN".equals(known.state()) || !known.volumeId().equals(permit.volumeId())
            || !known.maintenanceId().equals(permit.id())) throw unavailable("SECRET_VOLUME_MAINTENANCE_REQUIRED");
        return known;
    }
    private void audit(String action,String volume,String command) {
        audit(SYSTEM,action,volume,command,"凭据卷身份与维护状态");
    }
    private void audit(EnterpriseActor actor,String action,String volume,String command,String reason) {
        store.audit(actor,"AI_SECRET_VOLUME_"+action,"SECRET_VOLUME",volume,Map.of(),
            command==null?Map.of("volumeId",volume):Map.of("volumeId",volume,"maintenanceId",command),reason);
    }
    private static void outsideTransaction() {
        if (TransactionSynchronizationManager.isActualTransactionActive()) throw new IllegalStateException("卷权威核对不能在业务持锁事务中执行");
    }
    private static EnterpriseException unavailable(String code) { return new EnterpriseException(code,503,"凭据卷身份或维护状态暂时无法核对"); }
}
