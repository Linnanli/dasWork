package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.AiJson;
import org.dromara.web.enterprise.model.*;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.*;

import static org.dromara.web.enterprise.model.AiGrantContracts.*;

/** Current native authorization results on the existing session Key association. */
public final class NativeSessionAccessRepository {
    record FirstAttempt(String batchId,Instant cutoff) { }
    record TeamAttempt(Instant started, boolean observeOnly) { }
    record TeamWork(long department, String batchId, NativeModelAccessContract.TeamScope scope) { }
    record MemberAccess(long user, String batchId, NativeV1Contracts.KeyBinding binding,
                        NativeModelAccessContract.TeamScope team, List<String> routes, List<String> mcpServers, String publishing) { }
    record KeyAccess(NativeSessionKeyContract.AccessUpdate update, boolean writeKey, boolean sameTeam,
                     Set<String> pendingServers, boolean reconcile) { }
    record MemberWork(MemberAccess member, List<KeyAccess> keys, boolean checkOldMemberships) { }
    static final String LIVE="""
        s.purpose='NORMAL' and s.revoked_at is null and s.expires_at>clock_timestamp()
        and u.del_flag='0' and u.status='0' and u.account_status='ACTIVE' and u.credential_kind is null
        and s.auth_version=u.auth_version and (k.native_expires_at is null or k.native_expires_at>clock_timestamp())
        """;
    private static final String FIRST_SCOPE="""
        (exists(select 1 from enterprise_ai_control_outbox e where e.session_sync_batch_id=?::uuid
            and e.session_sync_claimed_at=? and
            (e.target_type in ('INSTANCE','ENTERPRISE','MODEL','PROVIDER')
             or e.target_type='USER' and u.user_id=e.target_id
             or e.target_type='DEPARTMENT' and
                (u.dept_id=e.target_id or exists(select 1 from sys_dept d where d.dept_id=u.dept_id
                    and (','||d.ancestors||',') like '%,'||e.target_id::text||',%')
                 or exists(select 1 from enterprise_ai_native_subject n where n.subject_type='DEPARTMENT' and n.subject_id=e.target_id
                    and (jsonb_exists(k.specification->'binding'->'ancestorTags',n.native_id)
                        or jsonb_exists(k.access_applied->'binding'->'ancestorTags',n.native_id)))))
         )
         or exists(select 1 from enterprise_ai_native_permission_batch b
            join enterprise_ai_native_permission_scope desired on desired.batch_id=b.id
                and desired.subject_type='USER' and desired.subject_id=u.user_id and not desired.removed
            left join enterprise_ai_native_permission_scope prior on prior.batch_id=b.previous_batch_id
                and prior.subject_type='USER' and prior.subject_id=u.user_id
            where b.id=?::uuid and (b.previous_batch_id is null or prior.subject_id is null or prior.models is distinct from desired.models)))
        and k.claimed_at<=?
        and k.access_batch_id is distinct from ?::uuid
        """;
    private static final String SESSION_ROWS = """
        from enterprise_ai_session_key k join enterprise_ai_desktop_session s on s.ref=k.session_ref
        join sys_user u on u.user_id=s.actor_id
        """;
    private static final String USER_SCOPE = """
        left join enterprise_ai_native_permission_scope d on d.batch_id=?::uuid
            and d.subject_type='USER' and d.subject_id=u.user_id and not d.removed
        """;
    private static final String SCOPE_ROUTES = """
        select coalesce(jsonb_agg(distinct r.route collate "C" order by r.route collate "C"),'[]'::jsonb) routes
        from jsonb_array_elements(d.models) model
        cross join lateral enterprise_ai_native_permission_route(model.value) r(route)
        """;
    private static final String TEAM_ROWS = """
        from enterprise_ai_native_permission_scope d
        join enterprise_ai_native_subject m on m.instance_id=1 and m.subject_type='DEPARTMENT'
            and m.subject_id=d.subject_id and m.state='VERIFIED'
        cross join lateral (
        """ + SCOPE_ROUTES + """
        ) desired
        where d.batch_id=?::uuid and d.subject_type='DEPARTMENT'
        """;
    private static final String TEAM_CHANGED = "m.team_access_routes is distinct from desired.routes";
    private final EnterpriseStore store;private final AiJson json;private final NativeSessionKeyRepository keys;
    private final NativeKeyBindingResolver bindings;private final NativeModelPermissionRepository permissions;
    public NativeSessionAccessRepository(EnterpriseStore store,AiJson json,NativeSessionKeyRepository keys,
                                         NativeKeyBindingResolver bindings,NativeModelPermissionRepository permissions){
        this.store=store;this.json=json;this.keys=keys;this.bindings=bindings;this.permissions=permissions;
    }
    List<Long> firstUsers(FirstAttempt attempt, long after, boolean zeroPermission) {
        return store.tx(() -> {
            if (!isCurrent(attempt.batchId())) return List.of();
            var args = new ArrayList<Object>();
            args.add(attempt.batchId());
            args.addAll(firstArgs(attempt));
            args.add(zeroPermission);
            args.add(after);
            return store.jdbc().queryForList("select distinct u.user_id " + SESSION_ROWS + USER_SCOPE + " where " + LIVE +
                " and not enterprise_gateway_write_owns('users',u.user_id) and " + FIRST_SCOPE + " and coalesce(d.models='[]'::jsonb,false)=? and u.user_id>? order by u.user_id limit 32",
                Long.class, args.toArray());
        });
    }

