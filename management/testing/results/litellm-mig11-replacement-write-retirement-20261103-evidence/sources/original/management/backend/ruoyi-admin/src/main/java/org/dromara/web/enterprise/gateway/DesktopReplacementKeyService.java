package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.execution.*;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.*;
import java.security.SecureRandom;
import java.sql.Timestamp;
import java.util.*;
import static org.dromara.web.enterprise.execution.DesktopReplacementKeyProof.*;

/** Signed candidate issue/claim owner. The original receipt grants one action, never adoption or another generation. */
@Service
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class DesktopReplacementKeyService {
    private record Live(EnterpriseActor actor,EnterpriseSessions.DesktopOrigin origin){ }
    private record Accepted(Intent intent,Live live,Map<String,Object> source,NativeCredentialRuntime runtime){ }
    private final EnterpriseStore store;private final EnterpriseSessions sessions;private final ExecutionInstanceService instances;
    private final ObjectProvider<NativeBusinessRequestAuthority> authorities;private final ObjectProvider<NativeCredentialRuntime> runtimes;
    private final SecureRandom random=new SecureRandom();
    public DesktopReplacementKeyService(EnterpriseStore store,EnterpriseSessions sessions,ExecutionInstanceService instances,
        ObjectProvider<NativeBusinessRequestAuthority> authorities,ObjectProvider<NativeCredentialRuntime> runtimes){
        this.store=store;this.sessions=sessions;this.instances=instances;this.authorities=authorities;this.runtimes=runtimes;
    }
    public Map<String,Object> challenge(Intent raw){var input=normalize(raw);var live=live();return store.tx(()->{
        var origin=commit(live);var proof=proof(origin,input.executionInstanceId());owned(input.taskId(),origin.userId());
        var old=store.jdbc().queryForList("select * from enterprise_ai_replacement_key_challenge where operation_id=?::uuid for update",input.operationId());
        if(!old.isEmpty()){matches(old.getFirst(),input,origin);return challengeView(old.getFirst(),origin,proof);}
        for(String table:List.of("enterprise_ai_task_create_challenge","enterprise_ai_generation_challenge","enterprise_ai_credential_challenge",
            "enterprise_ai_credential_cleanup_challenge","enterprise_ai_generation_lifecycle_challenge","enterprise_ai_generation_closure_challenge","enterprise_ai_credential_replacement_challenge"))
            if(Boolean.TRUE.equals(store.jdbc().queryForObject("select exists(select 1 from "+table+" where operation_id=?::uuid)",Boolean.class,input.operationId())))throw conflict();
        if(Boolean.TRUE.equals(store.jdbc().queryForObject("select exists(select 1 from enterprise_ai_operation where id=?::uuid)",Boolean.class,input.operationId())))throw conflict();
        if(Objects.requireNonNull(store.jdbc().queryForObject("select count(*) from enterprise_ai_replacement_key_challenge where session_ref=?::uuid and consumed_at is null and expires_at>clock_timestamp()",Integer.class,origin.reference()))>=8)
            throw new EnterpriseException("REPLACEMENT_KEY_CHALLENGE_LIMIT",429,"待确认候选 Key 请求过多");
        String id=UUID.randomUUID().toString();byte[] nonce=new byte[32];random.nextBytes(nonce);
        store.jdbc().update("""
            with moment as materialized(select clock_timestamp() now)
            insert into enterprise_ai_replacement_key_challenge(id,operation_id,task_id,generation,replacement_operation_id,session_ref,execution_instance_id,actor_id,action,intent,body_hash,nonce,issued_at,expires_at)
            select ?::uuid,?::uuid,?::uuid,?,?::uuid,?::uuid,?::uuid,?,?,?::jsonb,?,?,now,least(now+interval '60 seconds',?::timestamptz,?::timestamptz) from moment
            """,id,input.operationId(),input.taskId(),AiJson.version(input.generation(),false),input.replacementOperationId(),origin.reference(),input.executionInstanceId(),origin.userId(),input.action(),canonical(input),bodyHash(input),HexFormat.of().formatHex(nonce),Timestamp.from(origin.expiresAt()),proof.get("expires_at"));
        return challengeView(challengeRow(id),origin,proof);
    });}
    /** Authorization commits before the single native create opportunity. Uncertain sends can only be queried. */
    public Map<String,Object> issue(Intent raw,String challengeId,String signature){var input=normalize(raw);if(!"ISSUE".equals(input.action()))throw AiJson.invalid();
        var accepted=authorize(input,challengeId,signature);scoped(accepted).execute(accepted.source().get("credential_id").toString());return operation(input.operationId());}
    /** Only this signature consumer can receive the temporary original material; reads never redeliver it. */
    public void claim(Intent raw,String challengeId,String signature,LiteLlmAdminAdapter.KeyConsumer recipient){var input=normalize(raw);if(!"CLAIM".equals(input.action())||recipient==null)throw AiJson.invalid();
        var accepted=authorize(input,challengeId,signature);scoped(accepted).claim(accepted.source().get("delivery_id").toString(),accepted.live().origin().reference(),input.executionInstanceId(),recipient);}
    public Map<String,Object> operation(String operation){String id=AiJson.uuid(operation).toString();var live=live();return store.tx(()->receipt(id,commit(live)));}
    private Accepted authorize(Intent input,String challengeId,String signature){String id=AiJson.uuid(challengeId).toString();var live=live();
        var accepted=store.tx(()->{
            var origin=commit(live);var proof=proof(origin,input.executionInstanceId());var task=owned(input.taskId(),origin.userId());var c=challengeRow(id);matches(c,input,origin);
            if(c.get("consumed_at")!=null)throw new EnterpriseException("REPLACEMENT_KEY_SIGNATURE_REPLAYED",409,"候选 Key 签名已消费，请查询原操作");
            ExecutionProof.verify(proof.get("public_key").toString(),payload(challengeView(c,origin,proof)),signature);
            if(store.jdbc().update("update enterprise_ai_replacement_key_challenge set consumed_at=clock_timestamp() where id=?::uuid and consumed_at is null and expires_at>clock_timestamp()",id)!=1)
                throw new EnterpriseException("REPLACEMENT_KEY_CHALLENGE_EXPIRED",409,"候选 Key 挑战已到期");
            Map<String,Object> source=null;NativeCredentialRuntime runtime=null;EnterpriseException denial=null;
            try{
                source=requireSource(input,live,true);runtime=runtimes.getIfUnique();if(runtime==null)throw new EnterpriseException("REPLACEMENT_KEY_RUNTIME_UNAVAILABLE",503,"候选 Key 原生运行配置尚未就绪");runtime.coordinator();
                if(Boolean.TRUE.equals(store.jdbc().queryForObject("select exists(select 1 from enterprise_ai_replacement_key_receipt where replacement_operation_id=?::uuid and action=? and state='ACCEPTED')",Boolean.class,input.replacementOperationId(),input.action())))throw denied("REPLACEMENT_KEY_OPERATION_EXISTS");
                recheck(input,live);
            }catch(EnterpriseException failure){if(failure.status()==401)throw failure;denial=failure;}
            store.jdbc().update("""
                insert into enterprise_ai_replacement_key_receipt(operation_id,action,state,error_code,http_status,task_version,replacement_operation_id,credential_id,delivery_id)
                values(?::uuid,?,?,?,?,?,?::uuid,?::uuid,?::uuid)
                """,input.operationId(),input.action(),denial==null?"ACCEPTED":"REJECTED",denial==null?null:denial.code(),denial==null?200:denial.status(),task.get("version"),
                denial==null?input.replacementOperationId():null,denial==null?source.get("credential_id").toString():null,denial==null?source.get("delivery_id").toString():null);
            var result=receipt(input.operationId(),origin);store.audit(live.actor(),denial==null?"AUTHORIZE_DESKTOP_REPLACEMENT_KEY":"REJECT_DESKTOP_REPLACEMENT_KEY","AI_TASK",input.taskId(),null,DesktopCredentialAuditMetadata.from(result),"候选 Key 单次签发或领取授权；不证明 Main 采用或撤旧");
            return denial==null?new Accepted(input,live,source,runtime):null;
        });
        if(accepted==null){var result=operation(input.operationId());throw new EnterpriseException(result.get("errorCode").toString(),((Number)result.get("httpStatus")).intValue(),"候选 Key 请求已拒绝，请查询原操作",Map.of("operationId",input.operationId()));}
        return accepted;
    }
    private GatewayCredentialService scoped(Accepted a){return a.runtime().coordinator().withReplacementAuthority(a.intent().operationId(),()->{requireSource(a.intent(),a.live(),false);recheck(a.intent(),a.live());});}
    private void recheck(Intent input,Live live){TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization(){@Override public void beforeCommit(boolean readOnly){requireSource(input,live,false);}});}
    private Map<String,Object> requireSource(Intent input,Live live,boolean initial){
        var origin=commit(live);proof(origin,input.executionInstanceId());var task=owned(input.taskId(),origin.userId());
        if(!input.expectedVersion().equals(task.get("version").toString()))throw denied("TASK_VERSION_CONFLICT");
        var rows=store.jdbc().queryForList("""
            select r.*,c.session_ref,c.execution_instance_id from enterprise_ai_credential_replacement_receipt r
            join enterprise_ai_credential_replacement_challenge c using(operation_id)
            where r.operation_id=?::uuid and r.state='ACCEPTED' and c.task_id=?::uuid and c.generation=?
            """,input.replacementOperationId(),input.taskId(),AiJson.version(input.generation(),false));
        if(rows.size()!=1)throw denied("REPLACEMENT_KEY_SOURCE_UNAVAILABLE");var source=rows.getFirst();
        if(!origin.reference().equals(source.get("session_ref").toString())||!input.executionInstanceId().equals(source.get("execution_instance_id").toString()))throw denied("REPLACEMENT_KEY_OWNER_CONFLICT");
        long sequence=AiJson.version(input.expectedLeaseSequence(),false);if(EnterpriseStore.number(source.get("lease_sequence_after"))!=sequence)throw denied("REPLACEMENT_KEY_SOURCE_UNAVAILABLE");
        var authority=authorities.getIfUnique();if(authority==null)throw new EnterpriseException("REPLACEMENT_KEY_RUNTIME_UNAVAILABLE",503,"候选 Key 业务来源尚未就绪");
        authority.requireReplacementSourceCommit(source.get("replaces_credential_id").toString(),sequence);
        if(!Boolean.TRUE.equals(store.jdbc().queryForObject("select enterprise_ai_native_replacement_source_is_current(?::uuid)",Boolean.class,source.get("credential_id").toString())))throw denied("REPLACEMENT_KEY_SOURCE_UNAVAILABLE");
        if(initial){String id=source.get("credential_id").toString();
            if("ISSUE".equals(input.action())){if(!"ISSUING".equals(store.jdbc().queryForObject("select state from enterprise_ai_native_credential where id=?::uuid",String.class,id)))throw denied("REPLACEMENT_KEY_SOURCE_UNAVAILABLE");}
            else if(!Boolean.TRUE.equals(store.jdbc().queryForObject("select exists(select 1 from enterprise_ai_native_credential c join enterprise_ai_native_delivery d on d.id=c.delivery_id and d.credential_id=c.id where c.id=?::uuid and c.state='ACTIVE' and c.cleanup_state='NOT_REQUESTED' and c.native_expires_at>clock_timestamp() and d.state='AVAILABLE' and d.expires_at>clock_timestamp())",Boolean.class,id)))throw denied("REPLACEMENT_KEY_SOURCE_UNAVAILABLE");
        }
        return source;
    }
    private Map<String,Object> receipt(String id,EnterpriseSessions.DesktopOrigin origin){var rows=store.jdbc().queryForList("""
        select r.*,c.task_id,c.generation,c.session_ref,c.execution_instance_id,c.body_hash,c.replacement_operation_id requested_replacement,c.intent->>'expectedVersion' expected_version,c.intent->>'expectedLeaseSequence' expected_sequence
        from enterprise_ai_replacement_key_receipt r join enterprise_ai_replacement_key_challenge c using(operation_id)
        join enterprise_ai_desktop_task_owner o on o.task_id=c.task_id where r.operation_id=?::uuid and o.actor_id=?
        """,id,origin.userId());if(rows.size()!=1)throw missing();var row=rows.getFirst();var out=new LinkedHashMap<String,Object>();
        out.put("schemaVersion",1);out.put("profile",profile(row.get("action").toString()));out.put("operationId",id);out.put("enterpriseId",origin.enterpriseId());out.put("action",row.get("action"));
        for(String key:List.of("task_id","generation","session_ref","execution_instance_id","body_hash","requested_replacement","expected_version","expected_sequence","task_version"))out.put(switch(key){case "task_id"->"taskId";case "session_ref"->"sessionRef";case "execution_instance_id"->"executionInstanceId";case "body_hash"->"bodyHash";case "requested_replacement"->"replacementOperationId";case "expected_version"->"expectedVersion";case "expected_sequence"->"expectedLeaseSequence";case "task_version"->"version";default->key;},row.get(key).toString());
        out.put("state",row.get("state"));out.put("errorCode",row.get("error_code"));out.put("httpStatus",row.get("http_status"));out.put("createdAt",EnterpriseStore.instant(row.get("created_at")).toString());
        out.put("executionAuthorized",false);out.put("adoptionState","UNCONFIRMED");out.put("oldKeyRevocationState","NOT_REQUESTED");
        if("ACCEPTED".equals(row.get("state"))){var c=store.jdbc().queryForMap("select state,version,cleanup_state from enterprise_ai_native_credential where id=?::uuid",row.get("credential_id").toString());out.put("credential",Map.of("id",row.get("credential_id").toString(),"deliveryId",row.get("delivery_id").toString(),"state",c.get("state"),"version",c.get("version").toString(),"cleanupState",c.get("cleanup_state")));}
        return out;
    }
    private Live live(){var actor=sessions.requireDesktop();return new Live(actor,sessions.requireDesktopOrigin(actor.userId(),actor.authVersion(),sessions.desktopOriginReference()));}
    private EnterpriseSessions.DesktopOrigin commit(Live live){return sessions.requireDesktopOriginCommit(live.actor().userId(),live.actor().authVersion(),live.origin().reference());}
    private Map<String,Object> proof(EnterpriseSessions.DesktopOrigin origin,String id){instances.requireCurrentProofCommit(origin.userId(),origin.authVersion(),origin.reference(),id);return store.jdbc().queryForMap("select * from enterprise_ai_execution_instance where id=?::uuid and session_ref=?::uuid",id,origin.reference());}
    private Map<String,Object> owned(String id,long actor){var rows=store.jdbc().queryForList("select t.* from enterprise_ai_task t join enterprise_ai_desktop_task_owner o on o.task_id=t.id where t.id=?::uuid and o.actor_id=? for update of t",id,actor);if(rows.size()!=1)throw missing();return rows.getFirst();}
    private Map<String,Object> challengeRow(String id){var rows=store.jdbc().queryForList("select * from enterprise_ai_replacement_key_challenge where id=?::uuid for update",id);if(rows.size()!=1)throw missing();return rows.getFirst();}
    private void matches(Map<String,Object> c,Intent input,EnterpriseSessions.DesktopOrigin origin){if(EnterpriseStore.number(c.get("actor_id"))!=origin.userId())throw missing();if(!origin.reference().equals(c.get("session_ref").toString())||!input.executionInstanceId().equals(c.get("execution_instance_id").toString())||!input.operationId().equals(c.get("operation_id").toString())||!bodyHash(input).equals(c.get("body_hash")))throw conflict();}
    private Map<String,Object> challengeView(Map<String,Object> c,EnterpriseSessions.DesktopOrigin origin,Map<String,Object> proof){var out=new LinkedHashMap<String,Object>();String action=c.get("action").toString();out.put("schemaVersion",1);out.put("profile",profile(action));out.put("method","POST");out.put("path",path(c.get("task_id").toString(),c.get("generation").toString(),action));out.put("action",action);
        out.put("challengeId",c.get("id").toString());out.put("operationId",c.get("operation_id").toString());out.put("taskId",c.get("task_id").toString());out.put("generation",c.get("generation").toString());out.put("enterpriseId",origin.enterpriseId());out.put("sessionRef",origin.reference());out.put("executionInstanceId",c.get("execution_instance_id").toString());out.put("keyFingerprint",proof.get("key_fingerprint"));out.put("bodyHash",c.get("body_hash"));out.put("nonce",c.get("nonce"));out.put("issuedAt",EnterpriseStore.instant(c.get("issued_at")).toString());out.put("expiresAt",EnterpriseStore.instant(c.get("expires_at")).toString());return out;}
    private static byte[] payload(Map<String,Object> c){return DesktopReplacementKeyProof.payload(c.get("action").toString(),c.get("taskId").toString(),c.get("generation").toString(),c.get("bodyHash").toString(),c.get("nonce").toString(),c.get("issuedAt").toString(),c.get("expiresAt").toString(),c.get("enterpriseId").toString(),c.get("sessionRef").toString(),c.get("executionInstanceId").toString(),c.get("keyFingerprint").toString(),c.get("challengeId").toString(),c.get("operationId").toString());}
    private static EnterpriseException denied(String code){return new EnterpriseException(code,409,"候选 Key 的原执行来源或单次操作无法核对");}
    private static EnterpriseException missing(){return new EnterpriseException("TASK_NOT_FOUND",404,"本人任务或候选 Key 操作无法核对");}
    private static EnterpriseException conflict(){return new EnterpriseException("REPLACEMENT_KEY_CONTROL_CONFLICT",409,"候选 Key 原操作意图不可更换");}
}
