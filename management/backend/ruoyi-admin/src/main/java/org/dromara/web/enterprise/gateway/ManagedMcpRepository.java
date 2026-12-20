package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseStore;
import org.dromara.web.enterprise.integration.AiJson;
import java.util.*;

/** Publication is the only connector state owned by dasCowork. All IDs are server-side identities. */
final class ManagedMcpRepository {
    record Binding(String marketplaceId, String pluginId, String appId) {
        Binding {
            for (String s : new String[]{marketplaceId, pluginId, appId})
                if (s == null || s.isBlank() || s.length()>300 || !s.equals(s.strip())
                    || s.chars().anyMatch(Character::isISOControl)) throw AiJson.invalid();
            // The desktop contract caps the encoded app:// mention at 600 characters.
            if (java.net.URLEncoder.encode(appId,java.nio.charset.StandardCharsets.UTF_8)
                .replace("+","%20").length()>594) throw AiJson.invalid();
        }
    }
    record Scope(boolean enabled, boolean enterpriseWide, List<String> departments, List<String> employees, List<Binding> bindings) {
        Scope {
            departments = ids(departments);
            employees = ids(employees);
            if (bindings == null) bindings = List.of();
            if (new HashSet<>(bindings).size()!=bindings.size() || bindings.stream().anyMatch(Objects::isNull))
                throw AiJson.invalid();
            if (enabled && !enterpriseWide && departments.isEmpty() && employees.isEmpty())
                throw AiJson.invalid();
        }
        private static List<String> ids(List<String> values) {
            if (values==null) throw AiJson.invalid();
            values.forEach(id -> AiJson.version(id,false));
            return values.stream().distinct().sorted().toList();
        }
    }
    record Entry(String serverId, String alias, String name, String icon, boolean oauth, Scope scope, boolean syncPending) {}
    private final EnterpriseStore store;
    ManagedMcpRepository(EnterpriseStore store) { this.store=store; }

    private static final String VISIBLE = """
        p.enabled and (p.enterprise_wide or jsonb_exists(p.employees,u.user_id::text)
        or jsonb_exists(p.departments,u.dept_id::text)
        or jsonb_exists_any(p.departments,string_to_array(d.ancestors,',')))
        """;
    private static final String MEMBERS = """
        from enterprise_ai_mcp_publication p cross join sys_user u join sys_dept d on d.dept_id=u.dept_id
        """;
    static List<String> grants(EnterpriseStore store, long user) {
        return grants(store,user,null);
    }
    // Only the publisher may prepare an unconfirmed grant. Issuance, delivery and organization changes see confirmed grants.
    static List<String> grants(EnterpriseStore store, long user, String publishing) {
        return store.jdbc().queryForList("select p.server_id::text " + MEMBERS +
            " where u.user_id=? and (p.pending_teams is null or p.server_id=?::uuid) and " + VISIBLE + " order by 1",
            String.class,user,publishing);
    }
    static List<String> teamGrants(EnterpriseStore store, String team) {
        return store.jdbc().queryForList("select distinct p.server_id::text " + MEMBERS + """
            join enterprise_ai_native_subject n on n.subject_type='DEPARTMENT' and n.subject_id=d.dept_id
            where n.instance_id=1 and n.state='VERIFIED' and n.team_id=? and u.del_flag='0' and
            """ + VISIBLE + " order by 1",String.class,team);
    }

    private static final String PROJECTION = """
        select p.server_id::text,p.alias,p.display_name,p.icon,p.oauth,
            jsonb_build_object('enabled',p.enabled,'enterpriseWide',p.enterprise_wide,
                'employees',p.employees,'departments',p.departments,'bindings',p.bindings)::text,p.pending_teams is not null
        """;
    List<Entry> entries(Long user) {
        String query = user==null ? " from enterprise_ai_mcp_publication p" : MEMBERS+" where u.user_id=? and p.pending_teams is null and "+VISIBLE;
        return select(query+" order by p.alias",user==null ? new Object[0] : new Object[]{user});
    }
    private List<Entry> select(String query, Object... parameters) {
        return store.jdbc().query(PROJECTION + query, (r,i) ->
            new Entry(r.getString(1),r.getString(2),r.getString(3),r.getString(4),r.getBoolean(5),
                NativeProtocolJson.read(r.getString(6),Scope.class),r.getBoolean(7)), parameters);
    }

    Optional<Entry> publication(String id) {
        return select(" from enterprise_ai_mcp_publication p where p.server_id=?", AiJson.uuid(id)).stream().findFirst();
    }

    Entry require(String id, Long user) {
        var uuid=AiJson.uuid(id);
        var matching=user==null
            ? select(" from enterprise_ai_mcp_publication p where p.server_id=?",uuid)
            : select(MEMBERS+" where p.server_id=? and u.user_id=? and p.pending_teams is null and "+VISIBLE,uuid,user);
        return matching.stream().findFirst()
            .orElseThrow(()->new EnterpriseException("MCP_ACCESS_DENIED",403,"连接器不可用或未获授权"));
    }

