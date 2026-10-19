package org.dromara.web.enterprise.governance;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.execution.ExecutionInstanceService;
import org.dromara.web.enterprise.integration.AiJson;
import org.dromara.web.enterprise.integration.AiContracts.Page;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.*;
import static org.dromara.web.enterprise.governance.GovernanceLoadContracts.*;

/** Latest signed metadata per original registered Main instance. It supplies no fleet denominator or execution grant. */
@Service
@ConditionalOnProperty(name = "enterprise.enabled", havingValue = "true")
public class GovernanceLoadService {
    private final EnterpriseStore store;
    private final EnterpriseSessions sessions;
    private final ExecutionInstanceService identities;
    private final GovernancePolicyService policies;
    private final GovernanceLoadCodec codec;
    private final AiJson json;
    public GovernanceLoadService(EnterpriseStore store, EnterpriseSessions sessions, ExecutionInstanceService identities,
                                 GovernancePolicyService policies, GovernanceLoadCodec codec, AiJson json) {
        this.store = store; this.sessions = sessions; this.identities = identities; this.policies = policies; this.codec = codec; this.json = json;
    }

    /** Live origin, current PG authority, signature and monotonic persistence must all succeed. */
    public Receipt report(EnterpriseActor actor, String sessionRef, Report input) {
        actor.requireDesktop(); codec.validate(input);
        sessions.requireDesktopOrigin(actor.userId(), actor.authVersion(), sessionRef);
        return store.tx(() -> {
            store.lockInstance(); store.requireCurrentActor(actor);
            var origin = sessions.requireDesktopOriginCommit(actor.userId(), actor.authVersion(), sessionRef);
            identities.requireCurrentProofCommit(actor.userId(), actor.authVersion(), sessionRef, input.executionInstanceId());
            var instance = store.jdbc().queryForMap("select * from enterprise_ai_execution_instance where id=?::uuid and session_ref=?::uuid", input.executionInstanceId(), sessionRef);
            codec.verify(input, origin, instance.get("public_key").toString(), instance.get("key_fingerprint").toString());
            String hash = codec.hash(input); long sequence = AiJson.version(input.sequence(), false);
            var previous = store.jdbc().queryForList("select * from enterprise_governance_load_report where execution_instance_id=?::uuid for update", input.executionInstanceId());
            if (!previous.isEmpty()) {
                var old = previous.getFirst(); long last = EnterpriseStore.number(old.get("sequence"));
                if (sequence < last || (sequence == last && !hash.equals(old.get("report_hash")))) throw new EnterpriseException("POLICY_LOAD_REPORT_CONFLICT", 409, "加载反馈序列已变化，请核对最新状态");
                if (sequence == last) return json.read(old.get("receipt").toString(), Receipt.class);
            }
            var current = policies.currentCommit(actor.userId(), actor.authVersion(), sessionRef); Instant received = now();
            var receipt = new Receipt(1, input.executionInstanceId(), input.sequence(), hash, received.toString(), "TRUSTED_MAIN_V1",
                currentLoaded(input.status(), current, received, EnterpriseStore.instant(instance.get("expires_at"))));
            store.jdbc().update("""
                insert into enterprise_governance_load_report(execution_instance_id,session_ref,actor_id,auth_version,sequence,report_hash,report,receipt,received_at)
                values (?::uuid,?::uuid,?,?,?,?,?::jsonb,?::jsonb,?)
                on conflict(execution_instance_id) do update set sequence=excluded.sequence,report_hash=excluded.report_hash,
                    report=excluded.report,receipt=excluded.receipt,received_at=excluded.received_at
                """, input.executionInstanceId(), sessionRef, actor.userId(), actor.authVersion(), sequence, hash, json.write(input), json.write(receipt), Timestamp.from(received));
            return receipt;
        });
    }

