package org.dromara.web.enterprise.integration;

import org.dromara.web.enterprise.EnterpriseActor;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseOrganizationService;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.EnterpriseStore;
import org.dromara.web.enterprise.gateway.NativeSessionAccessService;
import org.dromara.web.enterprise.gateway.NativeV1Contracts.ExecutionBackend;
import org.dromara.web.enterprise.model.ModelGrantService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.time.Instant;
import java.util.*;
import java.util.function.Supplier;

import static org.dromara.web.enterprise.integration.AiContracts.*;
import static org.dromara.web.enterprise.integration.AiOperationService.Work;

/** Runs enterprise writes that must be confirmed by the gateway on the existing operation outbox. */
public final class GatewayWriteRecovery implements AiOperationHandler {
    private static final Logger LOG = LoggerFactory.getLogger(GatewayWriteRecovery.class);
    private static final int MAX_ATTEMPTS = 3;

    public record Change(long businessVersion, List<String> users, List<String> departments,
                         Map<String, Object> before, String checkpoint, Set<String> addedMemberships,
                         Kind businessKind, boolean revocation) {
        public Change {
            addedMemberships = addedMemberships == null ? Set.of() : Set.copyOf(addedMemberships);
        }
    }
    public record Submission(String commandId, String origin) { }
    public record Observation(String signature, boolean equivalent) { }
    public interface Progress {
        void step(String id, String target, Supplier<Observation> read, Runnable validate, Runnable send, Runnable commit);
    }
    private enum StepState { SENDING, ACKNOWLEDGED, RETRYABLE, REJECTED, CONFIRMED, OBSERVING }
    private record Step(StepState state, String target, int writes, int reads, String reason, int delay, String before) {
        Step next(StepState state, String target, int writes, int reads, String reason, int delay) {
            return new Step(state, target, writes, reads, reason, delay, before);
        }
    }
    private static final class Pause extends RuntimeException {
        final State state;
        final String code;

        Pause(State state, String code) {
            this.state = state;
            this.code = code;
        }
    }

    private final EnterpriseStore store;
    private final EnterpriseSessions sessions;
    private final AiOperationService operations;
    private final EnterpriseOrganizationService organization;
    private final ModelGrantService grants;
    private final NativeSessionAccessService access;
    private final AiJson json;

    public GatewayWriteRecovery(EnterpriseStore store, EnterpriseSessions sessions, AiOperationService operations,
                                EnterpriseOrganizationService organization, ModelGrantService grants, NativeSessionAccessService access, AiJson json) {
        this.store = store;
        this.sessions = sessions;
        this.operations = operations;
        this.organization = organization;
        this.grants = grants;
        this.access = access;
        this.json = json;
    }

    public boolean enabled() { return access.syncEnabled(); }

    public Submission submission(EnterpriseActor actor, String commandId) {
        return access.syncEnabled() && EnterpriseActor.WEB.equals(actor.audience())
            ? new Submission(commandId, sessions.aiOriginReference()) : null;
    }

    public List<String> participants(Collection<Long> departments) {
        return store.jdbc().queryForList("""
            select u.user_id::text from sys_user u
            join enterprise_ai_native_subject n on n.subject_type='USER' and n.subject_id=u.user_id and n.state='VERIFIED'
            where u.del_flag='0' and u.status='0' and u.account_status='ACTIVE' and u.credential_kind is null
              and u.dept_id=any(string_to_array(?, ',')::bigint[])
            order by u.user_id
            """, String.class, joined(departments));
    }

    public boolean hasParticipant(long user) {
        return Boolean.TRUE.equals(store.jdbc().queryForObject("""
            select exists(select 1 from enterprise_ai_native_subject n join sys_user u on u.user_id=n.subject_id
                where n.subject_type='USER' and n.state='VERIFIED' and n.subject_id=?
                and u.del_flag='0' and u.status='0' and u.account_status='ACTIVE' and u.credential_kind is null)
            """, Boolean.class, user));
    }

