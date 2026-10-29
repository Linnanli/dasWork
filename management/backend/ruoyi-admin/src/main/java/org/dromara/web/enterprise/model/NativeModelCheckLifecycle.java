package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseStore;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

import java.time.Instant;

/** Worker-only current candidate and original one-use delivery metadata; no material is read. */
@Component
@ConditionalOnProperty(name = "enterprise.enabled", havingValue = "true")
public final class NativeModelCheckLifecycle {
    public record Delivery(String state, Instant expiresAt) { }
    private final EnterpriseStore store;

    public NativeModelCheckLifecycle(EnterpriseStore store) { this.store = store; }

    public boolean current(NativeModelCheckIntentRepository.Plan plan) {
        return Integer.valueOf(1).equals(store.jdbc().queryForObject("""
            select count(*) from enterprise_ai_model m
            join enterprise_ai_model_revision r on r.model_id=m.id and r.revision=?
            join enterprise_ai_native_model_revision n
                on (n.model_id,n.model_revision,n.price_revision)=(m.id,r.revision,?)
            join enterprise_ai_provider provider on provider.id=r.provider_id
            join enterprise_ai_native_model_check_intent original on original.operation_id=?::uuid
            join enterprise_ai_native_model_intent creator
                on (creator.model_id,creator.model_revision,creator.price_revision)=(n.model_id,n.model_revision,n.price_revision)
            join enterprise_instance instance on instance.id=1
            join enterprise_ai_control_state control on control.instance_id=instance.id
            where m.id=? and m.version=? and r.retired_at is null and r.config_digest=?
                and provider.state='ENABLED' and provider.current_config_version=r.provider_config_version
                and original.qualification_binding is not null
                and original.qualification_binding=enterprise_ai_native_model_business_binding(m.id,r.revision,n.price_revision)
                and n.deployment_id=?::uuid and n.effective_cost_digest=?
                and creator.send_state='SEND_CLAIMED' and creator.write_ack_at is not null and creator.cancelled_at is null
                and instance.state='READY' and instance.organization_version=?
                and control.organization_version=? and control.policy_epoch=?
            """, Integer.class, plan.modelRevision(), plan.priceRevision(), plan.operationId(),plan.modelId(), plan.expectedModelVersion(),
            plan.configDigest(), plan.deploymentId(), plan.effectiveCostDigest(),
            plan.diagnosticKey().diagnosticSubject().organizationVersion(),
            plan.diagnosticKey().diagnosticSubject().organizationVersion(),
            plan.diagnosticKey().diagnosticSubject().policyEpoch()));
    }

    public Delivery delivery(NativeModelCheckKeyJournal.Journal original) {
        var rows = store.jdbc().queryForList("""
            select check_id,fingerprint,expires_at,state from enterprise_ai_native_model_check_key_delivery
            where operation_id=?::uuid
            """, original.original().operationId());
        if (rows.size() != 1 || original.acknowledgement() == null) throw unavailable();
        var row = rows.getFirst();
        Instant expires = EnterpriseStore.instant(row.get("expires_at"));
        String state = row.get("state").toString();
        if (!original.original().diagnosticKey().checkId().equals(row.get("check_id").toString())
            || !original.acknowledgement().fingerprint().equals(row.get("fingerprint"))
            || !expires.isBefore(original.acknowledgement().nativeExpiresAt())
            || !expires.isBefore(original.original().diagnosticKey().expiresAt())
            || !java.util.Set.of("AVAILABLE", "CLAIMING", "CLAIMED").contains(state)) throw unavailable();
        return new Delivery(state, expires);
    }

    private static EnterpriseException unavailable() {
        return new EnterpriseException("NATIVE_DIAGNOSTIC_DELIVERY_UNCONFIRMED", 409, "原诊断 Key 交付无法核对");
    }
}
