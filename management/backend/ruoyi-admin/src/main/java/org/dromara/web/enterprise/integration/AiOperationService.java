package org.dromara.web.enterprise.integration;

import org.dromara.web.enterprise.gateway.NativeV1Contracts.ExecutionBackend;
import org.dromara.web.enterprise.EnterpriseActor;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.EnterpriseStore;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.*;
import static org.dromara.web.enterprise.integration.AiContracts.*;

/** Durable acceptance and fenced local commits. No external I/O occurs in command callbacks. */
@Service
@ConditionalOnProperty(name = "enterprise.enabled", havingValue = "true")
public class AiOperationService {
    private static final Set<State> TERMINAL = Set.of(State.SUCCEEDED, State.FAILED, State.CANCELLED);
    private static final Set<Kind> RECOVERABLE_BUSINESS_WRITES = Set.of(Kind.PERSON_TRANSFER, Kind.DEPARTMENT_MOVE, Kind.MODEL_GRANT_CHANGE);
    private final EnterpriseStore store;
    private final EnterpriseSessions sessions;
    private final AiJson json;
    private final List<AiOperationHandler> handlers;

    public AiOperationService(EnterpriseStore store, EnterpriseSessions sessions, AiJson json, List<AiOperationHandler> handlers) {
        this.store = store; this.sessions = sessions; this.json = json; this.handlers = List.copyOf(handlers);
    }
    /** Server-only frozen references. Never put raw keys, arbitrary headers or request objects in this intent. */
    public record Intent(String providerId, String modelId, String modelRevision, String priceRevision, String credentialVersion,
        String providerConfigVersion, List<String> fieldNames, String checkId, String baseVersion) { }
    public record Snapshot(String id, String originCommandId, long actorId, String actorLogin, long actorAuthVersion, String originSessionRef,
        Kind kind, TargetType targetType, String targetId, long version, State state, Phase phase, CleanupState cleanupState,
        boolean cancelRequested, Intent intent, OperationResult result, String desiredRevision, String previousRevision,
        String errorCode, Instant createdAt, Instant updatedAt, ExecutionBackend executionBackend) { }
    /** The original acceptor remains immutable; a recovery can pin a new, separately audited live authority. */
    public record Authorization(String id, String commandId, long actorId, long actorAuthVersion, String sessionRef) { }
    public record Work(String eventId, UUID workerId, long fence, long operationVersion, WorkAction action, Snapshot operation,
                       Authorization authorization) { }