    List<TeamWork> firstTeams(String batch, long after) {
        return store.tx(() -> isCurrent(batch) ? teams(batch, " and " + TEAM_CHANGED +
            " and not enterprise_gateway_write_owns('departments',d.subject_id) and d.subject_id>? order by d.subject_id limit 32", after) : List.of());
    }

    /** A department can acquire its first verified mapping after the current D01 batch was claimed. */
    String uninitializedTeamBatch() {
        return store.jdbc().queryForList("""
            select h.batch_id::text from enterprise_ai_native_permission_head h where h.instance_id=1
                and exists(select 1 from enterprise_ai_native_subject m join enterprise_ai_native_permission_scope d
                    on d.batch_id=h.batch_id and d.subject_type=m.subject_type and d.subject_id=m.subject_id
                    where m.instance_id=1 and m.subject_type='DEPARTMENT' and m.state='VERIFIED' and m.team_access_state is null
                      and not enterprise_gateway_write_owns('departments',m.subject_id))
            """, String.class).stream().findFirst().orElse(null);
    }

    private List<TeamWork> teams(String batch, String where, Object... filters) {
        var args = new ArrayList<>();
        args.add(batch);
        args.addAll(Arrays.asList(filters));
        return store.jdbc().query("select d.subject_id,m.team_id,m.organization_id,desired.routes " + TEAM_ROWS + where,
            (row, number) -> new TeamWork(row.getLong("subject_id"), batch,
                new NativeModelAccessContract.TeamScope(row.getString("team_id"), row.getString("organization_id"),
                    List.of(json.read(row.getString("routes"), String[].class)))), args.toArray());
    }

    /** Read back an earlier uncertain attempt for the same routes. A changed route set gets its first write. */
    Optional<TeamAttempt> beginTeam(String batch, NativeModelAccessContract.TeamScope scope) {
        return store.tx(() -> {
            store.lockInstance();
            if (!isCurrent(batch)) throw unavailable("SESSION_ACCESS_SOURCE_CHANGED");
            String routes = json.write(scope.routes());
            var mapping = store.jdbc().queryForMap("""
                select subject_id,team_access_state,team_access_failure,team_access_checked_at,team_access_routes=?::jsonb as same_routes,
                    team_access_state='APPLIED' and team_access_routes @> ?::jsonb as covers_routes
                from enterprise_ai_native_subject where instance_id=1 and subject_type='DEPARTMENT' and state='VERIFIED'
                    and team_id=? and organization_id=?
                """, routes, routes, scope.teamId(), scope.organizationId());
            boolean sameRoutes = Boolean.TRUE.equals(mapping.get("same_routes"));
            String state = (String) mapping.get("team_access_state");
            if (sameRoutes && "APPLIED".equals(state)) return Optional.empty();
            if (owned("departments", EnterpriseStore.number(mapping.get("subject_id"))))
                throw unavailable("SESSION_ACCESS_OPERATION_PENDING");
            if (sameRoutes) {
                if ("PENDING".equals(state) || "UNKNOWN".equals(state))
                    return Optional.of(new TeamAttempt(EnterpriseStore.instant(mapping.get("team_access_checked_at")), true));
                throw unavailable(Objects.toString(mapping.get("team_access_failure"), "SESSION_ACCESS_TEAM_PENDING"));
            }
            requireTeamExpansion(batch, EnterpriseStore.number(mapping.get("subject_id")), scope, Boolean.TRUE.equals(mapping.get("covers_routes")));
            var started = store.jdbc().queryForObject("""
                update enterprise_ai_native_subject set team_access_routes=?::jsonb,team_access_state='PENDING',
                    team_access_failure=null,team_access_checked_at=clock_timestamp()
                where instance_id=1 and subject_type='DEPARTMENT' and team_id=? and organization_id=?
                returning team_access_checked_at
                """, Timestamp.class, routes, scope.teamId(), scope.organizationId());
            return Optional.of(new TeamAttempt(started.toInstant(), false));
        });
    }

