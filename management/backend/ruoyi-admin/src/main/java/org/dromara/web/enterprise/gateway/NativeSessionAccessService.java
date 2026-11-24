package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.model.*;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;

/** Applies D01 through the native Team, member and Key APIs. Each invocation sends each write once. */
public final class NativeSessionAccessService {
    private static final Logger LOG = LoggerFactory.getLogger(NativeSessionAccessService.class);
    private final NativeSessionAccessRepository journal;
    private final NativeModelPermissionService calculation;
    private final NativeV1AdminAdapter api;
    private final String profile;
    private final Object[] employees = new Object[64];
    private final Object[] teams = new Object[64];

    public NativeSessionAccessService(NativeSessionAccessRepository journal, NativeModelPermissionService calculation,
                                      NativeV1AdminAdapter api, String profile) {
        this.journal = journal;
        this.calculation = calculation;
        this.api = api;
        this.profile = profile;
        Arrays.setAll(employees, index -> new Object());
        Arrays.setAll(teams, index -> new Object());
    }

    public NativeSessionAccessRepository.View view(EnterpriseActor actor, String type, String id) {
        external();
        return journal.view(actor, ModelGrantPolicy.subject(type, id));
    }

    /** Explicit retry is bounded by department and employee counts. */
    public NativeSessionAccessRepository.View reconcile(EnterpriseActor actor, String type, String id) {
        external();
        var subject = ModelGrantPolicy.subject(type, id);
        journal.requireAdministrator(actor);
        calculation.recalculate();
        var retriedTeams = new HashSet<String>();
        for (long user : journal.manualUsers(actor, subject)) synchronize(user, null, actor, null, retriedTeams);
        for (var team : journal.manualTeams(actor, subject)) {
            if (!retriedTeams.contains(team.scope().teamId())) synchronizeTeam(team, actor, retriedTeams);
        }
        return journal.view(actor, subject);
    }

    void prepareCreation(EnterpriseSessions.DesktopOrigin origin, NativeSessionKeyContract.Specification spec) {
        external();
        synchronized (employeeLock(origin.userId())) {
            syncMember(journal.creationAccess(origin, spec), null, null, true);
        }
    }

    /** A create that outlived the first pass can use the same native flow once its identity is known. */
    void completeLateCreation(EnterpriseSessions.DesktopOrigin origin) {
        external();
        synchronize(origin.userId(), null, null, origin.reference(), null);
    }

    public void firstAttempt() {
        if (!NativeSessionAdmissionService.CONTRACT.equals(profile)) return;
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
                synchronize(user, attempt.batchId(), null, null, null);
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
                synchronizeTeam(team, null, null);
            }
            after = departments.getLast().department();
        }
    }

    private void synchronize(long user, String batch, EnterpriseActor actor, String lateSession, Set<String> retriedTeams) {
        synchronized (employeeLock(user)) {
            NativeSessionAccessRepository.MemberWork work = null;
            String checkpoint = "PLAN_MEMBER";
            try {
                var planned = journal.beginMember(user, batch, actor, lateSession);
                if (planned.isEmpty()) return;
                work = planned.get();
                var member = work.member();
                boolean blocked = member.routes().isEmpty();
                checkpoint = "VERIFY_DEPARTMENT_TAGS";
                if (work.keys().stream().anyMatch(NativeSessionAccessRepository.KeyAccess::writeKey)) {
                    api.requireSessionDepartmentTags(member.binding());
                }
                if (blocked) {
                    checkpoint = "BLOCK_EXISTING_KEYS";
                    for (var key : work.keys()) if (key.sameTeam()) syncKey(member, key);
                }
                checkpoint = "SYNC_TEAM_AND_MEMBER";
                // Confirm zero-permission Keys before any dependent Team expansion.
                syncMember(member, actor, retriedTeams, !blocked || member.team().blocked());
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
                    if (actor != null || lateSession != null) throw failure;
                    return;
                }
                boolean rejected = "NATIVE_PERMISSION_WRITE_REJECTED".equals(reason)
                    || "NATIVE_DEPARTMENT_TAG_BINDING_INVALID".equals(reason);
                journal.finishMember(work, rejected ? "FAILED" : "UNKNOWN", checkpoint+"_"+reason);
            }
        }
    }

    private void syncMember(NativeSessionAccessRepository.MemberAccess member, EnterpriseActor actor, Set<String> retriedTeams,
                            boolean requireTeam) {
        synchronized (teamLock(member.team())) {
            if (requireTeam) writeTeam(member.batchId(), member.team(), actor, retriedTeams);
            journal.requireCurrent(member);
            api.synchronizeSessionMember(member.team(), member.binding().userId(), member.routes());
        }
    }

    private void synchronizeTeam(NativeSessionAccessRepository.TeamWork work, EnterpriseActor actor, Set<String> retriedTeams) {
        synchronized (teamLock(work.scope())) {
            try {
                writeTeam(work.batchId(), work.scope(), actor, retriedTeams);
            } catch (RuntimeException failure) {
                LOG.warn("Session access checkpoint=SYNC_TEAM batch={} department={} code={}", work.batchId(), work.department(), code(failure));
            }
        }
    }

    private void writeTeam(String batch, NativeModelAccessContract.TeamScope scope, EnterpriseActor actor, Set<String> retriedTeams) {
        boolean retry = retriedTeams != null && !retriedTeams.contains(scope.teamId());
        var started = journal.beginTeam(batch, scope, actor, retry);
        if (started.isEmpty()) return;
        if (retriedTeams != null) retriedTeams.add(scope.teamId());
        try {
            api.synchronizeDepartmentTeam(scope);
            journal.finishTeam(batch, scope, started.get(), "APPLIED", null);
        } catch (RuntimeException failure) {
            String reason = code(failure);
            journal.finishTeam(batch, scope, started.get(), "NATIVE_PERMISSION_WRITE_REJECTED".equals(reason) ? "FAILED" : "UNKNOWN", reason);
            throw failure;
        }
    }

    private void syncKey(NativeSessionAccessRepository.MemberAccess member, NativeSessionAccessRepository.KeyAccess key) {
        if (key.writeKey() && journal.canWriteKey(member, key)) api.sendSessionAccessUpdate(key.update());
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
        if (!NativeSessionAdmissionService.CONTRACT.equals(profile))
            throw new EnterpriseException("SESSION_ACCESS_PROFILE_REQUIRED", 409, "当前部署尚未切换到会话 Key 授权同步合同");
    }
}
