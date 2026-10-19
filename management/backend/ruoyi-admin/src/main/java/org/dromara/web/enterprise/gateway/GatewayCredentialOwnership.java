package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import java.net.URI;
import java.util.*;

/** Host-provisioned gateway ownership, frozen before Key creation. This is not runtime qualification or request-origin evidence. */
@Component
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class GatewayCredentialOwnership {
    private record Owner(String serviceId,String gatewayId,String adminOrigin,String adminCertificateFingerprint) { }
    private final EnterpriseStore store;private final String serviceId,origin,pin;
    public GatewayCredentialOwnership(EnterpriseStore store,
        @Value("${enterprise.ai.native-credential.gateway-service-id:}") String serviceId,
        @Value("${enterprise.ai.native-credential.admin-origin:}") String origin,
        @Value("${enterprise.ai.native-credential.admin-certificate-sha256:}") String pin) {
        this.store=Objects.requireNonNull(store);this.serviceId=serviceId;this.origin=origin;this.pin=pin;
    }
    public record BootstrapGateway(String serviceId,String gatewayId) { }
    /** Current service ownership for non-secret bootstrap only. Admin transport configuration is never returned to Desktop. */
    public BootstrapGateway bootstrapGatewayCommit(){transaction();Owner owner=configured(true);return new BootstrapGateway(owner.serviceId(),owner.gatewayId());}
    /** The credential must still be an unsent native intent in this same short transaction. No historical owner is inferred. */
    public void freezeCommit(String credentialId) {
        transaction();AiJson.uuid(credentialId);Owner owner=configured(true);
        store.jdbc().update("""
            insert into enterprise_ai_native_credential_gateway(credential_id,service_id,gateway_id,admin_origin,admin_certificate_fingerprint)
            values(?::uuid,?,?,?,?)
            """,credentialId,owner.serviceId(),owner.gatewayId(),owner.adminOrigin(),owner.adminCertificateFingerprint());
    }
    /** New use and native cleanup must still target the original configured runtime; metadata reads need no such grant. */
    public void requireRuntimeCommit(String credentialId) {
        transaction();Owner configured=configured(true),original=original(credentialId);
        if(!configured.equals(original))throw unavailable();
    }
    /** Revoking the gateway's calling certificate must not prevent original native Key cleanup by the configured control owner. */
    public void requireCleanupRuntimeCommit(String credentialId) {
        transaction();if(!configured(false).equals(original(credentialId)))throw unavailable();
    }
    /** The caller has already authenticated mTLS. A fingerprint or body field cannot select another gateway's credential. */
    public static void requireGatewayCommit(EnterpriseStore store,String credentialId,String serviceId,String gatewayId) {
        transaction();var rows=store.jdbc().queryForList("""
            select c.contract_version,o.service_id,o.gateway_id,i.state
            from enterprise_ai_native_credential c left join enterprise_ai_native_credential_gateway o on o.credential_id=c.id
            left join enterprise_ai_gateway_service_identity i on i.id=o.service_id and i.gateway_id=o.gateway_id
            where c.id=?::uuid
            """,credentialId);
        if(rows.size()!=1)throw unavailable();var row=rows.getFirst();
        if(NativeExecutionKeyContext.LEGACY.equals(row.get("contract_version")))return;
        if(!NativeV1Contracts.VERSION.equals(row.get("contract_version"))||!serviceId.equals(row.get("service_id"))
            ||!gatewayId.equals(row.get("gateway_id"))||!"LIVE".equals(row.get("state")))throw unavailable();
    }
    private Owner original(String credentialId) {
        AiJson.uuid(credentialId);var rows=store.jdbc().queryForList("select * from enterprise_ai_native_credential_gateway where credential_id=?::uuid",credentialId);
        if(rows.size()!=1)throw unavailable();var row=rows.getFirst();
        return new Owner(row.get("service_id").toString(),row.get("gateway_id").toString(),row.get("admin_origin").toString(),row.get("admin_certificate_fingerprint").toString());
    }
    private Owner configured(boolean live) {
        transaction();
        try {
            var uri=URI.create(origin);
            if(serviceId==null||!serviceId.matches("[A-Za-z0-9._-]{1,64}")||!"https".equals(uri.getScheme())||uri.getHost()==null
                ||uri.getRawUserInfo()!=null||uri.getRawQuery()!=null||uri.getRawFragment()!=null||!Set.of("","/").contains(uri.getRawPath())
                ||uri.getPort()==0||uri.getPort()<-1||origin.length()>2048||pin==null||!pin.matches("[0-9a-f]{64}"))throw unavailable();
        }catch(EnterpriseException failure){throw failure;}catch(RuntimeException failure){throw unavailable();}
        var rows=store.jdbc().queryForList("select gateway_id,state from enterprise_ai_gateway_service_identity where id=? for share",serviceId);
        if(rows.size()!=1||(live&&!"LIVE".equals(rows.getFirst().get("state"))))throw unavailable();
        return new Owner(serviceId,rows.getFirst().get("gateway_id").toString(),origin,pin);
    }
    public static EnterpriseException unavailable(){return new EnterpriseException("NATIVE_CREDENTIAL_GATEWAY_UNAVAILABLE",409,"原凭据的受信网关归属或运行配置无法核验");}
    private static void transaction(){if(!TransactionSynchronizationManager.isActualTransactionActive())throw new IllegalStateException("Credential gateway ownership requires a short transaction");}
}
