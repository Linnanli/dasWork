package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.*;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;
import java.time.Instant;
import java.util.*;
import static org.dromara.web.enterprise.model.AiGrantContracts.*;
import static org.dromara.web.enterprise.integration.AiContracts.*;

/** Current local people/default dependencies; task/route counts stay unknown until their owners connect. */
@Component
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public class ModelControlImpactSource implements AiImpactSource {
    private final EnterpriseStore store;private final AiJson json;private final ModelGrantPolicy policy;
    public ModelControlImpactSource(EnterpriseStore store,AiJson json,ModelGrantPolicy policy) {this.store=store;this.json=json;this.policy=policy;}
    public Set<ImpactAction> actions() {return Set.of(ImpactAction.DEFAULT_SET);}
    public Snapshot inspect(EnterpriseActor actor,PreviewRequest request) {
        if (!"1".equals(request.targetId()) || request.proposed() == null || json.map(request.proposed()).entrySet().stream()
            .anyMatch(field -> field.getValue() != null && !field.getKey().equals("modelId"))) throw AiJson.invalid();

        var current = defaultRow();
        String version = current.get("version").toString();
        expected(version, request.expectedVersion(), false);
        String oldDefault = Objects.toString(current.get("model_id"), null);
        String newDefault = request.proposed().modelId();
        var policySnapshot = policy.snapshot();
        if (newDefault != null) eligible(policySnapshot, newDefault);

        List<ImpactItem> items = new ArrayList<>();
        long affected = 0;
        long defaultLost = 0;
        if (!Objects.equals(oldDefault, newDefault)) {
            for (var person : policySnapshot.people().values().stream().filter(ModelGrantPolicy.Person::active)
                .sorted(Comparator.comparingLong(ModelGrantPolicy.Person::id)).toList()) {
                var user = new Subject(SubjectType.USER, String.valueOf(person.id()));
                var accessible = policySnapshot.effective(user).effective();
                boolean canUseNewDefault = newDefault != null && accessible.contains(newDefault);
                boolean losesDefault = oldDefault != null && accessible.contains(oldDefault) && !canUseNewDefault;
                if (losesDefault || canUseNewDefault) affected++;
                if (losesDefault) {
                    defaultLost++;
                    items.add(new ImpactItem(ImpactType.PERSON, user.id(), person.name(), List.of("DEFAULT_ACCESS_LOST")));
                }
            }
            if (oldDefault != null) {
                items.add(new ImpactItem(ImpactType.DEFAULT, oldDefault, policySnapshot.names().get(oldDefault),
                    List.of("DEFAULT_CLEARED_OR_CHANGED")));
            }
        }
        var models = java.util.stream.Stream.of(oldDefault, newDefault).filter(Objects::nonNull).distinct()
            .sorted(Comparator.comparingLong(Long::parseLong)).toList();
        for (String model : models) {
            items.add(new ImpactItem(ImpactType.MODEL, model, policySnapshot.names().get(model), List.of("CONTROL_CONFIGURATION_CHANGED")));
        }
        return new Snapshot(new Versions(null, null, version, policySnapshot.controlVersion(), policySnapshot.organizationVersion(), List.of()),
            new Counts((long) models.size(), affected, 0L, 0L, defaultLost, null, null, Instant.now().toString()),
            List.copyOf(items), List.of("TASK_AND_DEPLOYMENT_TRACKING_NOT_CONNECTED"), List.of());
    }
    public Map<String,Object> defaultRow() {
        var rows=store.jdbc().queryForList("""
            select d.version, case when c.catalog_owner='LITELLM' then d.native_group_id else d.model_id end model_id
            from enterprise_ai_model_default d join enterprise_ai_control_state c using(instance_id) where d.instance_id=1
            """);
        if(rows.size()!=1)throw new EnterpriseException("CONTROL_STATE_UNAVAILABLE",503,"默认配置状态无法核对");return rows.getFirst();
    }
    public static void eligible(ModelGrantPolicy.Snapshot snapshot,String id) {
        AiJson.version(id,false);var reasons=snapshot.universe().get(id);
        if(reasons==null||!reasons.isEmpty())throw new EnterpriseException("MODEL_NOT_ELIGIBLE",422,"该模型组当前无法设置为默认模型",Map.of("modelId",id,"reasons",reasons==null?List.of("MODEL_NOT_FOUND"):reasons));
    }
    public static void expected(String actual,String expected,boolean zero) {
        if(AiJson.version(actual,zero)!=AiJson.version(expected,zero))throw new EnterpriseException("VERSION_CONFLICT",409,"对象版本已改变",Map.of("currentVersion",actual));
    }
}
