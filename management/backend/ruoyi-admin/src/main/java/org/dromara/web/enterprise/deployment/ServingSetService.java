package org.dromara.web.enterprise.deployment;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseStore;
import org.dromara.web.enterprise.integration.AiJson;
import java.time.Instant;
import java.util.*;
import static org.dromara.web.enterprise.deployment.DeploymentLeaseService.*;
import static org.dromara.web.enterprise.deployment.DeploymentEvidenceVerifier.*;
import static org.dromara.web.enterprise.deployment.DeploymentPackageService.*;
import static org.dromara.web.enterprise.deployment.ResourceReferenceService.*;

/** Java owns the registered receiving set. Attestations never commit model activity or permit a physical side effect. */
public final class ServingSetService {
    private final EnterpriseStore store;
    private final AiJson json;
    private final DeploymentLeaseService leases;
    private final ResourceReferenceService resources;
    private final DeploymentPackageService packages;
    private final DeploymentEvidenceVerifier evidence;
    public record Target(String nodeId,String incarnation,String keyId) {
        public NodeIdentity identity() {return new NodeIdentity(nodeId,incarnation);}
    }
    public record Member(Target target,String releaseId,String state,Resource resource) { }
    public record Snapshot(String environmentId,long epoch,String proxyIncarnation,String proxyKeyId,List<Member> members) {
        public Snapshot {members=List.copyOf(members);}
        public List<NodeIdentity> receivers() {return members.stream().filter(m->m.state().equals("SERVING")).map(m->m.target().identity()).sorted().toList();}
    }
    /** Immutable receipt of this event's original acceptance; replays are not a current readiness/side-effect permission. */
    public record Receipt(String eventId,boolean applied,boolean qualified,String reason) { }
    public record ReadyProof(String releaseId,String environmentId,long epoch,long fence,String proxyEventId,List<String> nodeEventIds,Instant expiresAt) {
        public ReadyProof {nodeEventIds=List.copyOf(nodeEventIds);}
    }
    /** Node facts permit the separately fenced physical proxy preparation, never business activity. */
    public record TargetReadyProof(long epoch,Instant expiresAt) { }
    public ServingSetService(EnterpriseStore store,AiJson json,DeploymentLeaseService leases,ResourceReferenceService resources,
                             DeploymentPackageService packages,DeploymentEvidenceVerifier evidence) {
        this.store=store;this.json=json;this.leases=leases;this.resources=resources;this.packages=packages;this.evidence=evidence;
    }

    /** Only trusted deployment topology provisions this independent proxy identity; rotation invalidates every old proof. */
    public Snapshot registerProxy(Lease lease,String incarnation,String keyId) {
        transaction();lockCatalog();requirePublishingAllowed(lease);leases.requireCurrent(lease);uuid(incarnation);identifier(keyId,"[A-Za-z0-9._-]{1,64}");
        if(!evidence.trustedProxyKey(keyId)) throw untrusted();
        var prior=store.jdbc().queryForList("select * from enterprise_ai_serving_set where environment_id=?",lease.environmentId());
        String fingerprint=evidence.proxyFingerprint(keyId);
        var proxy=proxy(lease.environmentId(),incarnation);resources.register(proxy,Kind.PROCESS,List.of());
        resources.add(proxy,new Owner(OwnerType.CANDIDATE,"proxy:"+incarnation+":"+lease.operationId(),lease.operationId()),ReferenceState.LIVE);
        if(prior.isEmpty()) store.jdbc().update("insert into enterprise_ai_serving_set(environment_id,proxy_incarnation,proxy_key_id,proxy_key_fingerprint) values (?,?::uuid,?,?)",lease.environmentId(),incarnation,keyId,fingerprint);
        else if(!incarnation.equals(prior.getFirst().get("proxy_incarnation").toString()) || !keyId.equals(prior.getFirst().get("proxy_key_id")) || !fingerprint.equals(prior.getFirst().get("proxy_key_fingerprint")))
            store.jdbc().update("update enterprise_ai_serving_set set proxy_incarnation=?::uuid,proxy_key_id=?,proxy_key_fingerprint=?,epoch=epoch+1,latest_observation_id=null where environment_id=?",incarnation,keyId,fingerprint,lease.environmentId());
        return snapshot(lease.environmentId());
    }

