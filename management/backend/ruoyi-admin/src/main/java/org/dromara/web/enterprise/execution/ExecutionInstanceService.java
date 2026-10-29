package org.dromara.web.enterprise.execution;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import java.security.SecureRandom;
import java.time.Instant;
import java.util.*;

/** Real Desktop-source challenge ownership. Key possession alone never qualifies a runtime or permits dispatch. */
@Service
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class ExecutionInstanceService {
    private final EnterpriseStore store;
    private final EnterpriseSessions sessions;
    private final SecureRandom random=new SecureRandom();
    public ExecutionInstanceService(EnterpriseStore store,EnterpriseSessions sessions){this.store=store;this.sessions=sessions;}

    /** A repeated request preserves the original nonce, instance and deadline, including after expiry or consumption. */
    public Map<String,Object> challenge(String requestId,String publicKey) {
        requestId=AiJson.uuid(requestId).toString();String fingerprint=ExecutionProof.fingerprint(publicKey);
        var origin=live();String fixedRequest=requestId;
        return store.tx(()-> {
            var current=commit(origin);
            var previous=store.jdbc().queryForList("select * from enterprise_ai_execution_challenge where session_ref=?::uuid and request_id=?::uuid",current.reference(),fixedRequest);
            if(!previous.isEmpty()) {
                if(!publicKey.equals(previous.getFirst().get("public_key"))) throw new EnterpriseException("INSTANCE_CHALLENGE_CONFLICT",409,"原挑战已固定另一公钥");
                return challengeView(previous.getFirst(),current);
            }
            Integer count=store.jdbc().queryForObject("select count(*) from enterprise_ai_execution_challenge where session_ref=?::uuid and consumed_at is null and expires_at>clock_timestamp()",Integer.class,current.reference());
            if(count!=null && count>=8) throw new EnterpriseException("INSTANCE_CHALLENGE_LIMIT",429,"待确认执行实例挑战过多");
            String id=UUID.randomUUID().toString(),instance=UUID.randomUUID().toString();byte[] nonce=new byte[32];random.nextBytes(nonce);
            store.jdbc().update("""
                with moment as materialized (select clock_timestamp() now)
                insert into enterprise_ai_execution_challenge(id,session_ref,request_id,execution_instance_id,public_key,key_fingerprint,nonce,issued_at,expires_at)
                select ?::uuid,?::uuid,?::uuid,?::uuid,?,?,?,now,least(now+interval '60 seconds',?::timestamptz) from moment
                """,id,current.reference(),fixedRequest,instance,publicKey,fingerprint,HexFormat.of().formatHex(nonce),java.sql.Timestamp.from(current.expiresAt()));
            return challengeView(challengeRow(id),current);
        });
    }

    /** Signature verification, original authority recheck, challenge consumption and proof registration commit together. */
    public Map<String,Object> register(String challengeId,String signature) {
        challengeId=AiJson.uuid(challengeId).toString();var origin=live();String id=challengeId;
        return store.tx(()-> {
            var current=commit(origin);var row=challengeRow(id);
            if(!current.reference().equals(row.get("session_ref").toString())) throw missing();
            if(row.get("consumed_at")!=null) throw new EnterpriseException("INSTANCE_PROOF_REPLAYED",409,"执行实例挑战已经消费，请核对原登记");
            Map<String,Object> view=challengeView(row,current);
            ExecutionProof.verify(row.get("public_key").toString(),payload(view),signature);
            if(store.jdbc().update("update enterprise_ai_execution_challenge set consumed_at=clock_timestamp() where id=?::uuid and consumed_at is null and expires_at>clock_timestamp()",id)!=1) throw unavailable();
            store.jdbc().update("""
                insert into enterprise_ai_execution_instance(id,challenge_id,session_ref,public_key,key_fingerprint,registered_at,expires_at)
                select execution_instance_id,id,session_ref,public_key,key_fingerprint,consumed_at,?::timestamptz from enterprise_ai_execution_challenge where id=?::uuid
                """,java.sql.Timestamp.from(current.expiresAt()),id);
            return instanceView(instanceRow(row.get("execution_instance_id").toString(),current.reference()),current);
        });
    }
    /** Lost registration acknowledgement is recovered by reading the original instance, never replaying its signature. */
    public Map<String,Object> get(String instanceId) {
        instanceId=AiJson.uuid(instanceId).toString();var origin=live();String id=instanceId;
        return store.tx(()-> {var current=commit(origin);return instanceView(instanceRow(id,current.reference()),current);});
    }
    /** Necessary identity check for future task commits; the caller still needs real execution qualification and permission. */
    public void requireCurrentProofCommit(long actor,long authVersion,String sessionRef,String instanceId) {
        requireCurrentProofOriginCommit(actor,authVersion,sessionRef,instanceId);
    }
    /** Read-only proof observation; a later proof or business commit must still use the locked check. */
    public void readCurrentProofCommit(long actor,long authVersion,String sessionRef,String instanceId) {
        if(!TransactionSynchronizationManager.isActualTransactionActive()) throw new IllegalStateException("Execution proof requires a short transaction");
        var current=sessions.readDesktopOriginCommit(actor,authVersion,sessionRef);
        instanceRow(AiJson.uuid(instanceId).toString(),current.reference());
    }
    /** Fresh locked origin and exact proof check; returned data is only for the caller's current transaction. */
    EnterpriseSessions.DesktopOrigin requireCurrentProofOriginCommit(long actor,long authVersion,String sessionRef,String instanceId) {
        if(!TransactionSynchronizationManager.isActualTransactionActive()) throw new IllegalStateException("Execution proof requires a short transaction");
        var current=sessions.requireDesktopOriginCommit(actor,authVersion,sessionRef);instanceRow(AiJson.uuid(instanceId).toString(),current.reference());
        return current;
    }
    private EnterpriseSessions.DesktopOrigin live() {
        var actor=sessions.requireDesktop();return sessions.requireDesktopOrigin(actor.userId(),actor.authVersion(),sessions.desktopOriginReference());
    }
    private EnterpriseSessions.DesktopOrigin commit(EnterpriseSessions.DesktopOrigin origin) {
        return sessions.requireDesktopOriginCommit(origin.userId(),origin.authVersion(),origin.reference());
    }
    private Map<String,Object> challengeRow(String id) {
        var rows=store.jdbc().queryForList("select * from enterprise_ai_execution_challenge where id=?::uuid for update",id);if(rows.size()!=1)throw missing();return rows.getFirst();
    }
    private Map<String,Object> instanceRow(String id,String source) {
        var rows=store.jdbc().queryForList("select * from enterprise_ai_execution_instance where id=?::uuid and session_ref=?::uuid and expires_at>clock_timestamp()",id,source);
        if(rows.size()!=1)throw missing();return rows.getFirst();
    }
    private Map<String,Object> challengeView(Map<String,Object> row,EnterpriseSessions.DesktopOrigin origin) {
        Map<String,Object> out=new LinkedHashMap<>();out.put("schemaVersion",1);out.put("profile",ExecutionProof.PROFILE);out.put("method","POST");out.put("path",ExecutionProof.PATH);
        out.put("challengeId",row.get("id").toString());out.put("requestId",row.get("request_id").toString());out.put("executionInstanceId",row.get("execution_instance_id").toString());
        out.put("sessionRef",origin.reference());out.put("enterpriseId",origin.enterpriseId());out.put("keyFingerprint",row.get("key_fingerprint"));out.put("nonce",row.get("nonce"));
        out.put("issuedAt",EnterpriseStore.instant(row.get("issued_at")).toString());out.put("expiresAt",EnterpriseStore.instant(row.get("expires_at")).toString());out.put("bodyHash",ExecutionProof.bodyHash(row.get("id").toString()));return out;
    }
    private static byte[] payload(Map<String,Object> view) {
        return ExecutionProof.payload(view.get("challengeId").toString(),view.get("requestId").toString(),view.get("executionInstanceId").toString(),view.get("sessionRef").toString(),view.get("enterpriseId").toString(),view.get("keyFingerprint").toString(),view.get("nonce").toString(),view.get("issuedAt").toString(),view.get("expiresAt").toString());
    }
    private Map<String,Object> instanceView(Map<String,Object> row,EnterpriseSessions.DesktopOrigin origin) {
        return Map.of("schemaVersion",1,"executionInstanceId",row.get("id").toString(),"sessionRef",origin.reference(),"enterpriseId",origin.enterpriseId(),"keyFingerprint",row.get("key_fingerprint"),"registeredAt",EnterpriseStore.instant(row.get("registered_at")).toString(),"expiresAt",EnterpriseStore.instant(row.get("expires_at")).toString(),"proofStatus","VERIFIED","runtimeQualified",false);
    }
    private static EnterpriseException missing(){return new EnterpriseException("INSTANCE_PROOF_NOT_FOUND",404,"原执行实例或挑战无法核对");}
    private static EnterpriseException unavailable(){return new EnterpriseException("INSTANCE_CHALLENGE_EXPIRED",409,"执行实例挑战已到期");}
}
