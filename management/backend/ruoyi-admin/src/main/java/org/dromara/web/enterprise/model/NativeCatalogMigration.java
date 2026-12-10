package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.gateway.*;
import org.dromara.web.enterprise.integration.AiContentHash;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;

import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.stream.Collectors;

import static org.dromara.web.enterprise.model.NativeModelGroupRepository.Owner;

/** Reviewed, resumable hand-over of catalog management. Legacy rules and history remain intact for rollback. */
@Service
@ConditionalOnProperty(name = {"enterprise.enabled", "enterprise.ai.native-management.enabled"}, havingValue = "true")
public class NativeCatalogMigration {
    public record Review(String revision, Owner owner, List<InventoryItem> deployments, Map<String, String> modelGroups,
                         List<String> pause, List<String> issues, List<Map<String, Object>> rules, String defaultModel,
                         List<NativeCredentialApiAdapter.NamedObservation> credentials, References references) { }
    public record InventoryItem(String id, String group, String source, boolean paused, String credential) { }
    public record References(List<Map<String, Object>> teams, List<Map<String, Object>> sessionRoutes, List<Map<String, Object>> historicalModels) { }
    public record Confirm(String revision, String reason) { }
    record Receipt(Review plan, String nativeRevision, boolean edited) { }

    private final EnterpriseStore store;
    private final AiJson json;
    private final NativeCatalogApiAdapter api;
    private final NativeCredentialApiAdapter credentials;
    private final NativeModelGroupRepository groups;
    private final CatalogWriteBoundary boundary;
    private final NativeCatalogSettingsService settings;
    private final ObjectProvider<NativeSessionAccessService> access;

    public NativeCatalogMigration(EnterpriseStore store, AiJson json, NativeCatalogApiAdapter api, NativeCredentialApiAdapter credentials,
                                  NativeModelGroupRepository groups, CatalogWriteBoundary boundary,
                                  NativeCatalogSettingsService settings, ObjectProvider<NativeSessionAccessService> access) {
        this.store = store;
        this.json = json;
        this.api = api;
        this.credentials = credentials;
        this.groups = groups;
        this.boundary = boundary;
        this.settings = settings;
        this.access = access;
    }

    public Review preview(EnterpriseActor actor) {
        return boundary.write(() -> {
            requireExclusive(actor);
            return groups.owner() == Owner.JAVA ? inspect(api.deployments()) : receipt().plan();
        });
    }

    public Owner migrate(EnterpriseActor actor, Confirm confirmation) {
        EnterpriseStore.requireReason(confirmation.reason());
        return boundary.write(() -> {
            requireExclusive(actor);
            if (groups.nativeOwner()) return Owner.LITELLM;
            var sessionAccess = access.getIfAvailable();
            if (sessionAccess == null || !sessionAccess.syncEnabled())
                throw new EnterpriseException("SESSION_ACCESS_PROFILE_REQUIRED", 409, "请先启用现有会话的网关授权同步");
            var inventory = api.deployments();
            var pending = groups.owner() == Owner.FREEZING ? receipt() : null;
            if (pending != null && pending.nativeRevision() != null) throw reviewRequired();
            Review plan = pending == null ? inspect(inventory) : pending.plan();
            requireRevision(plan, confirmation.revision());
            if (!plan.issues().isEmpty()) throw new EnterpriseException("CATALOG_MIGRATION_REVIEW_REQUIRED", 409,
                "请先核对遗留写入和无法归属的模型组", Map.of("issues", plan.issues()));
            if (groups.owner() == Owner.JAVA) freeze(actor, plan, inventory);
            requireOriginalInventory(plan, inventory);
            Set<String> pause = Set.copyOf(plan.pause());
            for (var deployment : inventory) {
                if (pause.contains(deployment.id()) && !deployment.blocked()) {
                    store.requireCurrentActor(actor);
                    api.pause(deployment.id(), true);
                }
            }
            var migrated = api.deployments();
            requireOriginalInventory(plan, migrated);
            if (migrated.stream().anyMatch(row -> pause.contains(row.id()) && !row.blocked())) throw reviewRequired();
            var nativeCredentials = credentialInventory();
            String revision = nativeRevision(migrated, nativeCredentials);
            return store.tx(() -> {
                store.lockInstance();
                store.requireCurrentActor(actor);
                var before = inventory.stream().map(row -> pause.contains(row.id()) && row.blocked()
                    ? new NativeCatalogApiAdapter.Deployment(row.id(), row.group(), row.model(), row.credential(), row.businessModel(),
                        row.database(), false, row.mode(), row.createdBy(), row.updatedAt(), row.teamId(), row.accessGroups()) : row).toList();
                requireRevision(inspectLocal(before, Owner.JAVA, nativeCredentials, plan.references()), plan.revision());
                installReferences(migrated, plan);
                setOwner(Owner.LITELLM, new Receipt(plan, revision, false));
                groups.publish();
                store.audit(actor, "AI_CATALOG_MIGRATE", "INSTANCE", 1, Map.of("owner", "JAVA"),
                    Map.of("owner", "LITELLM", "revision", plan.revision()), confirmation.reason());
                return Owner.LITELLM;
            });
        });
    }

