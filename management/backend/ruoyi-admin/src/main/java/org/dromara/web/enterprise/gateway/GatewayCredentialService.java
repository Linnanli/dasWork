package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.AiJson;
import java.sql.Timestamp;
import java.time.*;
import java.util.*;
import static org.dromara.web.enterprise.gateway.LiteLlmAdminAdapter.*;
import static org.dromara.web.enterprise.gateway.GatewayCredentialDeliveryStore.Context;

/** Original credential observation, UNKNOWN reconciliation and safety cleanup only. */
public final class GatewayCredentialService {
    public record Metadata(String id,String bindingId,String leaseId,String deliveryId,String state,long version,String fingerprint,Instant nativeExpiresAt,String cleanupState) { }
    private final EnterpriseStore store;private final NativeV1AdminAdapter nativeV1;private final GatewayCredentialDeliveryStore deliveries;private final GatewayCredentialOwnership ownership;
    public GatewayCredentialService(EnterpriseStore store,NativeV1AdminAdapter nativeV1,GatewayCredentialDeliveryStore deliveries,GatewayCredentialOwnership ownership){this.store=store;this.nativeV1=nativeV1;this.deliveries=deliveries;this.ownership=Objects.requireNonNull(ownership);}
    /** Enterprise rejection commits before any Redis/native cleanup, and cannot revive a credential or extend the original lease. */
    public Metadata revoke(String id) {
        AiJson.uuid(id);Map<String,Object> row=store.tx(()->{control();var current=credential(id);if(!Set.of("REVOKED","EXPIRED").contains(current.get("state")))recordRevoked(current,null);invalidate(text(current,"delivery_id"));return credential(id);});
        deleteCopy(row);return metadata(row);
    }
    /** Unknown send absence is not proof of nonexecution. Found-but-undeliverable Keys are revoked, never recovered as plaintext or activated. */
    public Metadata reconcile(String id) {
        AiJson.uuid(id);var recovery=store.tx(()->{control();var row=credential(id);
            if("ACTIVE".equals(row.get("state"))){var list=store.jdbc().queryForList("select state,expires_at from enterprise_ai_native_delivery where id=?::uuid",text(row,"delivery_id"));
                boolean expired=!EnterpriseStore.instant(row.get("native_expires_at")).isAfter(databaseNow());boolean failedDelivery=!list.isEmpty() && Set.of("AVAILABLE","CLAIMING").contains(list.getFirst().get("state")) && !EnterpriseStore.instant(list.getFirst().get("expires_at")).isAfter(databaseNow());
                // Natural expiry must not turn an already claimed candidate's pending handover into explicit revocation.
                // This preserves only the original evidence; neither the old Key nor any execution deadline is extended.
                boolean handingOver=false;
                if(expired){
                    store.jdbc().execute("set local join_collapse_limit=1");
                    handingOver=Boolean.TRUE.equals(store.jdbc().queryForObject("""
                        select exists(select 1 from enterprise_ai_native_credential_replacement r
                            where r.replaces_credential_id=?::uuid and enterprise_ai_native_claimed_candidate_is_current(r.credential_id))
                        """,Boolean.class,id));
                }
                if(expired&&!handingOver || failedDelivery){recordRevoked(row,null,expired);row=credential(id);}}
            boolean graceElapsed=!"ISSUE_UNKNOWN".equals(row.get("state")) || !EnterpriseStore.instant(row.get("send_started_at")).plusSeconds(30).isAfter(databaseNow());
            return new Recovery(row,graceElapsed);});
        var original=recovery.row();
        if("ISSUING".equals(original.get("state")) || "ACTIVE".equals(original.get("state")) || "CONFIRMED".equals(original.get("cleanup_state")))return metadata(original);
        if(!recovery.graceElapsed())return metadata(original);
        try {
            var found=lookup(original);
            if(found.isEmpty() && original.get("native_fingerprint")==null)return get(id);
            Map<String,Object> revoked=store.tx(()->{control();var row=credential(id);if("ACTIVE".equals(row.get("state")))return null;
                if(!Set.of("REVOKED","EXPIRED").contains(row.get("state")) || row.get("native_fingerprint")==null)recordRevoked(row,found.orElse(null));invalidate(text(row,"delivery_id"));return credential(id);});
            if(revoked==null)return get(id);
            deleteCopy(revoked);
            if(deleteNative(revoked,text(revoked,"native_fingerprint")))store.tx(()->{control();var row=credential(id);if("PENDING".equals(row.get("cleanup_state"))){store.jdbc().update("update enterprise_ai_native_credential set cleanup_state='CONFIRMED',version=version+1 where id=?::uuid",id);credentialEvent(id);}return null;});
        }catch(RuntimeException pending){/* Safe metadata still distinguishes enterprise revocation from unconfirmed native cleanup. */}
        return get(id);
    }
    private record Recovery(Map<String,Object> row,boolean graceElapsed){ }
    public Metadata get(String id){AiJson.uuid(id);return store.tx(()->{control();return metadata(credential(id));});}
    /** Safe readback only. The public owner must authorize its reader again after this external query. */
    public record ReadObservation(String credentialId,long version,String visibility,String identityState,
                                  String nativeExpiresAt,String observedAt) { }
    private record ReadTarget(NativeV1Contracts.KeySpecification specification,long version,String fingerprint,boolean sent) { }
    public ReadObservation observeOriginalKey(String id) {
        AiJson.uuid(id);
        var original=store.tx(()->{control();var row=credential(id);
            // The same alias on a newly configured gateway cannot diagnose this original Key.
            ownership.requireCleanupRuntimeCommit(id);
            return new ReadTarget(NativeExecutionKeyContext.specification(row),EnterpriseStore.number(row.get("version")),
                (String)row.get("native_fingerprint"),row.get("send_started_at")!=null);});
        if(!original.sent())return new ReadObservation(id,original.version(),"NOT_QUERIED","NOT_VISIBLE",null,null);
        var found=requireNativeV1().lookup(original.specification());
        String identity=found.isEmpty()?"NOT_VISIBLE":original.fingerprint()==null?"UNCONFIRMED"
            :original.fingerprint().equals(found.get().fingerprint())?"MATCHED":"CONFLICT";
        return new ReadObservation(id,original.version(),found.isEmpty()?"MISSING":"PRESENT",identity,
            "MATCHED".equals(identity)?found.orElseThrow().expiresAt().toString():null,Instant.now().toString());
    }
    /** Original send claim selects all native filters. Read-only; the Web owner rechecks both versions after I/O. */
    public record RequestLogObservation(String requestId,long requestVersion,String credentialId,long credentialVersion,
                                        String state,NativeV1AdminAdapter.SpendLog log,String observedAt) { }
    private record RequestLogTarget(String requestId,long requestVersion,String credentialId,long credentialVersion,
                                    String logicalId,NativeV1Contracts.KeySpecification specification,
                                    String fingerprint,Instant expiresAt,String deploymentId,boolean claimed) { }
    public RequestLogObservation observeOriginalRequestLog(String id) {
        AiJson.uuid(id);
        var target=store.tx(()->{
            control();var rows=store.jdbc().queryForList("select * from enterprise_ai_native_request_hold where id=?::uuid",id);
            if(rows.size()!=1)throw unavailable();var hold=rows.getFirst();
            String credentialId=text(hold,"credential_id");var key=credential(credentialId);
            ownership.requireCleanupRuntimeCommit(credentialId);
            var owner=NativeProtocolJson.read(hold.get("owner").toString(),GatewayRequestHoldStore.Owner.class);
            var spec=NativeExecutionKeyContext.specification(key);
            for(String field:List.of("task_id","generation","binding_id","lease_id"))
                if(!Objects.equals(hold.get(field),key.get(field)))throw unavailable();
            var gateways=store.jdbc().queryForList("select service_id,gateway_id from enterprise_ai_native_credential_gateway where credential_id=?::uuid",credentialId);
            if(gateways.size()!=1 || !Objects.equals(hold.get("service_id"),gateways.getFirst().get("service_id"))
                || !Objects.equals(hold.get("gateway_id"),gateways.getFirst().get("gateway_id")))throw unavailable();
            if(!credentialId.equals(owner.credentialId()) || !text(hold,"logical_request_id").equals(owner.logicalRequestId())
                || !text(key,"task_id").equals(owner.taskId()) || !text(key,"generation").equals(owner.generation())
                || !spec.bindingId().equals(owner.bindingId()) || !text(key,"lease_id").equals(owner.leaseId())
                || !text(key,"session_ref").equals(owner.sessionRef()) || !text(key,"execution_instance_id").equals(owner.executionInstanceId())
                || !text(hold,"native_thread_id").equals(owner.nativeThreadId())
                || !Objects.equals(key.get("native_fingerprint"),owner.nativeKeyFingerprint()))throw unavailable();
            boolean claimed=hold.get("send_claimed_at")!=null;
            String deployment=null;Instant expires=null;
            if(claimed){
                var models=store.jdbc().queryForList("select deployment_id from enterprise_ai_native_model_revision where model_id=? and model_revision=? and price_revision=?",
                    key.get("native_model_id"),key.get("native_model_revision"),key.get("native_price_revision"));
                if(models.size()!=1 || key.get("native_expires_at")==null)throw unavailable();
                deployment=text(models.getFirst(),"deployment_id");expires=EnterpriseStore.instant(key.get("native_expires_at"));
            }
            return new RequestLogTarget(id,EnterpriseStore.number(hold.get("version")),credentialId,EnterpriseStore.number(key.get("version")),
                owner.logicalRequestId(),spec,owner.nativeKeyFingerprint(),expires,deployment,claimed);
        });
        if(!target.claimed())return new RequestLogObservation(id,target.requestVersion(),target.credentialId(),target.credentialVersion(),"NOT_QUERIED",null,null);
        var found=requireNativeV1().observeExecutionSpendByPolicyCallId(target.specification(),target.expiresAt(),target.fingerprint(),target.deploymentId(),target.logicalId());
        if(found.isPresent()){
            var log=found.get();
            if(!target.logicalId().equals(log.litellmCallId()) || !target.fingerprint().equals(log.keyFingerprint())
                || !target.deploymentId().equals(log.deploymentId()) || !target.specification().route().equals(log.route())
                || !"UNVERIFIED".equals(log.currencyEvidence()) || log.rawSpend()==null || log.rawSpend().signum()<0)throw unavailable();
        }
        return new RequestLogObservation(id,target.requestVersion(),target.credentialId(),target.credentialVersion(),found.isEmpty()?"MISSING":"PRESENT",found.orElse(null),Instant.now().toString());
    }
    private void recordRevoked(Map<String,Object> row,NativeKey observed) {
        recordRevoked(row,observed,false);
    }
    private void recordRevoked(Map<String,Object> row,NativeKey observed,boolean expired) {
        String id=text(row,"id");boolean terminal=Set.of("REVOKED","EXPIRED").contains(row.get("state"));if(terminal && (observed==null || row.get("native_fingerprint")!=null))return;
        String cleanup=row.get("send_started_at")==null?"CONFIRMED":"PENDING";
        store.jdbc().update("update enterprise_ai_native_credential set state=?,native_fingerprint=coalesce(native_fingerprint,?),native_expires_at=coalesce(native_expires_at,?),cleanup_state=?,version=version+1 where id=?::uuid",
            terminal?row.get("state"):expired?"EXPIRED":"REVOKED",observed==null?null:observed.fingerprint(),observed==null?null:Timestamp.from(observed.expiresAt()),cleanup,id);credentialEvent(id);invalidate(text(row,"delivery_id"));
    }
    private void invalidate(String id){if(store.jdbc().update("update enterprise_ai_native_delivery set state='INVALIDATED',version=version+1 where id=?::uuid and state<>'INVALIDATED'",id)==1)deliveryEvent(id);}
    private Map<String,Object> credential(String id){var rows=store.jdbc().queryForList("select * from enterprise_ai_native_credential where id=?::uuid for update",id);if(rows.size()!=1)throw unavailable();NativeExecutionKeyContext.requireNative(rows.getFirst());return rows.getFirst();}
    private void credentialEvent(String id){store.jdbc().update("insert into enterprise_ai_native_credential_event(credential_id,version,state,cleanup_state) select id,version,state,cleanup_state from enterprise_ai_native_credential where id=?::uuid",id);}
    private void deliveryEvent(String id){store.jdbc().update("insert into enterprise_ai_native_delivery_event(delivery_id,version,state) select id,version,state from enterprise_ai_native_delivery where id=?::uuid",id);}
    private void control(){store.lockInstance();store.jdbc().queryForMap("select instance_id from enterprise_ai_control_state where instance_id=1 for update");}
    private Instant databaseNow(){return EnterpriseStore.instant(store.jdbc().queryForObject("select clock_timestamp()",Timestamp.class));}
    private void deleteCopy(Map<String,Object> row){try{deliveries.delete(text(row,"delivery_id"));}catch(RuntimeException pending){/* PG revocation or consumption and fixed Redis TTL keep any orphan unusable. */}}
    private Optional<NativeKey> lookup(Map<String,Object> row){store.tx(()->{control();requireGateway(row,true);return null;});return requireNativeV1().lookup(NativeExecutionKeyContext.specification(row));}
    private boolean deleteNative(Map<String,Object> row,String fingerprint){store.tx(()->{control();requireGateway(row,true);return null;});return requireNativeV1().delete(NativeExecutionKeyContext.specification(row),fingerprint);}
    private void requireGateway(Map<String,Object> row,boolean cleanup){NativeExecutionKeyContext.requireNative(row);if(cleanup)ownership.requireCleanupRuntimeCommit(text(row,"id"));else {ownership.requireRuntimeCommit(text(row,"id"));GatewayAuthenticationTermination.requireOpenCommit(store,text(row,"task_id"),EnterpriseStore.number(row.get("generation")));}}
    private NativeV1AdminAdapter requireNativeV1(){if(nativeV1==null)throw new EnterpriseException("NATIVE_CREDENTIAL_RUNTIME_UNAVAILABLE",503,"原生凭据适配器尚未配置");return nativeV1;}
    private static Metadata metadata(Map<String,Object> row){return new Metadata(text(row,"id"),text(row,"binding_id"),text(row,"lease_id"),text(row,"delivery_id"),text(row,"state"),EnterpriseStore.number(row.get("version")),(String)row.get("native_fingerprint"),row.get("native_expires_at")==null?null:EnterpriseStore.instant(row.get("native_expires_at")),text(row,"cleanup_state"));}
    private static String text(Map<String,Object> row,String field){Object value=row.get(field);if(value==null)throw unavailable();return value.toString();}
    private static EnterpriseException unavailable(){return new EnterpriseException("NATIVE_DELIVERY_UNAVAILABLE",410,"凭据或一次性交付已过期、撤销或不可核验");}
}
