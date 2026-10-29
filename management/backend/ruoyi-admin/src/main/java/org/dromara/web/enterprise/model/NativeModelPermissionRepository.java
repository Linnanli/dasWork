package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.AiContentHash;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.*;
import static org.dromara.web.enterprise.model.AiGrantContracts.*;
import static org.dromara.web.enterprise.model.NativeModelPermissionProjection.*;

/** Immutable desired scopes. Neither a calculation nor its outbox receipt proves native enforcement. */
@Repository
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public class NativeModelPermissionRepository {
    public record Entry(Scope scope,boolean removed) {
        public Entry {if(scope==null || (removed && (scope.subject().type()==SubjectType.ENTERPRISE || !scope.models().isEmpty())))throw AiJson.invalid();}
    }
    public record Projection(String id,Source source,String digest,Instant calculatedAt,List<Entry> entries) {
        public Projection {entries=List.copyOf(entries);}
    }
    /** A desired result with current source versions, still awaiting native synchronization and current qualification. */
    public record Desired(String batchId,Scope scope,boolean removed,Instant calculatedAt) {
        public String nativeState(){return "PENDING";}
    }
    /** Native synchronization digest excludes display and incremental-evaluation metadata. */
    private record DigestScope(Subject subject,Source source,List<Route> models) { }
    private record DigestEntry(DigestScope scope,boolean removed) { }
    private final EnterpriseStore store;private final AiJson json;
    public NativeModelPermissionRepository(EnterpriseStore store,AiJson json){this.store=store;this.json=json;}

    Source source(){
        var rows=store.jdbc().queryForList("""
            select c.version,c.policy_epoch,c.organization_version from enterprise_ai_control_state c
            join enterprise_instance i on i.id=c.instance_id where c.instance_id=1 and c.organization_version=i.organization_version
            """);
        if(rows.size()!=1)throw unavailable();var row=rows.getFirst();
        return new Source(row.get("version").toString(),row.get("policy_epoch").toString(),row.get("organization_version").toString());
    }
    public Optional<Projection> latest(){
        var rows=store.jdbc().queryForList("select b.* from enterprise_ai_native_permission_head h join enterprise_ai_native_permission_batch b on b.id=h.batch_id where h.instance_id=1");
        if(rows.isEmpty())return Optional.empty();var row=rows.getFirst();var source=new Source(row.get("control_version").toString(),row.get("policy_epoch").toString(),row.get("organization_version").toString());
        var entries=store.jdbc().queryForList("select * from enterprise_ai_native_permission_scope where batch_id=?::uuid order by subject_type,subject_id",row.get("id").toString())
            .stream().map(scope->entry(scope,source)).toList();
        if(entries.size()!=EnterpriseStore.number(row.get("scope_count")))throw unavailable();
        return Optional.of(new Projection(row.get("id").toString(),source,row.get("digest").toString(),EnterpriseStore.instant(row.get("calculated_at")),entries));
    }
    /** One targeted read; stale/missing desired scopes cannot be used as current permissions. No native-ready claim. */
    public Optional<Desired> desired(Subject subject){
        ModelGrantPolicy.subject(subject.type().name(),subject.id());
        var rows=store.jdbc().queryForList("""
            select s.*,b.control_version,b.policy_epoch,b.organization_version,b.calculated_at
            from enterprise_ai_native_permission_scope s join enterprise_ai_native_permission_head h on h.batch_id=s.batch_id
            join enterprise_ai_native_permission_batch b on b.id=h.batch_id join enterprise_ai_control_state c on c.instance_id=h.instance_id
            join enterprise_instance i on i.id=c.instance_id where h.instance_id=1 and s.subject_type=? and s.subject_id=?
                and (b.control_version,b.policy_epoch,b.organization_version)=(c.version,c.policy_epoch,c.organization_version)
                and c.organization_version=i.organization_version
            """,subject.type().name(),Long.parseLong(subject.id()));
        if(rows.isEmpty())return Optional.empty();var row=rows.getFirst();
        var entry=entry(row,new Source(row.get("control_version").toString(),row.get("policy_epoch").toString(),row.get("organization_version").toString()));
        return Optional.of(new Desired(row.get("batch_id").toString(),entry.scope(),entry.removed(),EnterpriseStore.instant(row.get("calculated_at"))));
    }
    boolean needed(){
        return store.jdbc().queryForObject("""
            select not exists(select 1 from enterprise_ai_native_permission_head h join enterprise_ai_native_permission_batch b on b.id=h.batch_id
                join enterprise_ai_control_state c on c.instance_id=h.instance_id join enterprise_instance i on i.id=c.instance_id
                where h.instance_id=1 and (b.control_version,b.policy_epoch,b.organization_version)=(c.version,c.policy_epoch,c.organization_version)
                    and c.organization_version=i.organization_version and b.catalog_digest is not null
                    and not exists(select 1 from enterprise_ai_native_permission_scope s where s.batch_id=b.id
                        and (s.reason_codes is null or (not s.removed and s.evaluation_digest is null))))
            or exists(select 1 from enterprise_ai_control_outbox e where not exists(
                select 1 from enterprise_ai_native_permission_calculation r where r.event_id=e.id))
            """,Boolean.class);
    }
    /** A legacy batch has no eligibility baseline and must be recalculated, never backfilled as qualified. */
    boolean matchesEligibility(List<Route> routes){
        var rows=store.jdbc().queryForList("select b.eligible_routes from enterprise_ai_native_permission_head h join enterprise_ai_native_permission_batch b on b.id=h.batch_id where h.instance_id=1");
        return rows.size()==1 && rows.getFirst().get("eligible_routes")!=null
            && routes.equals(List.of(json.read(rows.getFirst().get("eligible_routes").toString(),Route[].class)));
    }
    /** Match the complete qualification outcome, including changed denial reasons with the same eligible routes. */
    public boolean matchesCatalog(ModelGrantPolicy.Catalog catalog){
        var digests=store.jdbc().queryForList("select b.catalog_digest from enterprise_ai_native_permission_head h join enterprise_ai_native_permission_batch b on b.id=h.batch_id where h.instance_id=1");
        return digests.size()==1 && NativeModelPermissionProjection.catalogDigest(catalog.universe(),json).equals(digests.getFirst().get("catalog_digest"))
            && matchesEligibility(catalog.eligibleRoutes());
    }
    String catalogDigest(ModelGrantPolicy.Snapshot snapshot){return NativeModelPermissionProjection.catalogDigest(snapshot.universe(),json);}
    Batch calculate(ModelGrantPolicy.Snapshot snapshot,List<Route> active){
        Map<Subject,Scope> previous=new HashMap<>();
        latest().ifPresent(projection->projection.entries().stream().filter(entry->!entry.removed())
            .forEach(entry->previous.put(entry.scope().subject(),entry.scope())));
        return NativeModelPermissionProjection.calculate(snapshot,active,previous,json);
    }
    Set<Subject> knownSubjects(){
        var result=new HashSet<Subject>();
        store.jdbc().queryForList("""
            select s.subject_type,s.subject_id from enterprise_ai_native_permission_scope s join enterprise_ai_native_permission_head h on h.batch_id=s.batch_id
            union select case when subject_type='ORGANIZATION' then 'ENTERPRISE' else subject_type end,subject_id from enterprise_ai_native_subject
            union select 'USER',native_user_id from enterprise_ai_native_credential where contract_version='LITELLM_NATIVE_V1'
            """).forEach(row->result.add(ModelGrantPolicy.subject(row.get("subject_type").toString(),row.get("subject_id").toString())));
        return result;
    }
    /** Caller computes under the same root/control lock. Replays never rewind the desired head. */
    Projection publish(Batch batch,Set<Subject> removed,List<Route> eligible){return publish(batch,removed,eligible,null);}
    Projection publish(Batch batch,Set<Subject> removed,List<Route> eligible,String catalogDigest){
        if(!TransactionSynchronizationManager.isActualTransactionActive())throw new IllegalStateException("Permission publication requires a business transaction");
        if(!source().equals(batch.source()))throw unavailable();
        eligible=new Scope(new Subject(SubjectType.ENTERPRISE,"1"),batch.source(),eligible).models();
        for(var scope:batch.scopes())if(!eligible.containsAll(scope.models()))throw AiJson.invalid();
        if(!new HashSet<>(batch.scopes().stream().map(Scope::subject).toList()).containsAll(removed))throw AiJson.invalid();
        var entries=batch.scopes().stream().map(scope->new Entry(scope,removed.contains(scope.subject())))
            .sorted(Comparator.comparing((Entry e)->e.scope().subject().type().name()).thenComparingLong(e->Long.parseLong(e.scope().subject().id()))).toList();
        String digest=AiContentHash.sha256(json.write(entries.stream().map(entry->new DigestEntry(new DigestScope(entry.scope().subject(),entry.scope().source(),entry.scope().models()),entry.removed())).toList()).getBytes(StandardCharsets.UTF_8));
        var previous=latest();Projection projection;
        if(previous.isPresent() && previous.get().source().equals(batch.source()) && previous.get().digest().equals(digest) && matchesEligibility(eligible) && catalogDigest!=null
            && store.jdbc().queryForObject("select catalog_digest=? from enterprise_ai_native_permission_batch where id=?::uuid",Boolean.class,catalogDigest,previous.get().id())==Boolean.TRUE)projection=previous.get();
        else {
            String id=UUID.randomUUID().toString();
            store.jdbc().update("insert into enterprise_ai_native_permission_batch(id,control_version,policy_epoch,organization_version,digest,scope_count,eligible_routes,catalog_digest) values(?::uuid,?,?,?,?,?,?::jsonb,?)",
                id,Long.parseLong(batch.source().controlVersion()),Long.parseLong(batch.source().policyEpoch()),Long.parseLong(batch.source().organizationVersion()),digest,entries.size(),json.write(eligible),catalogDigest);
            for(var entry:entries)store.jdbc().update("insert into enterprise_ai_native_permission_scope(batch_id,subject_type,subject_id,removed,models,reason_codes,evaluation_digest) values(?::uuid,?,?,?,?::jsonb,?::jsonb,?)",
                id,entry.scope().subject().type().name(),Long.parseLong(entry.scope().subject().id()),entry.removed(),json.write(entry.scope().models()),entry.scope().reasonCodes()==null?null:json.write(entry.scope().reasonCodes()),entry.scope().evaluationDigest());
            store.jdbc().update("insert into enterprise_ai_native_permission_head(instance_id,batch_id) values(1,?::uuid) on conflict(instance_id) do update set batch_id=excluded.batch_id",id);
            projection=latest().orElseThrow(NativeModelPermissionRepository::unavailable);
        }
        store.jdbc().update("""
            insert into enterprise_ai_native_permission_calculation(event_id,batch_id)
            select e.id,?::uuid from enterprise_ai_control_outbox e where e.control_version<=? and e.policy_epoch<=? and e.organization_version<=?
                and not exists(select 1 from enterprise_ai_native_permission_calculation r where r.event_id=e.id)
            """,projection.id(),Long.parseLong(batch.source().controlVersion()),Long.parseLong(batch.source().policyEpoch()),Long.parseLong(batch.source().organizationVersion()));
        return projection;
    }
    private Entry entry(Map<String,Object> row,Source source){
        return new Entry(new Scope(ModelGrantPolicy.subject(row.get("subject_type").toString(),row.get("subject_id").toString()),source,
            List.of(json.read(row.get("models").toString(),Route[].class)),row.get("reason_codes")==null?null:List.of(json.read(row.get("reason_codes").toString(),String[].class)),
            Objects.toString(row.get("evaluation_digest"),null)),(Boolean)row.get("removed"));
    }
    private static EnterpriseException unavailable(){return new EnterpriseException("NATIVE_PERMISSION_SOURCE_UNAVAILABLE",409,"模型权限计算来源已变化或尚未核对");}
}