    public Owner rollback(EnterpriseActor actor, Confirm confirmation) {
        EnterpriseStore.requireReason(confirmation.reason());
        return boundary.write(() -> {
            requireExclusive(actor);
            Owner owner = groups.owner();
            if (owner == Owner.JAVA) return owner;
            var receipt = receipt();
            requireRevision(receipt.plan(), confirmation.revision());
            var inventory = api.deployments();
            if (receipt.edited() || (owner == Owner.LITELLM && !receipt.nativeRevision().equals(nativeRevision(inventory, credentialInventory()))))
                throw new EnterpriseException("CATALOG_ROLLBACK_REVIEW_REQUIRED", 409, "切换后网关或企业规则已变更，请核对后再执行回退");
            requireOriginalInventory(receipt.plan(), inventory);
            if (owner == Owner.LITELLM) {
                store.tx(() -> {
                    store.lockInstance();
                    store.requireCurrentActor(actor);
                    setOwner(Owner.FREEZING, receipt);
                    groups.publish();
                    return null;
                });
            }
            var pause = Set.copyOf(receipt.plan().pause());
            var sessionAccess = access.getIfAvailable();
            if (receipt.nativeRevision() != null && !pause.isEmpty() && (sessionAccess == null || !sessionAccess.currentPermissionsVerified()))
                throw new EnterpriseException("NATIVE_GROUP_DRAINING", 409, "正在核对回退后的旧授权，请稍后继续回退");
            for (var deployment : inventory) {
                if (pause.contains(deployment.id()) && deployment.blocked()) {
                    store.requireCurrentActor(actor);
                    api.pause(deployment.id(), false);
                }
            }
            var restored = api.deployments();
            requireOriginalInventory(receipt.plan(), restored);
            if (restored.stream().anyMatch(row -> pause.contains(row.id()) && row.blocked())) throw reviewRequired();
            return store.tx(() -> {
                store.lockInstance();
                store.requireCurrentActor(actor);
                store.jdbc().update("delete from enterprise_ai_model_grant_item where native_group_id is not null");
                store.jdbc().update("update enterprise_ai_model_default set native_group_id=null where instance_id=1");
                store.jdbc().update("update enterprise_ai_model_group_ref set state='RETIRED',pending_deployment=null,pending_name=null,pending_sent_at=null where state<>'RETIRED'");
                setOwner(Owner.JAVA, null);
                groups.publish();
                store.audit(actor, "AI_CATALOG_ROLLBACK", "INSTANCE", 1, Map.of("owner", owner.name()),
                    Map.of("owner", "JAVA", "revision", receipt.plan().revision()), confirmation.reason());
                return Owner.JAVA;
            });
        });
    }

    private Review inspect(List<NativeCatalogApiAdapter.Deployment> inventory) {
        var nativeCredentials = credentialInventory();
        return store.readSnapshot(() -> inspectLocal(inventory, groups.owner(), nativeCredentials, references()));
    }