    public List<String> provisionedTeams(Collection<Long> departments) {
        return store.jdbc().queryForList("""
            select subject_id::text from enterprise_ai_native_subject
            where subject_type='DEPARTMENT' and state='VERIFIED'
                and subject_id=any(string_to_array(?, ',')::bigint[])
            """, String.class, joined(departments));
    }

    public Accepted accept(EnterpriseActor actor, Submission submission, Kind kind, long id, long newVersion,
                           List<String> users, List<String> departments, Map<String, Object> before, String reason) {
        return accept(actor, submission, kind, kind == Kind.PERSON_TRANSFER ? TargetType.USER : TargetType.DEPARTMENT,
            id, newVersion, users, departments, before, false, reason);
    }

    public Accepted accept(EnterpriseActor actor, Submission submission, Kind kind, TargetType target, long id, long newVersion,
                           List<String> users, List<String> departments, Map<String, Object> before, boolean revocation, String reason) {
        actor.requireAiAdmin();
        if (submission == null) throw new EnterpriseException("WEB_SESSION_REQUIRED", 403, "网关同步需要企业管理员 Web 会话");
        requireFree(kind, users, departments);
        return operations.acceptGatewayWrite(actor, submission.origin(), submission.commandId(), kind, target, String.valueOf(id), newVersion,
            new Change(newVersion, users, departments, before, null, Set.of(), kind, revocation), reason);
    }

    public void requireFree(Kind kind, List<String> users, List<String> departments) {
        var occupied = store.jdbc().queryForList("""
            select id::text from enterprise_ai_operation
            where kind in ('PERSON_TRANSFER','DEPARTMENT_MOVE','MODEL_GRANT_CHANGE')
                and state in ('ACCEPTED','RUNNING','UNKNOWN','RECOVERY_REQUIRED')
                and error_code is distinct from 'GATEWAY_WRITE_SUPERSEDED'
                and (jsonb_exists_any(write_recovery->'users',string_to_array(?,','))
                    or (kind<>'PERSON_TRANSFER' or ?<>'PERSON_TRANSFER')
                        and jsonb_exists_any(write_recovery->'departments',string_to_array(?,',')))
            order by created_at,id limit 1
            """, String.class, String.join(",", users), kind.name(), String.join(",", departments));
        if (!occupied.isEmpty()) throw new EnterpriseException("OPERATION_IN_PROGRESS", 409, "受影响的员工或部门已有待完成操作",
            Map.of("operationId", occupied.getFirst()));
    }

    @Override public ExecutionBackend executionBackend() { return ExecutionBackend.LITELLM_DB_API; }
    @Override public Set<Kind> kinds() { return Set.of(Kind.PERSON_TRANSFER, Kind.DEPARTMENT_MOVE, Kind.MODEL_GRANT_CHANGE, Kind.GATEWAY_COMPENSATION); }
    @Override public boolean requiresOrigin(Work work) { return false; }

    @Override public Set<String> allowedActions(AiOperationService.Snapshot operation) {
        if ("GATEWAY_WRITE_SUPERSEDED".equals(operation.errorCode())) return Set.of();
        if (operation.state() == State.RECOVERY_REQUIRED && operation.phase() == Phase.RESTORING) return Set.of("RETRY");
        if (operation.state() == State.RECOVERY_REQUIRED && operation.phase() == Phase.APPLYING_NATIVE
            && "NATIVE_REQUEST_NOT_SENT".equals(operation.errorCode())) return Set.of("RETRY", "RECONCILE");
        return Set.of(State.UNKNOWN, State.RECOVERY_REQUIRED).contains(operation.state()) && operation.phase() == Phase.APPLYING_NATIVE
            ? Set.of("RECONCILE") : Set.of();
    }

