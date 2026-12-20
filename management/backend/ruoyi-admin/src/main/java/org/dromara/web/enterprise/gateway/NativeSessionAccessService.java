package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.GatewayWriteRecovery;
import org.dromara.web.enterprise.integration.AiContentHash;
import org.dromara.web.enterprise.integration.AiContracts.Kind;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.atomic.AtomicBoolean;

/** Applies D01 through the native Team, member and Key APIs. Each invocation sends each write once. */
public final class NativeSessionAccessService {
    private static final Logger LOG = LoggerFactory.getLogger(NativeSessionAccessService.class);
    private final NativeSessionAccessRepository journal;
    private final NativeV1AdminAdapter api;
    private final boolean sessionKeySyncEnabled;
    private final Object[] employees = new Object[64];
    private final Object[] teams = new Object[64];

    public NativeSessionAccessService(NativeSessionAccessRepository journal, NativeV1AdminAdapter api,
                                      boolean sessionKeySyncEnabled) {
        this.journal = journal;
        this.api = api;
        this.sessionKeySyncEnabled = sessionKeySyncEnabled;
        Arrays.setAll(employees, index -> new Object());
        Arrays.setAll(teams, index -> new Object());
    }

    public boolean syncEnabled() { return sessionKeySyncEnabled; }

    public boolean currentPermissionsVerified() { return journal.currentPermissionsVerified(); }

    public boolean groupPermissionsDrained(String group) {
        external();
        var drain = journal.groupDrain(group);
        if (drain.isEmpty()) return false;
        for (var work : drain.get().teamsToObserve()) {
            synchronized (teamLock(work.scope())) {
                var actual = api.observeDepartmentTeam(work.scope());
                if (!actual.blocked() && actual.routes().contains(group)) return false;
            }
        }
        return journal.isCurrent(drain.get().batch());
    }

    public boolean keyCleanupVerified(String session) { return journal.keyCleanupVerified(session); }

    /** Publish restrictions before expanding a Team, then move existing Keys and remove obsolete memberships. */
    public void applyOrganizationChange(GatewayWriteRecovery.Change change, GatewayWriteRecovery.Progress progress,
                                        boolean transferred, boolean restoring) {
        external();
        var plan = journal.organizationAccess(change.users(), change.departments(), change.businessKind() == Kind.MODEL_GRANT_CHANGE);
        for (var work : plan.members()) {
            synchronized (employeeLock(work.member().user())) {
                if (!work.member().mcpServers().isEmpty()) synchronizeMcpTeam(work.member().team().teamId());
                reconcileMember(progress, work.member());
                if (work.member().routes().isEmpty()) {
                    for (var key : work.keys()) reconcileKey(progress, work.member(), key);
                }
            }
        }
        for (var work : plan.teams()) {
            synchronized (teamLock(work.scope())) {
                var scope = work.scope();
                String signature = teamSignature(scope.blocked(), scope.routes());
                progress.step("TEAM:" + work.department(), signature, () -> {
                    var actual = api.observeDepartmentTeam(scope);
                    return observed(teamSignature(actual.blocked(), actual.routes()), signature);
                }, () -> journal.requireCurrent(work), () -> api.writeDepartmentTeam(scope),
                    () -> journal.confirmOrganizationTeam(work));
            }
        }
        for (var work : plan.members()) {
            var member = work.member();
            synchronized (employeeLock(member.user())) {
                if (!member.routes().isEmpty()) for (var key : work.keys()) reconcileKey(progress, member, key);
                if (transferred) {
                    for (var team : plan.teams()) {
                        String membership = memberStep(team.scope(), member);
                        if (!team.scope().teamId().equals(member.team().teamId())
                            && (!restoring || change.addedMemberships().contains(membership))) {
                            reconcileOldMember(progress, member, team.scope());
                        }
                    }
                }
            }
        }
        journal.requireCurrentBatch(plan.batch());
    }

