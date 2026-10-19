package org.dromara.web.enterprise.execution;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.gateway.*;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import java.security.SecureRandom;
import java.sql.Timestamp;
import java.util.*;
import java.util.function.Supplier;
import org.springframework.transaction.TransactionException;
import static org.dromara.web.enterprise.execution.DesktopCredentialCleanupProof.*;

/** Signed cleanup of a fixed original credential. Qualification/lease loss never creates new material rights or blocks enterprise revocation. */
@Service
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class DesktopCredentialCleanupService {
    private record Live(EnterpriseActor actor,EnterpriseSessions.DesktopOrigin origin) { }
    private final EnterpriseStore store;private final EnterpriseSessions sessions;private final ExecutionInstanceService instances;
    private final ObjectProvider<NativeCredentialRuntime> runtimes;private final SecureRandom random=new SecureRandom();
    public DesktopCredentialCleanupService(EnterpriseStore store,EnterpriseSessions sessions,ExecutionInstanceService instances,ObjectProvider<NativeCredentialRuntime> runtimes) {
        this.store=store;this.sessions=sessions;this.instances=instances;this.runtimes=runtimes;
    }
    public Map<String,Object> challenge(Intent raw) {
        var input=normalize(raw);String hash=bodyHash(input);var live=live();
        return tx(()->{
            var origin=commit(live);var proof=proof(origin,input.executionInstanceId());task(input.taskId(),origin.userId());
            var old=store.jdbc().queryForList("select * from enterprise_ai_credential_cleanup_challenge where operation_id=?::uuid for update",input.operationId());
            if(!old.isEmpty()){matches(old.getFirst(),input,origin,hash);return challengeView(old.getFirst(),origin,proof);}
            int count=Objects.requireNonNull(store.jdbc().queryForObject("select count(*) from enterprise_ai_credential_cleanup_challenge where session_ref=?::uuid and consumed_at is null and expires_at>clock_timestamp()",Integer.class,origin.reference()));
            if(count>=8)throw new EnterpriseException("CREDENTIAL_CLEANUP_CHALLENGE_LIMIT",429,"待确认清理请求过多");
            String id=UUID.randomUUID().toString();byte[] nonce=new byte[32];random.nextBytes(nonce);
            store.jdbc().update("""
                with moment as materialized(select clock_timestamp() now)
                insert into enterprise_ai_credential_cleanup_challenge(id,operation_id,task_id,session_ref,execution_instance_id,actor_id,credential_operation_id,intent,body_hash,nonce,issued_at,expires_at)
                select ?::uuid,?::uuid,?::uuid,?::uuid,?::uuid,?,?::uuid,?::jsonb,?,?,now,least(now+interval '60 seconds',?::timestamptz,?::timestamptz) from moment
                """,id,input.operationId(),input.taskId(),origin.reference(),input.executionInstanceId(),origin.userId(),input.credentialOperationId(),canonical(input),hash,HexFormat.of().formatHex(nonce),Timestamp.from(origin.expiresAt()),proof.get("expires_at"));
            return challengeView(challengeRow(id),origin,proof);
        });
    }
    /** Signature consumption, original target resolution, enterprise revocation and receipt commit atomically before external cleanup. */
    public Map<String,Object> revoke(Intent raw,String challengeId,String signature) {
        var input=normalize(raw);String id=AiJson.uuid(challengeId).toString(),hash=bodyHash(input);var live=live();
        String credential=tx(()->{
            var origin=commit(live);var proof=proof(origin,input.executionInstanceId());task(input.taskId(),origin.userId());
            var challenge=challengeRow(id);matches(challenge,input,origin,hash);
            if(challenge.get("consumed_at")!=null)throw new EnterpriseException("CREDENTIAL_CLEANUP_SIGNATURE_REPLAYED",409,"清理签名已消费，请查询原操作");
            ExecutionProof.verify(proof.get("public_key").toString(),payload(challengeView(challenge,origin,proof)),signature);
            if(store.jdbc().update("update enterprise_ai_credential_cleanup_challenge set consumed_at=clock_timestamp() where id=?::uuid and consumed_at is null and expires_at>clock_timestamp()",id)!=1)
                throw new EnterpriseException("CREDENTIAL_CLEANUP_CHALLENGE_EXPIRED",409,"清理挑战已到期");
            var sources=store.jdbc().queryForList("select credential_id,delivery_id from enterprise_ai_credential_control_receipt where operation_id=?::uuid and task_id=?::uuid and state='ACCEPTED'",input.credentialOperationId(),input.taskId());
            String target=null,delivery=null;
            if(sources.size()==1){var source=sources.getFirst();target=source.get("credential_id").toString();delivery=source.get("delivery_id").toString();new GatewayCredentialRevocationService(store).revokeCommit(target,delivery);}
            store.jdbc().update("insert into enterprise_ai_credential_cleanup_receipt(operation_id,task_id,state,error_code,http_status,credential_id,delivery_id) values(?::uuid,?::uuid,?,?,?,?::uuid,?::uuid)",
                input.operationId(),input.taskId(),target==null?"REJECTED":"ACCEPTED",target==null?"CREDENTIAL_SOURCE_UNAVAILABLE":null,target==null?410:200,
                target==null?null:UUID.fromString(target),delivery==null?null:UUID.fromString(delivery));
            var result=receipt(input.operationId(),origin.userId(),origin.enterpriseId());
            store.audit(live.actor(),target==null?"REJECT_DESKTOP_CREDENTIAL_CLEANUP":"REVOKE_DESKTOP_CREDENTIAL","AI_TASK",input.taskId(),null,DesktopCredentialAuditMetadata.from(result),"原凭据清理，不授领取、运行或派发资格");
            return target;
        });
        if(credential!=null)try{
            var runtime=runtimes.getIfUnique();if(runtime!=null){var coordinator=runtime.coordinator();coordinator.revoke(credential);coordinator.reconcile(credential);}
        }catch(RuntimeException pending){/* Committed revocation remains; unavailable native/Redis cleanup must stay pending. */}
        var result=operation(input.operationId());
        if(credential==null)throw new EnterpriseException("CREDENTIAL_SOURCE_UNAVAILABLE",410,"原清理目标不可核对，可查询原操作",Map.of("operationId",input.operationId()));
        return result;
    }
    /** Historical metadata only. A new legal owner session can query it but cannot replay the original signed command. */
    public Map<String,Object> operation(String operationId) {
        String id=AiJson.uuid(operationId).toString();var live=live();
        return tx(()->{var origin=commit(live);return receipt(id,origin.userId(),origin.enterpriseId());});
    }
    private <T>T tx(Supplier<T> work){
        try{return store.tx(work);}catch(TransactionException failure){
            throw new EnterpriseException("SERVICE_UNAVAILABLE",503,"清理提交状态暂时无法核验，请查询原操作");
        }
    }
    private Live live(){var actor=sessions.requireDesktop();return new Live(actor,sessions.requireDesktopOrigin(actor.userId(),actor.authVersion(),sessions.desktopOriginReference()));}
    private EnterpriseSessions.DesktopOrigin commit(Live live){store.lockInstance();return sessions.requireDesktopOriginCommit(live.actor().userId(),live.actor().authVersion(),live.origin().reference());}
    private Map<String,Object> proof(EnterpriseSessions.DesktopOrigin origin,String id){instances.requireCurrentProofCommit(origin.userId(),origin.authVersion(),origin.reference(),id);return store.jdbc().queryForMap("select * from enterprise_ai_execution_instance where id=?::uuid and session_ref=?::uuid",id,origin.reference());}
    private void task(String id,long actor){if(store.jdbc().queryForList("select t.id from enterprise_ai_task t join enterprise_ai_desktop_task_owner o on o.task_id=t.id where t.id=?::uuid and o.actor_id=? for update of t",id,actor).size()!=1)throw missing();}
    private Map<String,Object> challengeRow(String id){var rows=store.jdbc().queryForList("select * from enterprise_ai_credential_cleanup_challenge where id=?::uuid for update",id);if(rows.size()!=1)throw missing();return rows.getFirst();}
    private void matches(Map<String,Object> row,Intent input,EnterpriseSessions.DesktopOrigin origin,String hash){
        if(EnterpriseStore.number(row.get("actor_id"))!=origin.userId())throw missing();
        if(!origin.reference().equals(row.get("session_ref").toString())||!input.executionInstanceId().equals(row.get("execution_instance_id").toString())||!input.operationId().equals(row.get("operation_id").toString())||!hash.equals(row.get("body_hash")))throw new EnterpriseException("CREDENTIAL_CLEANUP_CONFLICT",409,"原清理意图不可更换");
    }
    private Map<String,Object> challengeView(Map<String,Object> row,EnterpriseSessions.DesktopOrigin origin,Map<String,Object> proof){
        Map<String,Object> out=new LinkedHashMap<>();out.put("schemaVersion",1);out.put("profile",PROFILE);out.put("method","POST");out.put("path",path(row.get("task_id").toString()));
        for(String field:List.of("id","operation_id","task_id","credential_operation_id","session_ref","execution_instance_id","body_hash","nonce"))out.put(switch(field){case "id"->"challengeId";case "operation_id"->"operationId";case "task_id"->"taskId";case "credential_operation_id"->"credentialOperationId";case "session_ref"->"sessionRef";case "execution_instance_id"->"executionInstanceId";case "body_hash"->"bodyHash";default->field;},row.get(field).toString());
        out.put("enterpriseId",origin.enterpriseId());out.put("keyFingerprint",proof.get("key_fingerprint"));out.put("issuedAt",EnterpriseStore.instant(row.get("issued_at")).toString());out.put("expiresAt",EnterpriseStore.instant(row.get("expires_at")).toString());return out;
    }
    private static byte[] payload(Map<String,Object> c){return DesktopCredentialCleanupProof.payload(c.get("taskId").toString(),c.get("bodyHash").toString(),c.get("nonce").toString(),c.get("issuedAt").toString(),c.get("expiresAt").toString(),c.get("enterpriseId").toString(),c.get("sessionRef").toString(),c.get("executionInstanceId").toString(),c.get("keyFingerprint").toString(),c.get("challengeId").toString(),c.get("operationId").toString());}
    private Map<String,Object> receipt(String operation,long actor,String enterprise){
        var rows=store.jdbc().queryForList("select r.*,c.session_ref,c.execution_instance_id,c.credential_operation_id,c.body_hash from enterprise_ai_credential_cleanup_receipt r join enterprise_ai_credential_cleanup_challenge c using(operation_id) join enterprise_ai_desktop_task_owner o on o.task_id=r.task_id where r.operation_id=?::uuid and o.actor_id=?",operation,actor);
        if(rows.size()!=1)throw missing();var row=rows.getFirst();Map<String,Object> out=new LinkedHashMap<>();out.put("schemaVersion",1);out.put("profile",PROFILE);out.put("operationId",operation);out.put("enterpriseId",enterprise);
        for(String field:List.of("task_id","session_ref","execution_instance_id","credential_operation_id","body_hash"))out.put(switch(field){case "task_id"->"taskId";case "session_ref"->"sessionRef";case "execution_instance_id"->"executionInstanceId";case "credential_operation_id"->"credentialOperationId";default->"bodyHash";},row.get(field).toString());
        out.put("state",row.get("state"));out.put("errorCode",row.get("error_code"));out.put("httpStatus",row.get("http_status"));out.put("createdAt",EnterpriseStore.instant(row.get("created_at")).toString());out.put("executionAuthorized",false);
        if("ACCEPTED".equals(row.get("state"))){var c=store.jdbc().queryForMap("select state,version,cleanup_state from enterprise_ai_native_credential where id=?::uuid",row.get("credential_id").toString());out.put("credential",Map.of("id",row.get("credential_id").toString(),"deliveryId",row.get("delivery_id").toString(),"state",c.get("state"),"version",c.get("version").toString(),"cleanupState",c.get("cleanup_state")));}
        return out;
    }
    private static EnterpriseException missing(){return new EnterpriseException("TASK_NOT_FOUND",404,"本人任务或原清理操作无法核对");}
}