    /** Fix the complete configured replica plan and protect all process secrets/routes before any executor loads it. */
    public Snapshot stage(Lease lease,String releaseId,List<Target> requested) {
        transaction();lockCatalog();requirePublishingAllowed(lease);leases.requireCurrent(lease);Release release=owned(lease,releaseId);state(lease.environmentId());
        List<Target> targets=targets(requested);
        var environment=leases.lock(lease.environmentId());
        if(targets.size()!=EnterpriseStore.number(environment.get("serving_members"))) throw conflict("目标副本数量须与受控环境配置一致");
        String digest=evidence.contentDigest(Map.of("targets",targets));
        var prior=store.jdbc().queryForList("select target_digest from enterprise_ai_deployment_target_plan where release_id=?::uuid",releaseId);
        if(!prior.isEmpty()) {if(!digest.equals(prior.getFirst().get("target_digest"))) throw conflict("固定目标副本清单不能被缩减或替换");return snapshot(lease.environmentId());}
        for(Target target:targets) if(!member(lease.environmentId(),target.identity()).isEmpty()) throw conflict("节点实例已固定到另一发布尝试，替代进程须使用新实例标识");
        long live=store.jdbc().queryForObject("select count(*) from enterprise_ai_serving_member where environment_id=? and state<>'REMOVED'",Long.class,lease.environmentId());
        if(live+targets.size()>EnterpriseStore.number(environment.get("max_members")))
            throw new EnterpriseException("DEPLOYMENT_CAPACITY_UNAVAILABLE",409,"环境容量不足以并存旧进程排空和完整候选副本");
        var secrets=release.manifest().routes().stream().map(r->new SecretBinding(Long.parseLong(r.providerId()),Long.parseLong(r.credentialVersion()))).distinct().toList();
        for(Target target:targets) {
            Resource process=process(lease.environmentId(),target.identity());
            resources.register(process,Kind.PROCESS,secrets);
            for(var route:release.manifest().routes()) packages.bind(process,new Mapping(Long.parseLong(route.modelId()),Long.parseLong(route.revision())));
            resources.add(process,memberOwner(target.incarnation(),lease.operationId()),ReferenceState.LIVE);
            store.jdbc().update("insert into enterprise_ai_serving_member(environment_id,node_id,incarnation,resource_id,release_id,key_id,key_fingerprint) values (?,?,?::uuid,?,?::uuid,?,?)",
                lease.environmentId(),target.nodeId(),target.incarnation(),process.resourceId(),release.id(),target.keyId(),evidence.nodeFingerprint(target.keyId()));
        }
        store.jdbc().update("insert into enterprise_ai_deployment_target_plan(release_id,targets,target_digest) values (?::uuid,?::jsonb,?)",releaseId,json.write(targets),digest);
        return snapshot(lease.environmentId());
    }