    private void requireTeamExpansion(String batch, long department, NativeModelAccessContract.TeamScope scope, boolean covers) {
        if (!scope.blocked() && !covers && hasUnconfirmedZeroPermissionKeys(batch, department, scope.teamId()))
            throw unavailable("SESSION_ACCESS_TEAM_WAITING_FOR_KEY_BLOCK");
    }

    private boolean hasUnconfirmedZeroPermissionKeys(String batch, long department, String team) {
        // Unknown creation has no deliverable secret. Its Key is checked separately at delivery.
        return Boolean.TRUE.equals(store.jdbc().queryForObject("select exists(select 1 " + SESSION_ROWS + USER_SCOPE +
            " where " + LIVE + """
                and d.models='[]'::jsonb and k.native_fingerprint is not null
                and (u.dept_id=? or k.specification->'binding'->>'teamId'=?
                    or k.access_applied->'binding'->>'teamId'=?)
                and not coalesce((k.access_state is null or k.access_state='APPLIED')
                    and coalesce(k.access_applied,k.specification)->'routes'='[]'::jsonb,false))
            """, Boolean.class, batch, department, team, team));
    }

    void finishTeam(NativeModelAccessContract.TeamScope scope, Instant started, String state, String failure) {
        store.tx(() -> {
            store.lockInstance();
            // A completed native read describes the recorded attempt even when a new projection was published.
            // Callers compare these observed routes against the newest projection before depending on them.
            int changed = store.jdbc().update("""
                update enterprise_ai_native_subject set team_access_state=?,team_access_failure=?,team_access_checked_at=clock_timestamp()
                where instance_id=1 and subject_type='DEPARTMENT' and team_id=? and organization_id=?
                    and team_access_state in ('PENDING','UNKNOWN') and team_access_checked_at=?
                """, state, failure, scope.teamId(), scope.organizationId(), Timestamp.from(started));
            if (changed != 1 && "APPLIED".equals(state)) throw unavailable("SESSION_ACCESS_SOURCE_CHANGED");
            return null;
        });
    }

    MemberAccess creationAccess(EnterpriseSessions.DesktopOrigin origin, NativeSessionKeyContract.Specification spec) {
        return store.tx(() -> {
            keys.requireLive(origin);
            long user = origin.userId();
            if (owned("users", user) || owned("departments", EnterpriseStore.number(store.user(user).get("dept_id"))))
                throw unavailable("SESSION_ACCESS_OPERATION_PENDING");
            var member = memberAccess(user);
            var current = new NativeSessionKeyContract.Specification(spec.sessionRef(), spec.durationSeconds(),
                member.binding(), member.routes(), member.mcpServers());
            if (!current.equals(spec)) throw unavailable("SESSION_ACCESS_SOURCE_CHANGED");
            return member;
        });
    }

    Optional<MemberWork> beginMember(long user, String batch, String lateSession) {
        return beginMember(user,batch,lateSession,null,Set.of());
    }

