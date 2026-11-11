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
    record TeamWork(long department, String batchId, NativeModelAccessContract.TeamScope scope) { }
    public record TeamResult(long total, long applied, long writeUnknown, long retryRequired, long pending) { }
    record MemberAccess(long user, String batchId, NativeV1Contracts.KeyBinding binding,
                        NativeModelAccessContract.TeamScope team, List<String> routes) { }
    record KeyAccess(NativeSessionKeyContract.AccessUpdate update, boolean writeKey, boolean sameTeam) { }
    record MemberWork(MemberAccess member, List<KeyAccess> keys, boolean checkOldMemberships) { }
    public record View(String contractVersion,String schemaVersion,Subject subject,String batchId,
                       long sessions,long keyIdentityUnknown,long nativeReadbackMatched,long writeUnknown,
                       long retryRequired,long pending,String effectivenessState,List<String> failureCodes,Instant asOf,
                       TeamResult teams) { }
    private static final String LIVE="""
        s.purpose='NORMAL' and s.revoked_at is null and s.expires_at>clock_timestamp()
        and u.del_flag='0' and u.status='0' and u.account_status='ACTIVE' and u.credential_kind is null
        and s.auth_version=u.auth_version and (k.native_expires_at is null or k.native_expires_at>clock_timestamp())
        """;
    private static final String SCOPE="""
        (?='ENTERPRISE' or ?='USER' and u.user_id=? or ?='DEPARTMENT' and
            (u.dept_id=? or exists(select 1 from sys_dept d where d.dept_id=u.dept_id
                and (','||d.ancestors||',') like '%,'||?::text||',%')
             or exists(select 1 from enterprise_ai_native_subject n where n.subject_type='DEPARTMENT' and n.subject_id=?
                and (jsonb_exists(k.specification->'binding'->'ancestorTags',n.native_id)
                    or jsonb_exists(k.access_applied->'binding'->'ancestorTags',n.native_id))))
        )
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
    private static final String CONFIRMED = """
        coalesce(k.native_fingerprint is not null and (k.access_state is null or k.access_state='APPLIED')
            and ((coalesce(k.access_applied,k.specification)->'binding')-'policyEpoch'-'organizationVersion') =
                (enterprise_ai_native_permission_current_binding(u.user_id)-'policyEpoch'-'organizationVersion')
            and d.subject_id is not null
            and coalesce(k.access_applied,k.specification)->'routes' = (
        """ + SCOPE_ROUTES + """
            ), false)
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
    private static final String TEAM_SCOPE = """
        and (?='ENTERPRISE' or ?='DEPARTMENT' and (d.subject_id=? or exists(select 1 from sys_dept dept
            where dept.dept_id=d.subject_id and (','||dept.ancestors||',') like '%,'||?::text||',%'))
            or ?='USER' and d.subject_id=(select dept_id from sys_user where user_id=?))
        """;
    private static final String TEAM_CHANGED = "m.team_access_routes is distinct from desired.routes";
    private final EnterpriseStore store;private final AiJson json;private final NativeSessionKeyRepository keys;
    private final NativeKeyBindingResolver bindings;private final NativeModelPermissionRepository permissions;
    public NativeSessionAccessRepository(EnterpriseStore store,AiJson json,NativeSessionKeyRepository keys,
                                         NativeKeyBindingResolver bindings,NativeModelPermissionRepository permissions){
        this.store=store;this.json=json;this.keys=keys;this.bindings=bindings;this.permissions=permissions;
    }
    public void requireAdministrator(EnterpriseActor actor){store.tx(()->{authorize(actor);return null;});}

    List<Long> firstUsers(FirstAttempt attempt, long after, boolean zeroPermission) {
        return store.tx(() -> {
            if (!isCurrent(attempt.batchId())) return List.of();
            var args = new ArrayList<Object>();
            args.add(attempt.batchId());
            args.addAll(firstArgs(attempt));
            args.add(zeroPermission);
            args.add(after);
            return store.jdbc().queryForList("select distinct u.user_id " + SESSION_ROWS + USER_SCOPE + " where " + LIVE +
                " and " + FIRST_SCOPE + " and coalesce(d.models='[]'::jsonb,false)=? and u.user_id>? order by u.user_id limit 32",
                Long.class, args.toArray());
        });
    }

    List<Long> manualUsers(EnterpriseActor actor, Subject subject) {
        return store.tx(() -> {
            authorize(actor);
            var args = new ArrayList<Object>();
            args.add(currentBatch(subject));
            args.addAll(scopeArgs(subject));
            return store.jdbc().queryForList("""
                select user_id from (
                    select u.user_id,min(coalesce(k.access_checked_at,'epoch'::timestamptz)) checked_at,
                        bool_or(d.models='[]'::jsonb) zero_permission
                """ + SESSION_ROWS + USER_SCOPE + " where " + LIVE +
                " and " + SCOPE + " and k.native_fingerprint is not null and not (" + CONFIRMED + ")" +
                " group by u.user_id order by checked_at,u.user_id limit 8) selected " +
                " order by zero_permission desc nulls last,checked_at,user_id",
                Long.class, args.toArray());
        });
    }

    List<TeamWork> firstTeams(String batch, long after) {
        return store.tx(() -> isCurrent(batch) ? teams(batch, " and " + TEAM_CHANGED +
            " and d.subject_id>? order by d.subject_id limit 32", after) : List.of());
    }

    /** A department can acquire its first verified mapping after the current D01 batch was claimed. */
    String uninitializedTeamBatch() {
        return store.jdbc().queryForList("""
            select h.batch_id::text from enterprise_ai_native_permission_head h where h.instance_id=1
                and exists(select 1 from enterprise_ai_native_subject m join enterprise_ai_native_permission_scope d
                    on d.batch_id=h.batch_id and d.subject_type=m.subject_type and d.subject_id=m.subject_id
                    where m.instance_id=1 and m.subject_type='DEPARTMENT' and m.state='VERIFIED' and m.team_access_state is null)
            """, String.class).stream().findFirst().orElse(null);
    }

    List<TeamWork> manualTeams(EnterpriseActor actor, Subject subject) {
        return store.tx(() -> {
            authorize(actor);
            return teams(currentBatch(subject), TEAM_SCOPE + " and (" + TEAM_CHANGED +
                " or m.team_access_state is distinct from 'APPLIED') order by m.team_access_checked_at nulls first,d.subject_id limit 8",
                teamScopeArgs(subject));
        });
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

    /** A changed route set gets its first attempt. An unchanged uncertain result needs an explicit retry. */
    Optional<Instant> beginTeam(String batch, NativeModelAccessContract.TeamScope scope, EnterpriseActor actor, boolean retry) {
        return store.tx(() -> {
            if (actor == null) store.lockInstance(); else authorize(actor);
            if (!isCurrent(batch)) throw unavailable("SESSION_ACCESS_SOURCE_CHANGED");
            String routes = json.write(scope.routes());
            var mapping = store.jdbc().queryForMap("""
                select subject_id,team_access_state,team_access_failure,team_access_routes=?::jsonb as same_routes,
                    team_access_state='APPLIED' and team_access_routes @> ?::jsonb as covers_routes
                from enterprise_ai_native_subject where instance_id=1 and subject_type='DEPARTMENT' and state='VERIFIED'
                    and team_id=? and organization_id=?
                """, routes, routes, scope.teamId(), scope.organizationId());
            if (Boolean.TRUE.equals(mapping.get("same_routes"))) {
                if ("APPLIED".equals(mapping.get("team_access_state"))) return Optional.empty();
                if (!retry) throw unavailable(Objects.toString(mapping.get("team_access_failure"), "SESSION_ACCESS_TEAM_PENDING"));
            }
            if (!scope.blocked() && !Boolean.TRUE.equals(mapping.get("covers_routes"))
                && hasUnconfirmedZeroPermissionKeys(batch, EnterpriseStore.number(mapping.get("subject_id")), scope.teamId()))
                throw unavailable("SESSION_ACCESS_TEAM_WAITING_FOR_KEY_BLOCK");
            var started = store.jdbc().queryForObject("""
                update enterprise_ai_native_subject set team_access_routes=?::jsonb,team_access_state='PENDING',
                    team_access_failure=null,team_access_checked_at=clock_timestamp()
                where instance_id=1 and subject_type='DEPARTMENT' and team_id=? and organization_id=?
                returning team_access_checked_at
                """, Timestamp.class, routes, scope.teamId(), scope.organizationId());
            return Optional.of(started.toInstant());
        });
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

    void finishTeam(String batch, NativeModelAccessContract.TeamScope scope, Instant started, String state, String failure) {
        store.tx(() -> {
            store.lockInstance();
            if ("APPLIED".equals(state) && !isCurrent(batch)) throw unavailable("SESSION_ACCESS_SOURCE_CHANGED");
            int changed = store.jdbc().update("""
                update enterprise_ai_native_subject set team_access_state=?,team_access_failure=?,team_access_checked_at=clock_timestamp()
                where instance_id=1 and subject_type='DEPARTMENT' and team_id=? and organization_id=?
                    and team_access_state='PENDING' and team_access_checked_at=?
                """, state, failure, scope.teamId(), scope.organizationId(), Timestamp.from(started));
            if (changed != 1 && "APPLIED".equals(state)) throw unavailable("SESSION_ACCESS_SOURCE_CHANGED");
            return null;
        });
    }

    MemberAccess creationAccess(EnterpriseSessions.DesktopOrigin origin, NativeSessionKeyContract.Specification spec) {
        return store.tx(() -> {
            keys.requireLive(origin);
            var member = memberAccess(origin.userId());
            var current = new NativeSessionKeyContract.Specification(spec.sessionRef(), spec.durationSeconds(),
                member.binding(), member.routes());
            if (!current.equals(spec)) throw unavailable("SESSION_ACCESS_SOURCE_CHANGED");
            return member;
        });
    }

    Optional<MemberWork> beginMember(long user, String batch, EnterpriseActor actor, String lateSession) {
        return store.tx(() -> {
            if (actor == null) store.lockInstance(); else authorize(actor);
            if (batch != null && !isCurrent(batch)) return Optional.empty();
            var member = memberAccess(user);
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
                    member.binding(), member.routes());
                boolean unresolved = row.get("access_state") != null && !"APPLIED".equals(row.get("access_state"));
                needed |= unresolved || !applied.sameAccess(desired);
                boolean sameTeam = applied.binding().teamId().equals(member.binding().teamId());
                checkOldMemberships |= unresolved || !sameTeam;
                if (association.nativeKey() == null) continue;
                var update = new NativeSessionKeyContract.AccessUpdate(original, association.nativeKey(), member.binding(), member.routes());
                updates.add(new KeyAccess(update, unresolved || !applied.sameBinding(desired) || applied.blocked() != desired.blocked(),
                    sameTeam));
            }
            if (!needed) return Optional.empty();
            for (var key : updates) writeResult(member, key, "PENDING", null);
            return Optional.of(new MemberWork(member, List.copyOf(updates), checkOldMemberships));
        });
    }

    private MemberAccess memberAccess(long user) {
        var desired = currentUserAccess(user);
        var binding = bindings.observeCurrentInTransaction(user);
        String department = store.user(user).get("dept_id").toString();
        var team = permissions.desired(new Subject(SubjectType.DEPARTMENT, department))
            .filter(value -> !value.removed() && value.batchId().equals(desired.batchId()))
            .orElseThrow(() -> unavailable("SESSION_ACCESS_SOURCE_UNAVAILABLE"));
        return new MemberAccess(user, desired.batchId(), binding,
            new NativeModelAccessContract.TeamScope(binding.teamId(), binding.organizationId(), team.scope().routes()),
            desired.scope().routes().stream().distinct().sorted().toList());
    }

    void requireCurrent(MemberAccess member) {
        store.tx(() -> {
            store.lockInstance();
            if (!isCurrent(member.batchId())) throw unavailable("SESSION_ACCESS_SOURCE_CHANGED");
            return null;
        });
    }

    boolean canWriteKey(MemberAccess member, KeyAccess key) {
        return store.tx(() -> {
            store.lockInstance();
            if (!isCurrent(member.batchId())) throw unavailable("SESSION_ACCESS_SOURCE_CHANGED");
            return live(key.update().original().sessionRef());
        });
    }

    void finishMember(MemberWork work, String state, String failure) {
        store.tx(() -> {
            store.lockInstance();
            if ("APPLIED".equals(state) && !isCurrent(work.member().batchId()))
                throw unavailable("SESSION_ACCESS_SOURCE_CHANGED");
            for (var key : work.keys()) writeResult(work.member(), key, state, failure);
            return null;
        });
    }

    private void writeResult(MemberAccess member, KeyAccess key, String state, String failure) {
        String session = key.update().original().sessionRef();
        if ("PENDING".equals(state)) {
            store.jdbc().update("""
                update enterprise_ai_session_key set access_batch_id=?::uuid,access_state='PENDING',
                    access_failure=null,access_checked_at=clock_timestamp()
                where session_ref=?::uuid and native_fingerprint=?
                """, member.batchId(), session, key.update().key().fingerprint());
            return;
        }
        store.jdbc().update("""
            update enterprise_ai_session_key set access_state=?,access_failure=?,access_checked_at=clock_timestamp(),
                access_applied=coalesce(?::jsonb,access_applied)
            where session_ref=?::uuid and native_fingerprint=? and access_batch_id=?::uuid and access_state='PENDING'
            """, state, failure, "APPLIED".equals(state) ? json.write(key.update().target()) : null,
            session, key.update().key().fingerprint(), member.batchId());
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
            if (!isCurrent(member.batchId())) throw unavailable("SESSION_ACCESS_SOURCE_CHANGED");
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
    public View view(EnterpriseActor actor,Subject subject){return store.tx(()->{authorize(actor);String batch=currentBatch(subject);
        var args=new ArrayList<Object>();args.add(batch);args.addAll(scopeArgs(subject));
        var row=store.jdbc().queryForMap("""
            select count(*) sessions,count(*) filter(where k.native_fingerprint is null) identity_unknown,
                count(*) filter(where
            """+CONFIRMED+"""
                ) matched,
                count(*) filter(where k.access_state in ('PENDING','UNKNOWN')) unknown,
                count(*) filter(where k.access_state='FAILED') retry,
                coalesce(jsonb_agg(distinct k.access_failure) filter(where k.access_failure is not null),'[]'::jsonb) failure_codes
            """+SESSION_ROWS+USER_SCOPE+" where "+LIVE+" and "+SCOPE,args.toArray());
        long total=EnterpriseStore.number(row.get("sessions")),unknown=EnterpriseStore.number(row.get("identity_unknown")),matched=EnterpriseStore.number(row.get("matched")),writing=EnterpriseStore.number(row.get("unknown")),retry=EnterpriseStore.number(row.get("retry"));
        var teamArgs = new ArrayList<>();
        teamArgs.add(batch);
        teamArgs.addAll(Arrays.asList(teamScopeArgs(subject)));
        var teams = store.jdbc().queryForMap("""
            select count(*) total,count(*) filter(where state='APPLIED') applied,
                count(*) filter(where state in ('PENDING','UNKNOWN')) unknown,
                count(*) filter(where state='FAILED') failed,count(*) filter(where state is null) pending,
                coalesce(jsonb_agg(distinct failure) filter(where failure is not null),'[]'::jsonb) failure_codes
            from (select case when m.team_access_routes=desired.routes then m.team_access_state end state,
                         case when m.team_access_routes=desired.routes then m.team_access_failure end failure
            """ + TEAM_ROWS + TEAM_SCOPE + ") current_teams", teamArgs.toArray());
        var teamResult = new TeamResult(EnterpriseStore.number(teams.get("total")), EnterpriseStore.number(teams.get("applied")),
            EnterpriseStore.number(teams.get("unknown")), EnterpriseStore.number(teams.get("failed")), EnterpriseStore.number(teams.get("pending")));
        var failures = new TreeSet<>(List.of(json.read(row.get("failure_codes").toString(), String[].class)));
        failures.addAll(List.of(json.read(teams.get("failure_codes").toString(), String[].class)));
        return new View(NativeSessionKeyContract.VERSION,"NATIVE_SESSION_KEY_SYNC_V1",subject,batch,total,unknown,matched,writing,retry,
            Math.max(0,total-unknown-matched-writing-retry),"UNVERIFIED",List.copyOf(failures),Instant.now(),teamResult);
    });}
    private String currentBatch(Subject subject){return permissions.desired(subject).orElseThrow(()->unavailable("SESSION_ACCESS_SOURCE_UNAVAILABLE")).batchId();}
    private boolean isCurrent(String batch){return Boolean.TRUE.equals(store.jdbc().queryForObject("select exists(select 1 from enterprise_ai_native_permission_head where instance_id=1 and batch_id=?::uuid) and enterprise_ai_native_permission_batch_current(?::uuid)",Boolean.class,batch,batch));}
    private boolean live(String session){return !store.jdbc().queryForList("select s.ref from enterprise_ai_session_key k join enterprise_ai_desktop_session s on s.ref=k.session_ref join sys_user u on u.user_id=s.actor_id where s.ref=?::uuid and "+LIVE,session).isEmpty();}
    private void authorize(EnterpriseActor actor){actor.requireAiAdmin();store.lockInstance();store.requireCurrentActor(actor);}
    private static List<Object> scopeArgs(Subject subject){ModelGrantPolicy.subject(subject.type().name(),subject.id());long id=Long.parseLong(subject.id());String type=subject.type().name();return List.of(type,type,id,type,id,id,id);}
    private static Object[] teamScopeArgs(Subject subject){long id=Long.parseLong(subject.id());String type=subject.type().name();return new Object[]{type,type,id,id,type,id};}
    private static List<Object> firstArgs(FirstAttempt attempt){return List.of(attempt.batchId(),java.sql.Timestamp.from(attempt.cutoff()),attempt.batchId(),java.sql.Timestamp.from(attempt.cutoff()),attempt.batchId());}
    private static EnterpriseException unavailable(String code){return new EnterpriseException(code,409,"会话 Key 授权同步尚未完成，请核对后重试");}
}
