package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.*;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import java.time.Instant;
import java.util.*;
import java.util.function.Supplier;
import static org.dromara.web.enterprise.model.AiGrantContracts.*;
import static org.dromara.web.enterprise.model.ModelGrantEvaluator.Layer;
import static org.dromara.web.enterprise.integration.AiContracts.*;

/** Java authorization and default model selection, using native group references after migration. */
@Service
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public class ModelGrantService implements AiModelAuthorization {
    private final EnterpriseStore store;private final AiJson json;private final ModelGrantPolicy policy;
    private final AiImpactService impacts;private final AiControlService control;private final ModelControlImpactSource dependencies;
    private final ObjectProvider<GatewayWriteRecovery> gatewayWrites;
    public ModelGrantService(EnterpriseStore store,AiJson json,ModelGrantPolicy policy,AiImpactService impacts,AiControlService control,ModelControlImpactSource dependencies) {
        this(store, json, policy, impacts, control, dependencies, null);
    }
    @org.springframework.beans.factory.annotation.Autowired
    public ModelGrantService(EnterpriseStore store,AiJson json,ModelGrantPolicy policy,AiImpactService impacts,AiControlService control,
                             ModelControlImpactSource dependencies, ObjectProvider<GatewayWriteRecovery> gatewayWrites) {
        this.store=store;this.json=json;this.policy=policy;this.impacts=impacts;this.control=control;this.dependencies=dependencies;
        this.gatewayWrites=gatewayWrites;
    }

    public record GrantEdit(String commandId, String expectedVersion, String reason, AllowMode mode, List<String> allow, List<String> deny) { }
    public record GrantView(Layer rules, List<String> effective, String operationId) { }

    public GrantView nativeGrant(EnterpriseActor actor, String type, String id) {
        return read(actor, () -> {
            requireNativeOwner();
            var subject = ModelGrantPolicy.subject(type, id);
            var snapshot = policy.snapshot();
            return new GrantView(snapshot.grant(subject), snapshot.effective(subject).effective(), null);
        });
    }

    public GrantView saveNativeGrant(EnterpriseActor actor, String origin, String type, String id, GrantEdit input) {
        if (input == null) throw AiJson.invalid();
        validate(input.commandId(), input.reason(), input.expectedVersion(), true);
        var subject = ModelGrantPolicy.subject(type, id);
        TargetType target = TargetType.valueOf(type);
        var allow = groupIds(input.allow());
        var deny = groupIds(input.deny());
        if (input.mode() == null || (subject.type() == SubjectType.ENTERPRISE && input.mode() != AllowMode.EXPLICIT)
            || (input.mode() == AllowMode.INHERIT && !allow.isEmpty()) || !Collections.disjoint(allow, deny)) throw AiJson.invalid();
        return command(actor, input.commandId(), "AI_NATIVE_GRANT_SET", type + ":" + id, input, GrantView.class, () -> {
            requireNativeOwner();
            var snapshot = policy.snapshot();
            var before = snapshot.grant(subject);
            ModelControlImpactSource.expected(before.version(), input.expectedVersion(), true);
            snapshot.chain(subject);
            requireActiveGroups(snapshot, before.allow(), allow);
            requireActiveGroups(snapshot, before.deny(), deny);
            if (before.mode() == input.mode() && before.allow().equals(allow) && before.deny().equals(deny))
                return new GrantView(before, snapshot.effective(subject).effective(), null);

            long version = Long.parseLong(before.version()) + 1;
            var saved = new Layer(subject, input.mode(), allow, deny, Long.toString(version));
            var proposed = snapshot.withGrant(saved);
            var recovery = gatewayWrites == null ? null : gatewayWrites.getIfAvailable();
            String operation = null;
            if (recovery != null && recovery.enabled()) {
                var departments = affectedDepartments(snapshot, subject);
                var teams = recovery.provisionedTeams(departments);
                var users = subject.type() == SubjectType.USER ? Long.valueOf(id) : null;
                var participants = users == null ? recovery.participants(departments)
                    : recovery.hasParticipant(users) ? List.of(id) : List.<String>of();
                recovery.requireFree(Kind.MODEL_GRANT_CHANGE, participants, teams);
                var affected = new ArrayList<Subject>(teams.size() + participants.size());
                teams.forEach(team -> affected.add(new Subject(SubjectType.DEPARTMENT, team)));
                participants.forEach(person -> affected.add(new Subject(SubjectType.USER, person)));
                var change = projectionChange(snapshot, proposed, affected);
                if (change.changed()) {
                    operation = recovery.accept(actor, new GatewayWriteRecovery.Submission(input.commandId(), origin),
                        Kind.MODEL_GRANT_CHANGE, target, Long.parseLong(id), version, participants, teams, json.map(before), change.revocation(),
                        input.reason()).operationId();
                }
            }
            writeGrant(actor, before, saved, "AI_NATIVE_GRANT_SET", input.reason());
            return new GrantView(saved, proposed.effective(subject).effective(), operation);
        });
    }

    public long nativeGrantVersion(TargetType target, String id) {
        return store.jdbc().queryForObject("""
            select coalesce((select g.version from enterprise_ai_control_state c
                left join enterprise_ai_model_grant g on g.subject_type=? and g.subject_id=?
                where c.instance_id=1 and c.catalog_owner='LITELLM'),0)
            """, Long.class, target.name(), Long.parseLong(id));
    }

    public Map<String, Object> restoreNativeGrant(EnterpriseActor actor, TargetType target, String id, GatewayWriteRecovery.Change change) {
        var subject = ModelGrantPolicy.subject(target.name(), id);
        var snapshot = policy.snapshot();
        snapshot.chain(subject);
        var current = snapshot.grant(subject);
        if (Long.parseLong(current.version()) != change.businessVersion())
            throw new EnterpriseException("GATEWAY_WRITE_SUPERSEDED", 409, "原授权版本已经变化");
        var before = json.read(json.write(change.before()), Layer.class);
        long version = change.businessVersion() + 1;
        var restored = new Layer(subject, before.mode(), before.allow(), before.deny(), Long.toString(version));
        writeGrant(actor, current, restored, "AI_NATIVE_GRANT_RESTORE", "恢复网关确定失败的授权变更");
        return Map.of("version", version);
    }

    private void writeGrant(EnterpriseActor actor, Layer before, Layer next, String action, String reason) {
        var subject = next.subject();
        String type = subject.type().name();
        long id = Long.parseLong(subject.id()), version = Long.parseLong(next.version());
        store.jdbc().update("""
            insert into enterprise_ai_model_grant(subject_type,subject_id,allow_mode,version) values(?,?,?,?)
            on conflict(subject_type,subject_id) do update set allow_mode=excluded.allow_mode,version=excluded.version,updated_at=now()
            """, type, id, next.mode().name(), version);
        store.jdbc().update("delete from enterprise_ai_model_grant_item where subject_type=? and subject_id=? and native_group_id is not null", type, id);
        var items = new ArrayList<Object[]>();
        next.allow().forEach(group -> items.add(new Object[]{type, id, Long.valueOf(group), "ALLOW"}));
        next.deny().forEach(group -> items.add(new Object[]{type, id, Long.valueOf(group), "DENY"}));
        if (!items.isEmpty()) store.jdbc().batchUpdate("insert into enterprise_ai_model_grant_item(subject_type,subject_id,native_group_id,permission) values(?,?,?,?)", items);
        store.jdbc().update("update enterprise_ai_control_state set catalog_migration=jsonb_set(catalog_migration,'{edited}','true') where instance_id=1");
        control.change("GRANT_CHANGED", type, id, version, true, false);
        store.audit(actor, action, type, id, json.map(before), json.map(next), reason);
    }

    private static List<Long> affectedDepartments(ModelGrantPolicy.Snapshot snapshot, Subject subject) {
        if (subject.type() == SubjectType.USER) {
            long department = snapshot.people().get(Long.parseLong(subject.id())).department();
            return department == 0 ? List.of() : List.of(department);
        }
        return snapshot.departments().keySet().stream().filter(id -> subject.type() == SubjectType.ENTERPRISE
                || snapshot.chain(new Subject(SubjectType.DEPARTMENT, id.toString())).contains(subject)).toList();
    }

    private record ProjectionChange(boolean changed, boolean revocation) { }

    private static ProjectionChange projectionChange(ModelGrantPolicy.Snapshot before, ModelGrantPolicy.Snapshot after, List<Subject> subjects) {
        boolean changed = false;
        for (var subject : subjects) {
            var previous = new HashSet<>(before.effective(subject).effective());
            var current = new HashSet<>(after.effective(subject).effective());
            if (!current.containsAll(previous)) return new ProjectionChange(true, true);
            changed |= !previous.equals(current);
        }
        return new ProjectionChange(changed, false);
    }

    private static List<String> groupIds(List<String> ids) {
        if (ids == null || ids.size() > 10_000) throw AiJson.invalid();
        return ids.stream().map(id -> AiJson.version(id, false)).distinct().sorted().map(String::valueOf).toList();
    }

    private static void requireActiveGroups(ModelGrantPolicy.Snapshot snapshot, List<String> before, List<String> next) {
        if (next.stream().anyMatch(id -> !snapshot.universe().containsKey(id) && !before.contains(id)))
            throw new EnterpriseException("NATIVE_GROUP_CHANGED", 409, "模型组已经变化，请重新读取当前授权和模型组");
    }

    private void requireNativeOwner() {
        if (!"LITELLM".equals(store.jdbc().queryForObject("select catalog_owner from enterprise_ai_control_state where instance_id=1", String.class)))
            throw new EnterpriseException("NATIVE_CATALOG_NOT_ACTIVE", 409, "请先核对并切换模型和凭证目录");
    }
    public DefaultView getDefault(EnterpriseActor actor) {return read(actor,this::defaultView);}
    public DefaultView saveDefault(EnterpriseActor actor,SaveDefault input) {
        if(input==null)throw AiJson.invalid();validate(input.commandId(),input.reason(),input.expectedVersion(),false);AiJson.uuid(input.previewId());
        if(input.modelId()!=null)AiJson.version(input.modelId(),false);
        return command(actor,input.commandId(),"AI_DEFAULT_GRANT_SET","1",input,DefaultView.class,()->{
            var before=defaultView();ModelControlImpactSource.expected(before.version(),input.expectedVersion(),false);
            impacts.confirm(actor,input.previewId(),defaultPreview(input.expectedVersion(),input.modelId()));
            String owner=store.jdbc().queryForObject("select catalog_owner from enterprise_ai_control_state where instance_id=1",String.class);
            if ("FREEZING".equals(owner)) throw new EnterpriseException("CATALOG_MIGRATION_IN_PROGRESS", 409, "模型目录切换期间请稍后保存默认模型");
            boolean nativeOwner="LITELLM".equals(owner);
            String column=nativeOwner?"native_group_id":"model_id";
            store.jdbc().update("update enterprise_ai_model_default set "+column+"=?,version=version+1,updated_at=now() where instance_id=1",input.modelId()==null?null:Long.valueOf(input.modelId()));
            if (nativeOwner) store.jdbc().update("update enterprise_ai_control_state set catalog_migration=jsonb_set(catalog_migration,'{edited}','true') where instance_id=1");
            control.change("DEFAULT_CHANGED","INSTANCE",1,Long.parseLong(before.version())+1,true,false);
            var after=defaultView();store.audit(actor,"AI_DEFAULT_GRANT_SET","INSTANCE","1",json.map(before),json.map(after),input.reason());return after;
        });
    }
    public AiCatalogContracts.Authorization authorization(EnterpriseActor actor,long modelId,String type,String id) {
        actor.requireAiAdmin();store.requireCurrentActor(actor);
        if((type==null)!=(id==null))throw AiJson.invalid();var subject=ModelGrantPolicy.subject(type==null?"ENTERPRISE":type,id==null?"1":id);
        var snapshot=policy.snapshot();var result=snapshot.effective(subject);
        var denied=result.denied().stream().filter(item->item.modelId().equals(String.valueOf(modelId))).findFirst();
        return new AiCatalogContracts.Authorization(subject.type().name(),subject.id(),result.effective().contains(String.valueOf(modelId))?"ALLOWED":"DENIED",snapshot.epoch(),
            denied.map(item->item.reasons().stream().map(DenialReason::code).distinct().toList()).orElse(List.of()),Instant.now().toString());
    }
    public boolean isDefault(long modelId) {return String.valueOf(modelId).equals(defaultView().modelId());}
    private DefaultView defaultView() {var row=dependencies.defaultRow();return new DefaultView(row.get("model_id")==null?null:row.get("model_id").toString(),row.get("version").toString(),control.epoch(),Instant.now().toString());}
    private <T>T read(EnterpriseActor actor,Supplier<T> work) {return store.tx(()->{store.lockInstance();actor.requireAiAdmin();store.requireCurrentActor(actor);return work.get();});}
    private <T>T command(EnterpriseActor actor,String command,String type,String target,Object request,Class<T> result,Supplier<T> work) {
        return json.read(json.write(store.command(actor,command,type,target,json.map(request),()->json.map(work.get()))),result);
    }
    public static void validate(String command,String reason,String version,boolean zero) {AiJson.uuid(command);EnterpriseStore.requireReason(reason);AiJson.version(version,zero);}
    public static PreviewRequest defaultPreview(String version,String id) {return new PreviewRequest(ImpactAction.DEFAULT_SET,"1",version,new Proposed(null,null,null,null,null,null,null,id,null,null,null,null,null,null,null,null,null,null,null));}
}