    Optional<MemberWork> beginMember(long user, String batch, String lateSession, String publishing, Set<String> preparedTeams) {
        return store.tx(() -> {
            store.lockInstance();
            if (batch != null && !isCurrent(batch)) return Optional.empty();
            if (owned("users", user)) return Optional.empty();
            var member = memberAccess(user,publishing);
            // Never add to a Key before its Team is ready. Removals must run even after a Team failure.
            if (publishing!=null && member.mcpServers().contains(publishing) && !preparedTeams.contains(member.team().teamId()))
                return Optional.empty();
            var rows = store.jdbc().queryForList("select k.* " + SESSION_ROWS + " where u.user_id=? and " + LIVE +
                " order by k.session_ref", user);
            if (lateSession != null && rows.stream().noneMatch(row -> lateSession.equals(row.get("session_ref").toString())
                && row.get("native_fingerprint") != null && row.get("access_state") == null)) return Optional.empty();

            var updates = new ArrayList<KeyAccess>();
            boolean needed = false;
            boolean checkOldMemberships = false;
            for (var row : rows) {
                var association = keys.association(row);
                var original = association.specification();
                var applied = row.get("access_applied") == null ? original :
                    json.read(row.get("access_applied").toString(), NativeSessionKeyContract.Specification.class);
                var desired = new NativeSessionKeyContract.Specification(original.sessionRef(), original.durationSeconds(),
                    member.binding(), member.routes(), member.mcpServers());
                boolean unresolved = row.get("access_state") != null && !"APPLIED".equals(row.get("access_state"));
                var pending = new TreeSet<String>();
                if (unresolved && row.get("pending_mcp_servers")!=null)
                    pending.addAll(Arrays.asList(json.read(row.get("pending_mcp_servers").toString(),String[].class)));
                boolean reconcile = !pending.isEmpty();
                for (var id : applied.mcpServers()) if (!desired.mcpServers().contains(id)) pending.add(id);
                for (var id : desired.mcpServers()) if (!applied.mcpServers().contains(id)) pending.add(id);
                if (publishing!=null && !pending.contains(publishing)) continue;
                needed |= unresolved || !applied.sameAccess(desired);
                boolean sameTeam = applied.binding().teamId().equals(member.binding().teamId());
                checkOldMemberships |= unresolved || !sameTeam;
                if (association.nativeKey() == null) continue;
                var update = new NativeSessionKeyContract.AccessUpdate(original, association.nativeKey(), member.binding(), member.routes(), member.mcpServers());
                updates.add(new KeyAccess(update, unresolved || !applied.sameBinding(desired) || !applied.mcpServers().equals(desired.mcpServers()) || applied.blocked() != desired.blocked(),
                    sameTeam, pending, reconcile));
            }
            if (!needed) return Optional.empty();
            for (var key : updates) writeResult(member, key, "PENDING", null);
            return Optional.of(new MemberWork(member, List.copyOf(updates), checkOldMemberships));
        });
    }

    MemberAccess memberAccess(long user) {
        return memberAccess(user,null);
    }

    private MemberAccess memberAccess(long user, String publishing) {
        var desired = currentUserAccess(user);
        var binding = bindings.observeCurrentInTransaction(user);
        String department = store.user(user).get("dept_id").toString();
        var team = permissions.desired(new Subject(SubjectType.DEPARTMENT, department))
            .filter(value -> !value.removed() && value.batchId().equals(desired.batchId()))
            .orElseThrow(() -> unavailable("SESSION_ACCESS_SOURCE_UNAVAILABLE"));
        return new MemberAccess(user, desired.batchId(), binding,
            new NativeModelAccessContract.TeamScope(binding.teamId(), binding.organizationId(), team.scope().routes()),
            desired.scope().routes().stream().distinct().sorted().toList(), ManagedMcpRepository.grants(store,user,publishing),publishing);
    }

    record OrganizationAccess(String batch, List<TeamWork> teams, List<MemberWork> members) { }
    record GroupDrain(String batch, List<TeamWork> teamsToObserve) { }

    boolean currentPermissionsVerified() {
        return store.readSnapshot(() -> {
            var current = permissions.desired(new Subject(SubjectType.ENTERPRISE, "1"));
            if (current.isEmpty()) return false;
            String batch = current.get().batchId();
            boolean teamsReady = Boolean.TRUE.equals(store.jdbc().queryForObject("select not exists(select 1 " + TEAM_ROWS + """
                and (m.team_access_state is distinct from 'APPLIED' or m.team_access_routes is distinct from desired.routes))
                """, Boolean.class, batch));
            return teamsReady && Boolean.TRUE.equals(store.jdbc().queryForObject("select not exists(select 1 " + SESSION_ROWS + USER_SCOPE
                + " left join lateral (" + SCOPE_ROUTES + ") desired on true where " + LIVE + """
                and not coalesce((k.access_state is null or k.access_state='APPLIED') and k.native_fingerprint is not null
                    and d.subject_id is not null and coalesce(k.access_applied,k.specification)->'routes'=desired.routes,false))
                """, Boolean.class, batch));
        });
    }

