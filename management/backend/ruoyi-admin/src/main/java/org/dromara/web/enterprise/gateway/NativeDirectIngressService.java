package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.*;
import static org.dromara.web.enterprise.gateway.NativeFleetCodec.*;

/** Rechecks signed actual routing and its original host source. No network calls under the business lock. */
public final class NativeDirectIngressService {
    private static final String METADATA="capture_id,source_capture_id,collector_id,ingress_sha256,route_sha256,started_at,finished_at,recorded_at,usable_until";
    public record Source(String captureId,String ingressSha256,String routeSha256,NativeWorkerIdentityService.Match worker,
        Instant observedAt,Instant usableUntil) { }
    private record Current(NativeFleetTrust.VerifiedIngress verified,Instant usableUntil) { }
    private final EnterpriseStore store;
    private final NativeFleetTrust trust;
    private final NativeHostPidMapService maps;
    private final NativeDirectIngress.Route route;
    private final String routeHash;
    private final NativeWorkerChannelService channels;

    public NativeDirectIngressService(EnterpriseStore store,NativeFleetTrust trust,NativeHostPidMapService maps,AiJson json,
        String file,String pin,String inference) {
        this(store,trust,maps,json,file,pin,inference,null);
    }
    public NativeDirectIngressService(EnterpriseStore store,NativeFleetTrust trust,NativeHostPidMapService maps,AiJson json,
        String file,String pin,String inference,NativeWorkerChannelService channels) {
        this.store=store;this.trust=trust;this.maps=maps;
        this.channels=channels;
        if(file.isEmpty() && pin.isEmpty()){route=null;routeHash=null;return;}
        try {route=NativeDirectIngress.route(NativeFleetTrust.pinned(file,pin),json,trust,inference);routeHash=pin;}
        catch(Exception failure){throw new IllegalStateException("Native direct ingress deployment configuration unavailable");}
    }
    public boolean configured(){return route!=null;}

    public NativeDirectIngress.Receipt ingest(EnterpriseActor actor,String collector,String signature,byte[] raw) {
        actor.requireAiAdmin();
        if(org.springframework.transaction.support.TransactionSynchronizationManager.isActualTransactionActive())
            throw new IllegalStateException("Direct ingress import requires its own commit boundary");
        var verified=prepare(actor,collector,signature,raw);
        return store.tx(()->commit(actor,verified));
    }
    NativeFleetTrust.VerifiedIngress prepare(EnterpriseActor actor,String collector,String signature,byte[] raw) {
        actor.requireAiAdmin();
        return verify(collector,signature,raw,now());
    }
    NativeDirectIngress.Receipt commit(EnterpriseActor actor,NativeFleetTrust.VerifiedIngress verified) {
        if(!org.springframework.transaction.support.TransactionSynchronizationManager.isActualTransactionActive())
            throw new IllegalStateException("Verified observation requires a publication transaction");
        store.lockInstance();store.requireCurrentActor(actor);actor.requireAiAdmin();
        String collector=verified.collectorId();var d=verified.document();
        Instant checked=now();
        var rows=store.jdbc().queryForList("select "+METADATA+",signature from enterprise_ai_native_direct_ingress where capture_id=?::uuid",d.captureId());
        if(!rows.isEmpty()) {
            var row=rows.getFirst();
            if(!collector.equals(row.get("collector_id")) || !verified.digest().equals(row.get("ingress_sha256"))
                || !routeHash.equals(row.get("route_sha256")) || !Arrays.equals(verified.signature(),(byte[])row.get("signature")))throw conflict();
            return receipt(row);
        }
        Instant until=parent(verified,checked);Instant expires=time(d.finishedAt()).plusSeconds(60);
        if(expires.isBefore(until))until=expires;
        if(!checked.isBefore(until))throw unavailable();
        store.jdbc().update("""
            insert into enterprise_ai_native_direct_ingress(capture_id,source_capture_id,enterprise_id,manifest_sha256,trust_sha256,
                route_sha256,collector_id,public_key_sha256,ingress_sha256,signature,observation_bytes,started_at,finished_at,usable_until)
            values(?::uuid,?::uuid,?::uuid,?,?,?,?,?,?,?,?,?::timestamptz,?::timestamptz,?::timestamptz)
            """,d.captureId(),d.sourceCaptureId(),d.enterpriseId(),trust.manifestHash(),trust.trustHash(),routeHash,
            collector,hash(Base64.getDecoder().decode(verified.publicKey())),verified.digest(),verified.signature(),verified.raw(),d.startedAt(),d.finishedAt(),until.toString());
        return getLocked(d.captureId());
    }
    public NativeDirectIngress.Receipt get(EnterpriseActor actor,String id) {
        actor.requireAiAdmin();uuid(id);return store.tx(()->{store.lockInstance();store.requireCurrentActor(actor);return getLocked(id);});
    }

