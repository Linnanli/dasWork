package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseActor;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.EnterpriseStore;
import org.dromara.web.enterprise.gateway.LiteLlmAdminAdapter;
import org.dromara.web.enterprise.gateway.NativeDiagnosticKeyContract;
import org.dromara.web.enterprise.gateway.NativeDiagnosticSubjectResolver;
import org.dromara.web.enterprise.gateway.NativeV1AdminAdapter;
import org.dromara.web.enterprise.integration.AiJson;
import org.dromara.web.enterprise.integration.AiOperationHandler;
import org.dromara.web.enterprise.integration.AiOperationService;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.math.BigDecimal;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.UUID;

/** One native diagnostic Key issuance claim and append-only readback facts. No model-call permit is issued here. */
@Component
@ConditionalOnProperty(name = "enterprise.enabled", havingValue = "true")
public final class NativeModelCheckKeyJournal {
    public record Claim(String operationId, String token, NativeDiagnosticKeyContract.Specification specification) { }
    public record Acknowledgement(String fingerprint, Instant nativeExpiresAt, Instant recordedAt) {
        boolean identifies(LiteLlmAdminAdapter.NativeKey key) {
            return fingerprint.equals(key.fingerprint()) && key.expiresAt() != null
                && storedExpiry(nativeExpiresAt).equals(storedExpiry(key.expiresAt()));
        }
    }
    public record Observation(String visibility, String fingerprint, Instant nativeExpiresAt,
                              BigDecimal nativeSpend, Instant recordedAt) { }
    public record Journal(NativeModelCheckIntentRepository.Plan original, Instant claimedAt,
                          Acknowledgement acknowledgement, List<Observation> observations) { }

    private final EnterpriseStore store;
    private final EnterpriseSessions sessions;
    private final NativeModelCheckIntentRepository intents;
    private final List<NativeDiagnosticSubjectResolver> diagnosticSubjects;

    public NativeModelCheckKeyJournal(EnterpriseStore store, EnterpriseSessions sessions,
                                     NativeModelCheckIntentRepository intents) {
        this(store,sessions,intents,List.of());
    }

    @Autowired
    public NativeModelCheckKeyJournal(EnterpriseStore store, EnterpriseSessions sessions,
                                     NativeModelCheckIntentRepository intents,
                                     List<NativeDiagnosticSubjectResolver> diagnosticSubjects) {
        this.store = store;
        this.sessions = sessions;
        this.intents = intents;
        this.diagnosticSubjects = List.copyOf(diagnosticSubjects);
    }

    /** Commits before /key/generate. A lease reclaim or a missing GET never recreates this opportunity. */
    public Optional<Claim> claim(AiOperationService.Work work, AiOperationHandler.LeaseControl lease) {
        if (TransactionSynchronizationManager.isActualTransactionActive())
            throw new IllegalStateException("诊断 Key 发送占用必须独立提交");
        if (work == null || work.authorization() == null || lease == null) throw AiJson.invalid();
        var authority = work.authorization();
        sessions.requireAiOrigin(authority.actorId(), authority.actorAuthVersion(), authority.sessionRef());
        String operationId = AiJson.uuid(work.operation().id()).toString();
        // The claim is immutable: a read failure after its commit cannot create another send opportunity.
        boolean alreadyClaimed = store.tx(() -> {
            store.lockInstance();
            lock(operationId);
            lease.requireCurrent();
            return !store.jdbc().queryForList("select 1 from enterprise_ai_native_model_check_key_claim where operation_id=?::uuid",
                operationId).isEmpty();
        });
        if (alreadyClaimed) return Optional.empty();
        if (diagnosticSubjects.size() != 1 || !diagnosticSubjects.getFirst().configured()) throw notAllowed();
        var resolvedSubject = diagnosticSubjects.getFirst().resolve();
        if (resolvedSubject == null || resolvedSubject.maxCheckBudgetCny() == null) throw notAllowed();
        return store.tx(() -> {
            store.lockInstance();
            lock(work.operation().id());
            lease.requireCurrent();
            sessions.requireAiOriginCommit(authority.actorId(), authority.actorAuthVersion(), authority.sessionRef());
            var plan = intents.get(work.operation().id());
            if (plan.diagnosticKey().protocol() != LiteLlmAdminAdapter.Protocol.RESPONSES)
                throw notAllowed();
            if (!Objects.equals(resolvedSubject.sourceSha256(),plan.diagnosticSourceSha256())
                || !Objects.equals(resolvedSubject.budgetPathSha256(),plan.diagnosticBudgetPathSha256())
                || !Objects.equals(resolvedSubject.binding(),plan.diagnosticKey().diagnosticSubject())
                || plan.diagnosticKey().maxBudget().compareTo(resolvedSubject.maxCheckBudgetCny()) > 0)
                throw notAllowed();
            diagnosticSubjects.getFirst().requireCurrentSnapshot(resolvedSubject);
            if (!store.jdbc().queryForList("select send_claim from enterprise_ai_native_model_check_key_claim where operation_id=?::uuid",
                plan.operationId()).isEmpty()) return Optional.empty();
            if (work.operation().cancelRequested()) throw notAllowed();
            String token = UUID.randomUUID().toString();
            store.jdbc().update("""
                insert into enterprise_ai_native_model_check_key_claim(operation_id,send_claim,sender_event_id,
                    sender_worker_id,sender_fence,sender_operation_version,sender_command_id,sender_actor_id,
                    sender_auth_version,sender_session_ref)
                values(?::uuid,?::uuid,?::uuid,?::uuid,?,?,?,?,?,?::uuid)
                """, plan.operationId(), token, work.eventId(), work.workerId().toString(), work.fence(),
                work.operationVersion(), authority.commandId(), authority.actorId(), authority.actorAuthVersion(),
                authority.sessionRef());
            return Optional.of(new Claim(plan.operationId(), token, plan.diagnosticKey()));
        });
    }