    @Override public Transition perform(Work work, LeaseControl lease) {
        var op = work.operation();
        var change = change(op.id());
        if (op.phase() == Phase.RESTORING) {
            return restore(work, lease, change);
        }
        var run = new Run(work, lease, change);
        try {
            if (earlierTeamWrite(op, change)) return result(State.RUNNING, op.phase(), "GATEWAY_WRITE_WAITING_FOR_TEAM");
            run.recordRevokedKeys();
            if (!isCurrent(op, change) && !run.hasUncertainStep())
                throw new Pause(State.RECOVERY_REQUIRED, "GATEWAY_WRITE_SUPERSEDED");
            access.applyOrganizationChange(change, run, op.targetType() == TargetType.USER && change.businessKind() != Kind.MODEL_GRANT_CHANGE,
                op.kind() == Kind.GATEWAY_COMPENSATION);
            if (run.hasUncertainStep()) throw new Pause(State.UNKNOWN, "NATIVE_RESULT_UNKNOWN");
            if (!isCurrent(op, change)) throw new Pause(State.RECOVERY_REQUIRED, "GATEWAY_WRITE_SUPERSEDED");
            if (run.deferredWrite) return result(State.RUNNING, op.phase(), null);
            return new Transition(State.SUCCEEDED, op.phase(), CleanupState.NOT_REQUIRED,
                new OperationResult(String.valueOf(change.businessVersion()), null, Instant.now().toString()), null, false);
        } catch (Pause pause) {
            return result(pause.state, pause.state == State.FAILED && op.kind() != Kind.GATEWAY_COMPENSATION
                ? Phase.COMPENSATING : op.phase(), pause.code);
        } catch (EnterpriseException failure) {
            // Planning requires the committed D01 projection. Do not send a stale plan or repeat a prior write.
            return run.planningFailure(failure);
        }
    }

    @Override public int continuationDelaySeconds(Work work, Transition transition) {
        if (work.operation().phase() == Phase.RESTORING || transition.errorCode() == null) return 0;
        return store.jdbc().queryForObject("""
            select coalesce((write_steps->(write_recovery->>'checkpoint')->>'delay')::int,1)
            from enterprise_ai_operation where id=?::uuid
            """, Integer.class, work.operation().id());
    }

    @Override public void commit(Work work, Transition transition) {
        var op = work.operation();
        if (transition.phase() == Phase.COMPENSATING) {
            var change = change(op.id());
            var added = new HashSet<String>();
            savedSteps(op.id()).forEach((id, step) -> {
                if (id.startsWith("MEMBER:") && step.state() == StepState.CONFIRMED
                    && step.writes() > 0 && "ABSENT".equals(step.before())) {
                    added.add(id);
                }
            });
            operations.acceptCompensation(work, new Change(change.businessVersion(), change.users(), change.departments(),
                change.before(), null, added, change.businessKind(), false));
            return;
        }
        if (op.kind() != Kind.GATEWAY_COMPENSATION) return;
        String parent = store.jdbc().queryForObject("select compensates::text from enterprise_ai_operation where id=?::uuid",
            String.class, op.id());
        if (transition.state() != State.RUNNING) {
            State parentState = transition.state() == State.SUCCEEDED ? State.FAILED : State.RECOVERY_REQUIRED;
            store.jdbc().update("""
                update enterprise_ai_operation set state=?,version=version+1,updated_at=now(),error_code=coalesce(?,error_code)
                where id=?::uuid and phase='COMPENSATING' and state in ('RUNNING','RECOVERY_REQUIRED','UNKNOWN')
                """, parentState.name(), "GATEWAY_WRITE_SUPERSEDED".equals(transition.errorCode()) ? transition.errorCode() : null, parent);
        }
    }

    private boolean earlierTeamWrite(AiOperationService.Snapshot op, Change change) {
        return Boolean.TRUE.equals(store.jdbc().queryForObject("""
            select exists(select 1 from enterprise_ai_operation candidate
                join enterprise_ai_operation current on current.id=?::uuid
                join enterprise_ai_operation owner on owner.id=coalesce(current.compensates,current.id)
                where candidate.kind in ('PERSON_TRANSFER','DEPARTMENT_MOVE','MODEL_GRANT_CHANGE')
                    and candidate.state in ('ACCEPTED','RUNNING','UNKNOWN','RECOVERY_REQUIRED')
                    and candidate.error_code is distinct from 'GATEWAY_WRITE_SUPERSEDED'
                    and (candidate.created_at,candidate.id)<(owner.created_at,owner.id)
                    and jsonb_exists_any(candidate.write_recovery->'departments',string_to_array(?,',')))
            """, Boolean.class, op.id(), String.join(",", change.departments())));
    }

