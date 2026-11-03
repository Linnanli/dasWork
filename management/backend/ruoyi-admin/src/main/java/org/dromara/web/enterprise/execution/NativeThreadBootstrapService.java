package org.dromara.web.enterprise.execution;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.gateway.GatewayCredentialOwnership;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import java.net.URI;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.*;

/** Current non-secret bootstrap configuration. No thread, Key, execution qualification or dispatch is created by this read. */
@Service
@ConditionalOnProperty(name={"enterprise.enabled","enterprise.ai.gateway.enabled"},havingValue="true")
public final class NativeThreadBootstrapService {
    public static final String PROFILE="NATIVE_THREAD_BOOTSTRAP_CONFIG_V1";
    public static final String SESSION_PROFILE="NATIVE_THREAD_BOOTSTRAP_CONFIG_V3";
    public static final String SESSION_ADMISSION="LITELLM_SESSION_ADMISSION_V1";
    public record Input(int schemaVersion,String creationOperationId,String clientTaskId,String executionInstanceId) { }
    /** Main correlation only; account and session are always resolved from the authenticated Desktop bearer. */
    public record SessionInput(String creationOperationId,String clientTaskId) { }
    private final EnterpriseStore store;private final EnterpriseSessions sessions;private final ExecutionInstanceService instances;
    private final GatewayCredentialOwnership ownership;private final String inference,requestAdmissionProfile;
    public NativeThreadBootstrapService(EnterpriseStore store,EnterpriseSessions sessions,ExecutionInstanceService instances,GatewayCredentialOwnership ownership,
        String inference){this(store,sessions,instances,ownership,inference,"NATIVE_REQUEST_HOLD_STORE_V1");}
    @Autowired
    public NativeThreadBootstrapService(EnterpriseStore store,EnterpriseSessions sessions,ExecutionInstanceService instances,GatewayCredentialOwnership ownership,
        @Value("${enterprise.ai.native-credential.inference-base-url:}") String inference,
        @Value("${enterprise.ai.native-credential.request-admission-profile:NATIVE_REQUEST_HOLD_STORE_V1}") String requestAdmissionProfile){
        this.store=store;this.sessions=sessions;this.instances=instances;this.ownership=ownership;this.inference=inference;
        if(requestAdmissionProfile==null||!Set.of("NATIVE_REQUEST_HOLD_STORE_V1","NATIVE_REQUEST_ATOMIC_ADMISSION_V2",SESSION_ADMISSION).contains(requestAdmissionProfile))throw unavailable();
        this.requestAdmissionProfile=requestAdmissionProfile;
    }
    /** Caller IDs are correlation only; actor, enterprise, session and proof always come from current server sources. */
    public Map<String,Object> current(Input input){
        if(input==null||!Set.of(1,2).contains(input.schemaVersion()))throw AiJson.invalid();
        if(requestAdmissionProfile.equals(SESSION_ADMISSION))throw unavailable();
        // Old Main cannot infer the new request contract. Reject instead of silently returning a legacy target.
        if(input.schemaVersion()==1&&!requestAdmissionProfile.equals("NATIVE_REQUEST_HOLD_STORE_V1"))throw unavailable();
        for(String id:new String[]{input.creationOperationId(),input.clientTaskId(),input.executionInstanceId()})
            if(!AiJson.uuid(id).toString().equals(id))throw AiJson.invalid();
        var actor=sessions.requireDesktop();var live=sessions.requireDesktopOrigin(actor.userId(),actor.authVersion(),sessions.desktopOriginReference());
        return store.tx(()->{
            store.lockInstance();var origin=sessions.requireDesktopOriginCommit(live.userId(),live.authVersion(),live.reference());
            instances.requireCurrentProofCommit(origin.userId(),origin.authVersion(),origin.reference(),input.executionInstanceId());
            var proof=store.jdbc().queryForMap("select key_fingerprint,expires_at from enterprise_ai_execution_instance where id=?::uuid and session_ref=?::uuid",input.executionInstanceId(),origin.reference());
            var target=ownership.bootstrapGatewayCommit();String base=checkedInference(inference);
            Instant now=Objects.requireNonNull(store.jdbc().queryForObject("select clock_timestamp()",Timestamp.class)).toInstant();
            Instant expires=Collections.min(List.of(now.plusSeconds(60),origin.expiresAt(),EnterpriseStore.instant(proof.get("expires_at"))));
            if(!expires.isAfter(now))throw unavailable();
            var out=observation(origin,target,base,now,expires);out.put("schemaVersion",input.schemaVersion());
            out.put("profile",input.schemaVersion()==1?PROFILE:"NATIVE_THREAD_BOOTSTRAP_CONFIG_V2");
            if(input.schemaVersion()==2)out.put("requestAdmissionProfile",requestAdmissionProfile);
            out.put("creationOperationId",input.creationOperationId());out.put("clientTaskId",input.clientTaskId());
            out.put("sessionRef",origin.reference());out.put("executionInstanceId",input.executionInstanceId());out.put("proofKeyFingerprint",proof.get("key_fingerprint"));
            return Collections.unmodifiableMap(out);
        });
    }
    /** Read-only session bootstrap. No execution proof, task/generation, Key or sending permission is created. */
    public Map<String,Object> currentSession(SessionInput input){
        if(input==null)throw AiJson.invalid();
        for(String id:new String[]{input.creationOperationId(),input.clientTaskId()})
            if(!AiJson.uuid(id).toString().equals(id))throw AiJson.invalid();
        if(!SESSION_ADMISSION.equals(requestAdmissionProfile))throw unavailable();
        var actor=sessions.requireDesktop();
        // This observation grants no business effect. Reuse the unlocked live/PG read, without Redis under a PG lock.
        var live=sessions.readDesktopOrigin(actor.userId(),actor.authVersion(),sessions.desktopOriginReference());
        return store.tx(()->{
            var origin=sessions.readDesktopOriginCommit(live.userId(),live.authVersion(),live.reference());
            var target=ownership.bootstrapGatewayCommit();String base=checkedInference(inference);
            Instant now=Objects.requireNonNull(store.jdbc().queryForObject("select clock_timestamp()",Timestamp.class)).toInstant();
            Instant expires=Collections.min(List.of(now.plusSeconds(60),origin.expiresAt()));
            if(!expires.isAfter(now))throw unavailable();
            var out=observation(origin,target,base,now,expires);out.put("schemaVersion",3);out.put("profile",SESSION_PROFILE);
            out.put("credentialContract","LITELLM_SESSION_V1");out.put("requestAdmissionProfile",SESSION_ADMISSION);
            out.put("creationOperationId",input.creationOperationId());out.put("clientTaskId",input.clientTaskId());
            out.put("sessionRef",origin.reference());out.put("sessionExpiresAt",origin.expiresAt().toString());
            return Collections.unmodifiableMap(out);
        });
    }
    private static LinkedHashMap<String,Object> observation(EnterpriseSessions.DesktopOrigin origin,GatewayCredentialOwnership.BootstrapGateway target,String base,Instant now,Instant expires){
        var out=new LinkedHashMap<String,Object>();
        out.put("enterpriseId",origin.enterpriseId());out.put("subjectId",Long.toString(origin.userId()));out.put("authVersion",Long.toString(origin.authVersion()));
        out.put("serviceId",target.serviceId());out.put("gatewayId",target.gatewayId());out.put("inferenceBaseUrl",base);
        out.put("providerId","daswork_enterprise");out.put("wireApi","responses");out.put("requiresOpenaiAuth",false);out.put("supportsWebsockets",false);
        out.put("requestMaxRetries",0);out.put("streamMaxRetries",0);out.put("requiresExplicitModelAtTurnStart",true);
        out.put("issuedAt",now.toString());out.put("expiresAt",expires.toString());out.put("runtimeQualified",false);out.put("executionAuthorized",false);
        return out;
    }
    static String checkedInference(String value){
        try{
            var uri=URI.create(value);
            if(value.length()>2048||!"https".equals(uri.getScheme())||uri.getHost()==null||uri.getRawUserInfo()!=null
                ||uri.getRawQuery()!=null||uri.getRawFragment()!=null||!"/v1".equals(uri.getRawPath())
                ||uri.getPort()==0||uri.getPort()>65535||uri.getPort()<-1||uri.getPort()==443
                ||!uri.toASCIIString().equals(value)||!uri.getHost().equals(uri.getHost().toLowerCase(Locale.ROOT))
                ||value.chars().anyMatch(ch->ch<=32||ch>=127)||value.contains("%")||value.contains("\\"))throw unavailable();
            return value;
        }catch(EnterpriseException failure){throw failure;}catch(RuntimeException failure){throw unavailable();}
    }
    private static EnterpriseException unavailable(){return new EnterpriseException("NATIVE_BOOTSTRAP_CONFIG_UNAVAILABLE",503,"桌面推理网关配置或当前实例来源无法核对");}
}