    Optional<GroupDrain> groupDrain(String group) {
        return store.readSnapshot(() -> {
            var current = permissions.desired(new Subject(SubjectType.ENTERPRISE, "1"));
            if (current.isEmpty()) return Optional.empty();
            String batch = current.get().batchId();
            boolean teamHasRoute = Boolean.TRUE.equals(store.jdbc().queryForObject(
                "select exists(select 1 " + TEAM_ROWS + """
                    and (jsonb_exists(m.team_access_routes, ?) or jsonb_exists(desired.routes, ?)))
                    """, Boolean.class, batch, group, group));
            if (teamHasRoute) return Optional.empty();
            boolean keyHasRoute = Boolean.TRUE.equals(store.jdbc().queryForObject(
                "select exists(select 1 " + SESSION_ROWS + USER_SCOPE
                    + " left join lateral (" + SCOPE_ROUTES + ") desired on true where " + LIVE + """
                    and (jsonb_exists(coalesce(k.access_applied,k.specification)->'routes', ?) or jsonb_exists(desired.routes, ?)))
                    """, Boolean.class, batch, group, group));
            if (keyHasRoute) return Optional.empty();
            // An unconfirmed attempt can overwrite the planned routes while the native Team still has its old list.
            return Optional.of(new GroupDrain(batch, teams(batch, " and m.team_access_state in ('PENDING','UNKNOWN','FAILED')")));
        });
    }

    OrganizationAccess organizationAccess(List<String> users, List<String> departments, boolean grantChange) {
        return store.tx(() -> {
            store.lockInstance();
            var current = permissions.desired(new Subject(SubjectType.ENTERPRISE, "1"))
                .orElseThrow(() -> unavailable("SESSION_ACCESS_SOURCE_UNAVAILABLE"));
            var teamWork = teams(current.batchId(), " and d.subject_id=any(string_to_array(?,',')::bigint[]) order by d.subject_id",
                String.join(",", departments));
            var members = new ArrayList<MemberWork>();
            for (String user : users) {
                long id = Long.parseLong(user);
                if (!Boolean.TRUE.equals(store.jdbc().queryForObject("""
                    select exists(select 1 from sys_user u where u.user_id=? and u.dept_id is not null and u.del_flag='0'
                        and u.status='0' and u.account_status='ACTIVE' and u.credential_kind is null)
                    """, Boolean.class, id))) continue;
                var rows = store.jdbc().queryForList("select k.* " + SESSION_ROWS + " where u.user_id=? and " + LIVE
                    + " order by k.session_ref", id);
                MemberAccess member;
                try {
                    member = memberAccess(id);
                } catch (EnterpriseException failure) {
                    // An employee with no Key claim and an incomplete mapping takes the current grant at first login.
                    if (grantChange && rows.isEmpty() && "NATIVE_SUBJECT_NOT_READY".equals(failure.code())) continue;
                    throw failure;
                }
                var planned = new ArrayList<KeyAccess>();
                for (var row : rows) {
                    if (row.get("native_fingerprint") == null) continue;
                    var association = keys.association(row);
                    var update = new NativeSessionKeyContract.AccessUpdate(association.specification(), association.nativeKey(),
                        member.binding(), member.routes(), member.mcpServers());
                    var applied = row.get("access_applied") == null ? association.specification() :
                        json.read(row.get("access_applied").toString(), NativeSessionKeyContract.Specification.class);
                    planned.add(new KeyAccess(update, true, applied.binding().teamId().equals(member.binding().teamId()),Set.of(),false));
                }
                members.add(new MemberWork(member, List.copyOf(planned), true));
            }
            return new OrganizationAccess(current.batchId(), teamWork, List.copyOf(members));
        });
    }

    boolean owned(String type, long id) {
        return Boolean.TRUE.equals(store.jdbc().queryForObject("select enterprise_gateway_write_owns(?,?)", Boolean.class, type, id));
    }