    /** Native callers allocate a stable operation identity before computing their separate content proof. */
    public Accepted acceptNativeCredential(EnterpriseActor actor,String originRef,String commandId,String targetId,Intent intent,
        String previousRevision,String reason,String operationId) {
        return accept(actor,originRef,commandId,Kind.CREDENTIAL_REPLACE,TargetType.PROVIDER,targetId,Phase.APPLYING_NATIVE,intent,
            previousRevision,reason,operationId,ExecutionBackend.LITELLM_DB_API);
    }
    /** Native model registration is a candidate effect, never a diagnostic report or activation. */
    public Accepted acceptNativeModel(EnterpriseActor actor,String originRef,String commandId,String targetId,Intent intent,String reason,String operationId){
        return accept(actor,originRef,commandId,Kind.MODEL_REGISTER,TargetType.MODEL,targetId,Phase.APPLYING_NATIVE,intent,null,reason,operationId,ExecutionBackend.LITELLM_DB_API);
    }
    /** Check acceptance must commit the separate immutable native diagnostic intent in the same command. */
    public Accepted acceptNativeCheck(EnterpriseActor actor,String originRef,String commandId,String targetId,Intent intent,String reason,String operationId){
        return accept(actor,originRef,commandId,Kind.MODEL_CHECK,TargetType.MODEL,targetId,Phase.CHECK_DEPLOYING,intent,null,reason,operationId,ExecutionBackend.LITELLM_DB_API);
    }
    /** Activation changes local business ownership only, after its frozen qualification is rechecked. */
    public Accepted acceptNativeActivation(EnterpriseActor actor,String originRef,String commandId,String targetId,Intent intent,String previousRevision,String reason,String operationId){
        return accept(actor,originRef,commandId,Kind.MODEL_ACTIVATE,TargetType.MODEL,targetId,Phase.COMMITTING,intent,previousRevision,reason,operationId,ExecutionBackend.LITELLM_DB_API);
    }
    /** Budget targets resolve from server-owned subject mappings; no execution availability is granted by acceptance. */
    public Accepted acceptNativeBudget(EnterpriseActor actor,String originRef,String commandId,TargetType type,String targetId,Intent intent,String reason,String operationId){
        if(!Set.of(TargetType.ENTERPRISE,TargetType.DEPARTMENT,TargetType.USER).contains(type))throw AiJson.invalid();
        return accept(actor,originRef,commandId,Kind.BUDGET_ADJUST,type,targetId,Phase.APPLYING_NATIVE,intent,null,reason,operationId,ExecutionBackend.LITELLM_DB_API);
    }
    private Accepted accept(EnterpriseActor actor,String originRef,String commandId,Kind kind,TargetType targetType,String targetId,
        Phase phase,Intent intent,String previousRevision,String reason,String operationId,ExecutionBackend backend) {
        requireTransaction(); authorize(actor); AiJson.uuid(originRef); AiJson.uuid(commandId); AiJson.version(targetId, false);
        sessions.requireAiOriginCommit(actor.userId(), actor.authVersion(), originRef);
        if (kind == null || targetType == null || intent == null || !phases(kind,backend).contains(phase)) throw AiJson.invalid();
        if ((kind == Kind.CREDENTIAL_REPLACE) != (targetType == TargetType.PROVIDER)) throw AiJson.invalid();
        if(kind==Kind.MODEL_CHECK && targetType!=TargetType.MODEL)throw AiJson.invalid();
        if((kind==Kind.BUDGET_ADJUST)!=Set.of(TargetType.ENTERPRISE,TargetType.DEPARTMENT,TargetType.USER).contains(targetType))throw AiJson.invalid();
        handler(kind,backend); // Never accept an operation that has no implemented worker.
        var occupied = store.jdbc().queryForList("""
            select id from enterprise_ai_operation where target_type=? and target_id=?
              and state in ('ACCEPTED','RUNNING','UNKNOWN','RECOVERY_REQUIRED')
              and kind=? and kind in ('CREDENTIAL_REPLACE','BUDGET_ADJUST')
            """, targetType.name(), Long.parseLong(targetId), kind.name());
        if (!occupied.isEmpty()) throw new EnterpriseException("OPERATION_IN_PROGRESS", 409, "此目标已有待完成操作",
            Map.of("operationId", occupied.getFirst().get("id").toString()));
        String desired = kind == Kind.CREDENTIAL_REPLACE ? intent.credentialVersion() : intent.modelRevision();
        return insert(actor, originRef, commandId, kind, targetType, targetId, phase, intent, desired, previousRevision,
            reason, operationId, backend, null, null);
    }

    public Accepted acceptGatewayWrite(EnterpriseActor actor, String originRef, String commandId, Kind kind,
                                       TargetType type, String targetId, long version, Object recovery, String reason) {
        requireTransaction();
        authorize(actor);
        sessions.requireAiOriginCommit(actor.userId(), actor.authVersion(), originRef);
        if (!RECOVERABLE_BUSINESS_WRITES.contains(kind)) throw AiJson.invalid();
        handler(kind, ExecutionBackend.LITELLM_DB_API);
        return insert(actor, originRef, commandId, kind, type, targetId, Phase.APPLYING_NATIVE, null,
            String.valueOf(version), version > 1 ? String.valueOf(version - 1) : null, reason, UUID.randomUUID().toString(),
            ExecutionBackend.LITELLM_DB_API, json.write(recovery), null);
    }

    public void acceptCompensation(Work work, Object recovery) {
        requireTransaction();
        Snapshot original = work.operation();
        String id = UUID.randomUUID().toString();
        store.command(GatewayWriteRecovery.systemActor(), id, "GATEWAY_COMPENSATE", original.targetType()+":"+original.targetId(),
            Map.of("compensates", original.id(), "version", original.desiredRevision()), () -> json.map(insert(
                new EnterpriseActor(original.actorId(), original.actorLogin(), EnterpriseActor.ADMIN, EnterpriseActor.NORMAL,
                    original.actorAuthVersion(), EnterpriseActor.WEB),
                original.originSessionRef(), id, Kind.GATEWAY_COMPENSATION, original.targetType(), original.targetId(),
                Phase.RESTORING, null, null, original.desiredRevision(), "恢复已确认的可逆变更", id,
                original.executionBackend(), json.write(recovery), original.id())));
    }

