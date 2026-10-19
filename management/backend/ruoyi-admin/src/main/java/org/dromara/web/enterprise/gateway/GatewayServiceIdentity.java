package org.dromara.web.enterprise.gateway;

import jakarta.servlet.http.HttpServletRequest;
import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import java.security.MessageDigest;
import java.security.cert.X509Certificate;
import java.time.Instant;
import java.util.*;

/** Independent exact certificate pins and immutable gateway ownership. Web and deployment identities confer no authority. */
public final class GatewayServiceIdentity {
    private static final String ATTRIBUTE=GatewayServiceIdentity.class.getName()+".authenticated";
    private final EnterpriseStore store;
    public static final class Principal {
        private final String id,gatewayId,fingerprint;
        private final Instant certificateUntil;
        private Principal(String id,String gatewayId,String fingerprint,Instant certificateUntil){this.id=id;this.gatewayId=gatewayId;this.fingerprint=fingerprint;this.certificateUntil=certificateUntil;}
        public String id(){return id;}public String gatewayId(){return gatewayId;}
    }
    public record Registration(String id,String gatewayId,String certificateFingerprint){ }
    public GatewayServiceIdentity(EnterpriseStore store){this.store=store;}
    /** Trusted host provisioning only; registration is immutable and does not authorize admission or dispatch. */
    public void register(Registration value) {
        transaction();if(value==null)throw AiJson.invalid();identifier(value.id());identifier(value.gatewayId());
        if(value.certificateFingerprint()==null || !value.certificateFingerprint().matches("[0-9a-f]{64}"))throw AiJson.invalid();
        int inserted=store.jdbc().update("insert into enterprise_ai_gateway_service_identity(id,gateway_id,certificate_fingerprint) values(?,?,?) on conflict(id) do nothing",value.id(),value.gatewayId(),value.certificateFingerprint());
        var row=identity(value.id(),true);
        if(!value.gatewayId().equals(row.get("gateway_id")) || !value.certificateFingerprint().equals(row.get("certificate_fingerprint")) || !"LIVE".equals(row.get("state")))throw untrusted();
        if(inserted==1)event(value.id(),"IDENTITY_REGISTERED");
    }
    Principal authenticate(X509Certificate certificate) {
        try {
            certificate.checkValidity();if(certificate.getBasicConstraints()>=0 || certificate.getExtendedKeyUsage()==null || !certificate.getExtendedKeyUsage().contains("1.3.6.1.5.5.7.3.2"))throw new IllegalArgumentException();
            String pin=fingerprint(certificate);var rows=store.jdbc().queryForList("select * from enterprise_ai_gateway_service_identity where certificate_fingerprint=? and state='LIVE'",pin);
            if(rows.size()!=1)throw untrusted();var row=rows.getFirst();return new Principal(row.get("id").toString(),row.get("gateway_id").toString(),pin,certificate.getNotAfter().toInstant());
        }catch(EnterpriseException failure){throw failure;}catch(org.springframework.dao.DataAccessException failure){throw failure;}catch(Exception failure){throw untrusted();}
    }
    void attach(HttpServletRequest request,Principal principal){request.setAttribute(ATTRIBUTE,principal);}
    public static boolean authenticated(HttpServletRequest request){return request.getAttribute(ATTRIBUTE) instanceof Principal;}
    public static Principal principal(HttpServletRequest request){if(request.getAttribute(ATTRIBUTE) instanceof Principal principal)return principal;throw untrusted();}
    /** Shared lock lasts through the enclosing accounting transaction; revocation is rechecked after filter authentication. */
    public void require(Principal principal) {
        transaction();if(principal==null || !principal.certificateUntil.isAfter(Instant.now()))throw untrusted();var row=identity(principal.id,false);
        if(!"LIVE".equals(row.get("state")) || !principal.gatewayId.equals(row.get("gateway_id")) || !principal.fingerprint.equals(row.get("certificate_fingerprint")))throw untrusted();
    }
    /** Retained registration check for Main confirmation only. It neither authenticates a TLS connection nor authorizes gateway dispatch. */
    void requireRegisteredOwner(String id,String gatewayId) {
        transaction();var row=identity(id,false);
        if(!"LIVE".equals(row.get("state"))||!gatewayId.equals(row.get("gateway_id")))throw untrusted();
    }
    public void revoke(String id) {
        transaction();identity(id,true);
        if(store.jdbc().update("update enterprise_ai_gateway_service_identity set state='REVOKED',revoked_at=clock_timestamp() where id=? and state='LIVE'",id)==1)event(id,"IDENTITY_REVOKED");
    }
    public static String fingerprint(X509Certificate certificate) {
        try{return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(certificate.getEncoded()));}catch(Exception failure){throw untrusted();}
    }
    private Map<String,Object> identity(String id,boolean exclusive) {
        identifier(id);var rows=store.jdbc().queryForList("select * from enterprise_ai_gateway_service_identity where id=? for "+(exclusive?"update":"share"),id);
        if(rows.size()!=1)throw untrusted();return rows.getFirst();
    }
    private void event(String id,String type){store.jdbc().update("insert into enterprise_ai_gateway_service_event(id,identity_id,event_type) values(?::uuid,?,?)",UUID.randomUUID().toString(),id,type);}
    private static void transaction(){if(!TransactionSynchronizationManager.isActualTransactionActive())throw new IllegalStateException("Gateway identity requires a short transaction");}
    private static void identifier(String value){if(value==null || !value.matches("[A-Za-z0-9._-]{1,64}"))throw AiJson.invalid();}
    private static EnterpriseException untrusted(){return new EnterpriseException("SERVICE_IDENTITY_UNTRUSTED",401,"独立网关身份未授权或已撤销");}
}
