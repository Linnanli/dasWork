package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.*;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.*;
import static org.dromara.web.enterprise.gateway.NativeFleetCodec.*;

/** Stores exact signed process samples linked to an original signed host observation; never grants retirement. */
@Service @ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class NativeProcessCensusService {
    private static final String METADATA="capture_id,source_capture_id,collector_id,manifest_sha256,trust_sha256,census_sha256,signature,host_id,started_at,finished_at,recorded_at,usable_until,observation_complete";
    /** A currently signed Docker process sample, not a native worker or retirement denominator. */
    public record HostSamples(String hostId,String collectorId,String censusCaptureId,String sourceCaptureId,
        List<NativeProcessCensus.ContainerProcess> containers) { }
    /** All declared hosts have a fresh stable sample, but process history and channel ownership remain unverified. */
    public record CurrentSamples(String manifestSha256,String trustSha256,Instant checkedAt,List<HostSamples> hosts,
        String retirementConclusion) { }
    private final EnterpriseStore store;private final NativeFleetTrust trust;
    public NativeProcessCensusService(EnterpriseStore store,NativeFleetTrust trust){this.store=store;this.trust=trust;}
    public NativeProcessCensus.Receipt ingest(EnterpriseActor actor,String collector,String signature,byte[] raw) {
        actor.requireAiAdmin();
        if(org.springframework.transaction.support.TransactionSynchronizationManager.isActualTransactionActive())
            throw new IllegalStateException("Process census import requires its own commit boundary");
        var verified=prepare(actor,collector,signature,raw);
        return store.tx(()->commit(actor,verified));
    }
    NativeFleetTrust.VerifiedCensus prepare(EnterpriseActor actor,String collector,String signature,byte[] raw) {
        actor.requireAiAdmin();require(raw!=null && raw.length<=MAX_SNAPSHOT);
        return trust.verifyCensus(enterprise(),collector,signature,raw,now());
    }
    NativeProcessCensus.Receipt commit(EnterpriseActor actor,NativeFleetTrust.VerifiedCensus verified) {
        if(!org.springframework.transaction.support.TransactionSynchronizationManager.isActualTransactionActive())
            throw new IllegalStateException("Verified observation requires a publication transaction");
        store.lockInstance();store.requireCurrentActor(actor);actor.requireAiAdmin();
        String collector=verified.collectorId();var d=verified.census();
        Instant checked=now();if(!"AVAILABLE".equals(trust.state(enterprise(),checked)))throw NativeFleetTrust.unavailable();
        var rows=store.jdbc().queryForList("select "+METADATA+" from enterprise_ai_native_process_census where capture_id=?::uuid",d.captureId());
        if(!rows.isEmpty()) {
            var row=rows.getFirst();
            if(!collector.equals(row.get("collector_id")) || !verified.digest().equals(row.get("census_sha256"))
                || !d.sourceCaptureId().equals(row.get("source_capture_id").toString())
                || !trust.manifestHash().equals(row.get("manifest_sha256")) || !trust.trustHash().equals(row.get("trust_sha256"))
                || !Arrays.equals(verified.signature(),(byte[])row.get("signature")))throw conflict();
            return receipt(row);
        }
        var sources=store.jdbc().queryForList("select snapshot_bytes,signature,snapshot_sha256,collector_id,manifest_sha256,trust_sha256,usable_until,scope,observation_complete from enterprise_ai_native_fleet_observation where capture_id=?::uuid",d.sourceCaptureId());
        if(sources.size()!=1)throw sourceUnavailable();var source=sources.getFirst();
        if(!collector.equals(source.get("collector_id")) || !d.sourceSnapshotSha256().equals(source.get("snapshot_sha256"))
            || !trust.manifestHash().equals(source.get("manifest_sha256")) || !trust.trustHash().equals(source.get("trust_sha256"))
            || !"HOST_CONTAINER_METADATA_ONLY".equals(source.get("scope")) || !Boolean.TRUE.equals(source.get("observation_complete")))throw sourceUnavailable();
        if(!(source.get("snapshot_bytes") instanceof byte[] original) || !(source.get("signature") instanceof byte[] sourceSignature))throw sourceUnavailable();
        NativeFleetTrust.Verified parent;
        try {parent=trust.verify(enterprise(),collector,Base64.getEncoder().encodeToString(sourceSignature),original,checked);
            require(d.sourceSnapshotSha256().equals(parent.digest()));NativeProcessCensus.linked(d,parent.snapshot(),parent.digest());
        }catch(Exception failure){throw sourceUnavailable();}
        Instant sourceUntil=((Timestamp)source.get("usable_until")).toInstant();
        Instant until=trust.usableUntil(time(d.finishedAt()));if(until.isAfter(sourceUntil))until=sourceUntil;
        if(!checked.isBefore(until))throw new EnterpriseException("NATIVE_PROCESS_CENSUS_STALE",409,"进程盘点或其来源观察已过期");
        var latest=store.jdbc().queryForList("select finished_at from enterprise_ai_native_process_census where collector_id=? and manifest_sha256=? and host_id=?::uuid order by finished_at desc limit 1",collector,trust.manifestHash(),d.hostId());
        if(!latest.isEmpty() && !time(d.startedAt()).isAfter(((Timestamp)latest.getFirst().get("finished_at")).toInstant()))throw conflict();
        store.jdbc().update("""
            insert into enterprise_ai_native_process_census(capture_id,source_capture_id,enterprise_id,environment,manifest_sha256,trust_sha256,
                collector_id,public_key_sha256,host_id,source_snapshot_sha256,census_sha256,signature,census_bytes,scope,observation_complete,
                started_at,finished_at,usable_until)
            values(?::uuid,?::uuid,?::uuid,?,?,?,?,?,?::uuid,?,?,?,?,?,?,?::timestamptz,?::timestamptz,?::timestamptz)
            """,d.captureId(),d.sourceCaptureId(),parent.snapshot().manifest().enterpriseId(),parent.snapshot().manifest().environment(),
            trust.manifestHash(),trust.trustHash(),collector,hash(Base64.getDecoder().decode(verified.publicKey())),d.hostId(),
            d.sourceSnapshotSha256(),verified.digest(),verified.signature(),verified.raw(),NativeProcessCensus.SCOPE,
            d.observationIssues().isEmpty(),d.startedAt(),d.finishedAt(),until.toString());
        return getLocked(d.captureId());
    }
    public NativeProcessCensus.Receipt get(EnterpriseActor actor,String id) {
        actor.requireAiAdmin();uuid(id);return store.tx(()->{store.lockInstance();store.requireCurrentActor(actor);return getLocked(id);});
    }
    /** Reverify the original signed bytes and their latest V065 source for every configured host under one root lock. */
    public CurrentSamples currentSamples() {
        return store.tx(()->{
            store.lockInstance();Instant checked=now();String enterprise=enterprise();
            if(!"AVAILABLE".equals(trust.state(enterprise,checked)))throw currentUnavailable();
            var hosts=new ArrayList<HostSamples>();
            for(var host:trust.manifest().hosts()) {
                var assigned=trust.collectors().stream().filter(c->c.hostIds().contains(host.hostId())).toList();
                // V1 process evidence requires an original single-host V065 observation.
                if(assigned.size()!=1 || assigned.getFirst().hostIds().size()!=1)throw currentUnavailable();
                String collector=assigned.getFirst().id();
                var rows=store.jdbc().queryForList("select "+METADATA+",census_bytes,source_snapshot_sha256,public_key_sha256,scope from enterprise_ai_native_process_census where collector_id=? and host_id=?::uuid and manifest_sha256=? and trust_sha256=? order by finished_at desc limit 1",
                    collector,host.hostId(),trust.manifestHash(),trust.trustHash());
                if(rows.size()!=1)throw currentUnavailable();var row=rows.getFirst();
                if(!Boolean.TRUE.equals(row.get("observation_complete")) || !checked.isBefore(((Timestamp)row.get("usable_until")).toInstant())
                    || !(row.get("census_bytes") instanceof byte[] raw) || !(row.get("signature") instanceof byte[] sig))throw currentUnavailable();
                try {
                    var verified=trust.verifyCensus(enterprise,collector,Base64.getEncoder().encodeToString(sig),raw,checked);
                    var d=verified.census();
                    require(d.captureId().equals(row.get("capture_id").toString())
                        && d.sourceCaptureId().equals(row.get("source_capture_id").toString())
                        && d.hostId().equals(host.hostId()) && d.manifestSha256().equals(trust.manifestHash())
                        && verified.digest().equals(row.get("census_sha256")) && d.sourceSnapshotSha256().equals(row.get("source_snapshot_sha256"))
                        && hash(Base64.getDecoder().decode(verified.publicKey())).equals(row.get("public_key_sha256"))
                        && NativeProcessCensus.SCOPE.equals(row.get("scope"))
                        && time(d.startedAt()).equals(((Timestamp)row.get("started_at")).toInstant())
                        && time(d.finishedAt()).equals(((Timestamp)row.get("finished_at")).toInstant())
                        && d.observationIssues().isEmpty());
                    var sources=store.jdbc().queryForList("select snapshot_bytes,signature,snapshot_sha256,collector_id,manifest_sha256,trust_sha256,usable_until,scope,observation_complete from enterprise_ai_native_fleet_observation where capture_id=?::uuid",
                        d.sourceCaptureId());
                    require(sources.size()==1);var source=sources.getFirst();
                    require(Boolean.TRUE.equals(source.get("observation_complete")) && collector.equals(source.get("collector_id"))
                        && trust.manifestHash().equals(source.get("manifest_sha256")) && trust.trustHash().equals(source.get("trust_sha256"))
                        && d.sourceSnapshotSha256().equals(source.get("snapshot_sha256"))
                        && "HOST_CONTAINER_METADATA_ONLY".equals(source.get("scope"))
                        && checked.isBefore(((Timestamp)source.get("usable_until")).toInstant()));
                    var latest=store.jdbc().queryForList("select capture_id from enterprise_ai_native_fleet_observation where collector_id=? and manifest_sha256=? and trust_sha256=? order by finished_at desc limit 1",
                        collector,trust.manifestHash(),trust.trustHash());
                    require(latest.size()==1 && d.sourceCaptureId().equals(latest.getFirst().get("capture_id").toString()));
                    if(!(source.get("snapshot_bytes") instanceof byte[] original) || !(source.get("signature") instanceof byte[] sourceSig))
                        throw currentUnavailable();
                    var parent=trust.verify(enterprise,collector,Base64.getEncoder().encodeToString(sourceSig),original,checked);
                    NativeProcessCensus.linked(d,parent.snapshot(),parent.digest());
                    hosts.add(new HostSamples(host.hostId(),collector,d.captureId(),d.sourceCaptureId(),List.copyOf(d.containers())));
                }catch(Exception failure){throw currentUnavailable();}
            }
            return new CurrentSamples(trust.manifestHash(),trust.trustHash(),checked,List.copyOf(hosts),"UNVERIFIED");
        });
    }
    private NativeProcessCensus.Receipt getLocked(String id) {
        var rows=store.jdbc().queryForList("select "+METADATA+" from enterprise_ai_native_process_census where capture_id=?::uuid",id);
        if(rows.size()!=1)throw new EnterpriseException("NOT_FOUND",404,"进程盘点不存在");return receipt(rows.getFirst());
    }
    private static NativeProcessCensus.Receipt receipt(Map<String,Object> row) {
        return new NativeProcessCensus.Receipt(row.get("capture_id").toString(),row.get("source_capture_id").toString(),
            row.get("collector_id").toString(),row.get("manifest_sha256").toString(),row.get("trust_sha256").toString(),
            row.get("census_sha256").toString(),row.get("host_id").toString(),instant(row,"started_at"),instant(row,"finished_at"),
            instant(row,"recorded_at"),instant(row,"usable_until"),Boolean.TRUE.equals(row.get("observation_complete")),
            "ED25519_VERIFIED","UNVERIFIED");
    }
    private String enterprise(){return store.jdbc().queryForObject("select public_id::text from enterprise_ai_desktop_identity where instance_id=1",String.class);}
    private Instant now(){return store.jdbc().queryForObject("select clock_timestamp()",Timestamp.class).toInstant();}
    private static String instant(Map<String,Object> row,String key){return ((Timestamp)row.get(key)).toInstant().toString();}
    private static EnterpriseException conflict(){return new EnterpriseException("NATIVE_PROCESS_CENSUS_CONFLICT",409,"进程盘点编号、原始内容或时间顺序冲突");}
    private static EnterpriseException sourceUnavailable(){return new EnterpriseException("NATIVE_PROCESS_CENSUS_SOURCE_UNAVAILABLE",409,"原签名单节点观察无法核验");}
    private static EnterpriseException currentUnavailable(){return new EnterpriseException("NATIVE_PROCESS_CENSUS_CURRENT_UNAVAILABLE",409,"当前完整进程样本尚未核清");}
}