    void saved(String id, String alias, String name, String icon, boolean oauth) {
        store.jdbc().update("""
            insert into enterprise_ai_mcp_publication(server_id,alias,display_name,icon,oauth) values (?::uuid,?,?,?,?)
            on conflict(server_id) do update set display_name=excluded.display_name,icon=excluded.icon,oauth=excluded.oauth
            """,AiJson.uuid(id),alias,name,icon,oauth);
    }

    private static final String ACTIVE = """
        from enterprise_ai_session_key k join enterprise_ai_desktop_session s on k.session_ref=s.ref
        join sys_user u on s.actor_id=u.user_id join sys_dept d on d.dept_id=u.dept_id
        where k.native_fingerprint is not null and
        """+NativeSessionAccessRepository.LIVE;
    private List<Long> pending(String id) {
        return store.jdbc().queryForList("select distinct u.user_id "+ACTIVE+"""
            and (coalesce(jsonb_exists(coalesce(k.access_applied,k.specification)->'mcpServers',?),false)
                is distinct from exists(select 1 from enterprise_ai_mcp_publication p where p.server_id=?::uuid and
            """ + VISIBLE + ") or jsonb_exists(k.pending_mcp_servers,?))",Long.class,id,id,id);
    }

    private List<String> affectedTeams(String id) {
        return store.jdbc().queryForList("select distinct n.team_id "+MEMBERS+"""
            join enterprise_ai_native_subject n on n.subject_type='DEPARTMENT' and n.subject_id=d.dept_id
            where n.instance_id=1 and n.state='VERIFIED' and u.del_flag='0' and p.server_id=?::uuid and
            """+VISIBLE,String.class,id);
    }

    void publish(String id, Scope scope, NativeSessionAccessService access) {
        publish(require(id,null),scope,access);
    }

    Entry publish(Entry config, Scope scope, NativeSessionAccessService access) {
        String id=config.serverId();
        if (!access.syncEnabled()) throw new EnterpriseException("MCP_SYNC_DISABLED",409,"请先启用会话授权同步");
        var teams=store.tx(()->{
            store.lockInstance();
            // V072's projection is used by the employee directory without giving it a gateway admin credential.
            saved(id,config.alias(),config.name(),config.icon(),config.oauth());
            var affected=new TreeSet<>(affectedTeams(id));
            affected.addAll(store.jdbc().queryForList("""
                select jsonb_array_elements_text(pending_teams) from enterprise_ai_mcp_publication where server_id=?::uuid
                """,String.class,id));
            if (scope.enabled && !scope.bindings.isEmpty() && entries(null).stream().filter(e -> e.scope.enabled && !e.serverId.equals(id))
                .flatMap(e -> e.scope.bindings.stream()).anyMatch(scope.bindings::contains))
                throw new EnterpriseException("MCP_BINDING_CONFLICT",409,"插件应用已绑定到其他已启用连接器");
            store.jdbc().update("""
                update enterprise_ai_mcp_publication set enabled=?,enterprise_wide=?,departments=?::jsonb,
                    employees=?::jsonb,bindings=?::jsonb where server_id=?::uuid
                """,scope.enabled,scope.enterpriseWide,NativeProtocolJson.write(scope.departments),
                NativeProtocolJson.write(scope.employees),NativeProtocolJson.write(scope.bindings),id);
            affected.addAll(affectedTeams(id));
            store.jdbc().update("update enterprise_ai_mcp_publication set pending_teams=?::jsonb where server_id=?::uuid",
                NativeProtocolJson.write(affected),id);
            return Set.copyOf(affected);
        });
        // Native I/O must never run under the instance transaction. Re-publishing retries unfinished changes.
        // Synchronize the department once, even when it contains many active desktop sessions.
        var prepared=new HashSet<String>();
        EnterpriseException failure=null;
        for (String team:teams) {
            try {
                access.synchronizeMcpTeam(team);
                prepared.add(team);
            } catch (EnterpriseException ex) {
                // A failed Team update must not prevent a different employee's Key from being revoked.
                if (failure==null) failure=ex;
            }
        }
        pending(id).forEach(user -> access.synchronizeMcpUser(user,id,prepared));
        if (failure!=null) throw failure;
        return store.tx(()->{
            store.lockInstance();
            if (!pending(id).isEmpty())
                throw new EnterpriseException("MCP_SYNC_PENDING",409,"部分会话权限同步未完成，请重新发布核对");
            store.jdbc().update("update enterprise_ai_mcp_publication set pending_teams=null where server_id=?::uuid",id);
            return require(id,null);
        });
    }

    void remove(String id) {
        store.jdbc().update("delete from enterprise_ai_mcp_publication where server_id=?::uuid and not enabled",id);
    }
}