    /** Original sender fact can arrive after cancellation; it never restores business authority. */
    public void acknowledge(Claim claim, LiteLlmAdminAdapter.NativeKey key) {
        if (claim == null || key == null || key.fingerprint() == null
            || !key.fingerprint().matches("[0-9a-f]{64}") || key.expiresAt() == null) throw notAllowed();
        store.tx(() -> {
            store.lockInstance();
            lock(claim.operationId());
            var plan = intents.get(claim.operationId());
            requireOriginalClaim(claim, plan);
            if (!plan.diagnosticKey().alias().equals(key.alias())
                || key.expiresAt().isAfter(plan.diagnosticKey().expiresAt())) throw notAllowed();
            var existing = store.jdbc().queryForList("""
                select fingerprint,native_expires_at,recorded_at from enterprise_ai_native_model_check_key_ack
                where operation_id=?::uuid
                """, claim.operationId());
            if (!existing.isEmpty()) {
                if (!acknowledgement(existing.getFirst()).identifies(key)) throw notAllowed();
                return null;
            }
            store.jdbc().update("""
                insert into enterprise_ai_native_model_check_key_ack(operation_id,send_claim,fingerprint,native_expires_at)
                values(?::uuid,?::uuid,?,?)
                """, claim.operationId(), claim.token(), key.fingerprint(), Timestamp.from(storedExpiry(key.expiresAt())));
            return null;
        });
    }

    public void observe(String operationId, Optional<NativeV1AdminAdapter.DiagnosticKeyObservation> observation) {
        if (observation == null) throw AiJson.invalid();
        var found = observation.orElse(null);
        record(operationId, found == null ? "MISSING" : "PRESENT", found);
    }

    public void observeUnknown(String operationId) { record(operationId, "UNKNOWN", null); }

    /** A public readback must recheck the same Web admin in the append transaction. */
    public void observeAsAdmin(EnterpriseActor actor, String sessionRef, String operationId,
                               Optional<NativeV1AdminAdapter.DiagnosticKeyObservation> observation) {
        if (observation == null) throw AiJson.invalid();
        Objects.requireNonNull(actor);
        AiJson.uuid(sessionRef);
        record(operationId, observation.isPresent() ? "PRESENT" : "MISSING", observation.orElse(null), actor, sessionRef);
    }

    public void observeUnknownAsAdmin(EnterpriseActor actor, String sessionRef, String operationId) {
        Objects.requireNonNull(actor);
        AiJson.uuid(sessionRef);
        record(operationId, "UNKNOWN", null, actor, sessionRef);
    }

