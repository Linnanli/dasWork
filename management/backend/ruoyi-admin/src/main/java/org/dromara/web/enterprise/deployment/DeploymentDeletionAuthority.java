package org.dromara.web.enterprise.deployment;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.AiJson;
import static org.dromara.web.enterprise.deployment.ResourceReferenceService.*;
import static org.dromara.web.enterprise.deployment.DeploymentLeaseService.*;
import static org.dromara.web.enterprise.deployment.DeploymentServiceIdentity.Principal;

/** Exact drained-node or historical non-current proxy deletion capability. No caller container ID or absence assertion is accepted. */
public final class DeploymentDeletionAuthority {
    private final EnterpriseStore store;private final DeploymentServiceIdentity identities;private final DeploymentLeaseService leases;
    private final ResourceReferenceService resources;private final DeploymentPackageService packages;private final ServingSetService serving;
    public static final class Grant {
        private final DeploymentDeletionAuthority owner;private final Principal principal;private final Lease lease;
        private DeletePermit permit;private final ServingSetService.Target target;private final DeploymentPackageService.Release release;
        private Grant(DeploymentDeletionAuthority owner,Principal principal,Lease lease,DeletePermit permit,ServingSetService.Target target,DeploymentPackageService.Release release) {
            this.owner=owner;this.principal=principal;this.lease=lease;this.permit=permit;this.target=target;this.release=release;
        }
        public Lease lease(){return lease;}public DeletePermit permit(){return permit;}public boolean proxy(){return target==null;}
        public ServingSetService.Target target(){if(proxy())throw new IllegalStateException("Proxy deletion has no node target");return target;}
        public DeploymentPackageService.Release release(){if(proxy())throw new IllegalStateException("Proxy deletion has no model package");return release;}
        public void requireExecutor(String executorId){owner.store.tx(()-> {owner.current(this);owner.resources.requireExecutor(permit.resource(),executorId);return null;});}
        /** Commit the irrevocable gate while the executor's environment mutex excludes all host writers. */
        public void begin(){owner.store.tx(()-> {owner.validate(this,false);if(permit.state()==CleanupState.RESERVED)permit=owner.resources.begin(permit,owner.leases.get(lease.id()));return null;});}
        public Lease requireCurrent(){return owner.validate(this,false);}
        public Lease requireEffect(){return owner.validate(this,true);}
        public void unknown(){owner.store.tx(()-> {owner.current(this);permit=owner.resources.unknown(permit,owner.leases.get(lease.id()));return null;});}
        /** Called only by the host executor after its own immutable exact-instance absence readback. */
        public void confirmed(){owner.store.tx(()-> {owner.current(this);var current=owner.leases.get(lease.id());
            if(permit.state()!=CleanupState.CONFIRMED){owner.resources.requireDeletion(permit,current,false);owner.resources.confirmAbsent(permit,current);}
            if(!proxy())owner.serving.removeConfirmedAbsent(current,target.identity());return null;});}
        @Override public String toString(){return "DeploymentDeletionGrant[cleanupId="+permit.id()+",resource="+permit.resource()+"]";}
    }
    public DeploymentDeletionAuthority(EnterpriseStore store,DeploymentServiceIdentity identities,DeploymentLeaseService leases,
        ResourceReferenceService resources,DeploymentPackageService packages,ServingSetService serving) {
        this.store=store;this.identities=identities;this.leases=leases;this.resources=resources;this.packages=packages;this.serving=serving;
    }
    public Grant authorize(Principal principal,String leaseId,long fence,Resource resource,String stepId) {
        if(principal==null || resource==null || fence<1)throw AiJson.invalid();AiJson.uuid(stepId);
        return store.tx(()-> {
            var lease=leases.get(AiJson.uuid(leaseId).toString());service(principal,lease);
            if(fence!=lease.fence() || !resource.environmentId().equals(lease.environmentId()))throw stale();
            store.lockInstance();store.jdbc().queryForObject("select catalog_version from enterprise_ai_control_state where instance_id=1 for update",Long.class);leases.requireCurrent(lease);
            if("proxy".equals(resource.resourceId())) {
                requireRetiredProxy(resource);var permit=resources.reserve(resource,lease,stepId);
                if(permit.state()==CleanupState.SKIPPED_REFERENCED || permit.state()==CleanupState.SUPERSEDED)throw stale();
                return new Grant(this,principal,lease,permit,null,null);
            }
            var members=store.jdbc().queryForList("""
                select m.* from enterprise_ai_serving_member m join enterprise_ai_deployment_resource r using(environment_id,resource_id,incarnation)
                where m.environment_id=? and m.resource_id=? and m.incarnation=?::uuid and r.kind='PROCESS' and m.state in ('DRAINING','REMOVED')
                    and exists(select 1 from enterprise_ai_resource_executor x where x.environment_id=r.environment_id and x.resource_id=r.resource_id and x.incarnation=r.incarnation)
                """,resource.environmentId(),resource.resourceId(),resource.incarnation());
            if(members.size()!=1)throw new EnterpriseException("DEPLOYMENT_DELETE_TARGET_DENIED",409,"只允许核对已隔离排空的具体节点资源");
            var row=members.getFirst();var target=new ServingSetService.Target(row.get("node_id").toString(),resource.incarnation(),row.get("key_id").toString());
            var release=packages.get(row.get("release_id").toString());var permit=resources.reserve(resource,lease,stepId);
            if(permit.state()==CleanupState.SKIPPED_REFERENCED || permit.state()==CleanupState.SUPERSEDED)throw stale();
            return new Grant(this,principal,lease,permit,target,release);
        });
    }
    /** Historical topology is necessary, never sufficient: reserve still rejects every live/UNKNOWN owner. */
    private void requireRetiredProxy(Resource resource) {
        if(!Boolean.TRUE.equals(store.jdbc().queryForObject("""
            select exists(select 1 from enterprise_ai_deployment_resource r
                join enterprise_ai_resource_executor x using(environment_id,resource_id,incarnation)
                where r.environment_id=? and r.resource_id='proxy' and r.incarnation=?::uuid and r.kind='PROCESS'
                and exists(select 1 from enterprise_ai_serving_set s where s.environment_id=r.environment_id and s.proxy_incarnation<>r.incarnation)
                and exists(select 1 from enterprise_ai_serving_set_history h where h.environment_id=r.environment_id and h.proxy_incarnation=r.incarnation)
                and not exists(select 1 from enterprise_ai_resource_secret b where b.environment_id=r.environment_id and b.resource_id=r.resource_id and b.incarnation=r.incarnation))
            """,Boolean.class,resource.environmentId(),resource.incarnation())))
            throw new EnterpriseException("DEPLOYMENT_DELETE_TARGET_DENIED",409,"只允许核对已有执行器归属的非当前历史代理，引用必须另行结清");
    }
    private void service(Principal principal,Lease lease) {
        identities.require(principal,lease.environmentId());var owners=store.jdbc().queryForList("select identity_id from enterprise_ai_deployment_service_claim where claim_id=?::uuid",lease.id());
        if(!principal.workerId().equals(lease.workerId()) || owners.size()!=1 || !principal.id().equals(owners.getFirst().get("identity_id")))throw stale();
    }
    private void current(Grant grant){service(grant.principal,leases.get(grant.lease.id()));
        store.lockInstance();store.jdbc().queryForObject("select catalog_version from enterprise_ai_control_state where instance_id=1 for update",Long.class);leases.requireCurrent(grant.lease);
        if(grant.proxy())requireRetiredProxy(grant.permit.resource());}
    private Lease validate(Grant grant,boolean effect) {
        return store.tx(()-> {current(grant);var lease=leases.get(grant.lease.id());
            if(grant.permit.state()!=CleanupState.CONFIRMED || effect)grant.permit=resources.requireDeletion(grant.permit,lease,effect);return lease;});
    }
}