    private Transition restore(Work work, LeaseControl lease, Change change) {
        var op = work.operation();
        try {
            store.tx(() -> {
                store.lockInstance();
                lease.requireCurrent();
                if (!isCurrent(op, change)) throw new EnterpriseException("GATEWAY_WRITE_SUPERSEDED", 409, "原业务版本已经变化");
                if (op.desiredRevision() != null) return null;
                var actor = systemActor();
                var restored = change.businessKind() == Kind.MODEL_GRANT_CHANGE
                    ? grants.restoreNativeGrant(actor, op.targetType(), op.targetId(), change)
                    : organization.restoreGatewayChange(actor, op.targetType(), Long.parseLong(op.targetId()), change);
                long version = EnterpriseStore.number(restored.get("version"));
                store.jdbc().update("""
                    update enterprise_ai_operation
                    set write_recovery=jsonb_set(write_recovery,'{businessVersion}',to_jsonb(?::bigint)),
                        desired_revision=?
                    where id=?::uuid
                    """, version, version, op.id());
                return null;
            });
            return result(State.RUNNING, Phase.APPLYING_NATIVE, null);
        } catch (RuntimeException failure) {
            Throwable cause = org.springframework.core.NestedExceptionUtils.getMostSpecificCause(failure);
            LOG.warn("Gateway compensation checkpoint=RESTORE_BUSINESS operation={} code={} cause={} sqlState={}", op.id(),
                reason(failure), cause.getClass().getSimpleName(), cause instanceof java.sql.SQLException sql ? sql.getSQLState() : null);
            return result(State.RECOVERY_REQUIRED, op.phase(), reason(failure));
        }
    }

    static EnterpriseActor systemActor() {
        return new EnterpriseActor(0, "gateway-recovery", EnterpriseActor.ADMIN, EnterpriseActor.NORMAL, 0, EnterpriseActor.WEB);
    }

    private Change change(String id) {
        return json.read(store.jdbc().queryForObject("select write_recovery::text from enterprise_ai_operation where id=?::uuid",
            String.class, id), Change.class);
    }

    private Map<String, Step> savedSteps(String id) {
        var saved = store.jdbc().queryForObject("select write_steps::text from enterprise_ai_operation where id=?::uuid", String.class, id);
        var steps = new LinkedHashMap<String, Step>();
        EnterpriseStore.jsonMap(saved).forEach((name, value) -> steps.put(name, json.read(json.write(value), Step.class)));
        return steps;
    }

    private boolean isCurrent(AiOperationService.Snapshot op, Change change) {
        if (change.businessKind() == Kind.MODEL_GRANT_CHANGE) return grants.nativeGrantVersion(op.targetType(), op.targetId()) == change.businessVersion();
        String query = op.targetType() == TargetType.USER
            ? "select version from sys_user where user_id=? and del_flag='0'"
            : "select version from sys_dept where dept_id=? and del_flag='0'";
        var versions = store.jdbc().queryForList(query, Long.class, Long.parseLong(op.targetId()));
        return versions.size() == 1 && versions.getFirst() == change.businessVersion();
    }

    private static Transition result(State state, Phase phase, String code) {
        return new Transition(phase == Phase.COMPENSATING ? State.RUNNING : state, phase, CleanupState.NOT_REQUIRED, null, code, false);
    }

    private final class Run implements Progress {
        private final Work work;
        private final LeaseControl lease;
        private final Change change;
        private final Map<String, Step> steps;
        private final boolean observeOnly;
        private final boolean observingUncertain;
        private boolean deferredWrite;

        Run(Work work, LeaseControl lease, Change change) {
            this.work = work;
            this.lease = lease;
            this.change = change;
            steps = savedSteps(work.operation().id());
            observingUncertain = hasUncertainStep();
            observeOnly = work.action() == WorkAction.RECONCILE || observingUncertain;
        }