    private Accepted insert(EnterpriseActor actor, String originRef, String commandId, Kind kind, TargetType targetType, String targetId,
                            Phase phase, Intent intent, String desired, String previous, String reason, String operationId,
                            ExecutionBackend backend, String recovery, String compensates) {
        String id = AiJson.uuid(operationId).toString();
        Instant now = Instant.now();
        store.jdbc().update("""
            insert into enterprise_ai_operation(id,origin_command_id,actor_id,actor_login,actor_auth_version,origin_session_ref,
              kind,target_type,target_id,phase,desired_revision,previous_revision,intent,created_at,updated_at,execution_backend,
              write_recovery,write_steps,compensates)
              values (?::uuid,?,?,?,?,?::uuid,?,?,?,?,?,?,?::jsonb,?,?,?,?::jsonb,?::jsonb,?::uuid)
            """, id, commandId, actor.userId(), actor.login(), actor.authVersion(), originRef, kind.name(), targetType.name(),
            Long.parseLong(targetId), phase.name(), optionalVersion(desired), optionalVersion(previous),
            intent == null ? "{}" : json.write(intent), Timestamp.from(now), Timestamp.from(now), backend.name(),
            recovery, recovery == null ? null : "{}", compensates);
        enqueue(id, 1, WorkAction.EXECUTE);
        store.audit(actor, "AI_OPERATION_ACCEPT", targetType.name(), targetId, Map.of(),
            Map.of("operationId", id, "kind", kind.name()), reason);
        return accepted(commandId, snapshot(id));
    }
    public OperationView get(EnterpriseActor actor, String id) {
        return store.tx(() -> { store.lockInstance(); authorize(actor); return view(snapshot(id)); });
    }
    public Page<OperationView> list(EnterpriseActor actor, TargetType target, String targetId, State state, Kind kind, int page, int pageSize) {
        AiJson.version(targetId, false); AiJson.page(page, pageSize);
        return store.tx(() -> {
            store.lockInstance(); authorize(actor);
            String filter = "target_type=? and target_id=?";
            List<Object> args = new ArrayList<>(List.of(target.name(), Long.parseLong(targetId)));
            if (state != null) { filter += " and state=?"; args.add(state.name()); }
            if (kind != null) { filter += " and kind=?"; args.add(kind.name()); }
            Long count = store.jdbc().queryForObject("select count(*) from enterprise_ai_operation where " + filter, Long.class, args.toArray());
            args.add(pageSize); args.add((page - 1) * pageSize);
            var items = store.jdbc().queryForList("select * from enterprise_ai_operation where " + filter + " order by created_at desc,id desc limit ? offset ?", args.toArray())
                .stream().map(this::snapshot).map(this::view).toList();
            return new Page<>(items, count, page, pageSize, Instant.now().toString());
        });
    }
    public Accepted recover(EnterpriseActor actor, String id, RecoveryRequest input) {
        if (input == null || input.mode() == null) throw AiJson.invalid();
        validateCommand(input.commandId(), input.reason(), input.expectedVersion());
        String operationId = AiJson.uuid(id).toString();
        // Resolve the live token through Redis before opening the command transaction; persist only its opaque reference.
        String recoveryOrigin = sessions.aiOriginReference();
        Map<String, Object> result = store.command(actor, input.commandId(), "AI_OPERATION_RECOVER", operationId, json.map(input), () -> {
            Snapshot operation = lock(operationId); expected(operation, input.expectedVersion());
            if (!allowed(operation).contains(input.mode().name())) throw new EnterpriseException("RECOVERY_ACTION_NOT_ALLOWED", 409, "当前事实不允许此恢复动作");
            sessions.requireAiOriginCommit(actor.userId(), actor.authVersion(), recoveryOrigin);
            changeIntent(actor, operation, WorkAction.valueOf(input.mode().name()), input.reason(), false);
            store.jdbc().update("""
                insert into enterprise_ai_operation_authorization(id,operation_id,operation_version,command_id,actor_id,
                    actor_login,actor_auth_version,origin_session_ref,action)
                values (?::uuid,?::uuid,?,?,?,?,?,?::uuid,?)
                """, UUID.randomUUID().toString(), operationId, operation.version() + 1, input.commandId(), actor.userId(),
                actor.login(), actor.authVersion(), recoveryOrigin, input.mode().name());
            return json.map(accepted(input.commandId(), snapshot(operationId)));
        });
        return json.read(json.write(result), Accepted.class);
    }
    public Accepted cancel(EnterpriseActor actor, String id, CancelRequest input) {
        if (input == null) throw AiJson.invalid();
        validateCommand(input.commandId(), input.reason(), input.expectedVersion());
        Map<String, Object> result = store.command(actor, input.commandId(), "AI_OPERATION_CANCEL", id, json.map(input), () -> {
            Snapshot operation = lock(id); expected(operation, input.expectedVersion());
            if (operation.state() == State.SUCCEEDED) throw new EnterpriseException("OPERATION_ALREADY_APPLIED", 409, "操作已生效，不能撤销");
            if (!allowed(operation).contains("CANCEL")) throw new EnterpriseException("CANCEL_NOT_ALLOWED", 409, "此操作只能核对或完成清理");
            changeIntent(actor, operation, WorkAction.CANCEL, input.reason(), true);
            return json.map(accepted(input.commandId(), snapshot(id)));
        });
        return json.read(json.write(result), Accepted.class);
    }
    private void changeIntent(EnterpriseActor actor, Snapshot operation, WorkAction action, String reason, boolean cancel) {
        boolean queuedGatewayRecovery = RECOVERABLE_BUSINESS_WRITES.contains(operation.kind()) || operation.kind() == Kind.GATEWAY_COMPENSATION;
        store.jdbc().update("""
            update enterprise_ai_operation set version=version+1,recovery_count=recovery_count+1,cancel_requested=cancel_requested or ?,
                state=case when ? then 'RUNNING' else state end,updated_at=now() where id=?::uuid
            """, cancel, queuedGatewayRecovery, operation.id());
        enqueue(operation.id(), operation.version() + 1, action);
        store.audit(actor, "AI_OPERATION_" + action.name(), operation.targetType().name(), operation.targetId(),
            Map.of("operationId", operation.id(), "version", String.valueOf(operation.version())),
            Map.of("operationId", operation.id(), "version", String.valueOf(operation.version() + 1)), reason);
    }
    /** Short transactional claim. Expired claims always become observation work, never blind retries. */
    public Optional<Work> claim(UUID workerId) {
        // Historical operations remain queryable and keep their original leases/results.
        // Only claim work whose exact backend and kind still have an installed executor.
        var supported = new StringJoiner(" or ");
        var parameters = new ArrayList<Object>();
        for (var handler : handlers) for (var kind : handler.kinds()) {
            supported.add("(o.execution_backend=? and o.kind=?)");
            parameters.add(handler.executionBackend().name());
            parameters.add(kind.name());
        }
        if (parameters.isEmpty()) return Optional.empty();
        return store.tx(() -> {
            store.lockInstance();
            var rows = store.jdbc().queryForList("""
                select e.* from enterprise_ai_integration_outbox e join enterprise_ai_operation o on o.id=e.operation_id
                where ((e.state='PENDING' and e.next_attempt_at<=now()) or (e.state='CLAIMED' and e.lease_until<=now()))
                  and (%s)
                order by e.created_at,e.id for update of e skip locked limit 1
                """.formatted(supported), parameters.toArray());
            if (rows.isEmpty()) return Optional.empty();
            var event = rows.getFirst(); String eventId = event.get("id").toString(); Snapshot operation = lock(event.get("operation_id").toString());
            boolean expired = "CLAIMED".equals(event.get("state"));
            long acceptedVersion = EnterpriseStore.number(event.get("aggregate_version"));
            // A recovery/cancel command invalidates any prior worker's local commit version.
            if ((!expired && acceptedVersion != operation.version())
                || (expired && (event.get("claimed_operation_version") == null || EnterpriseStore.number(event.get("claimed_operation_version")) != operation.version()))) {
                done(eventId); return Optional.empty();
            }
            WorkAction action = expired ? WorkAction.RECONCILE : WorkAction.valueOf(event.get("event_type").toString());
            if ((operation.state() == State.FAILED || operation.state() == State.CANCELLED)
                || (operation.state() == State.SUCCEEDED && action != WorkAction.CLEANUP && action != WorkAction.RECONCILE)) {
                done(eventId); return Optional.empty();
            }
            // Preserve applied business history when only cleanup remains.
            store.jdbc().update("update enterprise_ai_operation set version=version+1,state=case when state='SUCCEEDED' then state else 'RUNNING' end,updated_at=now() where id=?::uuid", operation.id());
            long fence = EnterpriseStore.number(event.get("fence")) + 1;
            store.jdbc().update("""
                update enterprise_ai_integration_outbox set state='CLAIMED',worker_id=?,fence=?,attempts=attempts+1,
                  claimed_operation_version=?,lease_until=now()+interval '30 seconds' where id=?::uuid
                """, workerId, fence, operation.version() + 1, eventId);
            Snapshot claimed = snapshot(operation.id());
            return Optional.of(new Work(eventId, workerId, fence, operation.version() + 1, action, claimed, authorization(claimed)));
        });
    }
    public boolean renew(Work work) {
        return store.jdbc().update("""
            update enterprise_ai_integration_outbox e set lease_until=now()+interval '30 seconds'
              where id=?::uuid and worker_id=? and fence=? and state='CLAIMED' and lease_until>now()
              and exists(select 1 from enterprise_ai_operation o where o.id=e.operation_id and o.version=?)
            """, work.eventId(), work.workerId(), work.fence(), work.operationVersion()) == 1;
    }
    public void requireLease(Work work) {
        Integer count = store.jdbc().queryForObject("""
            select count(*) from enterprise_ai_integration_outbox e join enterprise_ai_operation o on o.id=e.operation_id
              where e.id=?::uuid and e.worker_id=? and e.fence=? and e.state='CLAIMED' and e.lease_until>now() and o.version=?
            """, Integer.class, work.eventId(), work.workerId(), work.fence(), work.operationVersion());
        if (!Integer.valueOf(1).equals(count)) throw new EnterpriseException("WORK_LEASE_LOST", 409, "工作租约已失效");
    }
    public void requireOrigin(Work work) {
        Authorization authority = work.authorization();
        sessions.requireAiOrigin(authority.actorId(), authority.actorAuthVersion(), authority.sessionRef());
    }
    public void finish(Work work, AiOperationHandler.Transition next, Runnable localCommit) {
        if (next != null && next.appliesBusiness()) requireOrigin(work);
        int delay = next != null && next.state() == State.RUNNING
            ? handler(work.operation().kind(), work.operation().executionBackend()).continuationDelaySeconds(work, next) : 0;
        if (delay < 0 || delay > 60) throw new IllegalStateException("非法工作者继续间隔");
        store.tx(() -> {
            store.lockInstance(); Snapshot current = lock(work.operation().id()); requireLease(work); validateTransition(current, work, next);
            if (next.appliesBusiness()) {
                if (!work.authorization().equals(authorization(current)))
                    throw new EnterpriseException("WORK_LEASE_LOST", 409, "恢复授权已变化");
                Authorization authority = work.authorization();
                sessions.requireAiOriginCommit(authority.actorId(), authority.actorAuthVersion(), authority.sessionRef());
                if (current.cancelRequested()) throw new EnterpriseException("OPERATION_CANCEL_REQUESTED", 409, "操作已有取消意图");
            }
            localCommit.run();
            String result = next.result() == null ? null : json.write(next.result());
            store.jdbc().update("""
                update enterprise_ai_operation set version=version+1,state=?,phase=?,cleanup_state=?,result=coalesce(?::jsonb,result),
                  error_code=?,updated_at=now() where id=?::uuid and version=?
                """, next.state().name(), next.phase().name(), next.cleanupState().name(), result, next.errorCode(), current.id(), work.operationVersion());
            store.audit(new EnterpriseActor(current.actorId(), current.actorLogin(), EnterpriseActor.ADMIN, EnterpriseActor.NORMAL,
                    current.actorAuthVersion(), EnterpriseActor.WEB), "AI_OPERATION_PROGRESS", current.targetType().name(), current.targetId(),
                Map.of("operationId", current.id(), "state", current.state().name(), "version", String.valueOf(current.version())),
                Map.of("operationId", current.id(), "state", next.state().name(), "version", String.valueOf(current.version() + 1),
                    "authorizationCommandId", work.authorization().commandId(), "authorizedBy", String.valueOf(work.authorization().actorId())), "工作者核对与提交");
            done(work.eventId());
            if (next.state() == State.RUNNING && next.phase() != Phase.WAITING_FOR_SECRET && next.phase() != Phase.COMPENSATING) {
                enqueue(current.id(), current.version() + 1, current.cancelRequested() ? WorkAction.CANCEL : WorkAction.EXECUTE);
                if (delay > 0) store.jdbc().update("""
                    update enterprise_ai_integration_outbox set next_attempt_at=now()+(? * interval '1 second')
                    where operation_id=?::uuid and aggregate_version=? and state='PENDING'
                    """, delay, current.id(), current.version() + 1);
            }
            if (next.state() == State.SUCCEEDED && next.cleanupState() == CleanupState.PENDING) {
                enqueue(current.id(), current.version() + 1, WorkAction.CLEANUP);
                store.jdbc().update("update enterprise_ai_integration_outbox set next_attempt_at=now()+interval '30 seconds' where operation_id=?::uuid and aggregate_version=? and event_type='CLEANUP'",
                    current.id(), current.version() + 1);
            }
            return null;
        });
    }
    /** Unexpected external failures retain uncertainty. This never changes a previously applied business outcome. */
    public void interrupted(Work work, String safeCode, boolean authorizationFailure) {
        Snapshot operation = work.operation();
        var next = new AiOperationHandler.Transition(operation.state() == State.SUCCEEDED ? State.SUCCEEDED
            : authorizationFailure ? State.RECOVERY_REQUIRED : State.UNKNOWN, operation.phase(),
            operation.state() == State.SUCCEEDED ? CleanupState.UNKNOWN : operation.cleanupState(), null, safeCode, false);
        try { finish(work, next, () -> { }); }
        catch (EnterpriseException ignored) { /* Lost leases cannot overwrite a newer recovery/cancel. */ }
    }
    public Optional<AiOperationHandler> findHandler(Kind kind,ExecutionBackend backend) {
        var matches = handlers.stream().filter(handler -> handler.executionBackend()==backend && handler.kinds().contains(kind)).toList();
        if (matches.size() > 1) throw new IllegalStateException("操作工作者种类重复");
        return matches.stream().findFirst();
    }
    private AiOperationHandler handler(Kind kind,ExecutionBackend backend) {
        return findHandler(kind,backend).orElseThrow(() -> new EnterpriseException("CAPABILITY_UNAVAILABLE", 503, "此操作工作者尚未接入"));
    }
    private OperationView view(Snapshot row) {
        WriteRecoveryView recovery = null;
        if (RECOVERABLE_BUSINESS_WRITES.contains(row.kind()) || row.kind() == Kind.GATEWAY_COMPENSATION) {
            var link = store.jdbc().queryForMap("""
                select o.compensates::text as parent, c.id::text as child, o.write_recovery->>'checkpoint' as checkpoint
                from enterprise_ai_operation o left join enterprise_ai_operation c on c.compensates=o.id
                where o.id=?::uuid
                """, row.id());
            recovery = new WriteRecoveryView(text(link.get("child")), text(link.get("parent")), text(link.get("checkpoint")));
        }
        SafeError error = row.errorCode() == null ? null : new SafeError(row.errorCode(), "操作需要核对，请查看恢复动作和接入状态");
        return new OperationView(row.id(), row.kind(), row.targetId(), String.valueOf(row.version()), row.state(), row.phase(), row.desiredRevision(),
            row.previousRevision(), row.result(), error, row.cleanupState(), row.updatedAt().toString(),
            row.state() == State.ACCEPTED || row.state() == State.RUNNING ? 2 : 0, allowed(row),row.executionBackend(),row.originCommandId(), row.targetType(), recovery);
    }
    private List<String> allowed(Snapshot operation) {
        if (operation.state() == State.FAILED || operation.state() == State.CANCELLED) return List.of();
        Set<String> domain = findHandler(operation.kind(),operation.executionBackend()).map(handler -> handler.allowedActions(operation)).orElse(Set.of());
        List<String> actions = new ArrayList<>();
        if (Set.of(State.UNKNOWN, State.RECOVERY_REQUIRED).contains(operation.state()) && domain.contains("RECONCILE")) actions.add("RECONCILE");
        if (operation.state() == State.RECOVERY_REQUIRED && !operation.cancelRequested() && domain.contains("RETRY")) actions.add("RETRY");
        if (operation.cleanupState() != CleanupState.NOT_REQUIRED && operation.cleanupState() != CleanupState.CONFIRMED && domain.contains("CLEANUP")) actions.add("CLEANUP");
        if (operation.executionBackend()==ExecutionBackend.LITELLM_DB_API && operation.state()==State.RUNNING
            && operation.phase()==Phase.WAITING_FOR_SECRET && !operation.cancelRequested() && domain.contains("RESUBMIT_SECRET")) actions.add("RESUBMIT_SECRET");
        if (!TERMINAL.contains(operation.state()) && !operation.cancelRequested()
            && domain.contains("CANCEL")) actions.add("CANCEL");
        return List.copyOf(actions);
    }
    private void validateTransition(Snapshot current, Work work, AiOperationHandler.Transition next) {
        if (next == null || next.state() == null || next.phase() == null || next.cleanupState() == null || next.state() == State.ACCEPTED
            || !phases(current.kind(),current.executionBackend()).contains(next.phase())
            || !validPhase(current,next.phase())
            || (current.state() == State.SUCCEEDED && next.state() != State.SUCCEEDED)
            || (next.appliesBusiness() && (work.action() == WorkAction.CLEANUP || work.action() == WorkAction.CANCEL || next.state() != State.SUCCEEDED))
            || (next.errorCode() != null && !next.errorCode().matches("[A-Z][A-Z0-9_]{0,63}")))
            throw new IllegalStateException("非法操作状态转换");
    }
    static boolean validPhase(Snapshot current,Phase next) {
        if(current.phase()==next)return true;
        if (RECOVERABLE_BUSINESS_WRITES.contains(current.kind()))
            return current.phase()==Phase.APPLYING_NATIVE && next==Phase.COMPENSATING;
        if (current.kind()==Kind.GATEWAY_COMPENSATION)
            return current.phase()==Phase.RESTORING && next==Phase.APPLYING_NATIVE;
        if(current.kind()==Kind.MODEL_CHECK) return switch(current.phase()) {
            case CHECK_DEPLOYING -> next==Phase.CHECK_READY || next==Phase.CLEANUP;
            case CHECK_READY -> next==Phase.CHECKING || next==Phase.CLEANUP;
            case CHECKING -> next==Phase.CLEANUP;
            default -> false;
        };
        return switch(current.phase()) {
            case VALIDATING -> next==Phase.APPLYING_NATIVE || next==Phase.CLEANUP;
            case APPLYING_NATIVE -> next==Phase.WAITING_FOR_SECRET || next==Phase.VERIFYING_NATIVE || next==Phase.CLEANUP;
            case WAITING_FOR_SECRET -> next==Phase.APPLYING_NATIVE || next==Phase.CLEANUP;
            case VERIFYING_NATIVE -> next==Phase.COMMITTING || next==Phase.CLEANUP;
            case COMMITTING -> next==Phase.CLEANUP;
            default -> false;
        };
    }
    static List<Phase> phases(Kind kind,ExecutionBackend backend) {
        if(backend==ExecutionBackend.LITELLM_DB_API) return switch(kind){
            case CREDENTIAL_REPLACE -> List.of(Phase.VALIDATING,Phase.APPLYING_NATIVE,Phase.WAITING_FOR_SECRET,Phase.VERIFYING_NATIVE,Phase.COMMITTING,Phase.CLEANUP);
            case MODEL_REGISTER -> List.of(Phase.APPLYING_NATIVE,Phase.VERIFYING_NATIVE,Phase.CLEANUP);
            case BUDGET_ADJUST -> List.of(Phase.APPLYING_NATIVE,Phase.VERIFYING_NATIVE);
            case MODEL_CHECK -> List.of(Phase.CHECK_DEPLOYING,Phase.CHECK_READY,Phase.CHECKING,Phase.CLEANUP);
            case MODEL_ACTIVATE -> List.of(Phase.COMMITTING);
            case PERSON_TRANSFER, DEPARTMENT_MOVE, MODEL_GRANT_CHANGE -> List.of(Phase.APPLYING_NATIVE, Phase.COMPENSATING);
            case GATEWAY_COMPENSATION -> List.of(Phase.RESTORING, Phase.APPLYING_NATIVE);
            default -> List.of();
        };
        return List.of();
    }
    private Snapshot lock(String id) {
        var rows = store.jdbc().queryForList("select * from enterprise_ai_operation where id=? for update", AiJson.uuid(id));
        if (rows.isEmpty()) throw new EnterpriseException("NOT_FOUND", 404, "操作不存在");
        return snapshot(rows.getFirst());
    }
    private Authorization authorization(Snapshot operation) {
        var rows = store.jdbc().queryForList("""
            select * from enterprise_ai_operation_authorization where operation_id=?::uuid and operation_version<=?
            order by operation_version desc limit 1
            """, operation.id(), operation.version());
        if (rows.isEmpty()) return new Authorization(operation.originCommandId(), operation.originCommandId(),
            operation.actorId(), operation.actorAuthVersion(), operation.originSessionRef());
        var row = rows.getFirst();
        return new Authorization(row.get("id").toString(), row.get("command_id").toString(), EnterpriseStore.number(row.get("actor_id")),
            EnterpriseStore.number(row.get("actor_auth_version")), row.get("origin_session_ref").toString());
    }
    private Snapshot snapshot(String id) {
        var rows = store.jdbc().queryForList("select * from enterprise_ai_operation where id=?", AiJson.uuid(id));
        if (rows.isEmpty()) throw new EnterpriseException("NOT_FOUND", 404, "操作不存在");
        return snapshot(rows.getFirst());
    }
    private Snapshot snapshot(Map<String, Object> row) {
        return new Snapshot(row.get("id").toString(), row.get("origin_command_id").toString(), EnterpriseStore.number(row.get("actor_id")), row.get("actor_login").toString(),
            EnterpriseStore.number(row.get("actor_auth_version")), row.get("origin_session_ref").toString(), Kind.valueOf(row.get("kind").toString()),
            TargetType.valueOf(row.get("target_type").toString()), row.get("target_id").toString(), EnterpriseStore.number(row.get("version")),
            State.valueOf(row.get("state").toString()), Phase.valueOf(row.get("phase").toString()), CleanupState.valueOf(row.get("cleanup_state").toString()),
            (Boolean) row.get("cancel_requested"), json.read(row.get("intent").toString(), Intent.class),
            row.get("result") == null ? null : json.read(row.get("result").toString(), OperationResult.class), text(row.get("desired_revision")),
            text(row.get("previous_revision")), text(row.get("error_code")), EnterpriseStore.instant(row.get("created_at")), EnterpriseStore.instant(row.get("updated_at")),ExecutionBackend.valueOf(row.get("execution_backend").toString()));
    }
    private void enqueue(String operationId, long version, WorkAction action) {
        store.jdbc().update("insert into enterprise_ai_integration_outbox(id,operation_id,aggregate_version,event_type) values (?::uuid,?::uuid,?,?)",
            UUID.randomUUID().toString(), operationId, version, action.name());
    }
    private void done(String eventId) {
        store.jdbc().update("update enterprise_ai_integration_outbox set state='DONE',completed_at=now(),lease_until=null where id=?::uuid", eventId);
    }
    private static Accepted accepted(String commandId, Snapshot operation) {
        return new Accepted(commandId, operation.id(), operation.kind(), operation.targetId(), State.ACCEPTED, operation.createdAt().toString(), 2, operation.targetType());
    }
    private void authorize(EnterpriseActor actor) { actor.requireAiAdmin(); store.requireCurrentActor(actor); }
    private static void validateCommand(String id, String reason, String version) { AiJson.uuid(id); EnterpriseStore.requireReason(reason); AiJson.version(version, false); }
    private static void expected(Snapshot operation, String version) {
        if (operation.version() != AiJson.version(version, false)) throw new EnterpriseException("VERSION_CONFLICT", 409, "操作版本已变化", Map.of("currentVersion", String.valueOf(operation.version())));
    }
    private static Long optionalVersion(String value) { return value == null ? null : AiJson.version(value, false); }
    private static String text(Object value) { return value == null ? null : value.toString(); }
    private static void requireTransaction() {
        if (!TransactionSynchronizationManager.isActualTransactionActive()) throw new IllegalStateException("异步受理必须在命令事务中执行");
    }
}
