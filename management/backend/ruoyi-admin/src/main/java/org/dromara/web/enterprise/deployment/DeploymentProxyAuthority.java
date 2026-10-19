package org.dromara.web.enterprise.deployment;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.AiJson;
import java.time.Instant;
import java.util.*;
import static org.dromara.web.enterprise.deployment.DeploymentServiceIdentity.Principal;

/** Private complete-target capability for the single-host receiving proxy. No caller supplies destinations, configuration or clocks. */
public final class DeploymentProxyAuthority {
    private final EnterpriseStore store;private final AiJson json;private final DeploymentLoadAuthority nodes;
    private final ServingSetService serving;private final DeploymentEvidenceVerifier verifier;
    private final ResourceReferenceService resources;
    public static final class Grant {
        private final DeploymentProxyAuthority owner;private final Principal principal;private final List<DeploymentLoadAuthority.Grant> nodes;
        private final ServingSetService.Snapshot snapshot;private final String keyFingerprint;
        private Grant(DeploymentProxyAuthority owner,Principal principal,List<DeploymentLoadAuthority.Grant> nodes,ServingSetService.Snapshot snapshot,String fingerprint) {
            this.owner=owner;this.principal=principal;this.nodes=List.copyOf(nodes);this.snapshot=snapshot;this.keyFingerprint=fingerprint;
        }
        public DeploymentLeaseService.Lease lease(){return nodes.getFirst().lease();}
        public DeploymentPackageService.Release release(){return nodes.getFirst().release();}
        public List<DeploymentLoadAuthority.Grant> nodes(){return nodes;}
        public long epoch(){return snapshot.epoch();}public String incarnation(){return snapshot.proxyIncarnation();}public String keyId(){return snapshot.proxyKeyId();}
        public DeploymentLeaseService.Lease requireCurrent(){return owner.revalidate(this);}
        public void bindExecutor(String executorId){owner.store.tx(()-> {requireCurrent();owner.resources.bindExecutor(ServingSetService.proxy(lease().environmentId(),incarnation()),executorId);return null;});}
        /** Recheck all persisted current node proofs before every physical receiving-set effect. */
        public Instant requireTargetsReady(){return owner.ready(this);}
        @Override public String toString(){return "DeploymentProxyGrant[releaseId="+release().id()+",incarnation="+incarnation()+",epoch="+epoch()+"]";}
    }
    public DeploymentProxyAuthority(EnterpriseStore store,AiJson json,DeploymentLoadAuthority nodes,ServingSetService serving,DeploymentEvidenceVerifier verifier,ResourceReferenceService resources) {
        this.store=store;this.json=json;this.nodes=nodes;this.serving=serving;this.verifier=verifier;this.resources=resources;
    }
    public Grant authorize(Principal principal,String leaseId,long fence,String releaseId) {
        if(principal==null || fence<1)throw AiJson.invalid();return store.tx(()->read(principal,leaseId,fence,releaseId));
    }
    private Grant read(Principal principal,String leaseId,long fence,String releaseId) {
        AiJson.uuid(releaseId);var plans=store.jdbc().queryForList("select targets::text targets from enterprise_ai_deployment_target_plan where release_id=?::uuid",releaseId);
        if(plans.size()!=1)throw DeploymentLeaseService.stale();var targets=Arrays.asList(json.read(plans.getFirst().get("targets").toString(),ServingSetService.Target[].class));
        if(targets.isEmpty())throw DeploymentLeaseService.stale();
        var grants=targets.stream().map(target->nodes.authorize(principal,leaseId,fence,releaseId,target)).toList();var snapshot=serving.snapshot(grants.getFirst().lease().environmentId());
        var fingerprint=store.jdbc().queryForObject("select proxy_key_fingerprint from enterprise_ai_serving_set where environment_id=?",String.class,snapshot.environmentId());
        if(!verifier.trustedProxyKey(snapshot.proxyKeyId()) || !verifier.proxyFingerprint(snapshot.proxyKeyId()).equals(fingerprint))throw changed();
        if(!Boolean.TRUE.equals(store.jdbc().queryForObject("""
            select exists(select 1 from enterprise_ai_deployment_resource r where r.environment_id=? and r.resource_id='proxy' and r.incarnation=?::uuid
                and r.kind='PROCESS' and r.state='PRESENT' and exists(select 1 from enterprise_ai_resource_reference f
                    where f.environment_id=r.environment_id and f.resource_id=r.resource_id and f.incarnation=r.incarnation and f.owner_type='CANDIDATE' and f.state<>'RELEASED'))
            """,Boolean.class,snapshot.environmentId(),snapshot.proxyIncarnation())))throw changed();
        return new Grant(this,principal,grants,snapshot,fingerprint);
    }
    private DeploymentLeaseService.Lease revalidate(Grant grant) {
        return store.tx(()-> {
            grant.nodes.forEach(DeploymentLoadAuthority.Grant::requireCurrent);
            var current=read(grant.principal,grant.lease().id(),grant.lease().fence(),grant.release().id());
            if(current.epoch()!=grant.epoch() || !current.incarnation().equals(grant.incarnation()) || !current.keyId().equals(grant.keyId()) || !current.keyFingerprint.equals(grant.keyFingerprint))throw changed();
            return current.nodes.getFirst().requireCurrent();
        });
    }
    private Instant ready(Grant grant) {
        return store.tx(()-> {var lease=grant.requireCurrent();var proof=serving.requireTargetsReady(lease,grant.release().id());if(proof.epoch()!=grant.epoch())throw changed();return proof.expiresAt();});
    }
    private static EnterpriseException changed(){return new EnterpriseException("DEPLOYMENT_PROXY_CHANGED",409,"当前代理身份、目标或集合版本已变化，固定代理许可失效");}
}
