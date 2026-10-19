package org.dromara.web.enterprise.deployment;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.AiJson;
import java.util.*;
import static org.dromara.web.enterprise.deployment.DeploymentLeaseService.*;
import static org.dromara.web.enterprise.deployment.DeploymentEvidenceVerifier.*;
import static org.dromara.web.enterprise.deployment.DeploymentPackageService.*;
import static org.dromara.web.enterprise.deployment.DeploymentServiceIdentity.Principal;

/** D01-D05 orchestration. Files/crypto are checked without PG locks; authority and observations use short transactions. */
public final class DeploymentCoordinatorService {
    private final EnterpriseStore store;private final AiJson json;private final DeploymentServiceIdentity identities;
    private final DeploymentLeaseService leases;private final DeploymentPackageService packages;private final ServingSetService serving;
    private final SignedArtifactStore artifacts;private final DeploymentEvidenceVerifier evidence;
    public record ClaimsRequest(String workerId,String environmentId) { }
    public record Claim(Lease lease,String releaseId,String desiredDigest,String manifestRef,long desiredVersion,ServingSetService.Snapshot servingSet) { }
    public record RenewRequest(String leaseId,long fence,long expectedSequence) { }
    public record ObservationRequest(String leaseId,SignedNode evidence) { }
    public record ReconcileRequest(String leaseId,long fence,SignedProxy evidence) { }
    public record Step(String id,String action,List<ServingSetService.Target> targets) {public Step{targets=List.copyOf(targets);}}
    public record Projection(String releaseId,String environmentId,String operationId,String state,String manifestRef,String manifestDigest,
                             boolean currentDesired,SignedArtifactStore.SignedManifest artifact,List<Step> steps,List<Map<String,Object>> observations,
                             ServingSetService.Snapshot servingSet) {public Projection{steps=List.copyOf(steps);observations=List.copyOf(observations);}}
    public record Reconciliation(ServingSetService.Receipt receipt,ServingSetService.Snapshot servingSet,ServingSetService.ReadyProof readyProof,String readinessReason) { }
    public DeploymentCoordinatorService(EnterpriseStore store,AiJson json,DeploymentServiceIdentity identities,DeploymentLeaseService leases,
        DeploymentPackageService packages,ServingSetService serving,SignedArtifactStore artifacts,DeploymentEvidenceVerifier evidence) {
        this.store=store;this.json=json;this.identities=identities;this.leases=leases;this.packages=packages;this.serving=serving;this.artifacts=artifacts;this.evidence=evidence;
    }
    public Optional<Claim> claim(Principal principal,ClaimsRequest request) {
        if(request==null || !principal.workerId().equals(request.workerId())) throw workerDenied();
        return store.tx(()-> {
            identities.require(principal,request.environmentId());lockCatalog();
            var desired=desired(request.environmentId());if(desired.isEmpty()) return Optional.empty();Release release=packages.get(desired.get("release_id").toString());
            var operation=store.jdbc().queryForList("select state,cancel_requested from enterprise_ai_operation where id=?::uuid for update",release.operationId()).getFirst();
            var environment=leases.lock(request.environmentId());var currentDesired=desired(request.environmentId());
            if(!release.id().equals(Objects.toString(currentDesired.get("release_id"),null)) || !desired.get("version").equals(currentDesired.get("version"))) return Optional.empty();
            if(Boolean.TRUE.equals(operation.get("cancel_requested")) || Set.of("SUCCEEDED","FAILED","CANCELLED").contains(operation.get("state"))) return Optional.empty();
            if(targets(release.id()).isEmpty()) return Optional.empty();
            var claim=leases.claim(request.environmentId(),release.operationId(),principal.workerId(),release.stepId());if(claim.isEmpty()) return Optional.empty();Lease lease=claim.get();
            var owner=store.jdbc().queryForList("select identity_id from enterprise_ai_deployment_service_claim where claim_id=?::uuid",lease.id());
            if(!owner.isEmpty() && !principal.id().equals(owner.getFirst().get("identity_id"))) throw workerDenied();
            if(owner.isEmpty()) {
                if(lease.id().equals(Objects.toString(environment.get("current_claim_id"),null))) return Optional.empty(); // a live Java builder lease is not adopted
                store.jdbc().update("insert into enterprise_ai_deployment_service_claim(claim_id,identity_id) values (?::uuid,?)",lease.id(),principal.id());
            }
            return Optional.of(new Claim(lease,release.id(),release.manifestDigest(),release.artifactRef(),EnterpriseStore.number(desired.get("version")),serving.snapshot(request.environmentId())));
        });
    }
    public Lease renew(Principal principal,String operationId,RenewRequest request) {
        if(request==null || request.fence()<1 || request.expectedSequence()<1) throw AiJson.invalid();uuid(operationId);uuid(request.leaseId());
        return store.tx(()-> {Lease lease=ownedLease(principal,request.leaseId());if(!operationId.equals(lease.operationId()) || request.fence()!=lease.fence()) throw stale();
            return leases.renew(new Lease(lease.id(),lease.environmentId(),lease.operationId(),lease.workerId(),lease.stepId(),lease.fence(),request.expectedSequence(),lease.until()));});
    }
    public Projection get(Principal principal,String releaseId) {
        uuid(releaseId);
        Release release=store.tx(()-> {Release current=packages.get(releaseId);identities.require(principal,current.environmentId());return current;});
        if(!"REGISTERED".equals(release.state())) throw conflict("发布制品尚未登记");
        var artifact=artifacts.read(new SignedArtifactStore.ArtifactRef(release.id(),release.manifestDigest()));
        return store.tx(()-> {
            identities.require(principal,release.environmentId());leases.lock(release.environmentId());var desired=desired(release.environmentId());
            var target=targets(releaseId);var steps=List.of(new Step(release.stepId(),"LOAD_FIXED_PACKAGE",target),new Step(release.stepId(),"RECONCILE_RECEIVING_SET",target));
            var observations=store.jdbc().queryForList("select event_id,source_kind,node_id,incarnation,key_id,key_fingerprint,fence,serving_set_epoch,payload,signature,content_digest,applied,qualified,reason,received_at from enterprise_ai_deployment_observation where release_id=?::uuid order by received_at,event_id",releaseId).stream().map(row-> {
                var result=new LinkedHashMap<String,Object>(row);result.put("payload",json.read(row.get("payload").toString(),Map.class));return (Map<String,Object>)result;
            }).toList();
            return new Projection(releaseId,release.environmentId(),release.operationId(),release.state(),release.artifactRef(),release.manifestDigest(),releaseId.equals(Objects.toString(desired.get("release_id"),null)),artifact,steps,observations,serving.snapshot(release.environmentId()));
        });
    }
    public ServingSetService.Receipt observe(Principal principal,String releaseId,ObservationRequest request) {
        uuid(releaseId);if(request==null || request.evidence()==null || request.evidence().payload()==null || request.evidence().payload().stamp()==null
            || !releaseId.equals(request.evidence().payload().stamp().releaseId())) throw AiJson.invalid();
        var verified=evidence.verify(request.evidence());
        return store.tx(()-> {Lease lease=ownedLease(principal,request.leaseId());identities.require(principal,request.evidence().payload().stamp().environmentId());
            if(!principal.workerId().equals(request.evidence().payload().stamp().workerId())
                || !lease.environmentId().equals(request.evidence().payload().stamp().environmentId())) throw workerDenied();return serving.observe(lease,verified);});
    }
    /** Record the actual proxy query first. Both current node proofs and the latest exact proxy target set gate advancement. */
    public Reconciliation reconcile(Principal principal,String releaseId,ReconcileRequest request) {
        uuid(releaseId);if(request==null || request.fence()<1 || request.evidence()==null || request.evidence().payload()==null || request.evidence().payload().stamp()==null
            || !releaseId.equals(request.evidence().payload().stamp().releaseId())) throw AiJson.invalid();
        var verified=evidence.verify(request.evidence());
        return store.tx(()-> {
            Lease lease=ownedLease(principal,request.leaseId());identities.require(principal,request.evidence().payload().stamp().environmentId());
            if(request.fence()!=lease.fence() || request.evidence().payload().stamp().fence()!=lease.fence()) throw stale();
            if(!principal.workerId().equals(request.evidence().payload().stamp().workerId())
                || !lease.environmentId().equals(request.evidence().payload().stamp().environmentId())) throw workerDenied();lockCatalog();
            // Observe acquires event before environment, matching D04. Prelocking the environment can deadlock on a shared event.
            store.jdbc().queryForList("select id from enterprise_ai_operation where id=?::uuid for update",lease.operationId());
            var receipt=serving.observe(lease,verified);leases.requireCurrent(lease);
            var desired=desired(lease.environmentId());if(!releaseId.equals(Objects.toString(desired.get("release_id"),null))) throw conflict("旧发布尝试已被新的登记意图替代");
            String reason=null;ServingSetService.ReadyProof proof=null;
            try{serving.switchReceivers(lease,releaseId,verified);proof=serving.requireReady(lease,releaseId);}
            catch(EnterpriseException failure){if(!Set.of("SERVING_SET_NOT_READY","DEPLOYMENT_OPERATION_NOT_APPLICABLE").contains(failure.code())) throw failure;reason=failure.code();}
            return new Reconciliation(receipt,serving.snapshot(lease.environmentId()),proof,reason);
        });
    }
    private Lease ownedLease(Principal principal,String id) {
        uuid(id);Lease lease=leases.get(id);identities.require(principal,lease.environmentId());
        var owner=store.jdbc().queryForList("select identity_id from enterprise_ai_deployment_service_claim where claim_id=?::uuid",id);
        if(!principal.workerId().equals(lease.workerId()) || owner.size()!=1 || !principal.id().equals(owner.getFirst().get("identity_id"))) throw workerDenied();return lease;
    }
    private Map<String,Object> desired(String environment) {var rows=store.jdbc().queryForList("select * from enterprise_ai_deployment_desired where environment_id=?",environment);return rows.isEmpty()?Map.of():rows.getFirst();}
    private List<ServingSetService.Target> targets(String release) {var rows=store.jdbc().queryForList("select targets::text as targets from enterprise_ai_deployment_target_plan where release_id=?::uuid",release);return rows.isEmpty()?List.of():Arrays.asList(json.read(rows.getFirst().get("targets").toString(),ServingSetService.Target[].class));}
    private void lockCatalog(){store.lockInstance();store.jdbc().queryForObject("select catalog_version from enterprise_ai_control_state where instance_id=1 for update",Long.class);}
    private static EnterpriseException workerDenied(){return new EnterpriseException("SERVICE_WORKER_DENIED",403,"服务身份不能冒用另一工作者或部署租约");}
}
