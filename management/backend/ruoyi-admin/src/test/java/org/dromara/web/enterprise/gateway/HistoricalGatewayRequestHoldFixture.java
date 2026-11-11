package org.dromara.web.enterprise.gateway;

import com.fasterxml.jackson.annotation.JsonInclude;
import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.execution.ExecutionProof;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.*;

import static org.dromara.web.enterprise.gateway.GatewayRequestHoldStore.*;

/** Explicit historical V1 writers only; all original reads and cleanup delegate to production. */
public final class HistoricalGatewayRequestHoldFixture {
    public record AuthenticationFailure(String taskId,String generation,String holdId,String nativeThreadId,String nativeTurnId,Instant detectedAt) { }
    public record CredentialAuthenticationFailure(String taskId,String generation,Instant detectedAt) { }

    private final EnterpriseStore store;private final AiJson json;private final GatewayServiceIdentity identities;private final Authority authority;
    private final SecureRandom random=new SecureRandom();private final GatewayRequestHoldStore current;
    public HistoricalGatewayRequestHoldFixture(EnterpriseStore store,AiJson json,GatewayServiceIdentity identities){this(store,json,identities,null);}
    public HistoricalGatewayRequestHoldFixture(EnterpriseStore store,AiJson json,GatewayServiceIdentity identities,Authority authority){
        this.store=Objects.requireNonNull(store);this.json=Objects.requireNonNull(json);this.identities=Objects.requireNonNull(identities);this.authority=authority;this.current=new GatewayRequestHoldStore(store,json,identities,authority);
    }
    GatewayRequestHoldStore currentStore(){return current;}
    /** Gateway caller must already have authenticated the native Key. A trusted logical ID retains its original attempt, content and deadline across retries. */
    public Hold observe(GatewayServiceIdentity.Principal principal,String credentialId,String logicalRequestId,String threadId,String turnId,String digest) {
        outsideTransaction();AiJson.uuid(credentialId);AiJson.uuid(logicalRequestId);nativeId(threadId);nativeId(turnId);hash(digest);
        return store.tx(()->{
            control(principal);Owner owner=current(credentialId,logicalRequestId,Phase.OBSERVE);
            return observeCommit(principal,owner,threadId,turnId,digest,null);
        });
    }
    /** Only the trusted LiteLLM post-auth hook supplies this hash. Request headers/body cannot choose a credential ID. */
    public Hold observeAuthenticated(GatewayServiceIdentity.Principal principal,String authenticatedKeyFingerprint,String logicalRequestId,String threadId,String turnId,String digest) {
        outsideTransaction();hash(authenticatedKeyFingerprint);AiJson.uuid(logicalRequestId);nativeId(threadId);nativeId(turnId);hash(digest);
        return store.tx(()->{
            control(principal);
            var rows=store.jdbc().queryForList("""
                select id,task_id,generation from enterprise_ai_native_credential where native_fingerprint=? and state='ACTIVE'
                    and protocol='RESPONSES' and contract_version=? and native_expires_at>clock_timestamp()
                """,authenticatedKeyFingerprint,NativeV1Contracts.VERSION);
            if(rows.size()!=1)throw unavailable("REQUEST_HOLD_NATIVE_KEY_UNAVAILABLE");
            var credential=rows.getFirst();GatewayCredentialOwnership.requireGatewayCommit(store,credential.get("id").toString(),principal.id(),principal.gatewayId());
            GatewayAuthenticationTermination.requireOpenCommit(store,credential.get("task_id").toString(),EnterpriseStore.number(credential.get("generation")));
            Owner owner=authenticatedCurrent(credential.get("id").toString(),logicalRequestId);
            if(!authenticatedKeyFingerprint.equals(owner.nativeKeyFingerprint()))throw conflict();
            Hold observed=observeCommit(principal,owner,threadId,turnId,digest,authenticatedKeyFingerprint);
            recordAuthenticationCommit(observed,authenticatedKeyFingerprint);return observed;
        });
    }
    /** Immutable post-auth source, not a Main adoption receipt or dispatch permission. No body or secret is retained. */
    private void recordAuthenticationCommit(Hold hold,String fingerprint){
        var prior=store.jdbc().queryForList("select native_key_fingerprint from enterprise_ai_native_authenticated_request where hold_id=?::uuid",hold.id());
        if(!prior.isEmpty()){if(!fingerprint.equals(prior.getFirst().get("native_key_fingerprint")))throw conflict();return;}
        store.jdbc().update("""
            insert into enterprise_ai_native_authenticated_request(hold_id,service_id,gateway_id,credential_id,logical_request_id,
                native_key_fingerprint,native_thread_id,native_turn_id,request_digest,owner_hash)
            select id,service_id,gateway_id,credential_id,logical_request_id,?,native_thread_id,native_turn_id,request_digest,owner_hash
            from enterprise_ai_native_request_hold where id=?::uuid
            """,fingerprint,hold.id());
    }
    private Hold observeCommit(GatewayServiceIdentity.Principal principal,Owner owner,String threadId,String turnId,String digest,String authenticatedKeyFingerprint) {
        GatewayCredentialOwnership.requireGatewayCommit(store,owner.credentialId(),principal.id(),principal.gatewayId());
        requireDispatchOpen(owner);String logicalRequestId=owner.logicalRequestId();
        if(!owner.nativeThreadId().equals(threadId))throw conflict();
        var prior=store.jdbc().queryForList("select * from enterprise_ai_native_request_hold where binding_id=?::uuid and logical_request_id=?::uuid for update",owner.bindingId(),logicalRequestId);
        if(!prior.isEmpty()){Hold old=held(prior.getFirst());owned(old,principal);if(authenticatedKeyFingerprint!=null&&!authenticatedKeyFingerprint.equals(old.owner().nativeKeyFingerprint()))throw conflict();if(!old.owner().nativeThreadId().equals(threadId)||!old.nativeTurnId().equals(turnId)||!old.requestDigest().equals(digest))throw conflict();return old;}
        String id=UUID.randomUUID().toString();byte[] nonce=new byte[32];random.nextBytes(nonce);String canonical=json.write(owner);
        int inserted=store.jdbc().update("""
            with moment as materialized(select clock_timestamp() now)
            insert into enterprise_ai_native_request_hold(id,service_id,gateway_id,credential_id,logical_request_id,binding_id,lease_id,task_id,generation,
                native_thread_id,native_turn_id,request_digest,owner,owner_hash,nonce,issued_at,expires_at)
            select ?::uuid,?,?,?::uuid,?::uuid,?::uuid,?::uuid,?::uuid,?,?,?,?,?::jsonb,?,?,now,least(now+interval '10 seconds',?::timestamptz)
            from moment where ?::timestamptz>now
            """,id,principal.id(),principal.gatewayId(),owner.credentialId(),logicalRequestId,owner.bindingId(),owner.leaseId(),owner.taskId(),AiJson.version(owner.generation(),false),
            threadId,turnId,digest,canonical,ExecutionProof.hash(canonical.getBytes(StandardCharsets.UTF_8)),HexFormat.of().formatHex(nonce),owner.expiresAt(),owner.expiresAt());
        if(inserted!=1)throw unavailable("REQUEST_HOLD_SOURCE_EXPIRED");
        return row(id);
    }
    /** Valid signature possession is separate from current runtime/turn authority. No native state is invented here. */
    public Hold confirm(GatewayServiceIdentity.Principal principal,String id,String signature) {
        outsideTransaction();AiJson.uuid(id);
        return store.tx(()->{
            control(principal);Hold old=row(id);owned(old,principal);
            return confirmCommit(old,signature);
        });
    }
    /** Commits before returning maySend. A lost response can only be queried, and can never produce another true result. */
    public Claim claim(GatewayServiceIdentity.Principal principal,String id) {
        outsideTransaction();AiJson.uuid(id);
        return store.tx(()->{
            control(principal);Hold old=row(id);owned(old,principal);
            if(!old.state().equals("CONFIRMED"))return new Claim(old,false);
            GatewayCredentialOwnership.requireGatewayCommit(store,old.owner().credentialId(),old.serviceId(),old.gatewayId());
            requireDispatchOpen(old.owner());
            if(expire(old))return new Claim(row(id),false);
            requireSame(old,current(old.owner().credentialId(),old.owner().logicalRequestId(),Phase.SEND));authority.requireDispatchCommit(old);
            if(expire(old))return new Claim(row(id),false);
            int claimed=store.jdbc().update("update enterprise_ai_native_request_hold set state='SEND_CLAIMED',send_claimed_at=clock_timestamp(),version=version+1 where id=?::uuid and state='CONFIRMED' and expires_at>clock_timestamp()",id);
            return new Claim(row(id),claimed==1);
        });
    }
    /** Main has authenticated its current bearer separately; it does not impersonate the gateway's TLS principal. */
    Hold desktopConfirmCommit(String id,String signature,EnterpriseSessions.DesktopOrigin origin) {
        Hold old=desktopGetCommit(id,origin);Owner owner=old.owner();
        if(!owner.sessionRef().equals(origin.reference())||!owner.authVersion().equals(Long.toString(origin.authVersion())))throw conflict();
        identities.requireRegisteredOwner(old.serviceId(),old.gatewayId());
        return confirmCommit(old,signature);
    }
    private Hold confirmCommit(Hold old,String signature) {
        String id=old.id();
        if(!old.state().equals("HELD"))throw unavailable("REQUEST_HOLD_CONFIRMATION_REPLAYED");
        GatewayCredentialOwnership.requireGatewayCommit(store,old.owner().credentialId(),old.serviceId(),old.gatewayId());
        requireDispatchOpen(old.owner());
        if(expire(old))return row(id);
        requireSame(old,current(old.owner().credentialId(),old.owner().logicalRequestId(),Phase.CONFIRM));
        ExecutionProof.verify(old.owner().publicKey(),confirmationPayload(old),signature);
        store.jdbc().update("update enterprise_ai_native_request_hold set state='CONFIRMED',confirmation_hash=?,confirmed_at=clock_timestamp(),version=version+1 where id=?::uuid",
            ExecutionProof.hash(signature.getBytes(StandardCharsets.US_ASCII)),id);
        authority.confirmTurnCommit(row(id));
        // Signature receipt and activation roll back together if business locks consume the original deadline.
        if(expire(row(id)))throw unavailable("REQUEST_HOLD_EXPIRED");
        return row(id);
    }
    private void requireDispatchOpen(Owner owner){
        GatewayAuthenticationTermination.requireOpenCommit(store,owner.taskId(),AiJson.version(owner.generation(),false));
        if(Boolean.TRUE.equals(store.jdbc().queryForObject("select enterprise_ai_native_generation_is_fenced(?::uuid,?)",Boolean.class,owner.taskId(),AiJson.version(owner.generation(),false))))
            throw new EnterpriseException("NATIVE_GENERATION_FENCED",409,"当前代次已停止接收新调用，请核对原操作");
    }
    private Owner current(String credentialId,String logicalRequestId,Phase phase){
        if(authority==null)throw unavailable("REQUEST_HOLD_AUTHORITY_UNAVAILABLE");return checked(authority.currentCommit(credentialId,logicalRequestId,phase),credentialId,logicalRequestId);
    }
    private Owner authenticatedCurrent(String credentialId,String logicalRequestId){
        if(authority==null)throw unavailable("REQUEST_HOLD_AUTHORITY_UNAVAILABLE");return checked(authority.authenticatedObserveCommit(credentialId,logicalRequestId),credentialId,logicalRequestId);
    }
    private Owner checked(Owner value,String credentialId,String logicalRequestId){
        if(value==null||!credentialId.equals(value.credentialId())||!logicalRequestId.equals(value.logicalRequestId()))throw unavailable("REQUEST_HOLD_SOURCE_UNAVAILABLE");
        for(String id:List.of(value.enterpriseId(),value.credentialId(),value.logicalRequestId(),value.taskId(),value.bindingId(),value.leaseId(),value.sessionRef(),value.executionInstanceId()))AiJson.uuid(id);
        for(String version:List.of(value.generation(),value.taskVersion(),value.authVersion(),value.policyEpoch(),value.leaseSequence()))AiJson.version(version,false);
        if(value.processGeneration()!=null)AiJson.version(value.processGeneration(),false);
        nativeId(value.nativeThreadId());hash(value.nativeKeyFingerprint());hash(value.proofKeyFingerprint());
        if(!ExecutionProof.fingerprint(value.publicKey()).equals(value.proofKeyFingerprint()))throw unavailable("REQUEST_HOLD_SOURCE_UNAVAILABLE");
        try{if(!Instant.parse(value.expiresAt()).toString().equals(value.expiresAt()))throw new IllegalArgumentException();}catch(RuntimeException invalid){throw AiJson.invalid();}
        return value;
    }
    private static void requireSame(Hold old,Owner current){if(!old.owner().equals(current))throw conflict();}
    private void control(GatewayServiceIdentity.Principal principal){lockControl();identities.require(principal);}
    private void lockControl(){
        store.lockInstance();
        // Exact-ID scope checks follow the written joins; bound planning only for this transaction.
        store.jdbc().execute("set local join_collapse_limit=1");
        store.jdbc().queryForMap("select instance_id from enterprise_ai_control_state where instance_id=1 for update");
    }
    private Hold row(String id){return row(id,true);}
    private Hold row(String id,boolean lock){var rows=store.jdbc().queryForList("select * from enterprise_ai_native_request_hold where id=?::uuid"+(lock?" for update":""),id);if(rows.size()!=1)throw new EnterpriseException("NOT_FOUND",404,"原暂扣请求不存在");return held(rows.getFirst());}
    private Hold held(Map<String,Object> row){return new Hold(row.get("id").toString(),row.get("service_id").toString(),row.get("gateway_id").toString(),json.read(row.get("owner").toString(),Owner.class),
        row.get("native_turn_id").toString(),row.get("request_digest").toString(),row.get("owner_hash").toString(),row.get("nonce").toString(),EnterpriseStore.instant(row.get("issued_at")),EnterpriseStore.instant(row.get("expires_at")),
        row.get("state").toString(),EnterpriseStore.number(row.get("version")),Objects.toString(row.get("confirmation_hash"),null),row.get("send_claimed_at")==null?null:EnterpriseStore.instant(row.get("send_claimed_at")));}
    private static void owned(Hold old,GatewayServiceIdentity.Principal principal){if(!old.serviceId().equals(principal.id())||!old.gatewayId().equals(principal.gatewayId()))throw new EnterpriseException("NOT_FOUND",404,"原暂扣请求不存在");}
    private boolean expire(Hold old){if(Set.of("HELD","CONFIRMED").contains(old.state())&&Boolean.TRUE.equals(store.jdbc().queryForObject("select expires_at<=clock_timestamp() from enterprise_ai_native_request_hold where id=?::uuid",Boolean.class,old.id()))){transition(old,"EXPIRED");return true;}return false;}
    private void transition(Hold old,String state){if(!state.equals(old.state()))store.jdbc().update("update enterprise_ai_native_request_hold set state=?,version=version+1 where id=?::uuid",state,old.id());}
    private static void outsideTransaction(){if(TransactionSynchronizationManager.isActualTransactionActive())throw new IllegalStateException("Hold operations must commit their own transaction before returning");}
    private static void nativeId(String value){if(value==null||!value.matches("[A-Za-z0-9._:-]{1,128}"))throw AiJson.invalid();}
    private static void hash(String value){if(value==null||!value.matches("[0-9a-f]{64}"))throw AiJson.invalid();}
    private static EnterpriseException conflict(){return new EnterpriseException("REQUEST_HOLD_SCOPE_CONFLICT",409,"原暂扣请求的完整归属不可更换");}
    private static EnterpriseException unavailable(String code){return new EnterpriseException(code,409,"暂扣请求尚无有效确认或当前发送权限");}
    public Hold get(GatewayServiceIdentity.Principal principal,String id){return current.get(principal,id);}
    public Hold cancel(GatewayServiceIdentity.Principal principal,String id){return current.cancel(principal,id);}
    public Hold finish(GatewayServiceIdentity.Principal principal,String id,boolean finished){return current.finish(principal,id,finished);}
    public AuthenticationFailure failAuthentication(GatewayServiceIdentity.Principal principal,String id) {
        outsideTransaction();
        AiJson.uuid(id);
        return store.tx(() -> {
            control(principal);
            Hold old = row(id);
            owned(old, principal);
            GatewayCredentialOwnership.requireGatewayCommit(store, old.owner().credentialId(), old.serviceId(), old.gatewayId());
            store.jdbc().update("""
                insert into enterprise_ai_native_authentication_failure(task_id,generation,hold_id,service_id,gateway_id,native_thread_id,native_turn_id)
                select task_id,generation,id,service_id,gateway_id,native_thread_id,native_turn_id from enterprise_ai_native_request_hold where id=?::uuid
                on conflict(task_id,generation) do nothing
                """, id);
            String taskId = old.owner().taskId();
            long generation = AiJson.version(old.owner().generation(), false);
            rejectPendingCommit(taskId, generation);
            var failure = store.jdbc().queryForMap(
                "select * from enterprise_ai_native_authentication_failure where task_id=?::uuid and generation=?", taskId, generation);
            return new AuthenticationFailure(taskId, old.owner().generation(), failure.get("hold_id").toString(),
                failure.get("native_thread_id").toString(), failure.get("native_turn_id").toString(), EnterpriseStore.instant(failure.get("detected_at")));
        });
    }
    public CredentialAuthenticationFailure failCredentialAuthentication(GatewayServiceIdentity.Principal principal,String fingerprint) {
        outsideTransaction();
        hash(fingerprint);
        return store.tx(() -> {
            control(principal);
            var rows = store.jdbc().queryForList("""
                select id,task_id,generation from enterprise_ai_native_credential where native_fingerprint=?
                    and protocol='RESPONSES' and contract_version=?
                """, fingerprint, NativeV1Contracts.VERSION);
            if (rows.size() != 1) throw unavailable("REQUEST_HOLD_NATIVE_KEY_UNAVAILABLE");
            var credential = rows.getFirst();
            String id = credential.get("id").toString();
            GatewayCredentialOwnership.requireGatewayCommit(store, id, principal.id(), principal.gatewayId());
            store.jdbc().update("""
                insert into enterprise_ai_native_credential_authentication_failure(task_id,generation,credential_id,service_id,gateway_id)
                select task_id,generation,id,?,? from enterprise_ai_native_credential where id=?::uuid
                on conflict(task_id,generation) do nothing
                """, principal.id(), principal.gatewayId(), id);
            String taskId = credential.get("task_id").toString();
            long generation = EnterpriseStore.number(credential.get("generation"));
            rejectPendingCommit(taskId, generation);
            var failure = store.jdbc().queryForMap(
                "select detected_at from enterprise_ai_native_credential_authentication_failure where task_id=?::uuid and generation=?",
                taskId, generation);
            return new CredentialAuthenticationFailure(taskId, Long.toString(generation), EnterpriseStore.instant(failure.get("detected_at")));
        });
    }
    private void rejectPendingCommit(String taskId, long generation) {
        store.jdbc().update("""
            update enterprise_ai_native_request_hold set state=case when state in ('HELD','CONFIRMED') then 'REJECTED' else 'UNKNOWN' end,version=version+1
            where task_id=?::uuid and generation=? and state in ('HELD','CONFIRMED','SEND_CLAIMED')
            """, taskId, generation);
    }
    public ExecutionDeadline executionDeadline(GatewayServiceIdentity.Principal principal,String id){return current.executionDeadline(principal,id);}
    Hold desktopGetCommit(String id,EnterpriseSessions.DesktopOrigin origin){return current.desktopGetCommit(id,origin);}
    List<Hold> desktopDiscoverCommit(DiscoveryScope scope,EnterpriseSessions.DesktopOrigin origin){return current.desktopDiscoverCommit(scope,origin);}
}
