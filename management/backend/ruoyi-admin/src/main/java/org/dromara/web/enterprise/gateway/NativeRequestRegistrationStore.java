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

/** V2 metadata and Main proof only; versioned HTTP never interprets proof as final business admission. */
public final class NativeRequestRegistrationStore {
    public static final String PROFILE="NATIVE_REQUEST_REGISTRATION_V2";
    public record Registration(String id,String serviceId,String gatewayId,Owner owner,String nativeTurnId,String route,
        String requestDigest,String ownerHash,String nonce,Instant issuedAt,Instant expiresAt,String state,long version,String confirmationHash) { }
    /** One SQL snapshot keeps immutable registration/proof and the existing send lifecycle consistent. */
    public record Snapshot(Registration registration,GatewayRequestHoldStore.Hold execution) { }
    private final EnterpriseStore store;private final AiJson json;private final GatewayServiceIdentity identities;
    private final EnterpriseSessions sessions;private final ExecutionInstanceService instances;
    private final SecureRandom random=new SecureRandom();
    public NativeRequestRegistrationStore(EnterpriseStore store,AiJson json,GatewayServiceIdentity identities,
        EnterpriseSessions sessions,ExecutionInstanceService instances){
        this.store=store;this.json=json;this.identities=identities;this.sessions=sessions;this.instances=instances;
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
    /** Current gateway identity may recover original metadata. This result never grants a send. */
    public Registration get(GatewayServiceIdentity.Principal principal,String id){
        outside();AiJson.uuid(id);return store.tx(()->{identities.require(principal);var old=row(id,false);owned(old,principal);return old;});
    }
    /** Recover metadata from one committed statement. No lock, business re-admission or new send opportunity. */
    public Snapshot snapshot(GatewayServiceIdentity.Principal principal,String id){
        outside();AiJson.uuid(id);return store.tx(()->{identities.require(principal);var result=snapshot(id);owned(result.registration(),principal);return result;});
    }
    /** Current Desktop owner may recover original history, including after gateway or task withdrawal. */
    public Snapshot desktopGet(String id){
        outside();AiJson.uuid(id);var origin=readLive();return store.tx(()->{
            var current=sessions.readDesktopOriginCommit(origin.userId(),origin.authVersion(),origin.reference());
            var result=snapshot(id);desktopOwned(result.registration(),current);return result;
        });
    }
    /** Discover one exact pending HTTP request; ambiguous requests must never cause Main to sign an arbitrary one. */
    public List<Registration> desktopDiscover(GatewayRequestHoldStore.DiscoveryScope scope){
        return desktopDiscover(scope,List.of());
    }
    /** Batch only retained credential IDs in one exact turn; every source is checked before discovery. */
    public List<Registration> desktopDiscover(GatewayRequestHoldStore.DiscoveryScope scope,List<String> additionalCredentialIds){
        outside();if(scope==null||additionalCredentialIds==null||additionalCredentialIds.size()>15)throw AiJson.invalid();
        for(String id:Arrays.asList(scope.taskId(),scope.credentialId(),scope.bindingId(),scope.leaseId(),scope.executionInstanceId()))AiJson.uuid(id);
        var credentials=new ArrayList<String>();credentials.add(scope.credentialId());credentials.addAll(additionalCredentialIds);
        for(String id:credentials)AiJson.uuid(id);
        if(credentials.stream().map(AiJson::uuid).distinct().count()!=credentials.size())throw AiJson.invalid();
        AiJson.version(scope.generation(),false);nativeId(scope.nativeThreadId());nativeId(scope.nativeTurnId());
        var origin=readLive();return store.tx(()->{
            var current=sessions.readDesktopOriginCommit(origin.userId(),origin.authVersion(),origin.reference());
            instances.readCurrentProofCommit(current.userId(),current.authVersion(),current.reference(),scope.executionInstanceId());
            for(String credential:credentials)GatewayRequestHoldStore.desktopDiscoverySourceCommit(store,
                new GatewayRequestHoldStore.DiscoveryScope(scope.taskId(),scope.generation(),credential,scope.bindingId(),scope.leaseId(),
                    scope.executionInstanceId(),scope.nativeThreadId(),scope.nativeTurnId()),current);
            var parameters=new ArrayList<Object>();parameters.add(scope.taskId());parameters.add(AiJson.version(scope.generation(),false));parameters.addAll(credentials);
            parameters.addAll(List.of(scope.bindingId(),scope.leaseId(),scope.nativeThreadId(),scope.nativeTurnId(),current.enterpriseId(),current.reference(),Long.toString(current.authVersion()),scope.executionInstanceId()));
            String placeholders=String.join(",",Collections.nCopies(credentials.size(),"?::uuid"));
            var matches=store.jdbc().queryForList("""
                select * from enterprise_ai_native_request_registration where task_id=?::uuid and generation=? and credential_id in (%s)
                    and binding_id=?::uuid and lease_id=?::uuid and native_thread_id=? and native_turn_id=?
                    and owner->>'enterpriseId'=? and owner->>'sessionRef'=? and owner->>'authVersion'=?
                    and owner->>'executionInstanceId'=? and state='REGISTERED' and expires_at>clock_timestamp()
                order by issued_at,id limit 2
                """.formatted(placeholders),parameters.toArray());
            if(matches.size()>1)throw new EnterpriseException("NATIVE_REQUEST_REGISTRATION_AMBIGUOUS",409,"同一实际 turn 的待证明请求不唯一");
            return matches.stream().map(this::read).toList();
        });
    }
    /** Stop the original pending identity without deleting or reusing its proof. */
    public Registration cancel(GatewayServiceIdentity.Principal principal,String id){
        outside();AiJson.uuid(id);return store.tx(()->{
            lock();identities.require(principal);var old=row(id,true);owned(old,principal);
            if(Set.of("REGISTERED","PROVED").contains(old.state()))store.jdbc().update(
                "update enterprise_ai_native_request_registration set state='CANCELLED',version=version+1 where id=?::uuid",id);
            return row(id,true);
        });
    }
    /** V2 domain separation prevents reusing a V1 confirmation or changing route, content, nonce or deadline. */
    public static byte[] proofPayload(Registration original){
        return String.join("\n",PROFILE,"POST","/desktop/ai/native-request-registrations/"+original.id()+":prove",
            original.id(),original.serviceId(),original.gatewayId(),original.ownerHash(),original.nativeTurnId(),original.route(),
            original.requestDigest(),original.nonce(),original.issuedAt().toString(),original.expiresAt().toString(),"").getBytes(StandardCharsets.UTF_8);
    }
    private boolean expire(Registration old){
        if(Boolean.TRUE.equals(store.jdbc().queryForObject("select expires_at<=clock_timestamp() from enterprise_ai_native_request_registration where id=?::uuid",Boolean.class,old.id()))){
            store.jdbc().update("update enterprise_ai_native_request_registration set state='EXPIRED',version=version+1 where id=?::uuid",old.id());return true;
        }return false;
    }
    private Registration row(String id,boolean locked){
        var rows=store.jdbc().queryForList("select * from enterprise_ai_native_request_registration where id=?::uuid"+(locked?" for update":""),id);
        if(rows.size()!=1)throw new EnterpriseException("NOT_FOUND",404,"原请求登记不存在");return read(rows.getFirst());
    }
    private Snapshot snapshot(String id){
        var rows=store.jdbc().queryForList("""
            select r.*,h.state as execution_state,h.version as execution_version,h.send_claimed_at
            from enterprise_ai_native_request_registration r
            left join enterprise_ai_native_request_admission a on a.registration_id=r.id
            left join enterprise_ai_native_request_hold h on h.id=a.hold_id where r.id=?::uuid
            """,id);
        if(rows.size()!=1)throw new EnterpriseException("NOT_FOUND",404,"原请求登记不存在");var row=rows.getFirst();var original=read(row);
        var execution=row.get("execution_state")==null?null:new GatewayRequestHoldStore.Hold(original.id(),original.serviceId(),original.gatewayId(),original.owner(),
            original.nativeTurnId(),original.requestDigest(),original.ownerHash(),original.nonce(),original.issuedAt(),original.expiresAt(),row.get("execution_state").toString(),
            EnterpriseStore.number(row.get("execution_version")),original.confirmationHash(),row.get("send_claimed_at")==null?null:EnterpriseStore.instant(row.get("send_claimed_at")));
        return new Snapshot(original,execution);
    }
    private EnterpriseSessions.DesktopOrigin live(){
        var actor=sessions.requireDesktop();return sessions.requireDesktopOrigin(actor.userId(),actor.authVersion(),sessions.desktopOriginReference());
    }
    private EnterpriseSessions.DesktopOrigin readLive(){
        var actor=sessions.requireDesktop();return sessions.readDesktopOrigin(actor.userId(),actor.authVersion(),sessions.desktopOriginReference());
    }
    private EnterpriseSessions.DesktopOrigin commit(EnterpriseSessions.DesktopOrigin origin){return sessions.requireDesktopOriginCommit(origin.userId(),origin.authVersion(),origin.reference());}
    private void desktopOwned(Registration old,EnterpriseSessions.DesktopOrigin origin){
        if(!old.owner().enterpriseId().equals(origin.enterpriseId())||store.jdbc().queryForList(
            "select task_id from enterprise_ai_desktop_task_owner where task_id=?::uuid and actor_id=?",old.owner().taskId(),origin.userId()).size()!=1)
            throw new EnterpriseException("NOT_FOUND",404,"原请求登记不存在");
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
