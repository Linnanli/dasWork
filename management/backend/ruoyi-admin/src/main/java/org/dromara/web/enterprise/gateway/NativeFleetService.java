package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.*;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.*;
import static org.dromara.web.enterprise.gateway.NativeFleetContracts.*;
import static org.dromara.web.enterprise.gateway.NativeFleetCodec.*;

/** Original signed observations and read-only current metadata coverage. Never a stop, delete, execution or fee source. */
@Service @ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class NativeFleetService {
    private static final String METADATA="capture_id,collector_id,manifest_revision,manifest_sha256,trust_sha256,snapshot_sha256,signature,scope,started_at,finished_at,recorded_at,usable_until,host_ids,observation_complete";
    /** Internal raw metadata projection. It does not enumerate native workers or authorize stopping or deleting a model. */
    public record DeclaredMetadata(String manifestRevision,String manifestSha256,String trustSha256,
        Instant checkedAt,List<String> captureIds,List<HostObservation> hosts,String retirementConclusion) { }
    private final EnterpriseStore store;private final NativeFleetTrust trust;
    public NativeFleetService(EnterpriseStore store,NativeFleetTrust trust){this.store=store;this.trust=trust;}
    /** Authenticated Web AI admin transports an operator signature; administrator authority alone cannot manufacture a source. */
    public Receipt ingest(EnterpriseActor actor,String collector,String signature,byte[] raw) {
        actor.requireAiAdmin();
        if(org.springframework.transaction.support.TransactionSynchronizationManager.isActualTransactionActive())
            throw new IllegalStateException("Fleet import requires its own commit boundary");
        var verified=prepare(actor,collector,signature,raw);
        return store.tx(()->commit(actor,verified));
    }
    NativeFleetTrust.Verified prepare(EnterpriseActor actor,String collector,String signature,byte[] raw) {
        actor.requireAiAdmin();require(raw!=null && raw.length<=MAX_SNAPSHOT);
        return trust.verify(enterprise(),collector,signature,raw,now());
    }
    Receipt commit(EnterpriseActor actor,NativeFleetTrust.Verified verified) {
        if(!org.springframework.transaction.support.TransactionSynchronizationManager.isActualTransactionActive())
            throw new IllegalStateException("Verified observation requires a publication transaction");
        store.lockInstance();store.requireCurrentActor(actor);actor.requireAiAdmin();
        String collector=verified.collectorId();var s=verified.snapshot();
        Instant now=now();if(!"AVAILABLE".equals(trust.state(enterprise(),now)))throw NativeFleetTrust.unavailable();
        var existing=store.jdbc().queryForList("select "+METADATA+" from enterprise_ai_native_fleet_observation where capture_id=?::uuid",s.captureId());
        if(!existing.isEmpty()) {
            var row=existing.getFirst();
            if(!collector.equals(row.get("collector_id")) || !verified.digest().equals(row.get("snapshot_sha256")) || !trust.manifestHash().equals(row.get("manifest_sha256"))
                || !trust.trustHash().equals(row.get("trust_sha256")) || !Arrays.equals(verified.signature(),(byte[])row.get("signature")))throw conflict();
            return receipt(row);
        }
        if(!now.isBefore(trust.usableUntil(time(s.finishedAt()))))throw new EnterpriseException("NATIVE_FLEET_OBSERVATION_STALE",409,"实例观察已过期，请采集新的原始快照");
        var latest=store.jdbc().queryForList("select finished_at from enterprise_ai_native_fleet_observation where collector_id=? and manifest_sha256=? order by finished_at desc limit 1",collector,trust.manifestHash());
        if(!latest.isEmpty() && !time(s.startedAt()).isAfter(((Timestamp)latest.getFirst().get("finished_at")).toInstant()))throw conflict();
        store.jdbc().update("""
            insert into enterprise_ai_native_fleet_observation(capture_id,enterprise_id,environment,manifest_revision,manifest_sha256,trust_sha256,
                collector_id,public_key_sha256,snapshot_sha256,signature,snapshot_bytes,scope,started_at,finished_at,usable_until,host_ids,observation_complete)
            values(?::uuid,?::uuid,?,?,?,?,?,?,?,?,?,?,?::timestamptz,?::timestamptz,?::timestamptz,?::uuid[],?)
            """,s.captureId(),s.manifest().enterpriseId(),s.manifest().environment(),Long.parseLong(s.manifest().revision()),trust.manifestHash(),trust.trustHash(),collector,
            hash(Base64.getDecoder().decode(verified.publicKey())),verified.digest(),verified.signature(),verified.raw(),s.scope(),s.startedAt(),s.finishedAt(),
            trust.usableUntil(time(s.finishedAt())).toString(),"{"+String.join(",",s.hosts().stream().map(HostObservation::hostId).toList())+"}",
            s.observationIssues().isEmpty() && s.hosts().stream().allMatch(h->"OBSERVED".equals(h.state()) && h.issues().isEmpty()));
        return getLocked(s.captureId());
    }
    /** Original receipt remains historical after expiry/configuration rotation; reading never renews its observation. */
    public Receipt get(EnterpriseActor actor,String id) {
        actor.requireAiAdmin();uuid(id);return store.tx(()->{store.lockInstance();store.requireCurrentActor(actor);return getLocked(id);});
    }
    public Current current(EnterpriseActor actor) {
        actor.requireAiAdmin();return store.tx(()->{store.lockInstance();store.requireCurrentActor(actor);return currentLocked(now());});
    }
    /** Recheck the signed original bytes under the current trust and root lock. No HTTP route exposes Docker metadata. */
    public DeclaredMetadata declaredMetadata() {
        return store.tx(()->{store.lockInstance();Instant checked=now();Current current=currentLocked(checked);
            if(!"CURRENT_DECLARED_METADATA".equals(current.state()))throw metadataUnavailable();
            var hosts=new LinkedHashMap<String,HostObservation>();var captures=new ArrayList<String>();
            String enterprise=enterprise();
            for(var receipt:current.observations()) {
                var rows=store.jdbc().queryForList("select snapshot_bytes,signature from enterprise_ai_native_fleet_observation where capture_id=?::uuid",receipt.captureId());
                if(rows.size()!=1)throw metadataUnavailable();var row=rows.getFirst();
                if(!(row.get("snapshot_bytes") instanceof byte[] raw) || !(row.get("signature") instanceof byte[] signature))throw metadataUnavailable();
                var verified=trust.verify(enterprise,receipt.collectorId(),Base64.getEncoder().encodeToString(signature),raw,checked);
                var snapshot=verified.snapshot();
                if(!receipt.captureId().equals(snapshot.captureId()) || !receipt.snapshotSha256().equals(verified.digest())
                    || !receipt.manifestRevision().equals(snapshot.manifest().revision()) || !receipt.scope().equals(snapshot.scope())
                    || !time(receipt.startedAt()).equals(time(snapshot.startedAt())) || !time(receipt.finishedAt()).equals(time(snapshot.finishedAt()))
                    || !receipt.manifestSha256().equals(trust.manifestHash()) || !receipt.trustSha256().equals(trust.trustHash())
                    || !snapshot.observationIssues().isEmpty()
                    || !new HashSet<>(receipt.hostIds()).equals(new HashSet<>(snapshot.hosts().stream().map(HostObservation::hostId).toList())))throw metadataUnavailable();
                captures.add(receipt.captureId());
                for(var host:snapshot.hosts()) {
                    if(!"OBSERVED".equals(host.state()) || !host.issues().isEmpty() || hosts.putIfAbsent(host.hostId(),host)!=null)throw metadataUnavailable();
                }
            }
            if(!hosts.keySet().equals(new HashSet<>(trust.manifest().hosts().stream().map(Host::hostId).toList())))throw metadataUnavailable();
            return new DeclaredMetadata(current.manifestRevision(),current.manifestSha256(),current.trustSha256(),checked,
                List.copyOf(captures),List.copyOf(hosts.values()),"UNVERIFIED");
        });
    }
    private Current currentLocked(Instant now) {
        String state=trust.state(enterprise(),now);
        if(!"AVAILABLE".equals(state))return new Current(state,null,null,null,List.of(),List.of(),List.of("NATIVE_FLEET_SOURCE_"+state),"UNVERIFIED");
        var receipts=new ArrayList<Receipt>();var covered=new HashSet<String>();var gaps=new TreeSet<>(GAPS);gaps.remove("COLLECTOR_PROVENANCE_NOT_CONNECTED");
        for(var c:trust.collectors()) {
            var rows=store.jdbc().queryForList("select "+METADATA+" from enterprise_ai_native_fleet_observation where collector_id=? and manifest_sha256=? and trust_sha256=? order by finished_at desc limit 1",c.id(),trust.manifestHash(),trust.trustHash());
            if(rows.isEmpty())continue;var row=rows.getFirst();var r=receipt(row);receipts.add(r);
            if(!now.isBefore(Instant.parse(r.usableUntil())))continue;
            covered.addAll(r.hostIds());if(!Boolean.TRUE.equals(row.get("observation_complete")))gaps.add("HOST_OBSERVATION_INCOMPLETE");
        }
        var missing=trust.manifest().hosts().stream().map(Host::hostId).filter(id->!covered.contains(id)).sorted().toList();
        if(!missing.isEmpty())gaps.add("CURRENT_HOST_OBSERVATION_MISSING");
        return new Current(missing.isEmpty() && !gaps.contains("HOST_OBSERVATION_INCOMPLETE")?"CURRENT_DECLARED_METADATA":"INCOMPLETE",trust.manifest().revision(),trust.manifestHash(),trust.trustHash(),List.copyOf(receipts),missing,List.copyOf(gaps),"UNVERIFIED");
    }
    private Receipt getLocked(String id) {
        var rows=store.jdbc().queryForList("select "+METADATA+" from enterprise_ai_native_fleet_observation where capture_id=?::uuid",id);
        if(rows.size()!=1)throw new EnterpriseException("NOT_FOUND",404,"实例观察不存在");return receipt(rows.getFirst());
    }
    private Receipt receipt(Map<String,Object> row) {
        try {
            var ids=Arrays.stream((Object[])((java.sql.Array)row.get("host_ids")).getArray()).map(Object::toString).toList();
            return new Receipt(row.get("capture_id").toString(),row.get("collector_id").toString(),row.get("manifest_revision").toString(),row.get("manifest_sha256").toString(),
                row.get("trust_sha256").toString(),row.get("snapshot_sha256").toString(),row.get("scope").toString(),instant(row,"started_at"),instant(row,"finished_at"),
                instant(row,"recorded_at"),instant(row,"usable_until"),ids,"ED25519_VERIFIED","UNVERIFIED");
        }catch(java.sql.SQLException failure){throw NativeFleetTrust.unavailable();}
    }
    private String enterprise(){return store.jdbc().queryForObject("select public_id::text from enterprise_ai_desktop_identity where instance_id=1",String.class);}
    private Instant now(){return store.jdbc().queryForObject("select clock_timestamp()",Timestamp.class).toInstant();}
    private static String instant(Map<String,Object> row,String key){return ((Timestamp)row.get(key)).toInstant().toString();}
    private static EnterpriseException conflict(){return new EnterpriseException("NATIVE_FLEET_OBSERVATION_CONFLICT",409,"观察编号、原始内容或时间顺序冲突");}
    private static EnterpriseException metadataUnavailable(){return new EnterpriseException("NATIVE_FLEET_CURRENT_METADATA_UNAVAILABLE",409,"当前完整实例元数据尚未核清");}
}