    /** Match actual routing to every member of a fresh model/configuration observation. */
    public Source observe(NativeWorkerChannelService.ModelObserved observed) {
        if(observed==null || observed.adoptions().size()!=1 || !observed.retainedPrices())throw unavailable();
        return observeChannels(observed.channels(),null);
    }

    /** Bind the native authentication snapshot to the actual supported single-worker serving entry. */
    public Source observe(NativeWorkerChannelService.TeamObserved observed) {
        if(observed==null || observed.channels()==null || observed.channels().workers()==null
            || observed.channels().workers().size()!=1 || observed.teams().size()!=1)throw unavailable();
        var team=observed.teams().getFirst();
        if(team==null || team.observation()==null || team.observation().observedAt()==null
            || !observed.channels().workers().getFirst().processId().equals(team.processId()))throw unavailable();
        return observeChannels(observed.channels(),team.observation().observedAt());
    }

    private Source observeChannels(NativeWorkerChannelService.Observed observed,Instant authenticationAt) {
        try {return store.readSnapshot(()->{
            Instant checked=now();var current=currentLocked(checked);
            require(observed!=null && observed.workers()!=null && observed.workers().size()==1
                && trust.manifestHash().equals(observed.manifestSha256()) && trust.trustHash().equals(observed.trustSha256())
                && observed.checkedAt()!=null && !observed.checkedAt().isAfter(checked) && !observed.checkedAt().isBefore(checked.minusSeconds(10))
                && (authenticationAt==null || !authenticationAt.isAfter(checked) && !authenticationAt.isBefore(checked.minusSeconds(10))));
            var worker=observed.workers().getFirst();
            matchCurrentWorker(current.verified().document(),worker,true,false);
            return new Source(current.verified().document().captureId(),current.verified().digest(),routeHash,worker,
                authenticationAt==null?observed.checkedAt():authenticationAt,current.usableUntil());
        });}catch(Exception failure){throw unavailable();}
    }

    /** Historical source remains tied to its original process; a current capture may refresh only the same identity. */
    public void requireCurrent(Source source) {
        checkCurrent(source,true);
    }
    /** Background observation only. Publication and execution must use the locked authority. */
    public void observeCurrent(Source source) {
        checkCurrent(source,false);
    }
    private void checkCurrent(Source source,boolean locked) {
        try {
            java.util.function.Supplier<Void> work=()->{
                if(locked)store.lockInstance();Instant checked=now();var current=currentLocked(checked);
                require(source!=null && source.worker()!=null && routeHash.equals(source.routeSha256()));
                var rows=store.jdbc().queryForList("select collector_id,signature,observation_bytes,ingress_sha256 from enterprise_ai_native_direct_ingress where capture_id=?::uuid",source.captureId());
                require(rows.size()==1);var row=rows.getFirst();
                var original=verify(row.get("collector_id").toString(),Base64.getEncoder().encodeToString((byte[])row.get("signature")),(byte[])row.get("observation_bytes"),checked);
                var a=original.document();var b=current.verified().document();
                require(source.ingressSha256().equals(original.digest()) && source.ingressSha256().equals(row.get("ingress_sha256"))
                    && a.hostId().equals(b.hostId()) && a.containerId().equals(b.containerId()) && a.imageId().equals(b.imageId())
                    && a.entryEngineHostPid().equals(b.entryEngineHostPid()) && a.containerStartedAt().equals(b.containerStartedAt())
                    && a.restartCount().equals(b.restartCount()) && a.commandSha256().equals(b.commandSha256()));
                matchCurrentWorker(b,source.worker(),false,locked);return null;
            };
            if(locked)store.tx(work);else store.readSnapshot(work);
        }catch(Exception failure){throw unavailable();}
    }
    public void requireCurrentCommit(Source source) {
        if(!TransactionSynchronizationManager.isActualTransactionActive())throw new IllegalStateException("Original ingress source requires command transaction");
        Instant checked=now();
        if(source==null || source.observedAt()==null || source.observedAt().isAfter(checked)
            || source.observedAt().isBefore(checked.minusSeconds(10)))throw unavailable();
        requireCurrent(source);
    }

