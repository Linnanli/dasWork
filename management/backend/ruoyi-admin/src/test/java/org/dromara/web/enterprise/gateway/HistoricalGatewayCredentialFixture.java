package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.AiJson;
import java.sql.Timestamp;
import java.time.*;
import java.util.*;
import static org.dromara.web.enterprise.gateway.GatewayCredentialService.Metadata;
import static org.dromara.web.enterprise.gateway.GatewayCredentialService.ReadObservation;
import static org.dromara.web.enterprise.gateway.GatewayCredentialService.RequestLogObservation;
import static org.dromara.web.enterprise.gateway.LiteLlmAdminAdapter.*;
import static org.dromara.web.enterprise.gateway.GatewayCredentialDeliveryStore.Context;

/** Internal credential coordinator. The actual task/session/OS-instance authority must authorize calls; no Web endpoint or automatic qualification. */
public final class HistoricalGatewayCredentialFixture {
    private final GatewayCredentialService current;
    private final EnterpriseStore store;private final HistoricalGatewayBindingLeaseFixture leases;private final NativeV1AdminAdapter nativeV1;private final HistoricalNativeKeyBindingResolver resolver;private final HistoricalNativeExecutionKeyContext nativeContext;private final GatewayCredentialDeliveryStore deliveries;private final Runnable authority;private final GatewayCredentialOwnership ownership;private final String replacementOperation;
    public HistoricalGatewayCredentialFixture(EnterpriseStore store,HistoricalGatewayBindingLeaseFixture leases,NativeV1AdminAdapter nativeV1,GatewayCredentialDeliveryStore deliveries,HistoricalNativeKeyBindingResolver resolver,GatewayCredentialOwnership ownership){this(store,leases,nativeV1,deliveries,resolver,ownership,null);}
    private HistoricalGatewayCredentialFixture(EnterpriseStore store,HistoricalGatewayBindingLeaseFixture leases,NativeV1AdminAdapter nativeV1,GatewayCredentialDeliveryStore deliveries,HistoricalNativeKeyBindingResolver resolver,GatewayCredentialOwnership ownership,Runnable authority){this(store,leases,nativeV1,deliveries,resolver,ownership,authority,null);}
    private HistoricalGatewayCredentialFixture(EnterpriseStore store,HistoricalGatewayBindingLeaseFixture leases,NativeV1AdminAdapter nativeV1,GatewayCredentialDeliveryStore deliveries,HistoricalNativeKeyBindingResolver resolver,GatewayCredentialOwnership ownership,Runnable authority,String replacementOperation){this.current=new GatewayCredentialService(store,nativeV1,deliveries,ownership);this.store=store;this.leases=leases;this.nativeV1=nativeV1;this.deliveries=deliveries;this.resolver=resolver;this.nativeContext=new HistoricalNativeExecutionKeyContext(store,resolver);this.authority=authority;this.ownership=Objects.requireNonNull(ownership);this.replacementOperation=replacementOperation;}
    public GatewayCredentialService currentService(){return current;}
    /** Public owner supplies a fresh current-origin/qualification/permission check in every issue/claim PG transaction. */
    public HistoricalGatewayCredentialFixture withCurrentAuthority(Runnable check){if(check==null)throw AiJson.invalid();return new HistoricalGatewayCredentialFixture(store,leases,nativeV1,deliveries,resolver,ownership,check);}
    /** Only the signed replacement owner supplies this original action; generic issuance remains closed. */
    HistoricalGatewayCredentialFixture withReplacementAuthority(String operation,Runnable check){AiJson.uuid(operation);if(check==null)throw AiJson.invalid();return new HistoricalGatewayCredentialFixture(store,leases,nativeV1,deliveries,resolver,ownership,check,operation);}
    /** Stable issue intent is shared with the generation owner's transaction; execution remains a separate single send. */
    public Metadata prepare(String id,String deliveryId,String bindingId,String leaseId,Protocol protocol) {
        return new HistoricalGatewayCredentialIntentFixture(store,leases,resolver,ownership).prepare(id,deliveryId,bindingId,leaseId,protocol);
    }
    /** Exactly one caller receives the in-memory send opportunity after ISSUE_UNKNOWN commits. Replays only read; no automatic create retry. */
    public Metadata execute(String id) {
        AiJson.uuid(id);Map<String,Object> send=store.tx(()->{control();var row=credential(id);if(!"ISSUING".equals(row.get("state")))return null;
            requireReplacementAction(row,"ISSUE");
            preparing(row);requireNativeV1();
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
            requireReplacementAction(current,"CLAIM");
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
    public Metadata revoke(String id){return current.revoke(id);}
    /** Unknown send absence is not proof of nonexecution. Found-but-undeliverable Keys are revoked, never recovered as plaintext or activated. */
    public Metadata reconcile(String id){return current.reconcile(id);}
    private record Recovery(Map<String,Object> row,boolean graceElapsed){ }
    public Metadata get(String id){return current.get(id);}
    /** Safe readback only. The public owner must authorize its reader again after this external query. */
    private record ReadTarget(NativeV1Contracts.KeySpecification specification,long version,String fingerprint,boolean sent) { }
    public ReadObservation observeOriginalKey(String id){return current.observeOriginalKey(id);}
    /** Original send claim selects all native filters. Read-only; the Web owner rechecks both versions after I/O. */
    private record RequestLogTarget(String requestId,long requestVersion,String credentialId,long credentialVersion,
                                    String logicalId,NativeV1Contracts.KeySpecification specification,
                                    String fingerprint,Instant expiresAt,String deploymentId,boolean claimed) { }
    public RequestLogObservation observeOriginalRequestLog(String id){return current.observeOriginalRequestLog(id);}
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
    private void requireReplacementAction(Map<String,Object> row,String action){
        if(!store.jdbc().queryForList("select credential_id from enterprise_ai_native_credential_replacement where credential_id=?::uuid",text(row,"id")).isEmpty()
            && (replacementOperation==null||authority==null||!Boolean.TRUE.equals(store.jdbc().queryForObject("select exists(select 1 from enterprise_ai_replacement_key_receipt where operation_id=?::uuid and credential_id=?::uuid and action=? and state='ACCEPTED')",Boolean.class,replacementOperation,text(row,"id"),action))))
            throw new EnterpriseException("NATIVE_CREDENTIAL_REPLACEMENT_NOT_CONNECTED",409,"候选 Key 缺少独立签名的单次操作授权");
    }
    private void current(Map<String,Object> row){
        if(authority!=null)authority.run();requireGateway(row,false);nativeContext.requireCurrent(row);
        if(!"ACTIVE".equals(row.get("state")) || !EnterpriseStore.instant(row.get("native_expires_at")).isAfter(databaseNow()))throw unavailable();
        boolean prepared=!store.jdbc().queryForList("select operation_id from enterprise_ai_generation_preparation where binding_id=?::uuid",text(row,"binding_id")).isEmpty();
        if(prepared)leases.requirePreparing(text(row,"lease_id"),text(row,"binding_id"),text(row,"session_ref"),text(row,"execution_instance_id"));
        else leases.requireCurrent(text(row,"lease_id"),text(row,"binding_id"),text(row,"session_ref"),text(row,"execution_instance_id"));
    }
    private Map<String,Object> credential(String id){var rows=store.jdbc().queryForList("select * from enterprise_ai_native_credential where id=?::uuid for update",id);if(rows.size()!=1)throw unavailable();NativeExecutionKeyContext.requireNative(rows.getFirst());return rows.getFirst();}
    private Map<String,Object> delivery(String id){var rows=store.jdbc().queryForList("select * from enterprise_ai_native_delivery where id=?::uuid for update",id);if(rows.size()!=1)throw unavailable();return rows.getFirst();}
    private void credentialEvent(String id){store.jdbc().update("insert into enterprise_ai_native_credential_event(credential_id,version,state,cleanup_state) select id,version,state,cleanup_state from enterprise_ai_native_credential where id=?::uuid",id);}
    private void deliveryEvent(String id){store.jdbc().update("insert into enterprise_ai_native_delivery_event(delivery_id,version,state) select id,version,state from enterprise_ai_native_delivery where id=?::uuid",id);}
    private void control(){store.lockInstance();store.jdbc().queryForMap("select instance_id from enterprise_ai_control_state where instance_id=1 for update");}
    private Instant databaseNow(){return EnterpriseStore.instant(store.jdbc().queryForObject("select clock_timestamp()",Timestamp.class));}
    private void deleteCopy(Map<String,Object> row){try{deliveries.delete(text(row,"delivery_id"));}catch(RuntimeException pending){/* PG revocation or consumption and fixed Redis TTL keep any orphan unusable. */}}
    private static Context context(Map<String,Object> delivery,Map<String,Object> row){return new Context(text(delivery,"id"),text(row,"id"),text(row,"session_ref"),text(row,"execution_instance_id"),text(row,"native_fingerprint"),EnterpriseStore.instant(delivery.get("expires_at")));}
    private void generate(Map<String,Object> row,KeyConsumer recipient){requireNativeV1().generate(NativeExecutionKeyContext.specification(row),recipient);}
    private Optional<NativeKey> lookup(Map<String,Object> row){store.tx(()->{control();requireGateway(row,true);return null;});return requireNativeV1().lookup(NativeExecutionKeyContext.specification(row));}
    private boolean deleteNative(Map<String,Object> row,String fingerprint){store.tx(()->{control();requireGateway(row,true);return null;});return requireNativeV1().delete(NativeExecutionKeyContext.specification(row),fingerprint);}
    private void requireGateway(Map<String,Object> row,boolean cleanup){NativeExecutionKeyContext.requireNative(row);if(cleanup)ownership.requireCleanupRuntimeCommit(text(row,"id"));else {ownership.requireRuntimeCommit(text(row,"id"));GatewayAuthenticationTermination.requireOpenCommit(store,text(row,"task_id"),EnterpriseStore.number(row.get("generation")));}}
    private NativeV1AdminAdapter requireNativeV1(){if(nativeV1==null)throw new EnterpriseException("NATIVE_CREDENTIAL_RUNTIME_UNAVAILABLE",503,"原生凭据适配器尚未配置");return nativeV1;}
    private static Metadata metadata(Map<String,Object> row){return new Metadata(text(row,"id"),text(row,"binding_id"),text(row,"lease_id"),text(row,"delivery_id"),text(row,"state"),EnterpriseStore.number(row.get("version")),(String)row.get("native_fingerprint"),row.get("native_expires_at")==null?null:EnterpriseStore.instant(row.get("native_expires_at")),text(row,"cleanup_state"));}
    private static String text(Map<String,Object> row,String field){Object value=row.get(field);if(value==null)throw unavailable();return value.toString();}
    private static EnterpriseException unavailable(){return new EnterpriseException("NATIVE_DELIVERY_UNAVAILABLE",410,"凭据或一次性交付已过期、撤销或不可核验");}
}