    private void reconcileMember(GatewayWriteRecovery.Progress progress, NativeSessionAccessRepository.MemberAccess member) {
        var scope = member.team();
        String user = member.binding().userId();
        boolean noAccess = member.routes().isEmpty();
        String target = noAccess ? "PRESENT" : digest(member.routes());
        var present = new AtomicBoolean();
        synchronized (teamLock(scope)) {
            progress.step(memberStep(scope, member), target, () -> {
                var actual = api.observeSessionMember(scope, user);
                present.set(actual.present());
                // Empty native member models inherit Team access. Keep existing restrictions until the Keys are blocked.
                if (!actual.present()) return observed("ABSENT", target);
                return observed(noAccess ? "PRESENT" : digest(actual.routes()), target);
            }, () -> journal.requireCurrent(member),
                () -> api.writeSessionMember(scope, user, member.routes(), present.get()), null);
        }
    }

    private void reconcileKey(GatewayWriteRecovery.Progress progress, NativeSessionAccessRepository.MemberAccess member,
                              NativeSessionAccessRepository.KeyAccess key) {
        var update = key.update();
        var desired = update.target();
        String target = keySignature(update.key(), desired.binding(), desired.blocked(), desired.mcpServers());
        progress.step("KEY:" + desired.sessionRef(), target, () -> {
            if (!journal.live(desired.sessionRef()) && journal.keyCleanupVerified(desired.sessionRef()))
                return new GatewayWriteRecovery.Observation(target, true);
            var actual = api.readSessionAccess(update.original()).orElseThrow(() ->
                new EnterpriseException("SESSION_KEY_MISSING", 409, "原会话 Key 的网关状态待核对"));
            if (!actual.key().equals(update.key())) throw new EnterpriseException("SESSION_KEY_IDENTITY_CHANGED", 409, "会话 Key 标识或期限已变化");
            var binding = actual.binding();
            var expected = desired.binding();
            boolean equivalent = actual.mcpServers().equals(desired.mcpServers()) && actual.blocked() == desired.blocked() && binding.userId().equals(expected.userId())
                && binding.organizationId().equals(expected.organizationId()) && binding.teamId().equals(expected.teamId())
                && binding.ancestorTags().equals(expected.ancestorTags());
            return new GatewayWriteRecovery.Observation(keySignature(actual.key(), binding, actual.blocked(), actual.mcpServers()), equivalent);
        }, () -> journal.requireCurrent(member), () -> {
            if (journal.canWriteKey(member, key)) api.writeSessionKey(update);
        }, () -> journal.confirmOrganizationKey(member, key));
    }

    private void reconcileOldMember(GatewayWriteRecovery.Progress progress, NativeSessionAccessRepository.MemberAccess member,
                                    NativeModelAccessContract.TeamScope old) {
        String user = member.binding().userId();
        synchronized (teamLock(old)) {
            progress.step("REMOVE_MEMBER:" + old.teamId() + ":" + member.user(), "ABSENT", () -> {
                boolean present = api.observeSessionMember(old, user).present() || api.sessionMemberTeams(user).contains(old.teamId());
                if (present && (api.teamHasUserKeys(old.teamId(), user) || journal.hasUnknownCreation(member, old.teamId()))) {
                    throw new EnterpriseException("SESSION_ACCESS_OLD_TEAM_IN_USE", 409, "原部门仍有待核对的会话 Key");
                }
                return observed(present ? "PRESENT" : "ABSENT", "ABSENT");
            }, () -> journal.requireCurrent(member), () -> api.removeSessionMember(old.teamId(), user), null);
        }
    }

    private static String memberStep(NativeModelAccessContract.TeamScope team, NativeSessionAccessRepository.MemberAccess member) {
        return "MEMBER:" + team.teamId() + ":" + member.user();
    }

    private static GatewayWriteRecovery.Observation observed(String signature, String target) {
        return new GatewayWriteRecovery.Observation(signature, target.equals(signature));
    }

    private static String teamSignature(boolean blocked, List<String> routes) {
        return digest(List.of(blocked, blocked ? List.of() : routes));
    }

    private static String keySignature(LiteLlmAdminAdapter.NativeKey key, NativeV1Contracts.KeyBinding binding, boolean blocked, List<String> servers) {
        if (!servers.isEmpty()) return digest(List.of(key.fingerprint(), key.expiresAt().toString(), binding, blocked, servers));
        return digest(List.of(key.fingerprint(), key.expiresAt().toString(), binding, blocked));
    }

