package org.dromara.web.enterprise.deployment;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseStore;
import org.dromara.web.enterprise.credential.CredentialMetadataRepository;
import org.dromara.web.enterprise.integration.AiJson;
import org.dromara.web.enterprise.model.AiCatalogContracts.RevisionView;
import java.time.Instant;
import java.util.*;
import static org.dromara.web.enterprise.deployment.DeploymentLeaseService.*;
import static org.dromara.web.enterprise.deployment.ResourceReferenceService.*;

/** Full package plans are produced from PG after acquiring the environment slot; artifact I/O is outside the transaction. */
public final class DeploymentPackageService {
    private final EnterpriseStore store;
    private final AiJson json;
    private final DeploymentLeaseService leases;
    private final ResourceReferenceService resources;
    private final CredentialMetadataRepository secrets;
    private final SignedArtifactStore artifacts;
    private final Set<String> endpointOrigins;
    public record Mapping(long modelId,long revision) {
        public Mapping {if(modelId<1 || revision<1) throw AiJson.invalid();}
        String routeId() {return "m-"+modelId+"-r-"+revision;}
    }
    public record Release(String id,String environmentId,String operationId,String stepId,DeploymentManifest manifest,
                          String state,String manifestDigest,String artifactRef,String signingKeyId) { }
    public DeploymentPackageService(EnterpriseStore store,AiJson json,DeploymentLeaseService leases,ResourceReferenceService resources,
                                    CredentialMetadataRepository secrets,SignedArtifactStore artifacts,Set<String> endpointOrigins) {
        this.store=store;this.json=json;this.leases=leases;this.resources=resources;this.secrets=secrets;
        this.artifacts=artifacts;this.endpointOrigins=Set.copyOf(endpointOrigins);
    }

    /** Call in the business command's acceptance transaction, before any queued mapping can consume a resource. */
    public void queue(String operationId,String environmentId,Mapping mapping) {
        transaction(); AiJson.uuid(operationId); lockCatalog(); leases.lock(environmentId); route(mapping);
        var rows=store.jdbc().queryForList("select state from enterprise_ai_package_request where operation_id=?::uuid and environment_id=? and model_id=? and revision=?",
            operationId,environmentId,mapping.modelId(),mapping.revision());
        if(!rows.isEmpty()) {if(!"PENDING".equals(rows.getFirst().get("state"))) throw conflict("已结束的排队意图不能复活");return;}
        store.jdbc().update("insert into enterprise_ai_package_request(operation_id,environment_id,model_id,revision) values (?::uuid,?,?,?)",
            operationId,environmentId,mapping.modelId(),mapping.revision());
        // Existing physical instances must be protected from old cleanup reservations as soon as the command is queued.
        for(var row:store.jdbc().queryForList("""
            select b.* from enterprise_ai_resource_route b join enterprise_ai_deployment_resource r using(environment_id,resource_id,incarnation)
            where b.environment_id=? and b.model_id=? and b.revision=? and r.state<>'DELETED' order by b.resource_id,b.incarnation
            """,environmentId,mapping.modelId(),mapping.revision()))
            resources.add(resource(row),new Owner(OwnerType.QUEUED,queueOwner(operationId,mapping),operationId),ReferenceState.LIVE);
    }