    /** Fresh node proofs and the latest actual proxy target set are both required. The change demands another probe at the new epoch. */
    public Snapshot switchReceivers(Lease lease,String releaseId,VerifiedProxy actual) {
        transaction();lockCatalog();requirePublishingAllowed(lease);leases.requireCurrent(lease);Release release=owned(lease,releaseId);var snapshot=snapshot(lease.environmentId());
        requireNodes(lease,release,snapshot.epoch(),plan(releaseId));requireProxyTarget(lease,release,snapshot,actual);
        var targets=plan(releaseId);if(snapshot.receivers().equals(targets.stream().map(Target::identity).sorted().toList())) {
            return snapshot;
        }
        // One statement permits the same logical node's old incarnation to drain while its replacement becomes receiving.
        store.jdbc().update("""
            update enterprise_ai_serving_member set state=case when release_id=?::uuid then 'SERVING' else 'DRAINING' end
            where environment_id=? and (state='SERVING' or (release_id=?::uuid and state='QUARANTINED'))
            """,releaseId,lease.environmentId(),releaseId);
        return snapshot(lease.environmentId());
    }
    private void requireProxyTarget(Lease lease,Release release,Snapshot snapshot,VerifiedProxy actual) {
        if(actual==null)throw notReady("实际代理的完整目标接收清单尚未核实");
        var signed=actual.signed();var value=signed.payload();var stamp=value.stamp();var set=state(lease.environmentId());
        if(!release.id().equals(stamp.releaseId()) || current(lease,stamp,release,snapshot.epoch())!=null || !snapshot.proxyIncarnation().equals(value.proxyIncarnation())
            || !snapshot.proxyKeyId().equals(signed.keyId()) || !actual.keyFingerprint().equals(set.get("proxy_key_fingerprint"))
            || !evidence.trustedProxyKey(signed.keyId()) || !evidence.proxyFingerprint(signed.keyId()).equals(actual.keyFingerprint())
            || value.state()!=ObservedState.READY || !release.manifestDigest().equals(value.manifestDigest())
            || !plan(release.id()).stream().map(Target::identity).sorted().toList().equals(value.receivers())
            || !stamp.eventId().equals(Objects.toString(set.get("latest_observation_id"),null)))throw notReady("实际代理未按当前租约、集合版本和完整目标清单接收");
        var recorded=store.jdbc().queryForList("select content_digest,applied from enterprise_ai_deployment_observation where event_id=?::uuid and source_kind='PROXY' and release_id=?::uuid",stamp.eventId(),release.id());
        if(recorded.size()!=1 || !actual.digest().equals(recorded.getFirst().get("content_digest")) || !Boolean.TRUE.equals(recorded.getFirst().get("applied")))
            throw notReady("代理实际目标证据尚未成为当前已核实观察");
    }
    /** Remove new dispatch immediately, preserving the old process and all retained references for drain/reconciliation. */
    public Snapshot isolate(Lease lease,NodeIdentity member) {
        transaction();lockCatalog();leases.requireCurrent(lease);identity(member);
        int changed=store.jdbc().update("update enterprise_ai_serving_member set state='DRAINING' where environment_id=? and node_id=? and incarnation=?::uuid and state in ('QUARANTINED','SERVING')",
            lease.environmentId(),member.nodeId(),member.incarnation());
        if(changed==0 && member(lease.environmentId(),member).isEmpty()) throw notReady("节点实例未登记");
        return snapshot(lease.environmentId());
    }
    /** Only the separate resource deletion authority can confirm absence; health failure never frees capacity. */
    public Snapshot removeConfirmedAbsent(Lease lease,NodeIdentity member) {
        transaction();lockCatalog();leases.requireCurrent(lease);identity(member);
        var row=member(lease.environmentId(),member);if(row.isEmpty()) throw notReady("节点实例未登记");
        if("REMOVED".equals(row.get("state"))) return snapshot(lease.environmentId());
        Resource resource=process(lease.environmentId(),member);
        if(!"DRAINING".equals(row.get("state")) || !"DELETED".equals(store.jdbc().queryForObject("select state from enterprise_ai_deployment_resource where environment_id=? and resource_id=? and incarnation=?::uuid",String.class,resource.environmentId(),resource.resourceId(),resource.incarnation())))
            throw notReady("排空或具体资源缺失尚未核清");
        store.jdbc().update("update enterprise_ai_serving_member set state='REMOVED' where environment_id=? and node_id=? and incarnation=?::uuid",lease.environmentId(),member.nodeId(),member.incarnation());
        return snapshot(lease.environmentId());
    }

