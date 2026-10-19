package org.dromara.web.enterprise.deployment;

import jakarta.servlet.http.HttpServletRequest;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseStore;
import org.dromara.web.enterprise.integration.AiJson;
import java.security.MessageDigest;
import java.security.cert.X509Certificate;
import java.util.*;
import static org.dromara.web.enterprise.deployment.DeploymentLeaseService.*;

/** Leaf-certificate pin plus PG revocation/environment authority. No Web identity or client-supplied header is used. */
public final class DeploymentServiceIdentity {
    private static final String ATTRIBUTE=DeploymentServiceIdentity.class.getName()+".authenticated";
    private final EnterpriseStore store;
    public static final class Principal {
        private final String id,workerId,fingerprint;
        private final java.time.Instant certificateUntil;
        private Principal(String id,String workerId,String fingerprint,java.time.Instant certificateUntil) {this.id=id;this.workerId=workerId;this.fingerprint=fingerprint;this.certificateUntil=certificateUntil;}
        public String id(){return id;} public String workerId(){return workerId;}
    }
    public record Registration(String id,String workerId,String certificateFingerprint,Set<String> environments) {
        public Registration {environments=environments==null?null:Set.copyOf(environments);}
    }
    public DeploymentServiceIdentity(EnterpriseStore store) {this.store=store;}
    /** Trusted host provisioning only. Existing identity/scopes, including revoked history, are not repurposed. */
    public void register(Registration value) {
        transaction();identifier(value.id(),"[A-Za-z0-9._-]{1,64}");identifier(value.workerId(),"[A-Za-z0-9._-]{1,64}");identifier(value.certificateFingerprint(),"[0-9a-f]{64}");
        if(value.environments()==null || value.environments().isEmpty() || value.environments().size()>64) throw AiJson.invalid();
        value.environments().forEach(env->identifier(env,"[a-z][a-z0-9-]{0,63}"));
        int inserted=store.jdbc().update("insert into enterprise_ai_deployment_service_identity(id,worker_id,certificate_fingerprint) values (?,?,?) on conflict(id) do nothing",value.id(),value.workerId(),value.certificateFingerprint());
        var row=identity(value.id(),true);
        if(!value.workerId().equals(row.get("worker_id")) || !value.certificateFingerprint().equals(row.get("certificate_fingerprint")) || !"LIVE".equals(row.get("state"))) throw denied();
        if(inserted==1) event(value.id(),null,"IDENTITY_REGISTERED");
        for(String environment:value.environments().stream().sorted().toList()) {
            if(store.jdbc().update("insert into enterprise_ai_deployment_service_scope(identity_id,environment_id) values (?,?) on conflict do nothing",value.id(),environment)==1) event(value.id(),environment,"SCOPE_REGISTERED");
        }
        var scopes=store.jdbc().queryForList("select environment_id,state from enterprise_ai_deployment_service_scope where identity_id=?",value.id());
        if(scopes.size()!=value.environments().size() || scopes.stream().anyMatch(s->!value.environments().contains(s.get("environment_id")) || !"LIVE".equals(s.get("state")))) throw denied();
    }
    Principal authenticate(X509Certificate certificate) {
        try {
            certificate.checkValidity();if(certificate.getBasicConstraints()>=0 || certificate.getExtendedKeyUsage()==null || !certificate.getExtendedKeyUsage().contains("1.3.6.1.5.5.7.3.2")) throw new IllegalArgumentException();
            String fingerprint=fingerprint(certificate);
            var rows=store.jdbc().queryForList("select * from enterprise_ai_deployment_service_identity where certificate_fingerprint=? and state='LIVE'",fingerprint);
            if(rows.size()!=1) throw untrusted();var row=rows.getFirst();return new Principal(row.get("id").toString(),row.get("worker_id").toString(),fingerprint,certificate.getNotAfter().toInstant());
        }catch(EnterpriseException failure){throw failure;}catch(org.springframework.dao.DataAccessException unavailable){throw unavailable;}catch(Exception failure){throw untrusted();}
    }
    void attach(HttpServletRequest request,Principal value) {request.setAttribute(ATTRIBUTE,value);}
    public static boolean authenticated(HttpServletRequest request) {return request.getAttribute(ATTRIBUTE) instanceof Principal;}
    public static Principal principal(HttpServletRequest request) {if(request.getAttribute(ATTRIBUTE) instanceof Principal value) return value;throw untrusted();}
    /** Recheck under short shared locks; a credential/scope revoked between the filter and command cannot authorize it. */
    public void require(Principal principal,String environment) {
        transaction();if(principal==null || !principal.certificateUntil.isAfter(java.time.Instant.now())) throw untrusted();identifier(environment,"[a-z][a-z0-9-]{0,63}");var row=identity(principal.id,false);
        if(!"LIVE".equals(row.get("state")) || !principal.workerId.equals(row.get("worker_id")) || !principal.fingerprint.equals(row.get("certificate_fingerprint"))) throw untrusted();
        var scopes=store.jdbc().queryForList("select state from enterprise_ai_deployment_service_scope where identity_id=? and environment_id=? for share",principal.id,environment);
        if(scopes.size()!=1 || !"LIVE".equals(scopes.getFirst().get("state"))) throw denied();
    }
    public void revoke(String id,String environment) {
        transaction();identity(id,true);
        if(environment==null) {if(store.jdbc().update("update enterprise_ai_deployment_service_identity set state='REVOKED',revoked_at=clock_timestamp() where id=? and state='LIVE'",id)==1) event(id,null,"IDENTITY_REVOKED");}
        else {identifier(environment,"[a-z][a-z0-9-]{0,63}");if(store.jdbc().update("update enterprise_ai_deployment_service_scope set state='REVOKED',revoked_at=clock_timestamp() where identity_id=? and environment_id=? and state='LIVE'",id,environment)==1) event(id,environment,"SCOPE_REVOKED");}
    }
    public static String fingerprint(X509Certificate certificate) {
        try{return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(certificate.getEncoded()));}
        catch(Exception failure){throw untrusted();}
    }
    private Map<String,Object> identity(String id,boolean exclusive) {
        identifier(id,"[A-Za-z0-9._-]{1,64}");var rows=store.jdbc().queryForList("select * from enterprise_ai_deployment_service_identity where id=? for "+(exclusive?"update":"share"),id);
        if(rows.size()!=1) throw untrusted();return rows.getFirst();
    }
    private void event(String id,String environment,String type) {store.jdbc().update("insert into enterprise_ai_deployment_service_event(id,identity_id,environment_id,event_type) values (?::uuid,?,?,?)",UUID.randomUUID().toString(),id,environment,type);}
    private static EnterpriseException untrusted() {return new EnterpriseException("SERVICE_IDENTITY_UNTRUSTED",401,"独立服务身份未授权或已撤销");}
    private static EnterpriseException denied() {return new EnterpriseException("SERVICE_ENVIRONMENT_DENIED",403,"服务身份未获此环境授权或配置不一致");}
}