    void confirmOrganizationTeam(TeamWork work) {
        var scope = work.scope();
        store.jdbc().update("""
            update enterprise_ai_native_subject set team_access_routes=?::jsonb,team_access_state='APPLIED',
                team_access_failure=null,team_access_checked_at=clock_timestamp()
            where instance_id=1 and subject_type='DEPARTMENT' and team_id=? and organization_id=? and state='VERIFIED'
              and (team_access_state is distinct from 'APPLIED' or team_access_routes is distinct from ?::jsonb)
            """, json.write(scope.routes()), scope.teamId(), scope.organizationId(), json.write(scope.routes()));
    }

    void requireCurrent(TeamWork work) {
        requireCurrentBatch(work.batchId());
        var scope = work.scope();
        boolean covers = Boolean.TRUE.equals(store.jdbc().queryForObject("""
            select coalesce(team_access_state='APPLIED' and team_access_routes @> ?::jsonb,false)
            from enterprise_ai_native_subject where subject_type='DEPARTMENT' and subject_id=? and team_id=? and state='VERIFIED'
            """, Boolean.class, json.write(scope.routes()), work.department(), scope.teamId()));
        requireTeamExpansion(work.batchId(), work.department(), scope, covers);
    }

    void requireCurrentBatch(String batch) {
        if (!isCurrent(batch)) throw unavailable("SESSION_ACCESS_SOURCE_CHANGED");
    }

    void confirmOrganizationKey(MemberAccess member, KeyAccess key) {
        String session = key.update().original().sessionRef();
        if (!live(session)) return;
        String applied = json.write(key.update().target());
        store.jdbc().update("""
            update enterprise_ai_session_key set access_batch_id=?::uuid,access_state='APPLIED',access_failure=null,
                access_checked_at=clock_timestamp(),access_applied=?::jsonb,pending_mcp_servers=null
            where session_ref=?::uuid and native_fingerprint=?
              and (access_state is distinct from 'APPLIED' or access_applied is distinct from ?::jsonb)
            """, member.batchId(), applied, session, key.update().key().fingerprint(), applied);
    }

    boolean keyCleanupVerified(String session) {
        return Boolean.TRUE.equals(store.jdbc().queryForObject("""
            select exists(select 1 from enterprise_ai_session_key where session_ref=?::uuid
                and (cleanup_state in ('EXPIRED','CONFIRMED') or native_expires_at<=clock_timestamp()))
            """, Boolean.class, session));
    }

    List<String> teamGrants(String team) { return ManagedMcpRepository.teamGrants(store, team); }

    void requireCurrent(MemberAccess member) {
        store.tx(() -> {
            store.lockInstance();
            if (!isCurrent(member.batchId()) || !member.mcpServers().equals(ManagedMcpRepository.grants(store,member.user(),member.publishing()))) throw unavailable("SESSION_ACCESS_SOURCE_CHANGED");
            return null;
        });
    }

    boolean canWriteKey(MemberAccess member, KeyAccess key) {
        return store.tx(() -> {
            store.lockInstance();
            if (!isCurrent(member.batchId()) || !member.mcpServers().equals(ManagedMcpRepository.grants(store,member.user(),member.publishing()))) throw unavailable("SESSION_ACCESS_SOURCE_CHANGED");
            return live(key.update().original().sessionRef());
        });
    }

    void finishMember(MemberWork work, String state, String failure) {
        store.tx(() -> {
            store.lockInstance();
            for (var key : work.keys()) writeResult(work.member(), key, state, failure);
            return null;
        });
    }

    private void writeResult(MemberAccess member, KeyAccess key, String state, String failure) {
        String session = key.update().original().sessionRef();
        if ("PENDING".equals(state)) {
            store.jdbc().update("""
                update enterprise_ai_session_key set access_batch_id=?::uuid,access_state='PENDING',
                    access_failure=null,access_checked_at=clock_timestamp(),pending_mcp_servers=?::jsonb
                where session_ref=?::uuid and native_fingerprint=?
                """, member.batchId(), key.pendingServers().isEmpty() ? null : json.write(key.pendingServers()),
                session, key.update().key().fingerprint());
            return;
        }
        store.jdbc().update("""
            update enterprise_ai_session_key set access_state=?,access_failure=?,access_checked_at=clock_timestamp(),
                access_applied=coalesce(?::jsonb,access_applied),
                pending_mcp_servers=case when ? then null else pending_mcp_servers end
            where session_ref=?::uuid and native_fingerprint=? and access_batch_id=?::uuid and access_state='PENDING'
            """, state, failure, "APPLIED".equals(state) ? json.write(key.update().target()) : null,
            "APPLIED".equals(state), session, key.update().key().fingerprint(), member.batchId());
    }