    /** Registered instances are observed business identities, not proof of the complete installed/online fleet. */
    public Reports list(EnterpriseActor actor, int page, int size) {
        actor.requireAiAdmin(); AiJson.page(page, size);
        return store.tx(() -> {
            store.lockInstance(); store.requireCurrentActor(actor); actor.requireAiAdmin();
            var rows = store.jdbc().queryForList("""
                select i.id,i.registered_at,i.expires_at,s.ref,s.actor_id,s.auth_version,r.report,r.receipt
                from enterprise_ai_execution_instance i join enterprise_ai_desktop_session s on s.ref=i.session_ref
                left join enterprise_governance_load_report r on r.execution_instance_id=i.id
                order by case when r.report->'status'->>'state'='FAILED' then 0 when r.report is null then 1 else 2 end,
                    r.received_at desc nulls last,i.id limit ? offset ?
                """, size, (page - 1) * size);
            var items = new ArrayList<ObservedInstance>(); Instant checked = now();
            var currentBySession = new HashMap<String, GovernanceContracts.CurrentTargets>(); var unavailable = new HashSet<String>();
            for (var row : rows) {
                String ref = row.get("ref").toString(); var current = currentBySession.get(ref);
                if (current == null && !unavailable.contains(ref)) {
                    try { current = policies.currentCommit(EnterpriseStore.number(row.get("actor_id")), EnterpriseStore.number(row.get("auth_version")), ref); currentBySession.put(ref, current); }
                    catch (EnterpriseException changed) { if (changed.status() != 401 && changed.status() != 403) throw changed; unavailable.add(ref); }
                }
                Status reported = row.get("report") == null ? null : json.read(row.get("report").toString(), Report.class).status();
                Receipt receipt = row.get("receipt") == null ? null : json.read(row.get("receipt").toString(), Receipt.class);
                Instant expires = EnterpriseStore.instant(row.get("expires_at")); boolean sourceAvailable = current != null && checked.isBefore(expires);
                String alignment = !sourceAvailable ? "SOURCE_UNAVAILABLE" : reported == null ? "NEVER_REPORTED"
                    : currentLoaded(reported, current, checked, expires) ? "CURRENT_LOADED"
                    : "LOADED".equals(reported.state()) ? "STALE" : "REPORTED_" + reported.state();
                items.add(new ObservedInstance(row.get("id").toString(), row.get("actor_id").toString(), EnterpriseStore.instant(row.get("registered_at")).toString(),
                    expires.toString(), sourceAvailable ? "PG_BUSINESS_RECORD_CURRENT" : "UNAVAILABLE", alignment, reported, receipt,
                    current == null ? List.of() : current.targets().stream().map(target -> new CurrentTarget(target.policyId(), target.revision(), target.digest(), target.blockedReasons())).toList(),
                    current == null ? List.of("DESKTOP_SOURCE_UNAVAILABLE") : current.blockedReasons()));
            }
            return new Reports("UNKNOWN", new Page<>(List.copyOf(items), store.jdbc().queryForObject("select count(*) from enterprise_ai_execution_instance", Long.class), page, size, checked.toString()));
        });
    }
    static boolean currentLoaded(Status status, GovernanceContracts.CurrentTargets current, Instant now, Instant instanceExpiry) {
        if (status == null || current == null || !"LOADED".equals(status.state()) || status.authority() == null || status.targets().isEmpty()
            || !status.blockedReasons().isEmpty() || !current.blockedReasons().isEmpty() || status.targets().size() != current.targets().size() || !now.isBefore(instanceExpiry)) return false;
        var authority = status.authority(); Instant expiry = GovernanceLoadCodec.instant(authority.expiresAt());
        if (!now.isBefore(expiry) || expiry.isAfter(GovernanceLoadCodec.instant(current.expiresAt())) || expiry.isAfter(instanceExpiry)
            || !authority.enterpriseId().equals(current.enterpriseId()) || !authority.subjectId().equals(current.subjectId()) || !authority.sessionRef().equals(current.sessionRef())
            || !authority.authorizationVersion().equals(current.authorizationVersion()) || !authority.policyEpoch().equals(current.policyEpoch())
            || !authority.controlVersion().equals(current.controlVersion()) || !authority.organizationVersion().equals(current.organizationVersion())) return false;
        var originals = new HashMap<String, GovernanceContracts.CurrentTarget>(); current.targets().forEach(target -> originals.put(target.policyId(), target));
        return status.targets().stream().allMatch(target -> {
            var original = originals.get(target.policyId()); return "LOADED".equals(target.state()) && target.reason() == null && original != null && original.blockedReasons().isEmpty()
                && target.revision().equals(original.revision()) && target.digest().equals(original.digest());
        });
    }
    private Instant now() { return EnterpriseStore.instant(store.jdbc().queryForObject("select clock_timestamp()", Timestamp.class)); }
}
