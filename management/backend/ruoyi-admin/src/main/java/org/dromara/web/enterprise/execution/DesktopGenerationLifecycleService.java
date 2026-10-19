package org.dromara.web.enterprise.execution;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import java.security.SecureRandom;
import java.sql.Timestamp;
import java.util.*;
import static org.dromara.web.enterprise.execution.DesktopGenerationLifecycleProof.*;

/** Durable generation denial. Original task/generation, unresolved sends and cumulative limits remain occupied. */
@Service
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class DesktopGenerationLifecycleService {
    private record Live(EnterpriseActor actor,EnterpriseSessions.DesktopOrigin origin){ }
    private final EnterpriseStore store;private final EnterpriseSessions sessions;private final ExecutionInstanceService instances;
    private final SecureRandom random=new SecureRandom();
    public DesktopGenerationLifecycleService(EnterpriseStore store,EnterpriseSessions sessions,ExecutionInstanceService instances){this.store=store;this.sessions=sessions;this.instances=instances;}
    /** Stop remains available after model permission is withdrawn; a current business owner and proof are still required. */
    public Map<String,Object> challenge(Intent raw){Intent input=normalize(raw);var live=live();return store.tx(()->{
        var origin=commit(live);var proof=proof(origin,input.executionInstanceId());owned(input.taskId(),origin.userId());
        var old=store.jdbc().queryForList("select * from enterprise_ai_generation_lifecycle_challenge where operation_id=?::uuid for update",input.operationId());
        if(!old.isEmpty()){matches(old.getFirst(),input,origin);return challengeView(old.getFirst(),origin,proof);}
        if(!store.jdbc().queryForList("select operation_id from enterprise_ai_task_create_challenge where operation_id=?::uuid union all select operation_id from enterprise_ai_generation_challenge where operation_id=?::uuid union all select operation_id from enterprise_ai_credential_challenge where operation_id=?::uuid union all select operation_id from enterprise_ai_credential_cleanup_challenge where operation_id=?::uuid union all select id from enterprise_ai_operation where id=?::uuid",input.operationId(),input.operationId(),input.operationId(),input.operationId(),input.operationId()).isEmpty())throw new EnterpriseException("LIFECYCLE_OPERATION_CONFLICT",409,"操作编号已属于其他原意图");
        Integer pending=store.jdbc().queryForObject("select count(*) from enterprise_ai_generation_lifecycle_challenge where session_ref=?::uuid and consumed_at is null and expires_at>clock_timestamp()",Integer.class,origin.reference());
        if(pending!=null&&pending>=8)throw new EnterpriseException("LIFECYCLE_CHALLENGE_LIMIT",429,"待确认生命周期请求过多");
        byte[] nonce=new byte[32];random.nextBytes(nonce);String id=UUID.randomUUID().toString();
        store.jdbc().update("""
            with moment as materialized(select clock_timestamp() now)
            insert into enterprise_ai_generation_lifecycle_challenge(id,operation_id,task_id,generation,preparation_operation_id,session_ref,execution_instance_id,actor_id,intent,body_hash,nonce,issued_at,expires_at)
            select ?::uuid,?::uuid,?::uuid,?,?::uuid,?::uuid,?::uuid,?,?::jsonb,?,?,now,least(now+interval '60 seconds',?::timestamptz,?::timestamptz) from moment
            """,id,input.operationId(),input.taskId(),AiJson.version(input.generation(),false),input.preparationOperationId(),origin.reference(),input.executionInstanceId(),origin.userId(),canonical(input),bodyHash(input),HexFormat.of().formatHex(nonce),Timestamp.from(origin.expiresAt()),proof.get("expires_at"));
        return challengeView(row(id),origin,proof);
    });}
    /** Signature consumption, original receipt, generation fence, pending holds and audit commit atomically. */
    public Map<String,Object> record(Intent raw,String challengeId,String signature){Intent input=normalize(raw);String id=AiJson.uuid(challengeId).toString();var live=live();
        var result=store.tx(()->{
            var origin=commit(live);var proof=proof(origin,input.executionInstanceId());owned(input.taskId(),origin.userId());var c=row(id);matches(c,input,origin);
            if(c.get("consumed_at")!=null)throw new EnterpriseException("LIFECYCLE_SIGNATURE_REPLAYED",409,"签名已消费，请查询原操作");
            ExecutionProof.verify(proof.get("public_key").toString(),payload(challengeView(c,origin,proof)),signature);
            if(store.jdbc().update("update enterprise_ai_generation_lifecycle_challenge set consumed_at=clock_timestamp() where id=?::uuid and consumed_at is null and expires_at>clock_timestamp()",id)!=1)throw new EnterpriseException("LIFECYCLE_CHALLENGE_EXPIRED",409,"生命周期挑战已到期");
            String error=assess(input);store.jdbc().update("insert into enterprise_ai_generation_lifecycle_receipt(operation_id,state,error_code) values(?::uuid,?,?)",input.operationId(),error==null?"ACCEPTED":"REJECTED",error);
            if(error==null)store.jdbc().update("""
                update enterprise_ai_native_request_hold set state=case when state in ('HELD','CONFIRMED') then 'CANCELLED' else 'UNKNOWN' end,version=version+1
                where task_id=?::uuid and generation=? and state in ('HELD','CONFIRMED','SEND_CLAIMED')
                """,input.taskId(),AiJson.version(input.generation(),false));
            var receipt=receipt(input.operationId(),origin);store.audit(live.actor(),error==null?"FENCE_DESKTOP_GENERATION":"REJECT_GENERATION_LIFECYCLE","AI_TASK",input.taskId(),null,receipt,"签名生命周期原结果；不证明上游停止或费用结算");return receipt;
        });
        if("REJECTED".equals(result.get("state")))throw new EnterpriseException(result.get("errorCode").toString(),409,"生命周期请求已拒绝，请查询原操作",Map.of("operationId",input.operationId()));return result;
    }
    /** A new valid session of the permanent owner may read metadata, never original credentials or new send authority. */
    public Map<String,Object> operation(String id){String operation=AiJson.uuid(id).toString();var live=live();return store.tx(()->receipt(operation,commit(live)));}
    private String assess(Intent input){
        if(!Boolean.TRUE.equals(store.jdbc().queryForObject("select enterprise_ai_generation_lifecycle_source_is_owned(?::uuid)",Boolean.class,input.operationId())))return "LIFECYCLE_SOURCE_UNAVAILABLE";
        if(!store.jdbc().queryForList("""
            select r.operation_id from enterprise_ai_generation_lifecycle_receipt r join enterprise_ai_generation_lifecycle_challenge c using(operation_id)
            where c.task_id=?::uuid and c.generation=? and c.intent->>'action'=? and r.state='ACCEPTED'
            """,input.taskId(),AiJson.version(input.generation(),false),input.action()).isEmpty())return "LIFECYCLE_ALREADY_RECORDED";
        return null;
    }
    private Map<String,Object> receipt(String operation,EnterpriseSessions.DesktopOrigin origin){
        var rows=store.jdbc().queryForList("""
            select r.*,c.task_id,c.generation,c.preparation_operation_id,c.session_ref,c.execution_instance_id,c.body_hash,c.intent->>'action' action,c.intent->>'nativeThreadId' thread,c.intent->>'nativeTurnId' turn,c.intent->>'nativeResult' result
            from enterprise_ai_generation_lifecycle_receipt r join enterprise_ai_generation_lifecycle_challenge c using(operation_id)
            join enterprise_ai_desktop_task_owner o on o.task_id=c.task_id where r.operation_id=?::uuid and o.actor_id=?
            """,operation,origin.userId());if(rows.size()!=1)throw missing();var row=rows.getFirst();
        Map<String,Object> out=new LinkedHashMap<>();out.put("schemaVersion",1);out.put("profile",PROFILE);out.put("operationId",operation);out.put("enterpriseId",origin.enterpriseId());
        for(String field:List.of("task_id","generation","preparation_operation_id","session_ref","execution_instance_id","body_hash"))out.put(switch(field){case "task_id"->"taskId";case "preparation_operation_id"->"preparationOperationId";case "session_ref"->"sessionRef";case "execution_instance_id"->"executionInstanceId";case "body_hash"->"bodyHash";default->field;},row.get(field).toString());
        out.put("action",row.get("action"));out.put("nativeThreadId",row.get("thread"));out.put("nativeTurnId",row.get("turn"));out.put("nativeResult",row.get("result"));
        out.put("state",row.get("state"));out.put("errorCode",row.get("error_code"));out.put("createdAt",EnterpriseStore.instant(row.get("created_at")).toString());
        out.put("fenceRecorded","ACCEPTED".equals(row.get("state")));out.put("nativeResultSource",row.get("result")==null?null:"MAIN_REPORT");
        out.put("taskClosureState","UNCONFIRMED");out.put("upstreamStopState","UNKNOWN");out.put("costSettlementState","UNKNOWN");out.put("runtimeQualified",false);out.put("executionAuthorized",false);return out;
    }
    private Map<String,Object> proof(EnterpriseSessions.DesktopOrigin origin,String instance){instances.requireCurrentProofCommit(origin.userId(),origin.authVersion(),origin.reference(),instance);return store.jdbc().queryForMap("select * from enterprise_ai_execution_instance where id=?::uuid and session_ref=?::uuid",instance,origin.reference());}
    private void owned(String task,long actor){if(store.jdbc().queryForList("select t.id from enterprise_ai_task t join enterprise_ai_desktop_task_owner o on o.task_id=t.id where t.id=?::uuid and o.actor_id=? for update of t",task,actor).size()!=1)throw missing();}
    private Map<String,Object> row(String id){var rows=store.jdbc().queryForList("select * from enterprise_ai_generation_lifecycle_challenge where id=?::uuid for update",id);if(rows.size()!=1)throw missing();return rows.getFirst();}
    private static void matches(Map<String,Object> row,Intent input,EnterpriseSessions.DesktopOrigin origin){if(EnterpriseStore.number(row.get("actor_id"))!=origin.userId())throw missing();if(!row.get("operation_id").toString().equals(input.operationId())||!row.get("session_ref").toString().equals(origin.reference())||!row.get("execution_instance_id").toString().equals(input.executionInstanceId())||!row.get("body_hash").equals(bodyHash(input)))throw new EnterpriseException("LIFECYCLE_INTENT_CONFLICT",409,"原生命周期意图不可更换");}
    private Map<String,Object> challengeView(Map<String,Object> row,EnterpriseSessions.DesktopOrigin origin,Map<String,Object> proof){Map<String,Object> out=new LinkedHashMap<>();out.put("schemaVersion",1);out.put("profile",PROFILE);out.put("method","POST");out.put("path",path(row.get("task_id").toString(),row.get("generation").toString()));out.put("enterpriseId",origin.enterpriseId());out.put("keyFingerprint",proof.get("key_fingerprint"));
        for(String key:List.of("id","operation_id","task_id","generation","session_ref","execution_instance_id","body_hash","nonce"))out.put(switch(key){case "id"->"challengeId";case "operation_id"->"operationId";case "task_id"->"taskId";case "session_ref"->"sessionRef";case "execution_instance_id"->"executionInstanceId";case "body_hash"->"bodyHash";default->key;},row.get(key).toString());for(String key:List.of("issued_at","expires_at"))out.put(key.equals("issued_at")?"issuedAt":"expiresAt",EnterpriseStore.instant(row.get(key)).toString());return out;}
    private static byte[] payload(Map<String,Object> c){return DesktopGenerationLifecycleProof.payload(c.get("taskId").toString(),c.get("generation").toString(),c.get("bodyHash").toString(),c.get("nonce").toString(),c.get("issuedAt").toString(),c.get("expiresAt").toString(),c.get("enterpriseId").toString(),c.get("sessionRef").toString(),c.get("executionInstanceId").toString(),c.get("keyFingerprint").toString(),c.get("challengeId").toString(),c.get("operationId").toString());}
    private Live live(){var actor=sessions.requireDesktop();return new Live(actor,sessions.requireDesktopOrigin(actor.userId(),actor.authVersion(),sessions.desktopOriginReference()));}
    private EnterpriseSessions.DesktopOrigin commit(Live live){var origin=sessions.requireDesktopOriginCommit(live.actor().userId(),live.actor().authVersion(),live.origin().reference());store.jdbc().queryForMap("select instance_id from enterprise_ai_control_state where instance_id=1 for update");return origin;}
    private static EnterpriseException missing(){return new EnterpriseException("TASK_NOT_FOUND",404,"本人任务或生命周期操作无法核对");}
}
