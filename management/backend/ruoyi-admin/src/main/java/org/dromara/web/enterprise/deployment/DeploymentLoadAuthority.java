package org.dromara.web.enterprise.deployment;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.AiJson;
import org.dromara.web.enterprise.credential.CredentialMetadataRepository;
import java.util.*;
import static org.dromara.web.enterprise.deployment.DeploymentLeaseService.*;
import static org.dromara.web.enterprise.deployment.DeploymentServiceIdentity.Principal;

/** A private typed capability for the host loader. Serialized lease fields alone never authorize secret consumption or execution. */
public final class DeploymentLoadAuthority {
    private final EnterpriseStore store;private final AiJson json;private final DeploymentServiceIdentity identities;
    private final DeploymentLeaseService leases;private final DeploymentPackageService packages;private final CredentialMetadataRepository secrets;
    private final ResourceReferenceService resources;
    public static final class Grant {
        private final DeploymentLoadAuthority owner;private final Principal principal;
        private final Lease lease;private final DeploymentPackageService.Release release;private final ServingSetService.Target target;private final long desiredVersion;
        private Grant(DeploymentLoadAuthority owner,Principal principal,Lease lease,DeploymentPackageService.Release release,ServingSetService.Target target,long version) {
            this.owner=owner;this.principal=principal;this.lease=lease;this.release=release;this.target=target;this.desiredVersion=version;
        }
        public Lease lease(){return lease;}public DeploymentPackageService.Release release(){return release;}public ServingSetService.Target target(){return target;}
        /** Called while the physical executor mutex is held, immediately before every new physical action. */
        public Lease requireCurrent(){return owner.revalidate(this);}
        public void bindExecutor(String executorId){owner.store.tx(()-> {requireCurrent();owner.resources.bindExecutor(ServingSetService.process(lease.environmentId(),target.identity()),executorId);return null;});}
        @Override public String toString(){return "DeploymentLoadGrant[releaseId="+release.id()+",incarnation="+target.incarnation()+"]";}
    }
    public DeploymentLoadAuthority(EnterpriseStore store,AiJson json,DeploymentServiceIdentity identities,DeploymentLeaseService leases,
        DeploymentPackageService packages,CredentialMetadataRepository secrets,ResourceReferenceService resources) {
        this.store=store;this.json=json;this.identities=identities;this.leases=leases;this.packages=packages;this.secrets=secrets;this.resources=resources;
    }
    public Grant authorize(Principal principal,String leaseId,long fence,String releaseId,ServingSetService.Target target) {
        if(principal==null || target==null || fence<1) throw AiJson.invalid();
        return store.tx(()->read(principal,leaseId,fence,releaseId,target));
    }
    private Lease revalidate(Grant grant) {
        return store.tx(()-> {
            Grant current=read(grant.principal,grant.lease.id(),grant.lease.fence(),grant.release.id(),grant.target);
            if(current.desiredVersion!=grant.desiredVersion || !current.release.manifestDigest().equals(grant.release.manifestDigest())) throw changed();
            return current.lease;
        });
    }
    private Grant read(Principal principal,String leaseId,long fence,String releaseId,ServingSetService.Target target) {
        Lease lease=leases.get(AiJson.uuid(leaseId).toString());identities.require(principal,lease.environmentId());
        var owners=store.jdbc().queryForList("select identity_id from enterprise_ai_deployment_service_claim where claim_id=?::uuid",lease.id());
        if(fence!=lease.fence() || !principal.workerId().equals(lease.workerId()) || owners.size()!=1 || !principal.id().equals(owners.getFirst().get("identity_id"))) throw stale();
        store.lockInstance();store.jdbc().queryForObject("select catalog_version from enterprise_ai_control_state where instance_id=1 for update",Long.class);
        var operation=store.jdbc().queryForList("select state,cancel_requested from enterprise_ai_operation where id=?::uuid for update",lease.operationId()).getFirst();
        if(Boolean.TRUE.equals(operation.get("cancel_requested")) || Set.of("SUCCEEDED","FAILED","CANCELLED").contains(operation.get("state")))
            throw new EnterpriseException("DEPLOYMENT_OPERATION_NOT_APPLICABLE",409,"已取消或结束的操作不能加载新副本");
        leases.requireCurrent(lease);var release=packages.get(AiJson.uuid(releaseId).toString());
        if(!"REGISTERED".equals(release.state()) || !lease.environmentId().equals(release.environmentId())
            || !lease.operationId().equals(release.operationId()) || !lease.stepId().equals(release.stepId())) throw stale();
        var desired=store.jdbc().queryForList("select release_id,version from enterprise_ai_deployment_desired where environment_id=?",lease.environmentId());
        if(desired.size()!=1 || !release.id().equals(desired.getFirst().get("release_id").toString())) throw changed();
        var plans=store.jdbc().queryForList("select targets::text as targets from enterprise_ai_deployment_target_plan where release_id=?::uuid",release.id());
        if(plans.size()!=1 || !Arrays.asList(json.read(plans.getFirst().get("targets").toString(),ServingSetService.Target[].class)).contains(target)) throw stale();
        var members=store.jdbc().queryForList("""
            select m.state,r.state resource_state from enterprise_ai_serving_member m join enterprise_ai_deployment_resource r
            on r.environment_id=m.environment_id and r.resource_id=m.resource_id and r.incarnation=m.incarnation
            where m.environment_id=? and m.node_id=? and m.incarnation=?::uuid and m.release_id=?::uuid and m.key_id=?
            """,lease.environmentId(),target.nodeId(),target.incarnation(),release.id(),target.keyId());
        if(members.size()!=1 || !Set.of("QUARANTINED","SERVING").contains(members.getFirst().get("state")) || !"PRESENT".equals(members.getFirst().get("resource_state"))) throw stale();
        for(var route:release.manifest().routes()) secrets.requireMappingReference(Long.parseLong(route.providerId()),Long.parseLong(route.credentialVersion()));
        return new Grant(this,principal,lease,release,target,EnterpriseStore.number(desired.getFirst().get("version")));
    }
    private static EnterpriseException changed(){return new EnterpriseException("DEPLOYMENT_DESIRED_CHANGED",409,"当前部署意图已变化，固定加载许可失效");}
}