    private static String digest(Object value) {
        return AiContentHash.sha256(NativeProtocolJson.write(value).getBytes(StandardCharsets.UTF_8));
    }

    void prepareCreation(EnterpriseSessions.DesktopOrigin origin, NativeSessionKeyContract.Specification spec) {
        external();
        synchronized (employeeLock(origin.userId())) {
            // Publication and transfers prepare Team MCP permissions. Login only verifies model and membership.
            syncMember(journal.creationAccess(origin, spec), true);
        }
    }

    /** A create that outlived the first pass can use the same native flow once its identity is known. */
    void completeLateCreation(EnterpriseSessions.DesktopOrigin origin) {
        external();
        synchronize(origin.userId(), null, origin.reference());
    }

    public void firstAttempt() {
        if (!sessionKeySyncEnabled) return;
        external();
        var claimed = journal.claimFirstAttempt();
        claimed.ifPresent(attempt -> {
            firstMemberAttempt(attempt, true);
            firstMemberAttempt(attempt, false);
        });
        String batch = claimed.map(NativeSessionAccessRepository.FirstAttempt::batchId).orElseGet(journal::uninitializedTeamBatch);
        if (batch != null) firstTeamAttempt(batch);
    }

    private void firstMemberAttempt(NativeSessionAccessRepository.FirstAttempt attempt, boolean zeroPermission) {
        long after = 0;
        while (!Thread.currentThread().isInterrupted()) {
            var users = journal.firstUsers(attempt, after, zeroPermission);
            if (users.isEmpty()) return;
            for (long user : users) {
                if (Thread.currentThread().isInterrupted()) return;
                synchronize(user, attempt.batchId(), null);
            }
            after = users.getLast();
        }
    }

    private void firstTeamAttempt(String batch) {
        long after = 0;
        while (!Thread.currentThread().isInterrupted()) {
            var departments = journal.firstTeams(batch, after);
            if (departments.isEmpty()) return;
            for (var team : departments) {
                if (Thread.currentThread().isInterrupted()) return;
                synchronizeTeam(team);
            }
            after = departments.getLast().department();
        }
    }

    void synchronizeMcpTeam(String team) {
        api.synchronizeMcpTeam(team, journal.teamGrants(team));
    }

    void synchronizeMcpUser(long user, String publishing, java.util.Set<String> preparedTeams) {
        synchronize(user, null, null, publishing, preparedTeams);
    }

    private void synchronize(long user, String batch, String lateSession) {
        synchronize(user,batch,lateSession,null,java.util.Set.of());
    }

    private void synchronize(long user, String batch, String lateSession, String publishing, java.util.Set<String> preparedTeams) {
        synchronized (employeeLock(user)) {
            NativeSessionAccessRepository.MemberWork work = null;
            String checkpoint = "PLAN_MEMBER";
            try {
                var planned = publishing==null ? journal.beginMember(user,batch,lateSession)
                    : journal.beginMember(user,batch,lateSession,publishing,preparedTeams);
                if (planned.isEmpty()) return;
                work = planned.get();
                var member = work.member();
                boolean blocked = member.routes().isEmpty();
                if (blocked) {
                    checkpoint = "BLOCK_EXISTING_KEYS";
                    for (var key : work.keys()) if (key.sameTeam()) syncKey(member, key);
                }
                checkpoint = "SYNC_TEAM_AND_MEMBER";
                // Confirm zero-permission Keys before any dependent Team expansion.
                if (publishing==null && !member.mcpServers().isEmpty()) synchronizeMcpTeam(member.team().teamId());
                syncMember(member, !blocked || member.team().blocked());
                checkpoint = "UPDATE_OR_MOVE_KEYS";
                for (var key : work.keys()) if (!blocked || !key.sameTeam()) syncKey(member, key);
                checkpoint = "CLEAN_OLD_MEMBERSHIPS";
                if (work.checkOldMemberships()) cleanOldMemberships(member);
                checkpoint = "COMMIT_MEMBER";
                journal.finishMember(work, "APPLIED", null);
            } catch (RuntimeException failure) {
                String reason = code(failure);
                LOG.warn("Session access checkpoint={} batch={} user={} code={}", checkpoint,
                    work == null ? batch : work.member().batchId(), user, reason);
                if (work == null) {
                    if (lateSession != null) throw failure;
                    return;
                }
                boolean rejected = "NATIVE_PERMISSION_WRITE_REJECTED".equals(reason);
                journal.finishMember(work, rejected ? "FAILED" : "UNKNOWN", checkpoint+"_"+reason);
            }
        }
    }