    private Review inspectLocal(List<NativeCatalogApiAdapter.Deployment> inventory, Owner owner,
                                List<NativeCredentialApiAdapter.NamedObservation> nativeCredentials, References references) {
        var nativeIds = inventory.stream().collect(Collectors.toMap(NativeCatalogApiAdapter.Deployment::id, row -> row));
        var rules = store.jdbc().queryForList("""
            select g.subject_type,g.subject_id::text,g.allow_mode,g.version::text,i.model_id::text,i.permission
            from enterprise_ai_model_grant g left join enterprise_ai_model_grant_item i using(subject_type,subject_id)
            where i.native_group_id is null order by g.subject_type,g.subject_id,i.model_id
            """);
        String selected = store.jdbc().queryForObject("select model_id::text from enterprise_ai_model_default where instance_id=1", String.class);
        var explicit = rules.stream().map(row -> (String) row.get("model_id")).filter(Objects::nonNull).collect(Collectors.toSet());
        if (selected != null) explicit.add(selected);
        var map = new TreeMap<String, String>();
        var pause = new TreeSet<String>();
        var disabledGroups = new HashSet<String>();
        var disabledDeployments = new HashSet<String>();
        var issues = pending();
        store.jdbc().queryForList("""
            select m.id::text,coalesce(m.native_group_model_id,m.id)::text owner_id,coalesce(m.native_model_id,old.deployment_id)::text deployment_id,
                   m.enabled,coalesce(parent.enabled,m.enabled) group_enabled,m.native_deleted_at,provider.state as provider_state
            from enterprise_ai_model m
            left join enterprise_ai_model parent on parent.id=m.native_group_model_id
            left join enterprise_ai_native_model_revision old on (old.model_id,old.model_revision,old.price_revision)
                =(m.id,m.active_revision,m.active_price_revision)
            left join enterprise_ai_model_revision r on (r.model_id,r.revision)=(m.id,coalesce(m.current_native_mapping_revision,m.active_revision))
            left join enterprise_ai_provider provider on provider.id=r.provider_id order by m.id
            """).forEach(row -> {
            String id = (String) row.get("id"), ownerId = (String) row.get("owner_id");
            var actual = nativeIds.get(row.get("deployment_id"));
            if (actual == null || row.get("native_deleted_at") != null || !NativeModelGroupRepository.exactName(actual.group())
                || actual.teamId() != null || actual.businessModel() != null && !actual.businessModel().equals(id)) {
                if (explicit.contains(id) || Boolean.TRUE.equals(row.get("enabled"))) issues.add("MODEL_MAPPING:" + id);
                return;
            }
            String mapped = map.putIfAbsent(ownerId, actual.group());
            if (mapped != null && !mapped.equals(actual.group())) issues.add("MODEL_MAPPING_SPLIT:" + ownerId);
            if (Boolean.FALSE.equals(row.get("group_enabled"))) disabledGroups.add(actual.group());
            if (Set.of("DISABLED", "ARCHIVED").contains(Objects.toString(row.get("provider_state"), ""))) disabledDeployments.add(actual.id());
        });
        for (var deployment : inventory) {
            if (deployment.blocked() || deployment.teamId() != null
                || !disabledGroups.contains(deployment.group()) && !disabledDeployments.contains(deployment.id())) continue;
            if (deployment.database()) pause.add(deployment.id());
            else issues.add("CONFIG_DEPLOYMENT:" + deployment.id());
        }
        map.entrySet().stream().collect(Collectors.groupingBy(Map.Entry::getValue)).forEach((route, rows) -> {
            if (rows.size() > 1) issues.add("AMBIGUOUS_GROUP:" + route);
        });
        explicit.stream().filter(id -> !map.containsKey(id)).forEach(id -> issues.add("UNRESOLVED_RULE:" + id));
        var rows = inventory.stream().map(row -> new InventoryItem(row.id(), row.group(), row.database() ? "DB" : "CONFIG",
            row.blocked(), row.credential())).sorted(Comparator.comparing(InventoryItem::id)).toList();
        var decisions = List.of(rows, map, List.copyOf(pause), List.copyOf(issues), rules, Objects.toString(selected, ""), nativeCredentials);
        return new Review(digest(decisions), owner, rows, map, List.copyOf(pause), List.copyOf(issues), rules, selected,
            nativeCredentials, references);
    }

    private References references() {
        var teams = store.jdbc().queryForList("""
            select subject_id::text as department_id,team_id,team_access_state as state,team_access_routes::text as routes
            from enterprise_ai_native_subject where subject_type='DEPARTMENT' and team_id is not null order by subject_id
            """);
        var keys = store.jdbc().queryForList("""
            select routes,count(*) as keys from (
                select coalesce(k.access_applied,k.specification)->>'routes' as routes from enterprise_ai_session_key k
                where k.cleanup_state not in ('EXPIRED','CONFIRMED') and k.native_expires_at>now()
            ) live group by routes order by routes
            """);
        var history = store.jdbc().queryForList("""
            select model_id::text,count(*) as bindings from enterprise_ai_binding group by model_id order by model_id
            """);
        return new References(teams, keys, history);
    }

    private TreeSet<String> pending() {
        return new TreeSet<>(store.jdbc().queryForList("""
            select 'OPERATION:'||id from enterprise_ai_operation
              where kind in ('CREDENTIAL_REPLACE','MODEL_CHECK','MODEL_REGISTER','MODEL_ACTIVATE','REVISION_RETIRE',
                             'PERSON_TRANSFER','DEPARTMENT_MOVE','MODEL_GRANT_CHANGE','GATEWAY_COMPENSATION')
                and state in ('ACCEPTED','RUNNING','UNKNOWN','RECOVERY_REQUIRED')
            union all select 'CONFIGURATION:'||command_id from enterprise_ai_native_model_configuration where state in ('SENDING','UNKNOWN')
            union all select 'NAMED_CREDENTIAL:'||name from enterprise_ai_named_credential where state in ('SENDING','UNKNOWN')
            union all select 'DELETE_MODEL:'||model_id from enterprise_ai_native_model_deletion where state in ('SENDING','UNKNOWN')
            union all select 'DELETE_PROVIDER_CREDENTIAL:'||provider_id from enterprise_ai_native_credential_deletion where state in ('SENDING','UNKNOWN')
            """, String.class));
    }

