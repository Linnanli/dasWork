package org.dromara.web.enterprise.deployment;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseStore;
import org.dromara.web.enterprise.credential.CredentialMetadataRepository;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.*;
import static org.dromara.web.enterprise.deployment.DeploymentLeaseService.*;

/** Shared admission and deletion authority for T08/T10/T11/X01. No network or secret material is consumed here. */
@Service
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public class ResourceReferenceService {
    private final EnterpriseStore store;
    private final DeploymentLeaseService leases;
    private final CredentialMetadataRepository secrets;
    public ResourceReferenceService(EnterpriseStore store,DeploymentLeaseService leases,CredentialMetadataRepository secrets) {
        this.store=store; this.leases=leases; this.secrets=secrets;
    }
    public enum Kind { ROUTE, PROCESS, ARTIFACT }
    public enum OwnerType { ACTIVE, CANDIDATE, QUEUED, CHECK, GENERATION, REQUEST, ATTEMPT, UNKNOWN }
    public enum ReferenceState { LIVE, UNKNOWN, RELEASED }
    public enum CleanupState { RESERVED, EXECUTING, UNKNOWN, CONFIRMED, SKIPPED_REFERENCED, SUPERSEDED }
    public record Resource(String environmentId,String resourceId,String incarnation) {
        public Resource { identifier(environmentId,"[a-z][a-z0-9-]{0,63}"); identifier(resourceId,"[A-Za-z0-9._:-]{1,128}"); incarnation=AiJson.uuid(incarnation).toString(); }
    }
    public record SecretBinding(long providerId,long credentialVersion) {
        public SecretBinding { if(providerId<1 || credentialVersion<1) throw AiJson.invalid(); }
    }
    public record Owner(OwnerType type,String id,String operationId) {
        public Owner { if(type==null) throw AiJson.invalid(); identifier(id,"[A-Za-z0-9._:-]{1,128}"); if(operationId!=null) operationId=AiJson.uuid(operationId).toString(); }
    }
    public record Reference(OwnerType type,String ownerId,ReferenceState state,long catalogVersion,String operationId) { }
    public record DeletePermit(String id,Resource resource,String operationId,String stepId,String deploymentClaimId,long fence,
                               long catalogVersion,long referenceVersion,CleanupState state) { }

    /** Register before any external material use. Exact incarnation and all fixed secret bindings are immutable. */
    public void register(Resource resource,Kind kind,List<SecretBinding> bindings) {
        transaction(); lockCatalog(); leases.lock(resource.environmentId()); if(kind==null || bindings==null || bindings.size()>256) throw AiJson.invalid();
        if(new HashSet<>(bindings).size()!=bindings.size()) throw AiJson.invalid();
        var existing=rows(resource,false);
        if(!existing.isEmpty()) {
            var prior=lock(resource);
            if(!kind.name().equals(prior.get("kind")) || !new HashSet<>(bindings(resource)).equals(new HashSet<>(bindings))) throw conflict("资源实例已登记不同的固定内容");
            if(!"PRESENT".equals(prior.get("state")) || prior.get("cleanup_claim_id")!=null) throw unavailable();
            return;
        }
        store.jdbc().update("insert into enterprise_ai_deployment_resource(environment_id,resource_id,incarnation,kind) values (?,?,?::uuid,?)",
            resource.environmentId(),resource.resourceId(),resource.incarnation(),kind.name());
        String owner=secretOwner(resource);
        for(SecretBinding binding:bindings.stream().sorted(Comparator.comparingLong(SecretBinding::providerId).thenComparingLong(SecretBinding::credentialVersion)).toList()) {
            secrets.requireMappingReference(binding.providerId(),binding.credentialVersion());
            store.jdbc().update("insert into enterprise_ai_secret_reference(reference_kind,owner_id,provider_id,credential_version) values ('DEPLOYMENT',?,?,?)",
                owner,binding.providerId(),binding.credentialVersion());
            store.jdbc().update("""
                insert into enterprise_ai_resource_secret(environment_id,resource_id,incarnation,provider_id,credential_version,secret_owner_id)
                values (?,?,?::uuid,?,?,?)
                """,resource.environmentId(),resource.resourceId(),resource.incarnation(),binding.providerId(),binding.credentialVersion(),owner);
        }
        leases.event(resource.environmentId(),"RESOURCE_REGISTERED",identity(resource));
    }

    /** Called in the same transaction as an active/candidate/queued/check/generation/request owner is admitted. */
    public void add(Resource resource,Owner owner,ReferenceState state) {
        transaction(); lockCatalog(); leases.lock(resource.environmentId()); var target=lock(resource);
        if(state==null || state==ReferenceState.RELEASED) throw AiJson.invalid();
        var existing=ownerRow(resource,owner);
        if(!existing.isEmpty()) {
            var prior=existing.getFirst();
            if(!state.name().equals(prior.get("state")) || !Objects.equals(owner.operationId(),Objects.toString(prior.get("takeover_operation_id"),null)))
                throw conflict("同一资源引用不能更换主体或复活已释放引用");
            return;
        }
        if(!"PRESENT".equals(target.get("state"))) throw unavailable();
        String cleanupId=Objects.toString(target.get("cleanup_claim_id"),null);
        if(cleanupId!=null) {
            var cleanup=cleanupRow(cleanupId);
            if(!"RESERVED".equals(cleanup.get("state"))) throw unavailable();
            store.jdbc().update("""
                update enterprise_ai_resource_cleanup_claim set state='SKIPPED_REFERENCED',takeover_owner_type=?,takeover_owner_id=?,
                    takeover_operation_id=?::uuid,updated_at=now() where id=?::uuid and state='RESERVED'
                """,owner.type().name(),owner.id(),owner.operationId(),cleanupId);
            store.jdbc().update("update enterprise_ai_deployment_resource set cleanup_claim_id=null where environment_id=? and resource_id=? and incarnation=?::uuid",
                resource.environmentId(),resource.resourceId(),resource.incarnation());
            leases.event(resource.environmentId(),"CLEANUP_TAKEN_OVER",Map.of("cleanupId",cleanupId,"ownerType",owner.type().name(),"ownerId",owner.id(),
                "operationId",Objects.toString(owner.operationId(),"")));
        }
        store.jdbc().update("""
            insert into enterprise_ai_resource_reference(environment_id,resource_id,incarnation,owner_type,owner_id,state,catalog_version,takeover_operation_id)
            values (?,?,?::uuid,?,?,?,?,?::uuid)
            """,resource.environmentId(),resource.resourceId(),resource.incarnation(),owner.type().name(),owner.id(),state.name(),catalogVersion(),owner.operationId());
        leases.event(resource.environmentId(),"REFERENCE_ADDED",Map.of("resourceId",resource.resourceId(),"incarnation",resource.incarnation(),"ownerType",owner.type().name(),"ownerId",owner.id(),"state",state.name()));
    }

    /** UNKNOWN remains a live dependency. Release only follows the owner's authoritative completion fact. */
    public void change(Resource resource,Owner owner,ReferenceState state) {
        transaction(); leases.lock(resource.environmentId()); lock(resource); if(state==null) throw AiJson.invalid();
        var rows=ownerRow(resource,owner); if(rows.isEmpty()) throw new EnterpriseException("RESOURCE_REFERENCE_NOT_FOUND",404,"资源引用不存在");
        var prior=rows.getFirst();
        if(!Objects.equals(owner.operationId(),Objects.toString(prior.get("takeover_operation_id"),null))) throw conflict("资源引用的所属操作不一致");
        if(state.name().equals(prior.get("state"))) return;
        if("RELEASED".equals(prior.get("state"))) throw conflict("已释放引用不能复活");
        store.jdbc().update("""
            update enterprise_ai_resource_reference set state=?,updated_at=now() where environment_id=? and resource_id=? and incarnation=?::uuid and owner_type=? and owner_id=?
            """,state.name(),resource.environmentId(),resource.resourceId(),resource.incarnation(),owner.type().name(),owner.id());
        leases.event(resource.environmentId(),"REFERENCE_CHANGED",Map.of("resourceId",resource.resourceId(),"incarnation",resource.incarnation(),"ownerType",owner.type().name(),"ownerId",owner.id(),"state",state.name()));
    }
    public List<Reference> references(Resource resource) {
        return store.jdbc().queryForList("""
            select * from enterprise_ai_resource_reference where environment_id=? and resource_id=? and incarnation=?::uuid and state<>'RELEASED' order by owner_type,owner_id
            """,resource.environmentId(),resource.resourceId(),resource.incarnation()).stream().map(row -> new Reference(OwnerType.valueOf(row.get("owner_type").toString()),
                row.get("owner_id").toString(),ReferenceState.valueOf(row.get("state").toString()),EnterpriseStore.number(row.get("catalog_version")),Objects.toString(row.get("takeover_operation_id"),null))).toList();
    }

    /** Fresh census and reservation serialize with reference admission. A skipped old step stays skipped forever. */
    public DeletePermit reserve(Resource resource,Lease lease,String stepId) {
        transaction(); lockCatalog(); requireEnvironment(resource,lease); leases.requireCurrent(lease); var target=lock(resource); AiJson.uuid(stepId);
        var prior=store.jdbc().queryForList("""
            select * from enterprise_ai_resource_cleanup_claim where operation_id=?::uuid and step_id=?::uuid and environment_id=? and resource_id=? and incarnation=?::uuid
            """,lease.operationId(),stepId,resource.environmentId(),resource.resourceId(),resource.incarnation());
        if(!prior.isEmpty()) return rebind(prior.getFirst(),lease);
        if("PRESENT".equals(target.get("state")) && target.get("cleanup_claim_id")!=null) {
            var old=cleanupRow(target.get("cleanup_claim_id").toString());
            if("RESERVED".equals(old.get("state")) && lease.operationId().equals(old.get("operation_id").toString())
                && (EnterpriseStore.number(old.get("catalog_version"))!=catalogVersion()
                    || EnterpriseStore.number(old.get("reference_version"))!=EnterpriseStore.number(target.get("reference_version")))) {
                store.jdbc().update("update enterprise_ai_resource_cleanup_claim set state='SUPERSEDED',deployment_claim_id=?::uuid,fence=?,updated_at=now() where id=?::uuid",
                    lease.id(),lease.fence(),old.get("id"));
                store.jdbc().update("update enterprise_ai_deployment_resource set cleanup_claim_id=null where environment_id=? and resource_id=? and incarnation=?::uuid",
                    resource.environmentId(),resource.resourceId(),resource.incarnation());
                leases.event(resource.environmentId(),"CLEANUP_SUPERSEDED",Map.of("cleanupId",old.get("id").toString(),"replacementStepId",stepId));
                target=lock(resource);
            }
        }
        if(!"PRESENT".equals(target.get("state")) || target.get("cleanup_claim_id")!=null) throw unavailable();
        if(!references(resource).isEmpty()) throw new EnterpriseException("RESOURCE_REFERENCED",409,"资源仍有活动、排队、检查、在途或未知依赖");
        String id=UUID.randomUUID().toString();
        store.jdbc().update("""
            insert into enterprise_ai_resource_cleanup_claim(id,environment_id,resource_id,incarnation,operation_id,step_id,deployment_claim_id,fence,catalog_version,reference_version)
            values (?::uuid,?,?,?::uuid,?::uuid,?::uuid,?::uuid,?,?,?)
            """,id,resource.environmentId(),resource.resourceId(),resource.incarnation(),lease.operationId(),stepId,lease.id(),lease.fence(),catalogVersion(),EnterpriseStore.number(target.get("reference_version")));
        store.jdbc().update("update enterprise_ai_deployment_resource set cleanup_claim_id=?::uuid where environment_id=? and resource_id=? and incarnation=?::uuid",
            id,resource.environmentId(),resource.resourceId(),resource.incarnation());
        leases.event(resource.environmentId(),"CLEANUP_RESERVED",Map.of("cleanupId",id,"resourceId",resource.resourceId(),"incarnation",resource.incarnation(),"fence",String.valueOf(lease.fence())));
        return permit(cleanupRow(id));
    }

    /** The execution endpoint commits this gate BEFORE external I/O. New owners cannot revoke an executing delete. */
    public DeletePermit begin(DeletePermit expected,Lease lease) {
        transaction(); lockCatalog(); var current=requirePermit(expected,lease);
        if(current.state()!=CleanupState.RESERVED) throw conflict("删除已开始或需核对原步骤，不能盲目重复执行");
        if(current.catalogVersion()!=catalogVersion()) throw conflict("目录已变化，须重新核对删除计划");
        store.jdbc().update("update enterprise_ai_resource_cleanup_claim set state='EXECUTING',updated_at=now() where id=?::uuid",current.id());
        store.jdbc().update("update enterprise_ai_deployment_resource set state='DELETING' where environment_id=? and resource_id=? and incarnation=?::uuid",
            expected.resource().environmentId(),expected.resource().resourceId(),expected.resource().incarnation());
        leases.event(expected.resource().environmentId(),"CLEANUP_EXECUTING",Map.of("cleanupId",current.id())); return permit(cleanupRow(current.id()));
    }
    public DeletePermit unknown(DeletePermit expected,Lease lease) {
        transaction(); var current=requirePermit(expected,lease);
        if(!Set.of(CleanupState.EXECUTING,CleanupState.UNKNOWN).contains(current.state())) throw conflict("只有已开始的删除可以登记未知结果");
        if(current.state()!=CleanupState.UNKNOWN) {
            store.jdbc().update("update enterprise_ai_resource_cleanup_claim set state='UNKNOWN',updated_at=now() where id=?::uuid",current.id());
            leases.event(expected.resource().environmentId(),"CLEANUP_UNKNOWN",Map.of("cleanupId",current.id()));
        }
        return permit(cleanupRow(current.id()));
    }
    /** Host capabilities revalidate under their environment mutex; an observation never grants a fresh destructive effect. */
    public DeletePermit requireDeletion(DeletePermit expected,Lease lease,boolean effect) {
        transaction();lockCatalog();var current=requirePermit(expected,lease);var target=lock(current.resource());
        if(!Set.of(CleanupState.RESERVED,CleanupState.EXECUTING,CleanupState.UNKNOWN,CleanupState.CONFIRMED).contains(current.state())) throw stale();
        if(!references(current.resource()).isEmpty() || current.referenceVersion()!=EnterpriseStore.number(target.get("reference_version"))) throw stale();
        if(effect && (current.state()!=CleanupState.EXECUTING || current.catalogVersion()!=catalogVersion())) throw conflict("删除计划已变化或结果待核对，不能新增删除副作用");
        return current;
    }
    /** Bind before any host effect. A missing container on a different executor never proves absence. */
    public void bindExecutor(Resource resource,String executorId) {
        transaction();AiJson.uuid(executorId);leases.lock(resource.environmentId());var target=lock(resource);
        if(!Kind.PROCESS.name().equals(target.get("kind")) || !"PRESENT".equals(target.get("state")) || target.get("cleanup_claim_id")!=null)throw unavailable();
        var prior=store.jdbc().queryForList("select executor_id from enterprise_ai_resource_executor where environment_id=? and resource_id=? and incarnation=?::uuid",
            resource.environmentId(),resource.resourceId(),resource.incarnation());
        if(prior.isEmpty())store.jdbc().update("insert into enterprise_ai_resource_executor(environment_id,resource_id,incarnation,executor_id) values(?,?,?::uuid,?::uuid)",
            resource.environmentId(),resource.resourceId(),resource.incarnation(),executorId);
        else requireExecutor(resource,executorId);
    }
    public void requireExecutor(Resource resource,String executorId) {
        transaction();AiJson.uuid(executorId);
        if(!Boolean.TRUE.equals(store.jdbc().queryForObject("select exists(select 1 from enterprise_ai_resource_executor where environment_id=? and resource_id=? and incarnation=?::uuid and executor_id=?::uuid)",
            Boolean.class,resource.environmentId(),resource.resourceId(),resource.incarnation(),executorId)))
            throw new EnterpriseException("DEPLOYMENT_EXECUTOR_IDENTITY_DENIED",409,"具体资源不属于此主机执行器，不能加载或核实删除");
    }
    /** Called only after the executor has authenticated an absence observation for this exact incarnation. */
    public void confirmAbsent(DeletePermit expected,Lease lease) {
        transaction(); var current=requirePermit(expected,lease);
        if(current.state()==CleanupState.CONFIRMED) return;
        if(!Set.of(CleanupState.EXECUTING,CleanupState.UNKNOWN).contains(current.state())) throw conflict("未开始的删除不能直接标记完成");
        store.jdbc().update("update enterprise_ai_resource_cleanup_claim set state='CONFIRMED',updated_at=now() where id=?::uuid",current.id());
        store.jdbc().update("update enterprise_ai_deployment_resource set state='DELETED' where environment_id=? and resource_id=? and incarnation=?::uuid",
            expected.resource().environmentId(),expected.resource().resourceId(),expected.resource().incarnation());
        store.jdbc().update("""
            update enterprise_ai_secret_reference set state='RELEASED',updated_at=now() where reference_kind='DEPLOYMENT' and owner_id=? and state<>'RELEASED'
            """,secretOwner(expected.resource()));
        leases.event(expected.resource().environmentId(),"CLEANUP_CONFIRMED",Map.of("cleanupId",current.id(),"resourceId",expected.resource().resourceId(),"incarnation",expected.resource().incarnation()));
    }

    private DeletePermit rebind(Map<String,Object> prior,Lease lease) {
        DeletePermit current=permit(prior);
        if(Set.of(CleanupState.CONFIRMED,CleanupState.SKIPPED_REFERENCED,CleanupState.SUPERSEDED).contains(current.state())) return current;
        if(current.fence()!=lease.fence() || !current.deploymentClaimId().equals(lease.id())) {
            store.jdbc().update("update enterprise_ai_resource_cleanup_claim set deployment_claim_id=?::uuid,fence=?,updated_at=now() where id=?::uuid",lease.id(),lease.fence(),current.id());
            current=permit(cleanupRow(current.id()));
        }
        return current;
    }
    private DeletePermit requirePermit(DeletePermit expected,Lease lease) {
        if(expected==null) throw stale(); requireEnvironment(expected.resource(),lease); leases.requireCurrent(lease);
        var target=lock(expected.resource()); var current=permit(cleanupRow(expected.id()));
        if(!current.resource().equals(expected.resource()) || !current.operationId().equals(expected.operationId()) || !current.stepId().equals(expected.stepId())
            || current.catalogVersion()!=expected.catalogVersion() || current.referenceVersion()!=expected.referenceVersion()
            || current.fence()!=expected.fence() || !current.deploymentClaimId().equals(expected.deploymentClaimId())
            || current.fence()!=lease.fence() || !current.deploymentClaimId().equals(lease.id())
            || !current.operationId().equals(lease.operationId()) || !current.id().equals(Objects.toString(target.get("cleanup_claim_id"),null))) throw stale();
        return current;
    }
    private Map<String,Object> lock(Resource resource) {
        var rows=rows(resource,true); if(rows.isEmpty()) throw new EnterpriseException("RESOURCE_NOT_FOUND",404,"指定资源实例不存在"); return rows.getFirst();
    }
    private List<Map<String,Object>> rows(Resource resource,boolean lock) {
        return store.jdbc().queryForList("select * from enterprise_ai_deployment_resource where environment_id=? and resource_id=? and incarnation=?::uuid"+(lock?" for update":""),
            resource.environmentId(),resource.resourceId(),resource.incarnation());
    }
    private List<SecretBinding> bindings(Resource resource) {
        return store.jdbc().queryForList("select provider_id,credential_version from enterprise_ai_resource_secret where environment_id=? and resource_id=? and incarnation=?::uuid",
            resource.environmentId(),resource.resourceId(),resource.incarnation()).stream().map(row -> new SecretBinding(EnterpriseStore.number(row.get("provider_id")),EnterpriseStore.number(row.get("credential_version")))).toList();
    }
    private List<Map<String,Object>> ownerRow(Resource resource,Owner owner) {
        return store.jdbc().queryForList("select * from enterprise_ai_resource_reference where environment_id=? and resource_id=? and incarnation=?::uuid and owner_type=? and owner_id=?",
            resource.environmentId(),resource.resourceId(),resource.incarnation(),owner.type().name(),owner.id());
    }
    private Map<String,Object> cleanupRow(String id) {
        var rows=store.jdbc().queryForList("select * from enterprise_ai_resource_cleanup_claim where id=?::uuid",AiJson.uuid(id));
        if(rows.isEmpty()) throw new EnterpriseException("CLEANUP_CLAIM_NOT_FOUND",404,"资源删除占用不存在"); return rows.getFirst();
    }
    private static DeletePermit permit(Map<String,Object> row) {
        return new DeletePermit(row.get("id").toString(),new Resource(row.get("environment_id").toString(),row.get("resource_id").toString(),row.get("incarnation").toString()),
            row.get("operation_id").toString(),row.get("step_id").toString(),row.get("deployment_claim_id").toString(),EnterpriseStore.number(row.get("fence")),
            EnterpriseStore.number(row.get("catalog_version")),EnterpriseStore.number(row.get("reference_version")),CleanupState.valueOf(row.get("state").toString()));
    }
    private void lockCatalog() { store.lockInstance(); store.jdbc().queryForObject("select catalog_version from enterprise_ai_control_state where instance_id=1 for update",Long.class); }
    private long catalogVersion() { return Objects.requireNonNull(store.jdbc().queryForObject("select catalog_version from enterprise_ai_control_state where instance_id=1",Long.class)); }
    private static void requireEnvironment(Resource resource,Lease lease) { if(lease==null || !resource.environmentId().equals(lease.environmentId())) throw stale(); }
    private static Map<String,String> identity(Resource resource) { return Map.of("resourceId",resource.resourceId(),"incarnation",resource.incarnation()); }
    private static String secretOwner(Resource resource) {
        try { return "resource:"+HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(
            (resource.environmentId()+"\0"+resource.resourceId()+"\0"+resource.incarnation()).getBytes(StandardCharsets.UTF_8))); }
        catch(java.security.NoSuchAlgorithmException impossible) { throw new IllegalStateException(impossible); }
    }
    private static EnterpriseException unavailable() { return new EnterpriseException("RESOURCE_DELETION_IN_PROGRESS",409,"资源已开始删除或结果待核对，不能新增引用"); }
}