    private void syncMember(NativeSessionAccessRepository.MemberAccess member, boolean requireTeam) {
        synchronized (teamLock(member.team())) {
            if (requireTeam) writeTeam(member.batchId(), member.team());
            journal.requireCurrent(member);
            api.synchronizeSessionMember(member.team(), member.binding().userId(), member.routes());
        }
    }

    private void synchronizeTeam(NativeSessionAccessRepository.TeamWork work) {
        synchronized (teamLock(work.scope())) {
            try {
                writeTeam(work.batchId(), work.scope());
            } catch (RuntimeException failure) {
                LOG.warn("Session access checkpoint=SYNC_TEAM batch={} department={} code={}", work.batchId(), work.department(), code(failure));
            }
        }
    }

    private void writeTeam(String batch, NativeModelAccessContract.TeamScope scope) {
        var attempt = journal.beginTeam(batch, scope);
        if (attempt.isEmpty()) return;
        var started = attempt.get().started();
        if (attempt.get().observeOnly()) {
            api.verifyDepartmentTeamAccess(scope);
            journal.finishTeam(scope, started, "APPLIED", null);
            return;
        }
        try {
            api.synchronizeDepartmentTeam(scope);
            journal.finishTeam(scope, started, "APPLIED", null);
        } catch (RuntimeException failure) {
            String reason = code(failure);
            journal.finishTeam(scope, started, "NATIVE_PERMISSION_WRITE_REJECTED".equals(reason) ? "FAILED" : "UNKNOWN", reason);
            throw failure;
        }
    }

    private void syncKey(NativeSessionAccessRepository.MemberAccess member, NativeSessionAccessRepository.KeyAccess key) {
        if (!key.writeKey() || !journal.canWriteKey(member,key)) return;
        var update=key.update();
        if (key.reconcile()) {
            var actual=api.readSessionAccess(update.original()).orElseThrow(() ->
                new EnterpriseException("SESSION_KEY_MISSING",409,"原会话 Key 的网关状态待核对"));
            if (!actual.key().equals(update.key()))
                throw new EnterpriseException("SESSION_KEY_IDENTITY_CHANGED",409,"会话 Key 标识或期限已变化");
            if (actual.matches(update.target())) return;
            if (!journal.canWriteKey(member,key)) return;
        }
        api.sendSessionAccessUpdate(update);
    }

    private void cleanOldMemberships(NativeSessionAccessRepository.MemberAccess member) {
        var oldTeams = new HashSet<>(journal.oldTeams(member));
        if (oldTeams.isEmpty()) return;
        String user = member.binding().userId();
        for (String team : api.sessionMemberTeams(user)) {
            if (!oldTeams.contains(team)) continue;
            if (api.teamHasUserKeys(team, user) || journal.hasUnknownCreation(member, team))
                throw new EnterpriseException("SESSION_ACCESS_OLD_TEAM_IN_USE", 409, "原部门仍有待处理的会话 Key");
            api.deleteSessionMember(team, user);
        }
    }

    private Object employeeLock(long user) {
        return employees[Math.floorMod(Long.hashCode(user), employees.length)];
    }

    private Object teamLock(NativeModelAccessContract.TeamScope team) {
        return teams[Math.floorMod(team.teamId().hashCode(), teams.length)];
    }

    private static String code(RuntimeException failure) {
        String value = failure instanceof EnterpriseException known ? known.code() : null;
        return value != null && value.matches("[A-Z][A-Z0-9_]{0,55}") ? value : "SESSION_ACCESS_INTERNAL_ERROR";
    }

    private void external() {
        if (TransactionSynchronizationManager.isActualTransactionActive())
            throw new IllegalStateException("Session authorization I/O must run outside PG");
        if (!sessionKeySyncEnabled)
            throw new EnterpriseException("SESSION_ACCESS_PROFILE_REQUIRED", 409, "当前部署尚未切换到会话 Key 授权同步合同");
    }
}
