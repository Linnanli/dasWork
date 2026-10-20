package org.dromara.web.enterprise.execution;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import java.security.SecureRandom;
import java.sql.Timestamp;
import java.util.*;
import static org.dromara.web.enterprise.execution.DesktopGenerationClosureProof.*;

/** Atomic original generation closure. Cumulative call/failure/cost occupancy is retained. */
@Service
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class DesktopGenerationClosureService {
    private record Live(EnterpriseActor actor,EnterpriseSessions.DesktopOrigin origin){ }
    private final EnterpriseStore store;private final EnterpriseSessions sessions;private final ExecutionInstanceService instances;
    private final SecureRandom random=new SecureRandom();
    public DesktopGenerationClosureService(EnterpriseStore store,EnterpriseSessions sessions,ExecutionInstanceService instances){this.store=store;this.sessions=sessions;this.instances=instances;}
    /** Closure requires the permanent owner and current original business session/proof, including after model withdrawal. */
    public Map<String,Object> challenge(Intent raw){Intent input=normalize(raw);var live=live();return store.tx(()->{
        var origin=commit(live);var proof=proof(origin,input.executionInstanceId());owned(input.taskId(),origin.userId());
        var old=store.jdbc().queryForList("select * from enterprise_ai_generation_closure_challenge where operation_id=?::uuid for update",input.operationId());
        if(!old.isEmpty()){matches(old.getFirst(),input,origin);return challengeView(old.getFirst(),origin,proof);}
        if(!store.jdbc().queryForList("select operation_id from enterprise_ai_task_create_challenge where operation_id=?::uuid union all select operation_id from enterprise_ai_generation_challenge where operation_id=?::uuid union all select operation_id from enterprise_ai_credential_challenge where operation_id=?::uuid union all select operation_id from enterprise_ai_credential_cleanup_challenge where operation_id=?::uuid union all select operation_id from enterprise_ai_generation_lifecycle_challenge where operation_id=?::uuid union all select id from enterprise_ai_operation where id=?::uuid",input.operationId(),input.operationId(),input.operationId(),input.operationId(),input.operationId(),input.operationId()).isEmpty())throw new EnterpriseException("CLOSURE_OPERATION_CONFLICT",409,"操作编号已属于其他原意图");
        Integer pending=store.jdbc().queryForObject("select count(*) from enterprise_ai_generation_closure_challenge where session_ref=?::uuid and consumed_at is null and expires_at>clock_timestamp()",Integer.class,origin.reference());
        if(pending!=null&&pending>=8)throw new EnterpriseException("CLOSURE_CHALLENGE_LIMIT",429,"待确认代次闭合请求过多");
        byte[] nonce=new byte[32];random.nextBytes(nonce);String id=UUID.randomUUID().toString();
        store.jdbc().update("""
            with moment as materialized(select clock_timestamp() now)
            insert into enterprise_ai_generation_closure_challenge(id,operation_id,task_id,generation,expected_version,preparation_operation_id,lifecycle_operation_id,session_ref,execution_instance_id,actor_id,intent,body_hash,nonce,issued_at,expires_at)
            select ?::uuid,?::uuid,?::uuid,?,?,?::uuid,?::uuid,?::uuid,?::uuid,?,?::jsonb,?,?,now,least(now+interval '60 seconds',?::timestamptz,?::timestamptz) from moment
            """,id,input.operationId(),input.taskId(),AiJson.version(input.generation(),false),AiJson.version(input.expectedVersion(),false),input.preparationOperationId(),input.lifecycleOperationId(),origin.reference(),input.executionInstanceId(),origin.userId(),canonical(input),bodyHash(input),HexFormat.of().formatHex(nonce),Timestamp.from(origin.expiresAt()),proof.get("expires_at"));
        return challengeView(row(id),origin,proof);
    });}
    /** Signature consumption, receipt, clock, generation, task version and audit commit atomically. */
    public Map<String,Object> record(Intent raw,String challengeId,String signature){Intent input=normalize(raw);String id=AiJson.uuid(challengeId).toString();var live=live();
        var result=store.tx(()->{
            var origin=commit(live);var proof=proof(origin,input.executionInstanceId());owned(input.taskId(),origin.userId());var c=row(id);matches(c,input,origin);
            if(c.get("consumed_at")!=null)throw new EnterpriseException("CLOSURE_SIGNATURE_REPLAYED",409,"签名已消费，请查询原操作");
            ExecutionProof.verify(proof.get("public_key").toString(),payload(challengeView(c,origin,proof)),signature);
            if(store.jdbc().update("update enterprise_ai_generation_closure_challenge set consumed_at=clock_timestamp() where id=?::uuid and consumed_at is null and expires_at>clock_timestamp()",id)!=1)throw new EnterpriseException("CLOSURE_CHALLENGE_EXPIRED",409,"代次闭合挑战已到期");
            String error=assess(input);store.jdbc().update("insert into enterprise_ai_generation_closure_receipt(operation_id,state,error_code) values(?::uuid,?,?)",input.operationId(),error==null?"ACCEPTED":"REJECTED",error);
            if(error==null){
                // Close the clock before generation tracking can conservatively mark an open clock UNKNOWN.
                if(store.jdbc().update("update enterprise_ai_task_generation_clock set state='CLOSED',closed_at=(select created_at from enterprise_ai_generation_closure_receipt where operation_id=?::uuid),closure_operation_id=?::uuid where task_id=?::uuid and generation=? and state='OPEN'",input.operationId(),input.operationId(),input.taskId(),AiJson.version(input.generation(),false))!=1)throw new IllegalStateException("Original clock changed");
                if(store.jdbc().update("update enterprise_ai_generation set state='CLOSED',native_turn_id=coalesce(native_turn_id,?) where task_id=?::uuid and generation=? and state in ('PREPARED','RUNNING')",input.nativeTurnId(),input.taskId(),AiJson.version(input.generation(),false))!=1)throw new IllegalStateException("Original generation changed");
                if(store.jdbc().update("update enterprise_ai_task set state='CLOSED',version=version+1 where id=?::uuid and version=? and state in ('READY','RUNNING')",input.taskId(),AiJson.version(input.expectedVersion(),false))!=1)throw new IllegalStateException("Original task changed");
            }
            var receipt=receipt(input.operationId(),origin);store.audit(live.actor(),error==null?"CLOSE_DESKTOP_GENERATION":"REJECT_GENERATION_CLOSURE","AI_TASK",input.taskId(),null,receipt,"业务签名原生代次闭合；累计占用保留，费用及上游停止仍未知");return receipt;
        });
        if("REJECTED".equals(result.get("state")))throw new EnterpriseException(result.get("errorCode").toString(),409,"代次闭合请求已拒绝，请查询原操作",Map.of("operationId",input.operationId()));return result;
    }
    /** A new valid session of the permanent owner may read metadata, never original credentials or new send authority. */
    public Map<String,Object> operation(String id){String operation=AiJson.uuid(id).toString();var live=live();return store.tx(()->receipt(operation,commit(live)));}
    private String assess(Intent input){return store.jdbc().queryForObject("select enterprise_ai_generation_closure_error(?::uuid)",String.class,input.operationId());}
    private Map<String,Object> receipt(String operation,EnterpriseSessions.DesktopOrigin origin){
        var rows=store.jdbc().queryForList("""
            select r.*,c.task_id,c.generation,c.preparation_operation_id,c.lifecycle_operation_id,c.expected_version,c.session_ref,c.execution_instance_id,c.body_hash,c.intent->>'nativeThreadId' thread,c.intent->>'nativeTurnId' turn,c.intent->>'nativeResult' result,c.intent->'activityEvidence'->>'profile' activity_source
            from enterprise_ai_generation_closure_receipt r join enterprise_ai_generation_closure_challenge c using(operation_id)
            join enterprise_ai_desktop_task_owner o on o.task_id=c.task_id where r.operation_id=?::uuid and o.actor_id=?
            """,operation,origin.userId());if(rows.size()!=1)throw missing();var row=rows.getFirst();
        Map<String,Object> out=new LinkedHashMap<>();out.put("schemaVersion",1);out.put("profile",PROFILE);out.put("operationId",operation);out.put("enterpriseId",origin.enterpriseId());
        for(String field:List.of("task_id","generation","preparation_operation_id","lifecycle_operation_id","expected_version","session_ref","execution_instance_id","body_hash"))out.put(switch(field){case "task_id"->"taskId";case "preparation_operation_id"->"preparationOperationId";case "lifecycle_operation_id"->"lifecycleOperationId";case "expected_version"->"expectedVersion";case "session_ref"->"sessionRef";case "execution_instance_id"->"executionInstanceId";case "body_hash"->"bodyHash";default->field;},row.get(field).toString());
        out.put("nativeThreadId",row.get("thread"));out.put("nativeTurnId",row.get("turn"));out.put("nativeResult",row.get("result"));
        out.put("state",row.get("state"));out.put("errorCode",row.get("error_code"));out.put("createdAt",EnterpriseStore.instant(row.get("created_at")).toString());
        boolean accepted="ACCEPTED".equals(row.get("state"));out.put("generationClosureState",accepted?"CLOSED":"UNCONFIRMED");out.put("taskClosureState",accepted?"CLOSED":"UNCONFIRMED");
        out.put("closedAt",accepted?EnterpriseStore.instant(row.get("created_at")).toString():null);out.put("version",accepted?Long.toString(AiJson.version(row.get("expected_version").toString(),false)+1):row.get("expected_version").toString());
        out.put("nativeResultSource","MAIN_REPORT");out.put("activitySource",row.get("activity_source"));out.put("upstreamStopState","UNKNOWN");out.put("costSettlementState","UNKNOWN");out.put("runtimeQualified",false);out.put("executionAuthorized",false);return out;
    }
    private Map<String,Object> proof(EnterpriseSessions.DesktopOrigin origin,String instance){instances.requireCurrentProofCommit(origin.userId(),origin.authVersion(),origin.reference(),instance);return store.jdbc().queryForMap("select * from enterprise_ai_execution_instance where id=?::uuid and session_ref=?::uuid",instance,origin.reference());}
    private void owned(String task,long actor){if(store.jdbc().queryForList("select t.id from enterprise_ai_task t join enterprise_ai_desktop_task_owner o on o.task_id=t.id where t.id=?::uuid and o.actor_id=? for update of t",task,actor).size()!=1)throw missing();}
    private Map<String,Object> row(String id){var rows=store.jdbc().queryForList("select * from enterprise_ai_generation_closure_challenge where id=?::uuid for update",id);if(rows.size()!=1)throw missing();return rows.getFirst();}
    private static void matches(Map<String,Object> row,Intent input,EnterpriseSessions.DesktopOrigin origin){if(EnterpriseStore.number(row.get("actor_id"))!=origin.userId())throw missing();if(!row.get("operation_id").toString().equals(input.operationId())||!row.get("session_ref").toString().equals(origin.reference())||!row.get("execution_instance_id").toString().equals(input.executionInstanceId())||!row.get("body_hash").equals(bodyHash(input)))throw new EnterpriseException("CLOSURE_INTENT_CONFLICT",409,"原代次闭合意图不可更换");}
    private Map<String,Object> challengeView(Map<String,Object> row,EnterpriseSessions.DesktopOrigin origin,Map<String,Object> proof){Map<String,Object> out=new LinkedHashMap<>();out.put("schemaVersion",1);out.put("profile",PROFILE);out.put("method","POST");out.put("path",path(row.get("task_id").toString(),row.get("generation").toString()));out.put("enterpriseId",origin.enterpriseId());out.put("keyFingerprint",proof.get("key_fingerprint"));
        for(String key:List.of("id","operation_id","task_id","generation","session_ref","execution_instance_id","body_hash","nonce"))out.put(switch(key){case "id"->"challengeId";case "operation_id"->"operationId";case "task_id"->"taskId";case "session_ref"->"sessionRef";case "execution_instance_id"->"executionInstanceId";case "body_hash"->"bodyHash";default->key;},row.get(key).toString());for(String key:List.of("issued_at","expires_at"))out.put(key.equals("issued_at")?"issuedAt":"expiresAt",EnterpriseStore.instant(row.get(key)).toString());return out;}
    private static byte[] payload(Map<String,Object> c){return DesktopGenerationClosureProof.payload(c.get("taskId").toString(),c.get("generation").toString(),c.get("bodyHash").toString(),c.get("nonce").toString(),c.get("issuedAt").toString(),c.get("expiresAt").toString(),c.get("enterpriseId").toString(),c.get("sessionRef").toString(),c.get("executionInstanceId").toString(),c.get("keyFingerprint").toString(),c.get("challengeId").toString(),c.get("operationId").toString());}
    private Live live(){var actor=sessions.requireDesktop();return new Live(actor,sessions.requireDesktopOrigin(actor.userId(),actor.authVersion(),sessions.desktopOriginReference()));}
    private EnterpriseSessions.DesktopOrigin commit(Live live){var origin=sessions.requireDesktopOriginCommit(live.actor().userId(),live.actor().authVersion(),live.origin().reference());store.jdbc().queryForMap("select instance_id from enterprise_ai_control_state where instance_id=1 for update");return origin;}
    private static EnterpriseException missing(){return new EnterpriseException("TASK_NOT_FOUND",404,"本人任务或代次闭合操作无法核对");}
}