        @Override
        public void step(String id, String target, Supplier<Observation> read, Runnable validate, Runnable send, Runnable commit) {
            var prior = steps.getOrDefault(id, new Step(StepState.OBSERVING, target, 0, 0, null, 0, null));
            if (prior.state() == StepState.CONFIRMED && target.equals(prior.target())) {
                if (commit != null) checkpoint(id, prior, commit);
                return;
            }
            if (observingUncertain && !uncertain(prior)) {
                deferredWrite = true;
                return;
            }
            if (!observeOnly && work.action() == WorkAction.RETRY && prior.state() == StepState.RETRYABLE
                && prior.writes() >= MAX_ATTEMPTS && "NATIVE_REQUEST_NOT_SENT".equals(prior.reason())) {
                prior = prior.next(StepState.RETRYABLE, prior.target(), 0, 0, prior.reason(), 0);
            }
            boolean exhausted = prior.state() == StepState.REJECTED || prior.state() == StepState.RETRYABLE && prior.writes() >= MAX_ATTEMPTS;
            if (exhausted && !observeOnly) throw failed(prior.reason());
            if (prior.reads() >= MAX_ATTEMPTS && work.action() != WorkAction.RECONCILE)
                throw new Pause(State.UNKNOWN, "NATIVE_RESULT_UNKNOWN");

            Observation observed;
            try {
                lease.requireCurrent();
                observed = read.get();
            } catch (EnterpriseException failure) {
                throw observationFailed(id, prior, reason(failure));
            }
            if (uncertain(prior)) {
                if (!observed.signature().equals(prior.target())) throw observationFailed(id, prior, "NATIVE_RESULT_UNKNOWN");
                boolean sameTarget = target.equals(prior.target());
                checkpoint(id, prior.next(StepState.CONFIRMED, prior.target(), prior.writes(), 0, null, 0), sameTarget ? commit : null);
                deferredWrite |= !sameTarget;
                return;
            }
            if (observed.equivalent()) {
                checkpoint(id, prior.next(StepState.CONFIRMED, target, prior.writes(), 0, null, 0), commit);
                return;
            }
            if (observeOnly) {
                if (exhausted) throw new Pause(State.RECOVERY_REQUIRED, prior.reason());
                if (prior.reads() > 0) checkpoint(id, prior.next(prior.state(), target, prior.writes(), 0, null, 0), null);
                deferredWrite = true;
                return;
            }
            if (prior.writes() >= MAX_ATTEMPTS) throw failed("NATIVE_ATTEMPTS_EXHAUSTED");
            authorizeWrite();
            var sending = new Step(StepState.SENDING, target, prior.writes() + 1, 0, null, 0,
                prior.before() == null ? observed.signature() : prior.before());
            checkpoint(id, sending, validate);
            try {
                send.run();
            } catch (EnterpriseException failure) {
                switch (failure.code()) {
                    case "SESSION_ACCESS_SOURCE_CHANGED" -> {
                        checkpoint(id, prior.next(StepState.OBSERVING, target, prior.writes(), 0, failure.code(), 1), null);
                        throw new Pause(State.RUNNING, failure.code());
                    }
                    case "NATIVE_REQUEST_NOT_SENT" -> {
                        int delay = Math.max(backoff(sending.writes()), retryAfter(failure));
                        checkpoint(id, sending.next(StepState.RETRYABLE, target, sending.writes(), 0, failure.code(), delay), null);
                        if (sending.writes() >= MAX_ATTEMPTS) throw failed(failure.code());
                        throw new Pause(State.RUNNING, failure.code());
                    }
                    case "NATIVE_WRITE_REJECTED_BEFORE_COMMIT" -> {
                        checkpoint(id, sending.next(StepState.REJECTED, target, sending.writes(), 0, failure.code(), 0), null);
                        throw failed(failure.code());
                    }
                    default -> throw observationFailed(id, sending, reason(failure), 0);
                }
            }
            var acknowledged = sending.next(StepState.ACKNOWLEDGED, target, sending.writes(), 0, null, 0);
            checkpoint(id, acknowledged, null);
            try {
                observed = read.get();
            } catch (EnterpriseException failure) {
                throw observationFailed(id, acknowledged, reason(failure));
            }
            if (!target.equals(observed.signature())) throw observationFailed(id, acknowledged, "NATIVE_RESULT_UNKNOWN");
            checkpoint(id, sending.next(StepState.CONFIRMED, target, sending.writes(), 0, null, 0), commit);
        }

