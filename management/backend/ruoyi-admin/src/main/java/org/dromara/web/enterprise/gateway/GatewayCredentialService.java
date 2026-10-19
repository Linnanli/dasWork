package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.AiJson;
import java.sql.Timestamp;
import java.time.*;
import java.util.*;
import static org.dromara.web.enterprise.gateway.LiteLlmAdminAdapter.*;
import static org.dromara.web.enterprise.gateway.GatewayCredentialDeliveryStore.Context;

/** Internal credential coordinator. The actual task/session/OS-instance authority must authorize calls; no Web endpoint or automatic qualification. */
public final class GatewayCredentialService {
    public record Metadata(String id,String bindingId,String leaseId,String deliveryId,String state,long version,String fingerprint,Instant nativeExpiresAt,String cleanupState) { }
    private final EnterpriseStore store;private final GatewayBindingLeaseService leases;private final LiteLlmAdminAdapter nativeKeys;private final NativeV1AdminAdapter nativeV1;private final NativeKeyBindingResolver resolver;private final NativeExecutionKeyContext nativeContext;private final GatewayCredentialDeliveryStore deliveries;private final Runnable authority;private final GatewayCredentialOwnership ownership;
    public GatewayCredentialService(EnterpriseStore store,GatewayBindingLeaseService leases,LiteLlmAdminAdapter nativeKeys,GatewayCredentialDeliveryStore deliveries){this(store,leases,nativeKeys,null,deliveries,null,null,null);}
    public GatewayCredentialService(EnterpriseStore store,GatewayBindingLeaseService leases,LiteLlmAdminAdapter nativeKeys,NativeV1AdminAdapter nativeV1,GatewayCredentialDeliveryStore deliveries,NativeKeyBindingResolver resolver){this(store,leases,nativeKeys,nativeV1,deliveries,resolver,null,null);}
    public GatewayCredentialService(EnterpriseStore store,GatewayBindingLeaseService leases,LiteLlmAdminAdapter nativeKeys,NativeV1AdminAdapter nativeV1,GatewayCredentialDeliveryStore deliveries,NativeKeyBindingResolver resolver,GatewayCredentialOwnership ownership){this(store,leases,nativeKeys,nativeV1,deliveries,resolver,ownership,null);}
    private GatewayCredentialService(EnterpriseStore store,GatewayBindingLeaseService leases,LiteLlmAdminAdapter nativeKeys,NativeV1AdminAdapter nativeV1,GatewayCredentialDeliveryStore deliveries,NativeKeyBindingResolver resolver,GatewayCredentialOwnership ownership,Runnable authority){this.store=store;this.leases=leases;this.nativeKeys=nativeKeys;this.nativeV1=nativeV1;this.deliveries=deliveries;this.resolver=resolver;this.nativeContext=new NativeExecutionKeyContext(store,resolver);this.authority=authority;this.ownership=ownership;}
    /** Public owner supplies a fresh current-origin/qualification/permission check in every issue/claim PG transaction. */
    public GatewayCredentialService withCurrentAuthority(Runnable check){if(check==null)throw AiJson.invalid();return new GatewayCredentialService(store,leases,nativeKeys,nativeV1,deliveries,resolver,ownership,check);}
    /** Stable issue intent is shared with the generation owner's transaction; execution remains a separate single send. */
    public Metadata prepare(String id,String deliveryId,String bindingId,String leaseId,Protocol protocol) {
        return new GatewayCredentialIntentService(store,leases,resolver,ownership).prepare(id,deliveryId,bindingId,leaseId,protocol);
    }
    /** Exactly one caller receives the in-memory send opportunity after ISSUE_UNKNOWN commits. Replays only read; no automatic create retry. */
    public Metadata execute(String id) {
        AiJson.uuid(id);Map<String,Object> send=store.tx(()->{control();var row=credential(id);if(!"ISSUING".equals(row.get("state")))return null;preparing(row);if(NativeExecutionKeyContext.isNative(row))requireNativeV1();
            store.jdbc().update("update enterprise_ai_native_credential set state='ISSUE_UNKNOWN',send_started_at=clock_timestamp(),cleanup_state='PENDING',version=version+1 where id=?::uuid",id);credentialEvent(id);return credential(id);});
        if(send==null)return get(id);
        try {generate(send,(observed,material)->{
            Context context=store.tx(()->{control();var current=credential(id);if(!"ISSUE_UNKNOWN".equals(current.get("state")))return null;preparing(current);
                Instant now=databaseNow();Instant expires=Collections.min(List.of(now.plusSeconds(30),observed.expiresAt(),leases.get(text(current,"lease_id")).expiresAt()));
                return new Context(text(current,"delivery_id"),id,text(current,"session_ref"),text(current,"execution_instance_id"),observed.fingerprint(),expires);});
            String digest=null;
            try {if(context!=null)digest=deliveries.publish(context,material);}catch(EnterpriseException unavailable){/* Keep native evidence and revoke below. */}
            String published=digest;boolean active;
            try {active=store.tx(()->finish(id,observed,context,published));}
            catch(RuntimeException failure){deleteCopy(send);throw failure;}
            if(!active)deleteCopy(send);
        });}catch(RuntimeException unknown){/* Persistent original intent is authoritative; recovery may only query this original alias. */}
        return get(id);
    }
    private boolean finish(String id,NativeKey observed,Context context,String digest) {
        control();var current=credential(id);boolean valid="ISSUE_UNKNOWN".equals(current.get("state")) && context!=null && digest!=null;
        if(valid)try{preparing(current);valid=context.expiresAt().isAfter(databaseNow()) && observed.expiresAt().isAfter(databaseNow())
            && !observed.expiresAt().isAfter(EnterpriseStore.instant(current.get("send_started_at")).plusSeconds(310));}catch(EnterpriseException unavailable){valid=false;}
        if(!valid){recordRevoked(current,observed);return false;}
        store.jdbc().update("""
            insert into enterprise_ai_native_delivery(id,credential_id,session_ref,execution_instance_id,ciphertext_hash,expires_at)
            values(?::uuid,?::uuid,?::uuid,?::uuid,?,?)
            """,context.deliveryId(),id,context.sessionRef(),context.executionInstanceId(),digest,Timestamp.from(context.expiresAt()));deliveryEvent(context.deliveryId());
        // A prepared Desktop Key is usable material only; the independent turn owner must later activate its binding.
        store.jdbc().update("update enterprise_ai_binding b set state='ACTIVE' where b.id=?::uuid and b.state='PENDING' and not exists(select 1 from enterprise_ai_generation_preparation p where p.binding_id=b.id)",current.get("binding_id").toString());
        store.jdbc().update("update enterprise_ai_native_credential set state='ACTIVE',native_fingerprint=?,native_expires_at=?,cleanup_state='NOT_REQUESTED',version=version+1 where id=?::uuid",
            observed.fingerprint(),Timestamp.from(observed.expiresAt()),id);credentialEvent(id);return true;
    }
    /** Commit irreversible consumption, GETDEL outside PG, then recheck original current context before the temporary callback. */
    public void claim(String deliveryId,String sessionRef,String executionInstanceId,KeyConsumer recipient) {
        AiJson.uuid(deliveryId);AiJson.uuid(sessionRef);AiJson.uuid(executionInstanceId);if(recipient==null)throw AiJson.invalid();
        var claim=store.tx(()->{control();var delivery=delivery(deliveryId);var current=credential(text(delivery,"credential_id"));
            if(!sessionRef.equals(text(delivery,"session_ref")) || !executionInstanceId.equals(text(delivery,"execution_instance_id")))throw unavailable();
            current(current);if(!"AVAILABLE".equals(delivery.get("state")) || !EnterpriseStore.instant(delivery.get("expires_at")).isAfter(databaseNow()))throw unavailable();
            String nonce=UUID.randomUUID().toString();store.jdbc().update("update enterprise_ai_native_delivery set state='CLAIMING',claim_nonce=?::uuid,claim_started_at=clock_timestamp(),version=version+1 where id=?::uuid",nonce,deliveryId);deliveryEvent(deliveryId);
            return new Claim(context(delivery,current),text(delivery,"ciphertext_hash"),nonce);});
        char[] material=null;
        try {
            material=deliveries.take(claim.context(),claim.ciphertextHash());
            NativeKey result=store.tx(()->{control();var delivery=delivery(deliveryId);var current=credential(claim.context().credentialId());current(current);
                if(!"CLAIMING".equals(delivery.get("state")) || !claim.nonce().equals(text(delivery,"claim_nonce")) || !claim.context().expiresAt().isAfter(databaseNow()))throw unavailable();
                store.jdbc().update("update enterprise_ai_native_delivery set state='CLAIMED',claimed_at=clock_timestamp(),version=version+1 where id=?::uuid",deliveryId);deliveryEvent(deliveryId);
                return new NativeKey(text(current,"native_fingerprint"),text(current,"key_alias"),EnterpriseStore.instant(current.get("native_expires_at")));});
            recipient.accept(result,material);
        }catch(RuntimeException failure){try{revoke(claim.context().credentialId());}catch(RuntimeException ignored){/* Original CLAIMING remains unreplayable even if PG is unavailable. */}throw unavailable();}
        finally{if(material!=null)Arrays.fill(material,'\0');}
    }
    private record Claim(Context context,String ciphertextHash,String nonce){ }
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
                if(expired || failedDelivery){recordRevoked(row,null,expired);row=credential(id);}}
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
    private void preparing(Map<String,Object> row){if(authority!=null)authority.run();requireGateway(row,false);nativeContext.requireCurrent(row);leases.requirePreparing(text(row,"lease_id"),text(row,"binding_id"),text(row,"session_ref"),text(row,"execution_instance_id"));}
    private void current(Map<String,Object> row){
        if(authority!=null)authority.run();requireGateway(row,false);nativeContext.requireCurrent(row);
        if(!"ACTIVE".equals(row.get("state")) || !EnterpriseStore.instant(row.get("native_expires_at")).isAfter(databaseNow()))throw unavailable();
        boolean prepared=!store.jdbc().queryForList("select operation_id from enterprise_ai_generation_preparation where binding_id=?::uuid",text(row,"binding_id")).isEmpty();
        if(prepared)leases.requirePreparing(text(row,"lease_id"),text(row,"binding_id"),text(row,"session_ref"),text(row,"execution_instance_id"));
        else leases.requireCurrent(text(row,"lease_id"),text(row,"binding_id"),text(row,"session_ref"),text(row,"execution_instance_id"));
    }
    private Map<String,Object> credential(String id){var rows=store.jdbc().queryForList("select * from enterprise_ai_native_credential where id=?::uuid for update",id);if(rows.size()!=1)throw unavailable();return rows.getFirst();}
    private Map<String,Object> delivery(String id){var rows=store.jdbc().queryForList("select * from enterprise_ai_native_delivery where id=?::uuid for update",id);if(rows.size()!=1)throw unavailable();return rows.getFirst();}
    private void credentialEvent(String id){store.jdbc().update("insert into enterprise_ai_native_credential_event(credential_id,version,state,cleanup_state) select id,version,state,cleanup_state from enterprise_ai_native_credential where id=?::uuid",id);}
    private void deliveryEvent(String id){store.jdbc().update("insert into enterprise_ai_native_delivery_event(delivery_id,version,state) select id,version,state from enterprise_ai_native_delivery where id=?::uuid",id);}
    private void control(){store.lockInstance();store.jdbc().queryForMap("select instance_id from enterprise_ai_control_state where instance_id=1 for update");}
    private Instant databaseNow(){return EnterpriseStore.instant(store.jdbc().queryForObject("select clock_timestamp()",Timestamp.class));}
    private void deleteCopy(Map<String,Object> row){try{deliveries.delete(text(row,"delivery_id"));}catch(RuntimeException pending){/* PG revocation or consumption and fixed Redis TTL keep any orphan unusable. */}}
    private static Context context(Map<String,Object> delivery,Map<String,Object> row){return new Context(text(delivery,"id"),text(row,"id"),text(row,"session_ref"),text(row,"execution_instance_id"),text(row,"native_fingerprint"),EnterpriseStore.instant(delivery.get("expires_at")));}
    private void generate(Map<String,Object> row,KeyConsumer recipient){if(NativeExecutionKeyContext.isNative(row))requireNativeV1().generate(NativeExecutionKeyContext.specification(row),recipient);else nativeKeys.generate(specification(row),recipient);}
    private Optional<NativeKey> lookup(Map<String,Object> row){store.tx(()->{control();requireGateway(row,true);return null;});return NativeExecutionKeyContext.isNative(row)?requireNativeV1().lookup(NativeExecutionKeyContext.specification(row)):nativeKeys.lookup(specification(row));}
    private boolean deleteNative(Map<String,Object> row,String fingerprint){store.tx(()->{control();requireGateway(row,true);return null;});return NativeExecutionKeyContext.isNative(row)?requireNativeV1().delete(NativeExecutionKeyContext.specification(row),fingerprint):nativeKeys.delete(specification(row),fingerprint);}
    private void requireGateway(Map<String,Object> row,boolean cleanup){if(NativeExecutionKeyContext.isNative(row)){if(ownership==null)throw GatewayCredentialOwnership.unavailable();if(cleanup)ownership.requireCleanupRuntimeCommit(text(row,"id"));else {ownership.requireRuntimeCommit(text(row,"id"));GatewayAuthenticationTermination.requireOpenCommit(store,text(row,"task_id"),EnterpriseStore.number(row.get("generation")));}}}
    private NativeV1AdminAdapter requireNativeV1(){if(nativeV1==null)throw new EnterpriseException("NATIVE_CREDENTIAL_RUNTIME_UNAVAILABLE",503,"原生凭据适配器尚未配置");return nativeV1;}
    private static Specification specification(Map<String,Object> row){return new Specification(text(row,"id"),text(row,"binding_id"),text(row,"route"),Protocol.valueOf(text(row,"protocol")));}
    private static Metadata metadata(Map<String,Object> row){return new Metadata(text(row,"id"),text(row,"binding_id"),text(row,"lease_id"),text(row,"delivery_id"),text(row,"state"),EnterpriseStore.number(row.get("version")),(String)row.get("native_fingerprint"),row.get("native_expires_at")==null?null:EnterpriseStore.instant(row.get("native_expires_at")),text(row,"cleanup_state"));}
    private static String text(Map<String,Object> row,String field){Object value=row.get(field);if(value==null)throw unavailable();return value.toString();}
    private static EnterpriseException unavailable(){return new EnterpriseException("NATIVE_DELIVERY_UNAVAILABLE",410,"凭据或一次性交付已过期、撤销或不可核验");}
    private static EnterpriseException conflict(){return new EnterpriseException("NATIVE_CREDENTIAL_INTENT_CONFLICT",409,"凭据签发意图的原归属不可更换");}
}
