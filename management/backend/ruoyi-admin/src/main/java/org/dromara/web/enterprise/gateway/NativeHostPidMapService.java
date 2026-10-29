package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.*;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.*;
import static org.dromara.web.enterprise.gateway.NativeFleetCodec.*;

/** Admits exact signed host-local PID translations and rereads their signed source chain. */
@Service @ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class NativeHostPidMapService {
    private static final String METADATA="capture_id,source_census_id,collector_id,manifest_sha256,trust_sha256,pid_map_sha256,signature,host_id,started_at,finished_at,recorded_at,usable_until";
    /** One host's translated process identities; this is not an exhaustive native worker list. */
    public record HostMap(String hostId,String collectorId,String mapCaptureId,String censusCaptureId,
        List<NativeHostPidMap.Container> containers) { }
    /** All declared hosts have current translations; worker ownership and history remain unverified. */
    public record CurrentMaps(String manifestSha256,String trustSha256,Instant checkedAt,List<HostMap> hosts,
        String retirementConclusion) { }
    private record Parent(NativeProcessCensus.Document census,Instant usableUntil) { }
    private final EnterpriseStore store;private final NativeFleetTrust trust;
    public NativeHostPidMapService(EnterpriseStore store,NativeFleetTrust trust){this.store=store;this.trust=trust;}

    public NativeHostPidMap.Receipt ingest(EnterpriseActor actor,String collector,String signature,byte[] raw) {
        actor.requireAiAdmin();
        if(org.springframework.transaction.support.TransactionSynchronizationManager.isActualTransactionActive())
            throw new IllegalStateException("Host PID map import requires its own commit boundary");
        var verified=prepare(actor,collector,signature,raw);
        return store.tx(()->commit(actor,verified));
    }
    NativeFleetTrust.VerifiedPidMap prepare(EnterpriseActor actor,String collector,String signature,byte[] raw) {
        actor.requireAiAdmin();require(raw!=null && raw.length<=MAX_SNAPSHOT);
        return trust.verifyPidMap(enterprise(),collector,signature,raw,now());
    }
    NativeHostPidMap.Receipt commit(EnterpriseActor actor,NativeFleetTrust.VerifiedPidMap verified) {
        if(!org.springframework.transaction.support.TransactionSynchronizationManager.isActualTransactionActive())
            throw new IllegalStateException("Verified observation requires a publication transaction");
        store.lockInstance();store.requireCurrentActor(actor);actor.requireAiAdmin();
        String collector=verified.collectorId();var d=verified.pidMap();
        Instant checked=now();if(!"AVAILABLE".equals(trust.state(enterprise(),checked)))throw NativeFleetTrust.unavailable();
        var rows=store.jdbc().queryForList("select "+METADATA+" from enterprise_ai_native_host_pid_map where capture_id=?::uuid",d.captureId());
        if(!rows.isEmpty()){
            var row=rows.getFirst();
            if(!collector.equals(row.get("collector_id")) || !verified.digest().equals(row.get("pid_map_sha256"))
                || !d.censusCaptureId().equals(row.get("source_census_id").toString())
                || !trust.manifestHash().equals(row.get("manifest_sha256")) || !trust.trustHash().equals(row.get("trust_sha256"))
                || !Arrays.equals(verified.signature(),(byte[])row.get("signature")))throw conflict();
            return receipt(row);
        }
        var parent=parent(collector,d,checked);
        Instant until=trust.usableUntil(time(d.finishedAt()));
        if(until.isAfter(parent.usableUntil()))until=parent.usableUntil();
        if(!checked.isBefore(until))throw stale();
        var latest=store.jdbc().queryForList("select finished_at from enterprise_ai_native_host_pid_map where collector_id=? and manifest_sha256=? and host_id=?::uuid order by finished_at desc limit 1",
            collector,trust.manifestHash(),d.hostId());
        if(!latest.isEmpty() && !time(d.startedAt()).isAfter(((Timestamp)latest.getFirst().get("finished_at")).toInstant()))throw conflict();
        store.jdbc().update("""
            insert into enterprise_ai_native_host_pid_map(capture_id,source_census_id,enterprise_id,environment,manifest_sha256,trust_sha256,
                collector_id,public_key_sha256,host_id,source_snapshot_sha256,source_census_sha256,pid_map_sha256,signature,
                pid_map_bytes,scope,started_at,finished_at,usable_until)
            values(?::uuid,?::uuid,?::uuid,?,?,?,?,?,?::uuid,?,?,?,?,?,?,?::timestamptz,?::timestamptz,?::timestamptz)
            """,d.captureId(),d.censusCaptureId(),trust.manifest().enterpriseId(),trust.manifest().environment(),
            trust.manifestHash(),trust.trustHash(),collector,hash(Base64.getDecoder().decode(verified.publicKey())),
            d.hostId(),d.sourceSnapshotSha256(),d.censusSha256(),verified.digest(),verified.signature(),
            verified.raw(),NativeHostPidMap.SCOPE,d.startedAt(),d.finishedAt(),until.toString());
        return getLocked(d.captureId());
    }
    public NativeHostPidMap.Receipt get(EnterpriseActor actor,String id) {
        actor.requireAiAdmin();uuid(id);return store.tx(()->{store.lockInstance();store.requireCurrentActor(actor);return getLocked(id);});
    }
    /** Reverify each map, current census and current original V065 observation under one root lock. */
    public CurrentMaps currentMaps(){
        return currentMaps(true);
    }
    /** Background observation only; never an execution, publication or retirement authority. */
    public CurrentMaps observeCurrentMaps(){
        return currentMaps(false);
    }
    private CurrentMaps currentMaps(boolean locked){
        java.util.function.Supplier<CurrentMaps> work=()->{
            if(locked)store.lockInstance();Instant checked=now();String enterprise=enterprise();
            if(!"AVAILABLE".equals(trust.state(enterprise,checked)))throw currentUnavailable();
            var hosts=new ArrayList<HostMap>();
            for(var host:trust.manifest().hosts()){
                var assigned=trust.collectors().stream().filter(c->c.hostIds().contains(host.hostId())).toList();
                if(assigned.size()!=1 || assigned.getFirst().hostIds().size()!=1)throw currentUnavailable();
                String collector=assigned.getFirst().id();
                var rows=store.jdbc().queryForList("select "+METADATA+",pid_map_bytes,source_snapshot_sha256,source_census_sha256,public_key_sha256,scope from enterprise_ai_native_host_pid_map where collector_id=? and host_id=?::uuid and manifest_sha256=? and trust_sha256=? order by finished_at desc limit 1",
                    collector,host.hostId(),trust.manifestHash(),trust.trustHash());
                if(rows.size()!=1)throw currentUnavailable();var row=rows.getFirst();
                if(!checked.isBefore(((Timestamp)row.get("usable_until")).toInstant())
                    || !(row.get("pid_map_bytes") instanceof byte[] raw) || !(row.get("signature") instanceof byte[] sig))throw currentUnavailable();
                try{
                    var verified=trust.verifyPidMap(enterprise,collector,Base64.getEncoder().encodeToString(sig),raw,checked);
                    var d=verified.pidMap();
                    require(d.captureId().equals(row.get("capture_id").toString())
                        && d.censusCaptureId().equals(row.get("source_census_id").toString())
                        && d.hostId().equals(host.hostId()) && d.manifestSha256().equals(trust.manifestHash())
                        && verified.digest().equals(row.get("pid_map_sha256"))
                        && d.censusSha256().equals(row.get("source_census_sha256"))
                        && d.sourceSnapshotSha256().equals(row.get("source_snapshot_sha256"))
                        && hash(Base64.getDecoder().decode(verified.publicKey())).equals(row.get("public_key_sha256"))
                        && NativeHostPidMap.SCOPE.equals(row.get("scope"))
                        && time(d.startedAt()).equals(((Timestamp)row.get("started_at")).toInstant())
                        && time(d.finishedAt()).equals(((Timestamp)row.get("finished_at")).toInstant()));
                    var parent=parent(collector,d,checked);
                    require(checked.isBefore(parent.usableUntil()));
                    hosts.add(new HostMap(host.hostId(),collector,d.captureId(),d.censusCaptureId(),List.copyOf(d.containers())));
                }catch(Exception failure){throw currentUnavailable();}
            }
            return new CurrentMaps(trust.manifestHash(),trust.trustHash(),checked,List.copyOf(hosts),"UNVERIFIED");
        };
        return locked?store.tx(work):store.readSnapshot(work);
    }
    private Parent parent(String collector,NativeHostPidMap.Document d,Instant checked){
        try{
            var rows=store.jdbc().queryForList("""
                select c.census_bytes,c.signature,c.census_sha256,c.collector_id,c.manifest_sha256,c.trust_sha256,
                    c.usable_until,c.scope,c.observation_complete,c.source_capture_id,c.source_snapshot_sha256,c.public_key_sha256,
                    i.public_id::text enterprise_id,s.snapshot_bytes parent_snapshot_bytes,s.signature parent_signature,
                    s.snapshot_sha256 parent_snapshot_sha256,s.collector_id parent_collector_id,
                    s.manifest_sha256 parent_manifest_sha256,s.trust_sha256 parent_trust_sha256,
                    s.usable_until parent_usable_until,s.scope parent_scope,s.observation_complete parent_observation_complete,
                    (select capture_id from enterprise_ai_native_process_census latest
                        where latest.collector_id=c.collector_id and latest.manifest_sha256=c.manifest_sha256
                            and latest.trust_sha256=c.trust_sha256 and latest.host_id=?::uuid
                        order by finished_at desc limit 1) latest_census_id,
                    (select capture_id from enterprise_ai_native_fleet_observation latest
                        where latest.collector_id=c.collector_id and latest.manifest_sha256=c.manifest_sha256
                            and latest.trust_sha256=c.trust_sha256
                        order by finished_at desc limit 1) latest_source_id
                from enterprise_ai_native_process_census c
                join enterprise_ai_native_fleet_observation s on s.capture_id=c.source_capture_id
                cross join enterprise_ai_desktop_identity i
                where c.capture_id=?::uuid and i.instance_id=1
                """,d.hostId(),d.censusCaptureId());
            require(rows.size()==1);var row=rows.getFirst();
            require(Boolean.TRUE.equals(row.get("observation_complete")) && collector.equals(row.get("collector_id"))
                && trust.manifestHash().equals(row.get("manifest_sha256")) && trust.trustHash().equals(row.get("trust_sha256"))
                && d.censusSha256().equals(row.get("census_sha256")) && d.sourceSnapshotSha256().equals(row.get("source_snapshot_sha256"))
                && NativeProcessCensus.SCOPE.equals(row.get("scope")) && checked.isBefore(((Timestamp)row.get("usable_until")).toInstant()));
            if(!(row.get("census_bytes") instanceof byte[] raw) || !(row.get("signature") instanceof byte[] sig))
                throw sourceUnavailable();
            String enterprise=row.get("enterprise_id").toString();
            var verified=trust.verifyCensus(enterprise,collector,Base64.getEncoder().encodeToString(sig),raw,checked);
            require(hash(Base64.getDecoder().decode(verified.publicKey())).equals(row.get("public_key_sha256")));
            var census=verified.census();require(census.captureId().equals(d.censusCaptureId())
                && census.sourceCaptureId().equals(row.get("source_capture_id").toString())
                && census.hostId().equals(d.hostId()) && verified.digest().equals(d.censusSha256()));
            NativeHostPidMap.linked(d,census,verified.digest());
            require(d.censusCaptureId().equals(Objects.toString(row.get("latest_census_id"),null)));
            require(Boolean.TRUE.equals(row.get("parent_observation_complete")) && collector.equals(row.get("parent_collector_id"))
                && trust.manifestHash().equals(row.get("parent_manifest_sha256")) && trust.trustHash().equals(row.get("parent_trust_sha256"))
                && census.sourceSnapshotSha256().equals(row.get("parent_snapshot_sha256"))
                && "HOST_CONTAINER_METADATA_ONLY".equals(row.get("parent_scope"))
                && checked.isBefore(((Timestamp)row.get("parent_usable_until")).toInstant()));
            require(census.sourceCaptureId().equals(Objects.toString(row.get("latest_source_id"),null)));
            if(!(row.get("parent_snapshot_bytes") instanceof byte[] original) || !(row.get("parent_signature") instanceof byte[] sourceSig))
                throw sourceUnavailable();
            var parent=trust.verify(enterprise,collector,Base64.getEncoder().encodeToString(sourceSig),original,checked);
            NativeProcessCensus.linked(census,parent.snapshot(),parent.digest());
            Instant until=((Timestamp)row.get("usable_until")).toInstant();
            Instant sourceUntil=((Timestamp)row.get("parent_usable_until")).toInstant();
            if(until.isAfter(sourceUntil))until=sourceUntil;
            return new Parent(census,until);
        }catch(Exception failure){throw sourceUnavailable();}
    }
    private NativeHostPidMap.Receipt getLocked(String id){
        var rows=store.jdbc().queryForList("select "+METADATA+" from enterprise_ai_native_host_pid_map where capture_id=?::uuid",id);
        if(rows.size()!=1)throw new EnterpriseException("NOT_FOUND",404,"宿主 PID 对照不存在");
        return receipt(rows.getFirst());
    }
    private static NativeHostPidMap.Receipt receipt(Map<String,Object> row){
        return new NativeHostPidMap.Receipt(row.get("capture_id").toString(),row.get("source_census_id").toString(),
            row.get("collector_id").toString(),row.get("manifest_sha256").toString(),row.get("trust_sha256").toString(),
            row.get("pid_map_sha256").toString(),row.get("host_id").toString(),instant(row,"started_at"),
            instant(row,"finished_at"),instant(row,"recorded_at"),instant(row,"usable_until"),"ED25519_VERIFIED","UNVERIFIED");
    }
    private String enterprise(){return store.jdbc().queryForObject("select public_id::text from enterprise_ai_desktop_identity where instance_id=1",String.class);}
    private Instant now(){return store.jdbc().queryForObject("select clock_timestamp()",Timestamp.class).toInstant();}
    private static String instant(Map<String,Object> row,String key){return ((Timestamp)row.get(key)).toInstant().toString();}
    private static EnterpriseException conflict(){return new EnterpriseException("NATIVE_PID_MAP_CONFLICT",409,"宿主 PID 对照编号、原始内容或时间顺序冲突");}
    private static EnterpriseException stale(){return new EnterpriseException("NATIVE_PID_MAP_STALE",409,"宿主 PID 对照或其来源已过期");}
    private static EnterpriseException sourceUnavailable(){return new EnterpriseException("NATIVE_PID_MAP_SOURCE_UNAVAILABLE",409,"原签名进程盘点或单节点观察无法核验");}
    private static EnterpriseException currentUnavailable(){return new EnterpriseException("NATIVE_PID_MAP_CURRENT_UNAVAILABLE",409,"当前完整宿主 PID 对照尚未核清");}
}