    public Journal get(String operationId) {
        String operation = AiJson.uuid(operationId).toString();
        var plan = intents.get(operation);
        var claims = store.jdbc().queryForList("""
            select claimed_at from enterprise_ai_native_model_check_key_claim where operation_id=?::uuid
            """, operation);
        var acks = store.jdbc().queryForList("""
            select fingerprint,native_expires_at,recorded_at from enterprise_ai_native_model_check_key_ack
            where operation_id=?::uuid
            """, operation);
        var observations = store.jdbc().queryForList("""
            select visibility,fingerprint,native_expires_at,native_spend,recorded_at
            from enterprise_ai_native_model_check_key_observation where operation_id=?::uuid
            order by recorded_at,id
            """, operation).stream().map(row -> new Observation(row.get("visibility").toString(),
                text(row.get("fingerprint")), instant(row.get("native_expires_at")),
                (BigDecimal) row.get("native_spend"), EnterpriseStore.instant(row.get("recorded_at")))).toList();
        Acknowledgement ack = acks.isEmpty() ? null : acknowledgement(acks.getFirst());
        return new Journal(plan, claims.isEmpty() ? null : EnterpriseStore.instant(claims.getFirst().get("claimed_at")),
            ack, observations);
    }

    private void record(String operationId, String visibility, NativeV1AdminAdapter.DiagnosticKeyObservation found) {
        record(operationId, visibility, found, null, null);
    }

    private void record(String operationId, String visibility, NativeV1AdminAdapter.DiagnosticKeyObservation found,
                        EnterpriseActor actor, String sessionRef) {
        String operation = AiJson.uuid(operationId).toString();
        store.tx(() -> {
            store.lockInstance();
            if (actor != null) {
                actor.requireAiAdmin();
                store.requireCurrentActor(actor);
                sessions.requireAiOriginCommit(actor.userId(), actor.authVersion(), sessionRef);
            }
            lock(operation);
            var plan = intents.get(operation);
            if (store.jdbc().queryForList("select 1 from enterprise_ai_native_model_check_key_claim where operation_id=?::uuid",
                operation).isEmpty()) throw notAllowed();
            if (found != null && (found.key() == null || found.key().fingerprint() == null
                || !found.key().fingerprint().matches("[0-9a-f]{64}") || found.key().expiresAt() == null
                || !plan.diagnosticKey().alias().equals(found.key().alias())
                || found.key().expiresAt().isAfter(plan.diagnosticKey().expiresAt())
                || found.maxBudget() == null || found.maxBudget().compareTo(plan.diagnosticKey().maxBudget()) != 0
                || found.spend() == null || found.spend().signum() < 0)) throw notAllowed();
            store.jdbc().update("""
                insert into enterprise_ai_native_model_check_key_observation(id,operation_id,visibility,
                    fingerprint,native_expires_at,native_spend)
                values(?::uuid,?::uuid,?,?,?,?)
                """, UUID.randomUUID().toString(), operation, visibility,
                found == null ? null : found.key().fingerprint(),
                found == null ? null : Timestamp.from(storedExpiry(found.key().expiresAt())),
                found == null ? null : found.spend());
            return null;
        });
    }

    private void requireOriginalClaim(Claim claim, NativeModelCheckIntentRepository.Plan plan) {
        var rows = store.jdbc().queryForList("""
            select send_claim from enterprise_ai_native_model_check_key_claim where operation_id=?::uuid
            """, claim.operationId());
        if (rows.size() != 1 || !claim.token().equals(rows.getFirst().get("send_claim").toString())
            || !plan.diagnosticKey().equals(claim.specification())) throw notAllowed();
    }

    private void lock(String operation) {
        if (store.jdbc().queryForList("select id from enterprise_ai_operation where id=?::uuid for update",
            AiJson.uuid(operation).toString()).isEmpty()) throw notAllowed();
    }
    private static Acknowledgement acknowledgement(Map<String, Object> row) {
        return new Acknowledgement(row.get("fingerprint").toString(),
            EnterpriseStore.instant(row.get("native_expires_at")), EnterpriseStore.instant(row.get("recorded_at")));
    }

    /** Match PostgreSQL JDBC's microsecond rounding for this immutable receipt. */
    private static Instant storedExpiry(Instant value) {
        return value.plusNanos(500).truncatedTo(ChronoUnit.MICROS);
    }

    private static String text(Object value) { return value == null ? null : value.toString(); }
    private static Instant instant(Object value) { return value == null ? null : EnterpriseStore.instant(value); }
    private static EnterpriseException notAllowed() {
        return new EnterpriseException("NATIVE_DIAGNOSTIC_KEY_NOT_ALLOWED", 409,
            "诊断 Key 的原始意图、发送占用或核对事实不匹配");
    }
}