    public Receipt observe(Lease lease,VerifiedNode verified) {
        transaction();if(verified==null) throw AiJson.invalid();var signed=verified.signed();var value=signed.payload();var stamp=value.stamp();
        lockCatalog();lockEvent(stamp.eventId());leases.lock(stamp.environmentId());var replay=replay(stamp.eventId(),verified.digest());if(replay!=null) return replay;
        Release release=packages.get(stamp.releaseId());var set=state(stamp.environmentId());var member=member(stamp.environmentId(),new NodeIdentity(value.nodeId(),value.incarnation()));
        String rejection=current(lease,stamp,release,EnterpriseStore.number(set.get("epoch")));
        if(rejection==null && (member.isEmpty() || !stamp.releaseId().equals(member.get("release_id").toString()) || !signed.keyId().equals(member.get("key_id"))
            || !verified.keyFingerprint().equals(member.get("key_fingerprint")))) rejection="WRONG_MEMBER_IDENTITY";
        if(rejection==null && !Set.of("QUARANTINED","SERVING").contains(member.get("state"))) rejection="MEMBER_NOT_RECEIVING";
        if(rejection==null) rejection=older(stamp,member.get("latest_observation_id"));
        boolean applied=rejection==null;
        if(rejection==null && value.state()!=ObservedState.READY) rejection="STATE_UNREADY";
        if(rejection==null && (!release.manifestDigest().equals(value.manifestDigest()) || !evidence.routeDigests(release.manifest()).equals(value.routeDigests()))) rejection="PACKAGE_MISMATCH";
        Receipt receipt=save(stamp,"NODE",value.nodeId(),value.incarnation(),signed.keyId(),verified.keyFingerprint(),value,signed.signature(),verified.digest(),applied,rejection);
        // A fresh authentic failure or conflicting package supersedes old READY evidence rather than leaving it usable.
        if(applied) store.jdbc().update("update enterprise_ai_serving_member set latest_observation_id=?::uuid where environment_id=? and node_id=? and incarnation=?::uuid",
            stamp.eventId(),stamp.environmentId(),value.nodeId(),value.incarnation());
        return receipt;
    }
    public Receipt observe(Lease lease,VerifiedProxy verified) {
        transaction();if(verified==null) throw AiJson.invalid();var signed=verified.signed();var value=signed.payload();var stamp=value.stamp();
        lockCatalog();lockEvent(stamp.eventId());leases.lock(stamp.environmentId());var replay=replay(stamp.eventId(),verified.digest());if(replay!=null) return replay;
        Release release=packages.get(stamp.releaseId());var set=state(stamp.environmentId());Snapshot snapshot=snapshot(stamp.environmentId());
        String rejection=current(lease,stamp,release,snapshot.epoch());
        if(rejection==null && (!value.proxyIncarnation().equals(snapshot.proxyIncarnation()) || !signed.keyId().equals(snapshot.proxyKeyId())
            || !verified.keyFingerprint().equals(set.get("proxy_key_fingerprint")))) rejection="WRONG_PROXY_IDENTITY";
        if(rejection==null) rejection=older(stamp,set.get("latest_observation_id"));boolean applied=rejection==null;
        if(rejection==null && value.state()!=ObservedState.READY) rejection="STATE_UNREADY";
        if(rejection==null && (!release.manifestDigest().equals(value.manifestDigest()) || !value.receivers().equals(snapshot.receivers()))) rejection="RECEIVER_SET_MISMATCH";
        Receipt receipt=save(stamp,"PROXY",null,value.proxyIncarnation(),signed.keyId(),verified.keyFingerprint(),value,signed.signature(),verified.digest(),applied,rejection);
        if(applied) store.jdbc().update("update enterprise_ai_serving_set set latest_observation_id=?::uuid where environment_id=?",stamp.eventId(),stamp.environmentId());
        return receipt;
    }