    /** Only Java-managed department memberships can be removed. Include still-unknown creation attempts. */
    List<String> oldTeams(MemberAccess member) {
        return store.tx(() -> store.jdbc().queryForList("""
            select team_id from enterprise_ai_native_subject
            where subject_type='DEPARTMENT' and state='VERIFIED' and organization_id=? and team_id<>?
            """, String.class, member.binding().organizationId(), member.binding().teamId()));
    }

    boolean hasUnknownCreation(MemberAccess member, String team) {
        return store.tx(() -> {
            store.lockInstance();
            if (!isCurrent(member.batchId()) || !member.mcpServers().equals(ManagedMcpRepository.grants(store,member.user(),member.publishing()))) throw unavailable("SESSION_ACCESS_SOURCE_CHANGED");
            return Boolean.TRUE.equals(store.jdbc().queryForObject("""
                select exists(select 1 from enterprise_ai_session_key k
                    join enterprise_ai_desktop_session s on s.ref=k.session_ref
                    where s.actor_id=? and k.native_fingerprint is null and k.specification->'binding'->>'teamId'=?
                      and k.cleanup_state not in ('EXPIRED','CONFIRMED'))
                """, Boolean.class, member.user(), team));
        });
    }

    /** Claim committed/calculated changes once. A crash or failed pass never releases this marker. */
    Optional<FirstAttempt> claimFirstAttempt(){return store.tx(()->{
        store.lockInstance();var heads=store.jdbc().queryForList("select h.batch_id from enterprise_ai_native_permission_head h join enterprise_ai_native_permission_batch b on b.id=h.batch_id where h.instance_id=1 and b.session_sync_claimed_at is null");
        if(heads.isEmpty())return Optional.empty();String batch=heads.getFirst().get("batch_id").toString();
        if(!isCurrent(batch))return Optional.empty();
        Instant cutoff=store.jdbc().queryForObject("select clock_timestamp()",java.sql.Timestamp.class).toInstant();
        store.jdbc().update("update enterprise_ai_native_permission_batch set session_sync_claimed_at=? where id=?::uuid",java.sql.Timestamp.from(cutoff),batch);
        store.jdbc().update("""
            update enterprise_ai_control_outbox e set session_sync_batch_id=?::uuid,session_sync_claimed_at=?
            from enterprise_ai_native_permission_batch b where b.id=?::uuid and e.session_sync_batch_id is null
                and e.control_version<=b.control_version and e.policy_epoch<=b.policy_epoch
                and e.organization_version<=b.organization_version
                and exists(select 1 from enterprise_ai_native_permission_calculation c where c.event_id=e.id)
            """,batch,java.sql.Timestamp.from(cutoff),batch);
        return Optional.of(new FirstAttempt(batch,cutoff));
    });}

    private NativeModelPermissionRepository.Desired currentUserAccess(long user){
        return permissions.desired(new Subject(SubjectType.USER,String.valueOf(user))).filter(value->!value.removed())
            .orElseThrow(()->unavailable("SESSION_ACCESS_SOURCE_UNAVAILABLE"));
    }
    boolean isCurrent(String batch){return Boolean.TRUE.equals(store.jdbc().queryForObject("select exists(select 1 from enterprise_ai_native_permission_head where instance_id=1 and batch_id=?::uuid) and enterprise_ai_native_permission_batch_current(?::uuid)",Boolean.class,batch,batch));}
    boolean live(String session){return !store.jdbc().queryForList("select s.ref from enterprise_ai_session_key k join enterprise_ai_desktop_session s on s.ref=k.session_ref join sys_user u on u.user_id=s.actor_id where s.ref=?::uuid and "+LIVE,session).isEmpty();}
    private static List<Object> firstArgs(FirstAttempt attempt){return List.of(attempt.batchId(),java.sql.Timestamp.from(attempt.cutoff()),attempt.batchId(),java.sql.Timestamp.from(attempt.cutoff()),attempt.batchId());}
    private static EnterpriseException unavailable(String code){return new EnterpriseException(code,409,"会话 Key 授权同步尚未完成，请核对后重试");}
}