        private void authorizeWrite() {
            if (work.operation().kind() == Kind.GATEWAY_COMPENSATION) return;
            try {
                operations.requireOrigin(work);
            } catch (EnterpriseException denied) {
                if (hasUncertainStep()) throw new Pause(State.UNKNOWN, "NATIVE_RESULT_UNKNOWN");
                throw failed("ORIGIN_AUTHORIZATION_REVOKED");
            }
        }

        boolean hasUncertainStep() { return steps.values().stream().anyMatch(Run::uncertain); }

        void recordRevokedKeys() {
            for (var id : List.copyOf(steps.keySet())) {
                var step = steps.get(id);
                if (id.startsWith("KEY:") && uncertain(step) && access.keyCleanupVerified(id.substring("KEY:".length()))) {
                    checkpoint(id, step.next(StepState.CONFIRMED, step.target(), step.writes(), 0, "SESSION_KEY_REVOKED", 0), null);
                }
            }
        }

        private static boolean uncertain(Step step) {
            return step.state() == StepState.SENDING || step.state() == StepState.ACKNOWLEDGED;
        }

        private Pause failed(String code) {
            return new Pause(work.operation().kind() == Kind.GATEWAY_COMPENSATION || change.revocation()
                ? State.RECOVERY_REQUIRED : State.FAILED, code);
        }

        private Pause observationFailed(String id, Step step, String code) {
            return observationFailed(id, step, code, Math.min(MAX_ATTEMPTS, step.reads() + 1));
        }

        private Pause observationFailed(String id, Step step, String code, int reads) {
            if ("WORK_LEASE_LOST".equals(code)) throw new EnterpriseException(code, 409, "工作租约已失效");
            checkpoint(id, step.next(step.state(), step.target(), step.writes(), reads, code, backoff(reads)), null);
            return new Pause(reads >= MAX_ATTEMPTS ? State.UNKNOWN : State.RUNNING, code);
        }

        Transition planningFailure(EnterpriseException failure) {
            var step = steps.getOrDefault("PLAN", new Step(StepState.OBSERVING, "", 0, 0, null, 0, null));
            try {
                throw observationFailed("PLAN", step, reason(failure));
            } catch (Pause waiting) {
                return result(waiting.state, work.operation().phase(), waiting.code);
            }
        }

        private void checkpoint(String id, Step step, Runnable commit) {
            store.tx(() -> {
                store.lockInstance();
                lease.requireCurrent();
                if (step.state() == StepState.SENDING && step.reads() == 0 && step.reason() == null
                    && !isCurrent(work.operation(), change))
                    throw new Pause(State.RECOVERY_REQUIRED, "GATEWAY_WRITE_SUPERSEDED");
                if (commit != null) commit.run();
                store.jdbc().update("""
                    update enterprise_ai_operation
                    set write_steps=jsonb_set(write_steps,array[?],?::jsonb),
                        write_recovery=jsonb_set(write_recovery,'{checkpoint}',to_jsonb(?::text))
                    where id=?::uuid
                    """, id, json.write(step), id, work.operation().id());
                return null;
            });
            steps.put(id, step);
        }
    }

    private static int backoff(int attempt) { return attempt < 2 ? 1 : 3; }
    private static int retryAfter(EnterpriseException failure) {
        return failure.details().get("retryAfterSeconds") instanceof Number seconds ? Math.min(60, seconds.intValue()) : 0;
    }
    private static String reason(RuntimeException failure) {
        return failure instanceof EnterpriseException known && known.code().matches("[A-Z][A-Z0-9_]{0,59}")
            ? known.code() : "GATEWAY_WRITE_INTERNAL_ERROR";
    }
    private static String joined(Collection<Long> ids) {
        return String.join(",", ids.stream().map(String::valueOf).toList());
    }
}