    /** Called inside the final Java CAS transaction, holding the environment/epoch lock. It returns facts, never activity. */
    public TargetReadyProof requireTargetsReady(Lease lease,String releaseId) {
        transaction();lockCatalog();requirePublishingAllowed(lease);leases.requireCurrent(lease);Release release=owned(lease,releaseId);var snapshot=snapshot(lease.environmentId());
        var nodes=requireNodes(lease,release,snapshot.epoch(),plan(releaseId));
        return new TargetReadyProof(snapshot.epoch(),nodes.stream().map(row->EnterpriseStore.instant(row.get("expires_at"))).min(Comparator.naturalOrder()).orElseThrow());
    }
    /** Called inside the final Java CAS transaction, holding the environment/epoch lock. It returns facts, never activity. */
    public ReadyProof requireReady(Lease lease,String releaseId) {
        transaction();lockCatalog();requirePublishingAllowed(lease);leases.requireCurrent(lease);Release release=owned(lease,releaseId);var set=state(lease.environmentId());Snapshot snapshot=snapshot(lease.environmentId());
        var targets=plan(releaseId);if(!snapshot.receivers().equals(targets.stream().map(Target::identity).sorted().toList())) throw notReady("接收集合不包含全部固定目标副本");
        if(!evidence.trustedProxyKey(snapshot.proxyKeyId()) || !evidence.proxyFingerprint(snapshot.proxyKeyId()).equals(set.get("proxy_key_fingerprint"))) throw notReady("代理独立身份已改变，须重新登记和取证");
        var observations=requireNodes(lease,release,snapshot.epoch(),targets);
        var proxy=qualified(lease,release,snapshot.epoch(),set.get("latest_observation_id"));
        if(proxy==null) throw notReady("代理接收集合尚无当前有效的真实核对证据");
        observations.add(proxy);Instant expiry=observations.stream().map(r->EnterpriseStore.instant(r.get("expires_at"))).min(Comparator.naturalOrder()).orElseThrow();
        return new ReadyProof(releaseId,lease.environmentId(),snapshot.epoch(),lease.fence(),proxy.get("event_id").toString(),
            observations.stream().filter(r->"NODE".equals(r.get("source_kind"))).map(r->r.get("event_id").toString()).toList(),expiry);
    }
    public Snapshot snapshot(String environmentId) {
        transaction();leases.lock(environmentId);var set=state(environmentId);
        var members=store.jdbc().queryForList("select * from enterprise_ai_serving_member where environment_id=? order by node_id,incarnation",environmentId).stream()
            .map(row->new Member(new Target(row.get("node_id").toString(),row.get("incarnation").toString(),row.get("key_id").toString()),row.get("release_id").toString(),row.get("state").toString(),
                new Resource(environmentId,row.get("resource_id").toString(),row.get("incarnation").toString()))).toList();
        return new Snapshot(environmentId,EnterpriseStore.number(set.get("epoch")),set.get("proxy_incarnation").toString(),set.get("proxy_key_id").toString(),members);
    }
    public static Resource process(String environment,NodeIdentity identity) {return new Resource(environment,"process:"+identity.nodeId(),identity.incarnation());}
    public static Resource proxy(String environment,String incarnation) {return new Resource(environment,"proxy",incarnation);}
    public static Owner memberOwner(String incarnation,String operationId) {return new Owner(OwnerType.CANDIDATE,"member:"+incarnation,operationId);}