    /** Immutable association, including all routes in a shared process or artifact, used by every retained-set census. */
    public void bind(Resource resource,Mapping mapping) {
        transaction(); lockCatalog(); leases.lock(resource.environmentId()); route(mapping);
        if(!store.jdbc().queryForList("select 1 from enterprise_ai_resource_route where environment_id=? and resource_id=? and incarnation=?::uuid and model_id=? and revision=?",
            resource.environmentId(),resource.resourceId(),resource.incarnation(),mapping.modelId(),mapping.revision()).isEmpty()) return;
        store.jdbc().update("insert into enterprise_ai_resource_route(environment_id,resource_id,incarnation,model_id,revision) values (?,?,?::uuid,?,?)",
            resource.environmentId(),resource.resourceId(),resource.incarnation(),mapping.modelId(),mapping.revision());
        for(var row:store.jdbc().queryForList("select operation_id from enterprise_ai_package_request where environment_id=? and model_id=? and revision=? and state='PENDING'",
            resource.environmentId(),mapping.modelId(),mapping.revision())) {
            String operation=row.get("operation_id").toString();
            resources.add(resource,new Owner(OwnerType.QUEUED,queueOwner(operation,mapping),operation),ReferenceState.LIVE);
        }
        new org.dromara.web.enterprise.gateway.GatewayResourceDependencyService(store,resources).protectMapping(resource,mapping.modelId(),mapping.revision());
    }

    /** Same release ID returns its original fixed plan; changing any input requires another release attempt. */
    public Release prepare(Lease lease,String releaseId) {
        transaction(); AiJson.uuid(releaseId); lockCatalog(); leases.requireCurrent(lease);
        var prior=find(releaseId);
        if(!prior.isEmpty()) {
            Release release=release(prior.getFirst());
            if(!lease.environmentId().equals(release.environmentId()) || !lease.operationId().equals(release.operationId())) throw conflict("发布尝试已有其他环境或操作所有者");
            return release;
        }
        var environment=leases.lock(lease.environmentId()); Purpose purpose=Purpose.valueOf(environment.get("purpose").toString());
        List<DeploymentManifest.Route> routes=retainedRoutes(lease.environmentId(),purpose);
        Instant now=EnterpriseStore.instant(store.jdbc().queryForObject("select clock_timestamp()",java.sql.Timestamp.class));
        var manifest=new DeploymentManifest(1,releaseId,lease.environmentId(),purpose,String.valueOf(catalogVersion()),now.toString(),
            "1.104.2","FULL_PACKAGE_V1","LITELLM_1_104_2_V1","INFERENCE_PROFILE_V1",routes);
        manifest.validate(endpointOrigins);
        store.jdbc().update("""
            insert into enterprise_ai_deployment_release(id,environment_id,operation_id,step_id,planned_claim_id,planned_fence,catalog_version,manifest)
            values (?::uuid,?,?::uuid,?::uuid,?::uuid,?,?,?::jsonb)
            """,releaseId,lease.environmentId(),lease.operationId(),lease.stepId(),lease.id(),lease.fence(),catalogVersion(),json.write(manifest));
        Resource artifact=new Resource(lease.environmentId(),"artifact:"+releaseId,releaseId);
        var bindings=routes.stream().map(r->new SecretBinding(Long.parseLong(r.providerId()),Long.parseLong(r.credentialVersion()))).distinct().toList();
        resources.register(artifact,Kind.ARTIFACT,bindings);
        for(var r:routes) bind(artifact,new Mapping(Long.parseLong(r.modelId()),Long.parseLong(r.revision())));
        resources.add(artifact,new Owner(OwnerType.CANDIDATE,releaseId,lease.operationId()),ReferenceState.LIVE);
        return release(find(releaseId).getFirst());
    }

