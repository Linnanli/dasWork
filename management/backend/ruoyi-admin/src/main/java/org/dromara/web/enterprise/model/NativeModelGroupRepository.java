package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseStore;
import org.dromara.common.json.utils.JsonUtils;
import org.dromara.web.enterprise.gateway.NativeModelAccessContract;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Repository;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.*;

@Repository
@ConditionalOnProperty(name = "enterprise.enabled", havingValue = "true")
public class NativeModelGroupRepository {
    public enum Owner { JAVA, FREEZING, LITELLM }
    record Ownership(Owner owner, boolean hasMigration) { }
    public record Group(long id, String reference, long revision, String name, Set<String> deployments, String state,
                        String pendingDeployment, String pendingName, boolean sent) {
        NativeModelPermissionProjection.Route route() {
            return NativeModelPermissionProjection.Route.group(Long.toString(id), Long.toString(revision), reference, name);
        }
    }

    private final EnterpriseStore store;
    private final AiControlService control;

    public NativeModelGroupRepository(EnterpriseStore store, AiControlService control) {
        this.store = store;
        this.control = control;
    }

    public Owner owner() {
        return store.jdbc().queryForList("select catalog_owner from enterprise_ai_control_state where instance_id=1", String.class)
            .stream().findFirst().map(Owner::valueOf).orElse(Owner.JAVA);
    }

    public boolean nativeOwner() { return owner() == Owner.LITELLM; }

    Ownership ownership() {
        return store.jdbc().queryForObject("select catalog_owner, catalog_migration is not null from enterprise_ai_control_state where instance_id=1",
            (row, index) -> new Ownership(Owner.valueOf(row.getString(1)), row.getBoolean(2)));
    }

    public List<Group> current() { return groups("where state<>'RETIRED' order by id"); }

    Set<String> retiredNames() {
        return Set.copyOf(store.jdbc().queryForList("select distinct name from enterprise_ai_model_group_ref where state='RETIRED'", String.class));
    }

    List<Group> active(Long id) {
        return id == null ? groups("where state='ACTIVE' order by id") : groups("where state='ACTIVE' and id=?", id);
    }

    private List<Group> groups(String where, Object... args) {
        return store.jdbc().query("select * from enterprise_ai_model_group_ref " + where, NativeModelGroupRepository::group, args);
    }

    private static Group group(ResultSet row, int index) throws SQLException {
        return new Group(row.getLong("id"), row.getString("reference"), row.getLong("revision"), row.getString("name"),
            Set.of((String[]) row.getArray("deployment_ids").getArray()), row.getString("state"),
            row.getString("pending_deployment"), row.getString("pending_name"), row.getTimestamp("pending_sent_at") != null);
    }

    long insert(String name, Set<String> deployments) {
        return Objects.requireNonNull(store.jdbc().queryForObject("""
            insert into enterprise_ai_model_group_ref(name,deployment_ids)
            values(?,array(select jsonb_array_elements_text(?::jsonb))) returning id
            """, Long.class, name, JsonUtils.toJsonString(new TreeSet<>(deployments))));
    }

    void updateDeployments(Group group, Set<String> deployments) {
        if (!group.deployments.equals(deployments)) store.jdbc().update("""
            update enterprise_ai_model_group_ref set deployment_ids=array(select jsonb_array_elements_text(?::jsonb)) where id=?
            """, JsonUtils.toJsonString(new TreeSet<>(deployments)), group.id);
    }

    void finish(Group group, String name, Set<String> deployments) {
        store.jdbc().update("""
            update enterprise_ai_model_group_ref set state=?, name=?, revision=revision+1,
                deployment_ids=array(select jsonb_array_elements_text(?::jsonb)),
                pending_deployment=null,pending_name=null,pending_sent_at=null where id=?
            """, deployments.isEmpty() ? "RETIRED" : "ACTIVE", name,
            JsonUtils.toJsonString(new TreeSet<>(deployments.isEmpty() ? group.deployments : deployments)), group.id);
    }

    void begin(Group group, String deployment, String name) {
        store.jdbc().update("""
            update enterprise_ai_model_group_ref set state='DRAINING',pending_deployment=?,pending_name=? where id=?
            """, deployment, name, group.id);
        publish();
    }

    void markSent(Group group, boolean sent) {
        store.jdbc().update("""
            update enterprise_ai_model_group_ref set pending_sent_at=case when ? then clock_timestamp() else null end
            where id=? and state='DRAINING'
            """, sent, group.id);
    }

    void publish() {
        long version = store.jdbc().queryForObject("select version+1 from enterprise_ai_control_state where instance_id=1", Long.class);
        control.change("CATALOG_CHANGED", "INSTANCE", 1, version, true, true);
    }

    static boolean exactName(String name) {
        try { NativeModelAccessContract.route(name); return true; }
        catch (EnterpriseException rejected) { return false; }
    }
}