    /** Reuse an accepted legacy configuration without renewing collector evidence. Known deployment changes still invalidate it. */
    public void requireConfirmedConfiguration(Source source){
        if(source==null || !configured() || !routeHash.equals(source.routeSha256()))throw unavailable();
        store.readSnapshot(()->{
            var originals=store.jdbc().queryForList("select manifest_sha256,trust_sha256,ingress_sha256,observation_bytes from enterprise_ai_native_direct_ingress where capture_id=?::uuid",source.captureId());
            if(originals.size()!=1)throw unavailable();var original=originals.getFirst();
            if(!trust.manifestHash().equals(original.get("manifest_sha256")) || !trust.trustHash().equals(original.get("trust_sha256"))
                || !source.ingressSha256().equals(original.get("ingress_sha256")))throw unavailable();
            var latest=store.jdbc().queryForList("select observation_bytes from enterprise_ai_native_direct_ingress where manifest_sha256=? and route_sha256=? order by finished_at desc limit 1",trust.manifestHash(),routeHash);
            if(latest.size()!=1)throw unavailable();
            var before=org.dromara.web.enterprise.EnterpriseStore.jsonMap(new String((byte[])original.get("observation_bytes"),java.nio.charset.StandardCharsets.UTF_8));
            var after=org.dromara.web.enterprise.EnterpriseStore.jsonMap(new String((byte[])latest.getFirst().get("observation_bytes"),java.nio.charset.StandardCharsets.UTF_8));
            for(String field:List.of("hostId","origin","containerId","imageId","entryEngineHostPid","containerStartedAt","restartCount","commandSha256"))
                if(before.get(field)==null || !Objects.equals(before.get(field),after.get(field)))throw unavailable();
            return null;
        });
    }

