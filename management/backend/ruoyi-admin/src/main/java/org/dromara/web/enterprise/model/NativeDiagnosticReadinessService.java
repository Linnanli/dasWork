package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.execution.ExecutionProof;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Map;

/** Current administrator Main observations, verified with the existing desktop possession key and session. */
@Service
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class NativeDiagnosticReadinessService {
    public record Receipt(String id,String executionInstanceId,String sequence,String payloadSha256,String expiresAt) { }
    public record Source(String id,String executionInstanceId,String sessionRef,String payloadSha256,Instant expiresAt) { }
    private final EnterpriseStore store;
    private final EnterpriseSessions sessions;
    private final AiJson json;
    public NativeDiagnosticReadinessService(EnterpriseStore store,EnterpriseSessions sessions,AiJson json) {
        this.store=store;this.sessions=sessions;this.json=json;
    }

    /** Exact retries preserve the original expiry; a lower sequence can never restore an older READY record. */
    public Receipt submit(NativeDiagnosticReadinessObservation value,String signature) {
        outsideTransaction();
        if(value==null || signature==null || !signature.matches("[A-Za-z0-9+/]{86}=="))throw AiJson.invalid();
        String hash=ExecutionProof.hash(value.payload());
        String signatureHash=ExecutionProof.hash(signature.getBytes(StandardCharsets.US_ASCII));
        var actor=sessions.requireDesktop();actor.requireEnterpriseAdmin();
        var origin=sessions.requireDesktopOrigin(actor.userId(),actor.authVersion(),sessions.desktopOriginReference());
        if(!origin.reference().equals(value.sessionRef()) || !origin.enterpriseId().equals(value.enterpriseId()))throw unavailable();
        return store.tx(()-> {
            sessions.requireDesktopOriginCommit(actor.userId(),actor.authVersion(),origin.reference());
            store.requireCurrentActor(actor);store.lockInstance();
            var retained=store.jdbc().queryForList("select * from enterprise_ai_native_diagnostic_readiness where id=?::uuid",value.id());
            if(!retained.isEmpty()) {
                var row=retained.getFirst();
                if(!hash.equals(row.get("payload_sha256")) || !signatureHash.equals(row.get("signature_hash"))
                    || !origin.reference().equals(row.get("session_ref").toString()))throw unavailable();
                return receipt(row);
            }
            Instant now=Instant.now(),observed=Instant.parse(value.observedAt()),expires=Instant.parse(value.expiresAt());
            if(observed.isBefore(now.minusSeconds(10)) || observed.isAfter(now.plusSeconds(5))
                || !expires.isAfter(now) || !expires.isAfter(observed) || expires.isAfter(observed.plusSeconds(60)))throw unavailable();
            var proofs=store.jdbc().queryForList("""
                select public_key,expires_at from enterprise_ai_execution_instance
                where id=?::uuid and session_ref=?::uuid and expires_at>clock_timestamp()
                """,value.executionInstanceId(),origin.reference());
            if(proofs.size()!=1 || expires.isAfter(EnterpriseStore.instant(proofs.getFirst().get("expires_at")))
                || expires.isAfter(origin.expiresAt()))throw unavailable();
            ExecutionProof.verify(proofs.getFirst().get("public_key").toString(),value.payload(),signature);
            var newer=store.jdbc().queryForList("select id from enterprise_ai_native_diagnostic_readiness where execution_instance_id=?::uuid and sequence>=?",
                value.executionInstanceId(),Long.parseLong(value.sequence()));
            if(!newer.isEmpty())throw unavailable();
            store.jdbc().update("""
                insert into enterprise_ai_native_diagnostic_readiness
                    (id,execution_instance_id,session_ref,actor_id,actor_auth_version,sequence,state,
                     observed_at,expires_at,payload_sha256,signature_hash,observation)
                values(?::uuid,?::uuid,?::uuid,?,?,?, ?,?::timestamptz,?::timestamptz,?,?,?::jsonb)
                """,value.id(),value.executionInstanceId(),value.sessionRef(),actor.userId(),actor.authVersion(),
                Long.parseLong(value.sequence()),value.state(),value.observedAt(),value.expiresAt(),hash,signatureHash,json.write(value));
            return new Receipt(value.id(),value.executionInstanceId(),value.sequence(),hash,value.expiresAt());
        });
    }

    /** This read never starts Main, app-server, a thread, a Key or a provider call. */
    public Source observe(EnterpriseActor actor) {
        outsideTransaction();actor.requireAiAdmin();
        var rows=store.jdbc().queryForList("""
            select r.* from enterprise_ai_native_diagnostic_readiness r
            where r.actor_id=? and r.actor_auth_version=? and r.state='READY' and r.expires_at>clock_timestamp()
                and not exists(select 1 from enterprise_ai_native_diagnostic_readiness later
                    where later.execution_instance_id=r.execution_instance_id and later.sequence>r.sequence)
            order by r.recorded_at desc limit 8
            """,actor.userId(),actor.authVersion());
        for(var row:rows) {
            var source=source(row);
            try {
                sessions.requireDesktopOrigin(actor.userId(),actor.authVersion(),source.sessionRef());
                store.tx(()->{requireCurrentCommit(actor,source);return null;});
                return source;
            }catch(EnterpriseException expired) { /* Another live Main may be available for this same administrator. */ }
        }
        throw unavailable();
    }

    /** Recheck the same observation inside the original check command transaction, without Redis or network IO. */
    public void requireCurrentCommit(EnterpriseActor actor,Source source) {
        if(!TransactionSynchronizationManager.isActualTransactionActive())throw new IllegalStateException("Main readiness requires the original transaction");
        if(source==null || !source.expiresAt().isAfter(Instant.now()))throw unavailable();
        sessions.requireDesktopOriginCommit(actor.userId(),actor.authVersion(),source.sessionRef());
        store.requireCurrentActor(actor);store.lockInstance();
        var rows=store.jdbc().queryForList("""
            select r.* from enterprise_ai_native_diagnostic_readiness r
            join enterprise_ai_execution_instance e on e.id=r.execution_instance_id and e.session_ref=r.session_ref
            join enterprise_ai_desktop_session s on s.ref=r.session_ref
            where r.id=?::uuid and r.actor_id=? and r.actor_auth_version=? and r.state='READY'
                and r.expires_at>clock_timestamp() and e.expires_at>clock_timestamp()
                and s.revoked_at is null and s.expires_at>clock_timestamp() and s.purpose='NORMAL'
                and s.actor_id=r.actor_id and s.auth_version=r.actor_auth_version
                and not exists(select 1 from enterprise_ai_native_diagnostic_readiness later
                    where later.execution_instance_id=r.execution_instance_id and later.sequence>r.sequence)
            """,source.id(),actor.userId(),actor.authVersion());
        if(rows.size()!=1 || !source.equals(source(rows.getFirst())))throw unavailable();
    }

    private Source source(Map<String,Object> row) {
        var value=json.read(row.get("observation").toString(),NativeDiagnosticReadinessObservation.class);
        if(!row.get("payload_sha256").equals(ExecutionProof.hash(value.payload())))throw unavailable();
        return new Source(row.get("id").toString(),row.get("execution_instance_id").toString(),
            row.get("session_ref").toString(),row.get("payload_sha256").toString(),EnterpriseStore.instant(row.get("expires_at")));
    }
    private static Receipt receipt(Map<String,Object> row) {
        return new Receipt(row.get("id").toString(),row.get("execution_instance_id").toString(),row.get("sequence").toString(),
            row.get("payload_sha256").toString(),EnterpriseStore.instant(row.get("expires_at")).toString());
    }
    private static void outsideTransaction() {
        if(TransactionSynchronizationManager.isActualTransactionActive())throw new IllegalStateException("Live desktop session check must precede transaction");
    }
    private static EnterpriseException unavailable() {
        return new EnterpriseException("NATIVE_DIAGNOSTIC_SUITE_UNAVAILABLE",503,"当前管理员的 Main 诊断套件尚未就绪或记录已失效");
    }
}