    private List<Map<String,Object>> requireNodes(Lease lease,Release release,long epoch,List<Target> targets) {
        var result=new ArrayList<Map<String,Object>>();
        for(var target:targets) {
            var member=member(lease.environmentId(),target.identity());
            if(member.isEmpty() || !release.id().equals(member.get("release_id").toString()) || !target.keyId().equals(member.get("key_id"))
                || !Set.of("QUARANTINED","SERVING").contains(member.get("state")) || !evidence.trustedNodeKey(target.keyId())
                || !evidence.nodeFingerprint(target.keyId()).equals(member.get("key_fingerprint"))) throw notReady("固定目标副本或独立身份尚未全部加载并核对");
            var observation=qualified(lease,release,epoch,member.get("latest_observation_id"));if(observation==null) throw notReady("副本证据缺失、过期或不属于当前租约和集合");result.add(observation);
        }
        return result;
    }
    private Map<String,Object> qualified(Lease lease,Release release,long epoch,Object event) {
        if(event==null) return null;
        var rows=store.jdbc().queryForList("""
            select * from enterprise_ai_deployment_observation where event_id=?::uuid and applied and qualified and environment_id=?
            and release_id=?::uuid and step_id=?::uuid and worker_id=? and fence=? and serving_set_epoch=? and expires_at>clock_timestamp()
            """,event.toString(),lease.environmentId(),release.id(),lease.stepId(),lease.workerId(),lease.fence(),epoch);
        return rows.isEmpty()?null:rows.getFirst();
    }
    private String current(Lease lease,Stamp stamp,Release release,long epoch) {
        if(!stamp.environmentId().equals(release.environmentId())) throw conflict("证据发布尝试与环境不一致");
        if(lease==null || !lease.environmentId().equals(stamp.environmentId()) || !lease.operationId().equals(release.operationId())
            || !lease.stepId().equals(stamp.stepId()) || !release.stepId().equals(stamp.stepId()) || !lease.workerId().equals(stamp.workerId()) || lease.fence()!=stamp.fence()) return "OLD_FENCE";
        try{leases.requireCurrent(lease);}catch(EnterpriseException failure){if(!"DEPLOYMENT_FENCE_STALE".equals(failure.code())) throw failure;return "OLD_FENCE";}
        if(!"REGISTERED".equals(release.state())) return "RELEASE_NOT_REGISTERED";
        if(stamp.servingSetEpoch()!=epoch) return "OLD_EPOCH";
        Instant now=now();if(instant(stamp.observedAt()).isAfter(now.plusSeconds(2))) return "FUTURE_EVIDENCE";
        if(!instant(stamp.expiresAt()).isAfter(now)) return "EXPIRED_EVIDENCE";return null;
    }
    private String older(Stamp stamp,Object latest) {
        if(latest==null) return null;
        Instant prior=EnterpriseStore.instant(store.jdbc().queryForObject("select observed_at from enterprise_ai_deployment_observation where event_id=?::uuid",java.sql.Timestamp.class,latest.toString()));
        return !instant(stamp.observedAt()).isAfter(prior)?"OUT_OF_ORDER":null;
    }
    private Receipt save(Stamp stamp,String kind,String node,String incarnation,String key,String fingerprint,Object payload,String signature,String digest,boolean applied,String rejection) {
        boolean qualified=rejection==null;String reason=qualified?"CURRENT_MATCH":rejection;
        store.jdbc().update("""
            insert into enterprise_ai_deployment_observation(event_id,environment_id,release_id,source_kind,node_id,incarnation,key_id,key_fingerprint,step_id,worker_id,
                fence,serving_set_epoch,observed_at,expires_at,payload,signature,content_digest,applied,qualified,reason)
            values (?::uuid,?,?::uuid,?,?,?::uuid,?,?,?::uuid,?,?,?,?::timestamptz,?::timestamptz,?::jsonb,?,?,?,?,?)
            """,stamp.eventId(),stamp.environmentId(),stamp.releaseId(),kind,node,incarnation,key,fingerprint,stamp.stepId(),stamp.workerId(),stamp.fence(),stamp.servingSetEpoch(),
            stamp.observedAt(),stamp.expiresAt(),json.write(payload),signature,digest,applied,qualified,reason);
        return new Receipt(stamp.eventId(),applied,qualified,reason);
    }
    private Receipt replay(String event,String digest) {
        var rows=store.jdbc().queryForList("select * from enterprise_ai_deployment_observation where event_id=?::uuid",event);if(rows.isEmpty()) return null;var row=rows.getFirst();
        if(!digest.equals(row.get("content_digest"))) throw new EnterpriseException("DEPLOYMENT_EVENT_CONFLICT",409,"同一证据事件不能携带不同内容或身份");
        return new Receipt(event,Boolean.TRUE.equals(row.get("applied")),Boolean.TRUE.equals(row.get("qualified")),row.get("reason").toString());
    }
    private Release owned(Lease lease,String id) {
        Release release=packages.get(id);if(!"REGISTERED".equals(release.state()) || !lease.environmentId().equals(release.environmentId())
            || !lease.operationId().equals(release.operationId()) || !lease.stepId().equals(release.stepId())) throw conflict("部署步骤须属于本租约登记的固定发布尝试");
        var desired=store.jdbc().queryForList("select release_id from enterprise_ai_deployment_desired where environment_id=?",lease.environmentId());
        if(desired.size()!=1 || !id.equals(desired.getFirst().get("release_id").toString()))
            throw new EnterpriseException("DEPLOYMENT_DESIRED_CHANGED",409,"发布尝试已被更新的登记意图替代，须按当前意图核对");return release;
    }
    private List<Target> plan(String id) {
        var rows=store.jdbc().queryForList("select targets::text as targets from enterprise_ai_deployment_target_plan where release_id=?::uuid",id);
        if(rows.isEmpty()) throw notReady("完整固定目标副本清单尚未登记");return Arrays.asList(json.read(rows.getFirst().get("targets").toString(),Target[].class));
    }
    private List<Target> targets(List<Target> source) {
        if(source==null || source.isEmpty() || source.size()>64 || source.stream().anyMatch(Objects::isNull)) throw AiJson.invalid();var result=source.stream().sorted(Comparator.comparing(Target::nodeId).thenComparing(Target::incarnation)).toList();
        for(var target:result){identity(target.identity());identifier(target.keyId(),"[A-Za-z0-9._-]{1,64}");if(!evidence.trustedNodeKey(target.keyId())) throw untrusted();}
        if(result.stream().map(Target::nodeId).distinct().count()!=result.size()) throw AiJson.invalid();return result;
    }
    private Map<String,Object> state(String environment) {
        var rows=store.jdbc().queryForList("select * from enterprise_ai_serving_set where environment_id=? for update",environment);
        if(rows.isEmpty()) throw notReady("环境入口服务身份尚未登记");return rows.getFirst();
    }
    private Map<String,Object> member(String environment,NodeIdentity identity) {
        var rows=store.jdbc().queryForList("select * from enterprise_ai_serving_member where environment_id=? and node_id=? and incarnation=?::uuid",environment,identity.nodeId(),identity.incarnation());return rows.isEmpty()?Map.of():rows.getFirst();
    }
    private Instant now() {return EnterpriseStore.instant(store.jdbc().queryForObject("select clock_timestamp()",java.sql.Timestamp.class));}
    private void lockCatalog() {store.lockInstance();store.jdbc().queryForObject("select catalog_version from enterprise_ai_control_state where instance_id=1 for update",Long.class);}
    private void lockEvent(String eventId) {store.jdbc().queryForObject("select pg_advisory_xact_lock(hashtextextended(?::text,0))",Object.class,eventId);}
    private void requirePublishingAllowed(Lease lease) {
        if(lease==null) throw stale();
        var rows=store.jdbc().queryForList("select state,cancel_requested from enterprise_ai_operation where id=?::uuid for update",lease.operationId());
        if(rows.isEmpty() || Boolean.TRUE.equals(rows.getFirst().get("cancel_requested")) || Set.of("SUCCEEDED","FAILED","CANCELLED").contains(rows.getFirst().get("state")))
            throw new EnterpriseException("DEPLOYMENT_OPERATION_NOT_APPLICABLE",409,"已取消或结束的操作不能新增候选副本或推进接收集合");
    }
    private static EnterpriseException notReady(String message) {return new EnterpriseException("SERVING_SET_NOT_READY",409,message);}
    private static EnterpriseException untrusted() {return new EnterpriseException("DEPLOYMENT_IDENTITY_UNTRUSTED",403,"服务身份未在受控部署配置中授权");}
}