    /** Publish/verify first, then atomically register only if the current catalog and all retained routes still match. */
    public Release publish(Lease lease,String releaseId) {
        if(org.springframework.transaction.support.TransactionSynchronizationManager.isActualTransactionActive())
            throw new IllegalStateException("Package publication must run outside the business transaction");
        Release plan=store.tx(()-> {leases.requireCurrent(lease);Release r=get(releaseId);requireOwner(r,lease);return r;});
        var ref=artifacts.put(plan.manifest()); var verified=artifacts.read(ref);
        return store.tx(()-> {
            lockCatalog();leases.requireCurrent(lease);Release current=get(releaseId);requireOwner(current,lease);
            if("REGISTERED".equals(current.state())) {
                if(!ref.value().equals(current.artifactRef()) || !verified.keyId().equals(current.signingKeyId())) throw conflict("登记制品与原固定签名不一致");
                return current;
            }
            if(catalogVersion()!=Long.parseLong(current.manifest().catalogVersion())
                || !retainedRoutes(lease.environmentId(),current.manifest().purpose()).equals(current.manifest().routes()))
                throw new EnterpriseException("PACKAGE_PLAN_STALE",409,"目录或保留引用已变化，须建立新的发布尝试");
            store.jdbc().update("""
                update enterprise_ai_deployment_release set state='REGISTERED',manifest_digest=?,artifact_ref=?,signing_key_id=?,registered_at=clock_timestamp() where id=?::uuid
                """,ref.digest(),ref.value(),verified.keyId(),releaseId);
            store.jdbc().update("""
                insert into enterprise_ai_deployment_desired(environment_id,release_id,deployment_claim_id,fence) values (?,?::uuid,?::uuid,?)
                on conflict(environment_id) do update set release_id=excluded.release_id,deployment_claim_id=excluded.deployment_claim_id,
                    fence=excluded.fence,version=enterprise_ai_deployment_desired.version+1,updated_at=clock_timestamp()
                """,lease.environmentId(),releaseId,lease.id(),lease.fence());
            return get(releaseId);
        });
    }
    /** Internal coordinator projection only; no Web controller returns fixed secret references or complete manifests. */
    public Release get(String releaseId) {
        var rows=find(releaseId);if(rows.isEmpty()) throw new EnterpriseException("RELEASE_NOT_FOUND",404,"发布尝试不存在");return release(rows.getFirst());
    }
    private List<DeploymentManifest.Route> retainedRoutes(String environment,Purpose purpose) {
        // An unresolved owner cannot mean an empty mapping set. Only an explicitly registered no-secret proxy
        // has no model package of its own; immutable serving history also identifies retired proxy incarnations.
        // Its actual target nodes retain the model/credential bindings until authoritative removal.
        if(Boolean.TRUE.equals(store.jdbc().queryForObject("""
            select exists(select 1 from enterprise_ai_deployment_resource r where r.environment_id=? and r.state<>'DELETED'
                and exists(select 1 from enterprise_ai_resource_reference f where f.environment_id=r.environment_id and f.resource_id=r.resource_id
                    and f.incarnation=r.incarnation and f.state<>'RELEASED')
                and not (r.resource_id='proxy' and r.kind='PROCESS'
                    and not exists(select 1 from enterprise_ai_resource_secret s where s.environment_id=r.environment_id and s.resource_id=r.resource_id and s.incarnation=r.incarnation)
                    and exists(select 1 from enterprise_ai_serving_set_history h where h.environment_id=r.environment_id and h.proxy_incarnation=r.incarnation))
                and not exists(select 1 from enterprise_ai_resource_route b where b.environment_id=r.environment_id and b.resource_id=r.resource_id and b.incarnation=r.incarnation))
            """,Boolean.class,environment))) throw new EnterpriseException("RESOURCE_DEPENDENCIES_UNVERIFIED",409,"运行资源的映射依赖尚未核对");
        var mappings=new TreeMap<String,Mapping>();
        if(purpose==Purpose.BUSINESS) for(var row:store.jdbc().queryForList("select id model_id,active_revision revision from enterprise_ai_model where active_revision is not null")) add(mappings,row);
        for(var row:store.jdbc().queryForList("select model_id,revision from enterprise_ai_package_request where environment_id=? and state='PENDING'",environment)) add(mappings,row);
        for(var row:store.jdbc().queryForList("""
            select distinct b.model_id,b.revision from enterprise_ai_resource_route b join enterprise_ai_deployment_resource r using(environment_id,resource_id,incarnation)
            where b.environment_id=? and r.state<>'DELETED' and exists(select 1 from enterprise_ai_resource_reference f
                where f.environment_id=b.environment_id and f.resource_id=b.resource_id and f.incarnation=b.incarnation and f.state<>'RELEASED')
            """,environment)) add(mappings,row);
        if(mappings.isEmpty()) throw new EnterpriseException("PACKAGE_ROUTES_MISSING",409,"配置包没有已登记的候选或保留路由");
        return mappings.values().stream().map(this::route).toList();
    }
    private DeploymentManifest.Route route(Mapping mapping) {
        var rows=store.jdbc().queryForList("""
            select r.*,c.protocol_profile_id,c.endpoint,s.secret_ref,s.state secret_state from enterprise_ai_model_revision r
            join enterprise_ai_provider_config_revision c on c.provider_id=r.provider_id and c.revision=r.provider_config_version
            left join enterprise_ai_provider_secret_version s on s.provider_id=r.provider_id and s.secret_version=r.credential_version
            where r.model_id=? and r.revision=?
            """,mapping.modelId(),mapping.revision());
        if(rows.isEmpty()) throw new EnterpriseException("MAPPING_NOT_FOUND",404,"映射版本不存在");
        var row=rows.getFirst(); RevisionView snapshot=json.read(row.get("snapshot").toString(),RevisionView.class);
        if(snapshot.missingFields()==null || !snapshot.missingFields().isEmpty() || snapshot.contextTokens()==null || snapshot.maxOutputTokens()==null
            || row.get("retired_at")!=null || !"AVAILABLE".equals(row.get("secret_state"))) throw new EnterpriseException("PACKAGE_MAPPING_UNAVAILABLE",409,"映射字段或固定秘密版本尚不可用");
        secrets.requireMappingReference(EnterpriseStore.number(row.get("provider_id")),EnterpriseStore.number(row.get("credential_version")));
        return new DeploymentManifest.Route(mapping.routeId(),String.valueOf(mapping.modelId()),String.valueOf(mapping.revision()),row.get("provider_id").toString(),
            row.get("provider_config_version").toString(),row.get("credential_version").toString(),row.get("secret_ref").toString(),row.get("config_digest").toString(),
            row.get("protocol_profile_id").toString(),snapshot.upstreamModel(),row.get("endpoint").toString(),snapshot.contextTokens(),snapshot.maxOutputTokens(),
            snapshot.upstreamVersionOrAlias(),snapshot.inputTypes(),snapshot.requiredCapabilities());
    }
    private void lockCatalog() {store.lockInstance();store.jdbc().queryForList("select instance_id from enterprise_ai_control_state where instance_id=1 for update");}
    private long catalogVersion() {return store.jdbc().queryForObject("select catalog_version from enterprise_ai_control_state where instance_id=1",Long.class);}
    private List<Map<String,Object>> find(String id) {return store.jdbc().queryForList("select * from enterprise_ai_deployment_release where id=?::uuid",AiJson.uuid(id));}
    private Release release(Map<String,Object> row) {return new Release(row.get("id").toString(),row.get("environment_id").toString(),row.get("operation_id").toString(),row.get("step_id").toString(),
        json.read(row.get("manifest").toString(),DeploymentManifest.class),row.get("state").toString(),Objects.toString(row.get("manifest_digest"),null),Objects.toString(row.get("artifact_ref"),null),Objects.toString(row.get("signing_key_id"),null));}
    private static void add(Map<String,Mapping> mappings,Map<String,Object> row) {var mapping=new Mapping(EnterpriseStore.number(row.get("model_id")),EnterpriseStore.number(row.get("revision")));mappings.put(mapping.routeId(),mapping);}
    private static Resource resource(Map<String,Object> row) {return new Resource(row.get("environment_id").toString(),row.get("resource_id").toString(),row.get("incarnation").toString());}
    private static String queueOwner(String operation,Mapping mapping) {return "queued:"+operation+":"+mapping.modelId()+":"+mapping.revision();}
    private static void requireOwner(Release release,Lease lease) {if(!release.operationId().equals(lease.operationId()) || !release.environmentId().equals(lease.environmentId())) throw stale();}
}