    private NativeFleetTrust.VerifiedIngress verify(String collector,String signature,byte[] raw,Instant checked) {
        if(!configured())throw unavailable();
        var verified=trust.verifyIngress(enterprise(),collector,signature,raw,checked);var d=verified.document();
        if(!routeHash.equals(d.routeSha256()) || !route.hostId().equals(d.hostId()) || !route.origin().equals(d.origin()))throw unavailable();
        return verified;
    }
    private Current currentLocked(Instant checked) {
        if(!configured())throw unavailable();
        try {
            var rows=store.jdbc().queryForList("select "+METADATA+",signature,observation_bytes,manifest_sha256,trust_sha256,public_key_sha256 from enterprise_ai_native_direct_ingress where manifest_sha256=? and route_sha256=? order by finished_at desc limit 1",trust.manifestHash(),routeHash);
            require(rows.size()==1);var row=rows.getFirst();
            Instant until=((Timestamp)row.get("usable_until")).toInstant();require(checked.isBefore(until));
            var verified=verify(row.get("collector_id").toString(),Base64.getEncoder().encodeToString((byte[])row.get("signature")),(byte[])row.get("observation_bytes"),checked);
            require(verified.document().captureId().equals(row.get("capture_id").toString()) && verified.digest().equals(row.get("ingress_sha256"))
                && trust.trustHash().equals(row.get("trust_sha256"))
                && hash(Base64.getDecoder().decode(verified.publicKey())).equals(row.get("public_key_sha256"))
                && time(verified.document().startedAt()).equals(((Timestamp)row.get("started_at")).toInstant())
                && time(verified.document().finishedAt()).equals(((Timestamp)row.get("finished_at")).toInstant())
                && !until.isAfter(time(verified.document().finishedAt()).plusSeconds(60)) && !until.isAfter(parent(verified,checked)));
            return new Current(verified,until);
        }catch(Exception failure){throw unavailable();}
    }
    private Instant parent(NativeFleetTrust.VerifiedIngress verified,Instant checked) {
        var d=verified.document();
        var rows=store.jdbc().queryForList("""
            select s.snapshot_bytes,s.signature,s.snapshot_sha256,s.usable_until,s.public_key_sha256,s.trust_sha256,
                i.public_id::text enterprise_id,
                (select capture_id from enterprise_ai_native_fleet_observation latest
                    where latest.collector_id=? and latest.manifest_sha256=?
                    order by finished_at desc limit 1) latest_capture_id
            from enterprise_ai_native_fleet_observation s cross join enterprise_ai_desktop_identity i
            where s.capture_id=?::uuid and s.collector_id=? and i.instance_id=1
            """,verified.collectorId(),trust.manifestHash(),d.sourceCaptureId(),verified.collectorId());
        require(rows.size()==1);var row=rows.getFirst();
        var original=trust.verify(row.get("enterprise_id").toString(),verified.collectorId(),Base64.getEncoder().encodeToString((byte[])row.get("signature")),(byte[])row.get("snapshot_bytes"),checked);
        require(original.digest().equals(row.get("snapshot_sha256")) && trust.trustHash().equals(row.get("trust_sha256"))
            && hash(Base64.getDecoder().decode(original.publicKey())).equals(row.get("public_key_sha256")));
        NativeDirectIngress.linked(d,original.snapshot(),original.digest());
        require(d.sourceCaptureId().equals(Objects.toString(row.get("latest_capture_id"),null)));
        Instant until=((Timestamp)row.get("usable_until")).toInstant();require(checked.isBefore(until));return until;
    }
    private void matchCurrentWorker(NativeDirectIngress.Document ingress,NativeWorkerIdentityService.Match worker,boolean exactCapture,boolean locked) {
        var current=locked?maps.currentMaps():maps.observeCurrentMaps();
        if(channels!=null)channels.requireCurrentTopology(current);
        else require(current.hosts().stream().flatMap(h->h.containers().stream()).allMatch(c->c.processes().size()==1));
        require(trust.manifestHash().equals(current.manifestSha256()) && trust.trustHash().equals(current.trustSha256()) && current.hosts().size()==1);
        var host=current.hosts().getFirst();require(host.hostId().equals(ingress.hostId()) && host.containers().size()==1);
        var c=host.containers().getFirst();
        require(c.containerId().equals(ingress.containerId()) && c.entryEngineHostPid().equals(ingress.entryEngineHostPid())
            && worker.hostId().equals(host.hostId()) && worker.containerId().equals(c.containerId()) && worker.namespacePid()==1
            && worker.engineHostPid()==ingress.entryEngineHostPid()
            && c.processes().stream().anyMatch(p->p.engineHostPid()==worker.engineHostPid() && p.namespacePid()==1
                && p.pidNamespaceInode()==worker.pidNamespaceInode() && p.hostStartTicks()==worker.hostStartTicks()));
        if(exactCapture)require(host.mapCaptureId().equals(worker.mapCaptureId()) && host.censusCaptureId().equals(worker.censusCaptureId()));
        String snapshot=store.jdbc().queryForObject("select source_capture_id::text from enterprise_ai_native_process_census where capture_id=?::uuid",String.class,host.censusCaptureId());
        require(ingress.sourceCaptureId().equals(snapshot));
    }
    private NativeDirectIngress.Receipt getLocked(String id) {
        var rows=store.jdbc().queryForList("select "+METADATA+" from enterprise_ai_native_direct_ingress where capture_id=?::uuid",id);
        if(rows.size()!=1)throw new EnterpriseException("NOT_FOUND",404,"直连入口观察不存在");return receipt(rows.getFirst());
    }
    private static NativeDirectIngress.Receipt receipt(Map<String,Object> row) {
        return new NativeDirectIngress.Receipt(row.get("capture_id").toString(),row.get("source_capture_id").toString(),row.get("collector_id").toString(),
            row.get("ingress_sha256").toString(),row.get("route_sha256").toString(),stamp(row,"started_at"),stamp(row,"finished_at"),stamp(row,"recorded_at"),stamp(row,"usable_until"),"ED25519_VERIFIED");
    }
    private static String stamp(Map<String,Object> row,String column){return ((Timestamp)row.get(column)).toInstant().toString();}
    private String enterprise(){return store.jdbc().queryForObject("select public_id::text from enterprise_ai_desktop_identity where instance_id=1",String.class);}
    private Instant now(){return store.jdbc().queryForObject("select clock_timestamp()",Timestamp.class).toInstant();}
    private static EnterpriseException conflict(){return new EnterpriseException("NATIVE_DIRECT_INGRESS_CONFLICT",409,"直连入口观察编号或原始来源冲突");}
    private static EnterpriseException unavailable(){return new EnterpriseException("NATIVE_DIRECT_INGRESS_UNAVAILABLE",409,"当前直连入口与完整单进程范围尚未核清");}
}