    private void installReferences(List<NativeCatalogApiAdapter.Deployment> inventory, Review plan) {
        var refs = new HashMap<String, Long>();
        globalGroups(inventory).forEach((route, deployments) -> refs.put(route, groups.insert(route, deployments)));
        plan.modelGroups().forEach((model, route) -> {
            long ref = refs.get(route);
            store.jdbc().update("""
                insert into enterprise_ai_model_grant_item(subject_type,subject_id,native_group_id,permission)
                select subject_type,subject_id,?,permission from enterprise_ai_model_grant_item where model_id=?
                """, ref, Long.parseLong(model));
            if (model.equals(plan.defaultModel())) store.jdbc().update("update enterprise_ai_model_default set native_group_id=? where instance_id=1", ref);
        });
    }

    static Map<String, Set<String>> globalGroups(List<NativeCatalogApiAdapter.Deployment> inventory) {
        var global = new TreeMap<String, Set<String>>();
        for (var row : inventory) {
            if (row.teamId() == null && NativeModelGroupRepository.exactName(row.group()))
                global.computeIfAbsent(row.group(), ignored -> new TreeSet<>()).add(row.id());
        }
        return global;
    }

    private void freeze(EnterpriseActor actor, Review plan, List<NativeCatalogApiAdapter.Deployment> inventory) {
        store.tx(() -> {
            store.lockInstance();
            store.requireCurrentActor(actor);
            requireRevision(inspectLocal(inventory, Owner.JAVA, plan.credentials(), plan.references()), plan.revision());
            setOwner(Owner.FREEZING, new Receipt(plan, null, false));
            return null;
        });
    }

    private void setOwner(Owner owner, Receipt receipt) {
        store.jdbc().update("update enterprise_ai_control_state set catalog_owner=?,catalog_migration=?::jsonb where instance_id=1",
            owner.name(), receipt == null ? null : json.write(receipt));
    }

    private Receipt receipt() {
        String stored = store.jdbc().queryForObject("select catalog_migration::text from enterprise_ai_control_state where instance_id=1", String.class);
        if (stored == null) throw new EnterpriseException("CATALOG_MIGRATION_NOT_FOUND", 404, "当前实例没有目录迁移记录");
        return json.read(stored, Receipt.class);
    }

    private void requireExclusive(EnterpriseActor actor) {
        actor.requireAiAdmin();
        store.requireCurrentActor(actor);
        if (!settings.ownsGateway()) throw new EnterpriseException("NATIVE_CATALOG_SCOPE_FORBIDDEN", 403, "当前企业未独占网关管理入口");
    }

    private String nativeRevision(List<NativeCatalogApiAdapter.Deployment> inventory, List<NativeCredentialApiAdapter.NamedObservation> nativeCredentials) {
        return digest(List.of(inventory.stream().sorted(Comparator.comparing(NativeCatalogApiAdapter.Deployment::id)).toList(),
            nativeCredentials, api.retrySettings()));
    }

    private List<NativeCredentialApiAdapter.NamedObservation> credentialInventory() {
        return credentials.listNamed().stream().sorted(Comparator.comparing(NativeCredentialApiAdapter.NamedObservation::name)).toList();
    }

    private String digest(Object content) { return AiContentHash.sha256(json.write(content).getBytes(StandardCharsets.UTF_8)); }

    private static void requireRevision(Review review, String expected) {
        if (!review.revision().equals(expected)) throw reviewRequired();
    }

    private static void requireOriginalInventory(Review review, List<NativeCatalogApiAdapter.Deployment> inventory) {
        if (review.deployments().size() != inventory.size()) throw reviewRequired();
        var actual = inventory.stream().collect(Collectors.toMap(NativeCatalogApiAdapter.Deployment::id, row -> row));
        for (var item : review.deployments()) {
            var current = actual.get(item.id());
            if (current == null || !item.group().equals(current.group()) || !Objects.equals(item.credential(), current.credential())
                || current.database() != "DB".equals(item.source()) || (!review.pause().contains(item.id()) && current.blocked() != item.paused()))
                throw reviewRequired();
        }
    }

    private static EnterpriseException reviewRequired() {
        return new EnterpriseException("CATALOG_MIGRATION_CHANGED", 409, "迁移清单已变化，请重新核对网关和企业授权");
    }
}
