package org.dromara.web.enterprise.execution;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.gateway.GatewayCredentialOwnership;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.beans.factory.annotation.Value;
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
    public record Input(int schemaVersion,String creationOperationId,String clientTaskId,String executionInstanceId) { }
    private final EnterpriseStore store;private final EnterpriseSessions sessions;private final ExecutionInstanceService instances;
    private final GatewayCredentialOwnership ownership;private final String inference;
    public NativeThreadBootstrapService(EnterpriseStore store,EnterpriseSessions sessions,ExecutionInstanceService instances,GatewayCredentialOwnership ownership,
        @Value("${enterprise.ai.native-credential.inference-base-url:}") String inference){
        this.store=store;this.sessions=sessions;this.instances=instances;this.ownership=ownership;this.inference=inference;
    }
    /** Caller IDs are correlation only; actor, enterprise, session and proof always come from current server sources. */
    public Map<String,Object> current(Input input){
        if(input==null||input.schemaVersion()!=1)throw AiJson.invalid();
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
            var out=new LinkedHashMap<String,Object>();out.put("schemaVersion",1);out.put("profile",PROFILE);
            out.put("creationOperationId",input.creationOperationId());out.put("clientTaskId",input.clientTaskId());
            out.put("enterpriseId",origin.enterpriseId());out.put("subjectId",Long.toString(origin.userId()));out.put("authVersion",Long.toString(origin.authVersion()));
            out.put("sessionRef",origin.reference());out.put("executionInstanceId",input.executionInstanceId());out.put("proofKeyFingerprint",proof.get("key_fingerprint"));
            out.put("serviceId",target.serviceId());out.put("gatewayId",target.gatewayId());out.put("inferenceBaseUrl",base);
            out.put("providerId","daswork_enterprise");out.put("wireApi","responses");out.put("requiresOpenaiAuth",false);out.put("supportsWebsockets",false);
            out.put("requestMaxRetries",0);out.put("streamMaxRetries",0);out.put("requiresExplicitModelAtTurnStart",true);
            out.put("issuedAt",now.toString());out.put("expiresAt",expires.toString());out.put("runtimeQualified",false);out.put("executionAuthorized",false);
            return Collections.unmodifiableMap(out);
        });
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
