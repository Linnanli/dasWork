package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.execution.ExecutionInstanceService;
import org.dromara.web.enterprise.execution.ExecutionProof;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.time.Instant;
import java.util.*;
import static org.dromara.web.enterprise.gateway.GatewayRequestHoldStore.Owner;

import static org.dromara.web.enterprise.gateway.NativeRequestRegistrationStore.*;

/** Test-only historical writes; all public reads/cancellation delegate to the current production store. */
public final class HistoricalNativeRequestRegistrationFixture {
    private final EnterpriseStore store;private final AiJson json;private final GatewayServiceIdentity identities;
    private final EnterpriseSessions sessions;private final ExecutionInstanceService instances;
    private final SecureRandom random=new SecureRandom();
    private final NativeRequestRegistrationStore current;
    public HistoricalNativeRequestRegistrationFixture(EnterpriseStore store,AiJson json,GatewayServiceIdentity identities,
        EnterpriseSessions sessions,ExecutionInstanceService instances){
        this.store=store;this.json=json;this.identities=identities;this.sessions=sessions;this.instances=instances;
        this.current=new NativeRequestRegistrationStore(store,json,identities,sessions,instances);
    }
    /** Only the authenticated gateway supplies the actual Key fingerprint, route and per-HTTP request identity. */
    public Registration register(GatewayServiceIdentity.Principal principal,String fingerprint,String logicalId,String thread,String turn,String route,String digest){
        outside();hash(fingerprint);hash(digest);AiJson.uuid(logicalId);nativeId(thread);nativeId(turn);
        if(route==null||!route.matches("[A-Za-z0-9._:/-]{1,256}"))throw AiJson.invalid();
        return store.tx(()->{
            lock();identities.require(principal);
            var rows=store.jdbc().queryForList("select * from enterprise_ai_native_registration_source(?,?::uuid,?,?,?)",fingerprint,logicalId,principal.id(),principal.gatewayId(),route);
            if(rows.size()!=1)throw unavailable();var source=rows.getFirst();
            var values=new LinkedHashMap<>(EnterpriseStore.jsonMap(source.get("owner").toString()));
            values.put("expiresAt",EnterpriseStore.instant(source.get("source_expires_at")).toString());
            Owner owner=json.read(json.write(values),Owner.class);
            if(!owner.nativeThreadId().equals(thread)||!ExecutionProof.fingerprint(owner.publicKey()).equals(owner.proofKeyFingerprint()))throw unavailable();
            var prior=store.jdbc().queryForList("select * from enterprise_ai_native_request_registration where binding_id=?::uuid and logical_request_id=?::uuid for update",owner.bindingId(),logicalId);
            if(!prior.isEmpty()){
                Registration old=read(prior.getFirst());owned(old,principal);
                if(!old.owner().credentialId().equals(owner.credentialId())||!old.owner().nativeKeyFingerprint().equals(fingerprint)
                    ||!old.owner().nativeThreadId().equals(thread)||!old.nativeTurnId().equals(turn)||!old.route().equals(route)||!old.requestDigest().equals(digest))throw conflict();
                return old;
            }
            if(!store.jdbc().queryForList("select id from enterprise_ai_native_request_hold where binding_id=?::uuid and logical_request_id=?::uuid",owner.bindingId(),logicalId).isEmpty())throw conflict();
            String id=UUID.randomUUID().toString(),canonical=json.write(owner);byte[] nonce=new byte[32];random.nextBytes(nonce);
            store.jdbc().update("""
                insert into enterprise_ai_native_request_registration(id,service_id,gateway_id,credential_id,logical_request_id,
                    binding_id,lease_id,task_id,generation,native_thread_id,native_turn_id,route,request_digest,owner,owner_hash,nonce)
                values(?::uuid,?,?,?::uuid,?::uuid,?::uuid,?::uuid,?::uuid,?,?,?,?,?,?::jsonb,?,?)
                """,id,principal.id(),principal.gatewayId(),owner.credentialId(),logicalId,owner.bindingId(),owner.leaseId(),owner.taskId(),
                AiJson.version(owner.generation(),false),thread,turn,route,digest,canonical,ExecutionProof.hash(canonical.getBytes(StandardCharsets.UTF_8)),HexFormat.of().formatHex(nonce));
            return row(id,true);
        });
    }
    /** Verify current Desktop login/proof and the immutable request transcript; no activation, adoption or task count. */
    public Registration prove(String id,String signature){
        outside();AiJson.uuid(id);var actor=sessions.requireDesktop();
        var origin=sessions.requireDesktopOrigin(actor.userId(),actor.authVersion(),sessions.desktopOriginReference());
        return store.tx(()->{
            lock();var current=sessions.requireDesktopOriginCommit(origin.userId(),origin.authVersion(),origin.reference());
            var old=row(id,true);var owner=old.owner();
            if(!owner.enterpriseId().equals(current.enterpriseId())||!owner.sessionRef().equals(current.reference())
                ||!owner.authVersion().equals(Long.toString(current.authVersion()))||store.jdbc().queryForList(
                    "select task_id from enterprise_ai_desktop_task_owner where task_id=?::uuid and actor_id=?",owner.taskId(),current.userId()).size()!=1)throw conflict();
            instances.requireCurrentProofCommit(current.userId(),current.authVersion(),current.reference(),owner.executionInstanceId());
            identities.requireRegisteredOwner(old.serviceId(),old.gatewayId());
            ExecutionProof.verify(owner.publicKey(),proofPayload(old),signature);
            String proofHash=ExecutionProof.hash(signature.getBytes(StandardCharsets.US_ASCII));
            if(old.state().equals("PROVED")){if(!proofHash.equals(old.confirmationHash()))throw conflict();return old;}
            if(!old.state().equals("REGISTERED"))throw unavailable();
            if(expire(old))return row(id,true);
            store.jdbc().update("update enterprise_ai_native_request_registration set state='PROVED',confirmation_hash=?,version=version+1 where id=?::uuid",proofHash,id);
            return row(id,true);
        });
    }
    NativeRequestRegistrationStore currentStore(){return current;}
    public Registration get(GatewayServiceIdentity.Principal principal,String id){return current.get(principal,id);}
    public Snapshot snapshot(GatewayServiceIdentity.Principal principal,String id){return current.snapshot(principal,id);}
    public Snapshot desktopGet(String id){return current.desktopGet(id);}
    public List<Registration> desktopDiscover(GatewayRequestHoldStore.DiscoveryScope scope){return current.desktopDiscover(scope);}
    public List<Registration> desktopDiscover(GatewayRequestHoldStore.DiscoveryScope scope,List<String> additional){return current.desktopDiscover(scope,additional);}
    public Registration cancel(GatewayServiceIdentity.Principal principal,String id){return current.cancel(principal,id);}
    private boolean expire(Registration old){
        if(Boolean.TRUE.equals(store.jdbc().queryForObject("select expires_at<=clock_timestamp() from enterprise_ai_native_request_registration where id=?::uuid",Boolean.class,old.id()))){
            store.jdbc().update("update enterprise_ai_native_request_registration set state='EXPIRED',version=version+1 where id=?::uuid",old.id());return true;
        }return false;
    }
    private Registration row(String id,boolean locked){
        var rows=store.jdbc().queryForList("select * from enterprise_ai_native_request_registration where id=?::uuid"+(locked?" for update":""),id);
        if(rows.size()!=1)throw new EnterpriseException("NOT_FOUND",404,"原请求登记不存在");return read(rows.getFirst());
    }
    private Registration read(Map<String,Object> row){return new Registration(row.get("id").toString(),row.get("service_id").toString(),row.get("gateway_id").toString(),
        json.read(row.get("owner").toString(),Owner.class),row.get("native_turn_id").toString(),row.get("route").toString(),row.get("request_digest").toString(),
        row.get("owner_hash").toString(),row.get("nonce").toString(),EnterpriseStore.instant(row.get("issued_at")),EnterpriseStore.instant(row.get("expires_at")),
        row.get("state").toString(),EnterpriseStore.number(row.get("version")),Objects.toString(row.get("confirmation_hash"),null));}
    private void lock(){store.lockInstance();store.jdbc().queryForMap("select instance_id from enterprise_ai_control_state where instance_id=1 for update");}
    private static void owned(Registration old,GatewayServiceIdentity.Principal principal){if(!old.serviceId().equals(principal.id())||!old.gatewayId().equals(principal.gatewayId()))throw new EnterpriseException("NOT_FOUND",404,"原请求登记不存在");}
    private static void outside(){if(TransactionSynchronizationManager.isActualTransactionActive())throw new IllegalStateException("Registration operations commit their own metadata transaction");}
    private static void nativeId(String id){if(id==null||!id.matches("[A-Za-z0-9._:-]{1,128}"))throw AiJson.invalid();}
    private static void hash(String value){if(value==null||!value.matches("[0-9a-f]{64}"))throw AiJson.invalid();}
    private static EnterpriseException conflict(){return new EnterpriseException("NATIVE_REQUEST_REGISTRATION_SCOPE_CONFLICT",409,"原请求登记归属或协议不可更换");}
    private static EnterpriseException unavailable(){return new EnterpriseException("NATIVE_REQUEST_REGISTRATION_UNAVAILABLE",409,"原请求登记或签名证明不可用");}
}
