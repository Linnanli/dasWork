package org.dromara.web.enterprise.execution;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import java.security.SecureRandom;
import java.sql.Timestamp;
import java.util.*;
import static org.dromara.web.enterprise.execution.DesktopTaskProof.*;

/** Permanent task/thread ownership from a current real Desktop session. Creation never grants execution. */
@Service
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class DesktopTaskService {
    private record Live(EnterpriseActor actor,EnterpriseSessions.DesktopOrigin origin) { }
    private final EnterpriseStore store;private final EnterpriseSessions sessions;private final ExecutionInstanceService instances;private final TaskExecutionLimitService limits;
    private final SecureRandom random=new SecureRandom();
    public DesktopTaskService(EnterpriseStore store,EnterpriseSessions sessions,ExecutionInstanceService instances,TaskExecutionLimitService limits){this.store=store;this.sessions=sessions;this.instances=instances;this.limits=limits;}

    public Map<String,Object> challenge(Intent raw) {
        Intent input=normalize(raw);String hash=bodyHash(input);var live=live();
        return store.tx(()-> {
            var origin=commit(live);var proof=proof(origin,input.executionInstanceId());
            var old=store.jdbc().queryForList("select * from enterprise_ai_task_create_challenge where operation_id=?::uuid",input.operationId());
            if(!old.isEmpty()){matches(old.getFirst(),input,origin,hash);return challengeView(old.getFirst(),origin,proof);}
            if(!store.jdbc().queryForList("select operation_id from enterprise_ai_generation_challenge where operation_id=?::uuid union all select id from enterprise_ai_operation where id=?::uuid union all select operation_id from enterprise_ai_credential_challenge where operation_id=?::uuid",input.operationId(),input.operationId(),input.operationId()).isEmpty())throw conflict();
            requireUnownedThread(input.nativeThreadId());
            if(!store.jdbc().queryForList("select task_id from enterprise_ai_desktop_task_owner where actor_id=? and client_task_id=?::uuid",origin.userId(),input.clientTaskId()).isEmpty())throw conflict();
            Integer pending=store.jdbc().queryForObject("select count(*) from enterprise_ai_task_create_challenge where session_ref=?::uuid and consumed_at is null and expires_at>clock_timestamp()",Integer.class,origin.reference());
            if(pending!=null && pending>=8)throw new EnterpriseException("TASK_CHALLENGE_LIMIT",429,"待确认任务创建过多");
            String challenge=UUID.randomUUID().toString(),task=UUID.randomUUID().toString();byte[] nonce=new byte[32];random.nextBytes(nonce);
            store.jdbc().update("""
                with moment as materialized (select clock_timestamp() now)
                insert into enterprise_ai_task_create_challenge(id,operation_id,task_id,session_ref,execution_instance_id,actor_id,client_task_id,native_thread_id,body_hash,nonce,issued_at,expires_at)
                select ?::uuid,?::uuid,?::uuid,?::uuid,?::uuid,?,?::uuid,?,?,?,now,least(now+interval '60 seconds',?::timestamptz) from moment
                """,challenge,input.operationId(),task,origin.reference(),input.executionInstanceId(),origin.userId(),input.clientTaskId(),input.nativeThreadId(),hash,HexFormat.of().formatHex(nonce),Timestamp.from(origin.expiresAt()));
            return challengeView(challengeRow(challenge),origin,proof);
        });
    }

    /** Original source/proof, signed intent, one nonce, permanent owner, thread, receipt and audit commit together. */
    public Map<String,Object> create(Intent raw,String challengeId,String signature) {
        Intent input=normalize(raw);String id=AiJson.uuid(challengeId).toString(),hash=bodyHash(input);var live=live();
        return store.tx(()-> {
            var origin=commit(live);var proof=proof(origin,input.executionInstanceId());var c=challengeRow(id);matches(c,input,origin,hash);
            if(c.get("consumed_at")!=null)throw new EnterpriseException("TASK_SIGNATURE_REPLAYED",409,"任务签名已消费，请查询原操作");
            ExecutionProof.verify(proof.get("public_key").toString(),payload(challengeView(c,origin,proof)),signature);
            requireUnownedThread(input.nativeThreadId());
            if(!store.jdbc().queryForList("select task_id from enterprise_ai_desktop_task_owner where actor_id=? and client_task_id=?::uuid",origin.userId(),input.clientTaskId()).isEmpty())throw conflict();
            if(store.jdbc().update("update enterprise_ai_task_create_challenge set consumed_at=clock_timestamp() where id=?::uuid and consumed_at is null and expires_at>clock_timestamp()",id)!=1)
                throw new EnterpriseException("TASK_CHALLENGE_EXPIRED",409,"任务创建挑战已到期");
            String task=c.get("task_id").toString();
            store.jdbc().update("insert into enterprise_ai_task(id,instance_id,subject_type,subject_id,created_session_ref,created_instance_id) values(?::uuid,1,'USER',?,?::uuid,?::uuid)",task,Long.toString(origin.userId()),origin.reference(),input.executionInstanceId());
            store.jdbc().update("insert into enterprise_ai_desktop_task_owner(task_id,actor_id,operation_id,created_session_ref,created_instance_id,client_task_id) values(?::uuid,?,?::uuid,?::uuid,?::uuid,?::uuid)",task,origin.userId(),input.operationId(),origin.reference(),input.executionInstanceId(),input.clientTaskId());
            store.jdbc().update("insert into enterprise_ai_task_thread(instance_id,native_thread_id,task_id,subject_type,subject_id) values(1,?,?::uuid,'USER',?)",input.nativeThreadId(),task,Long.toString(origin.userId()));
            store.jdbc().update("insert into enterprise_ai_task_create_receipt(operation_id,task_id,task_version) values(?::uuid,?::uuid,1)",input.operationId(),task);
            limits.freezeConfigured(task);
            var result=view(taskRow(task,origin.userId()),origin,true);
            store.audit(live.actor(),"CREATE_DESKTOP_TASK","AI_TASK",task,null,result,"本人创建任务");
            return result;
        });
    }

    /** A new valid session of the permanent owner may read old metadata, never adopt old execution permission. */
    public Map<String,Object> task(String taskId) {
        String id=AiJson.uuid(taskId).toString();var live=live();
        return store.tx(()-> {var origin=commit(live);return view(taskRow(id,origin.userId()),origin,false);});
    }
    /** Current original generation only. This observation can shorten Main authority; it never activates a task or grants a send. */
    public Map<String,Object> executionDeadline(String taskId) {
        String id=AiJson.uuid(taskId).toString();var live=live();
        return store.tx(()-> {
            var origin=commit(live);taskRow(id,origin.userId());
            var current=limits.snapshotCommit(id);
            if(current.currentGeneration()==null || current.priorExecutionUnresolved())throw deadlineUnavailable();
            var rows=store.jdbc().queryForList("""
                select t.version,g.thread_id,g.execution_instance_id,p.operation_id,p.runtime_expires_at
                from enterprise_ai_task t join enterprise_ai_generation g on g.task_id=t.id
                join enterprise_ai_generation_preparation p on p.task_id=g.task_id and p.generation=g.generation
                where t.id=?::uuid and g.generation=? and t.state in ('READY','RUNNING') and g.state in ('PREPARED','RUNNING')
                    and g.session_ref=?::uuid and p.runtime_session_ref=g.session_ref
                    and p.runtime_execution_instance_id=g.execution_instance_id and p.runtime_actor_id=? and p.runtime_auth_version=?
                    and p.runtime_enterprise_id=?::uuid
                """,id,current.currentGeneration(),origin.reference(),origin.userId(),origin.authVersion(),origin.enterpriseId());
            if(rows.size()!=1)throw deadlineUnavailable();var row=rows.getFirst();
            var instance=proof(origin,row.get("execution_instance_id").toString());
            java.time.Instant ceiling=origin.expiresAt();
            for(var value:List.of(EnterpriseStore.instant(row.get("runtime_expires_at")),EnterpriseStore.instant(instance.get("expires_at"))))if(value.isBefore(ceiling))ceiling=value;
            var expires=limits.capActiveDeadlineCommit(id,ceiling);
            var observed=EnterpriseStore.instant(store.jdbc().queryForObject("select clock_timestamp()",Timestamp.class));
            if(!expires.isAfter(observed))throw new EnterpriseException("TASK_ACTIVE_TIME_LIMIT_EXCEEDED",409,"任务累计时长已到期");
            Map<String,Object> out=new LinkedHashMap<>();out.put("schemaVersion",1);out.put("profile","DESKTOP_TASK_EXECUTION_DEADLINE_V1");
            out.put("taskId",id);out.put("taskVersion",row.get("version").toString());out.put("generation",current.currentGeneration().toString());
            out.put("preparationOperationId",row.get("operation_id").toString());out.put("nativeThreadId",row.get("thread_id"));
            out.put("enterpriseId",origin.enterpriseId());out.put("sessionRef",origin.reference());out.put("executionInstanceId",row.get("execution_instance_id").toString());
            out.put("observedAt",observed.toString());out.put("expiresAt",expires.toString());out.put("executionAuthorized",false);out.put("runtimeQualified",false);return out;
        });
    }
    private static EnterpriseException deadlineUnavailable(){return new EnterpriseException("TASK_EXECUTION_DEADLINE_UNAVAILABLE",409,"当前原代次的截止时间无法核对");}
    public Map<String,Object> operation(String operationId) {
        String id=AiJson.uuid(operationId).toString();var live=live();
        return store.tx(()-> {
            var origin=commit(live);var rows=store.jdbc().queryForList("select r.task_id from enterprise_ai_task_create_receipt r join enterprise_ai_desktop_task_owner o using(task_id) where r.operation_id=?::uuid and o.actor_id=?",id,origin.userId());
            if(rows.size()!=1)throw missing();return view(taskRow(rows.getFirst().get("task_id").toString(),origin.userId()),origin,true);
        });
    }
    private Live live(){var actor=sessions.requireDesktop();return new Live(actor,sessions.requireDesktopOrigin(actor.userId(),actor.authVersion(),sessions.desktopOriginReference()));}
    private EnterpriseSessions.DesktopOrigin commit(Live live){return sessions.requireDesktopOriginCommit(live.actor().userId(),live.actor().authVersion(),live.origin().reference());}
    private Map<String,Object> proof(EnterpriseSessions.DesktopOrigin origin,String id) {
        instances.requireCurrentProofCommit(origin.userId(),origin.authVersion(),origin.reference(),id);
        return store.jdbc().queryForMap("select * from enterprise_ai_execution_instance where id=?::uuid and session_ref=?::uuid",id,origin.reference());
    }
    private Map<String,Object> challengeRow(String id){var rows=store.jdbc().queryForList("select * from enterprise_ai_task_create_challenge where id=?::uuid for update",id);if(rows.size()!=1)throw missing();return rows.getFirst();}
    private void matches(Map<String,Object> c,Intent input,EnterpriseSessions.DesktopOrigin origin,String hash) {
        if(EnterpriseStore.number(c.get("actor_id"))!=origin.userId())throw missing();
        if(!origin.reference().equals(c.get("session_ref").toString()) || !input.operationId().equals(c.get("operation_id").toString()) || !input.executionInstanceId().equals(c.get("execution_instance_id").toString()) || !hash.equals(c.get("body_hash")))throw conflict();
    }
    private void requireUnownedThread(String thread){if(!store.jdbc().queryForList("select task_id from enterprise_ai_task_thread where instance_id=1 and native_thread_id=?",thread).isEmpty())throw new EnterpriseException("TASK_THREAD_OCCUPIED",409,"原生会话已登记到任务");}
    private Map<String,Object> challengeView(Map<String,Object> c,EnterpriseSessions.DesktopOrigin origin,Map<String,Object> proof) {
        Map<String,Object> out=new LinkedHashMap<>();out.put("schemaVersion",1);out.put("profile",PROFILE);out.put("method","POST");out.put("path",PATH);
        for(String field:List.of("id","operation_id","task_id","execution_instance_id"))out.put(switch(field){case "id"->"challengeId";case "operation_id"->"operationId";case "task_id"->"taskId";default->"executionInstanceId";},c.get(field).toString());
        out.put("enterpriseId",origin.enterpriseId());out.put("sessionRef",origin.reference());out.put("keyFingerprint",proof.get("key_fingerprint"));out.put("bodyHash",c.get("body_hash"));out.put("nonce",c.get("nonce"));out.put("issuedAt",EnterpriseStore.instant(c.get("issued_at")).toString());out.put("expiresAt",EnterpriseStore.instant(c.get("expires_at")).toString());return out;
    }
    private static byte[] payload(Map<String,Object> c){return DesktopTaskProof.payload(c.get("bodyHash").toString(),c.get("nonce").toString(),c.get("issuedAt").toString(),c.get("expiresAt").toString(),c.get("enterpriseId").toString(),c.get("sessionRef").toString(),c.get("executionInstanceId").toString(),c.get("keyFingerprint").toString(),c.get("challengeId").toString(),c.get("operationId").toString());}
    private Map<String,Object> taskRow(String task,long actor) {
        var rows=store.jdbc().queryForList("""
            select t.*,o.actor_id,o.operation_id,o.client_task_id,c.native_thread_id
            from enterprise_ai_task t join enterprise_ai_desktop_task_owner o on o.task_id=t.id
            join enterprise_ai_task_create_challenge c on c.operation_id=o.operation_id where t.id=?::uuid and o.actor_id=?
            """,task,actor);if(rows.size()!=1)throw missing();return rows.getFirst();
    }
    private Map<String,Object> view(Map<String,Object> row,EnterpriseSessions.DesktopOrigin origin,boolean receipt) {
        Map<String,Object> out=new LinkedHashMap<>();out.put("schemaVersion",1);out.put("taskId",row.get("id").toString());out.put("operationId",row.get("operation_id").toString());out.put("clientTaskId",row.get("client_task_id").toString());out.put("nativeThreadId",row.get("native_thread_id"));out.put("enterpriseId",origin.enterpriseId());out.put("createdSessionRef",row.get("created_session_ref").toString());out.put("createdInstanceId",row.get("created_instance_id").toString());out.put("version",receipt?"1":row.get("version").toString());out.put("state",receipt?"READY":row.get("state"));out.put("runtimeQualified",false);return out;
    }
    private static EnterpriseException missing(){return new EnterpriseException("TASK_NOT_FOUND",404,"本人任务或操作无法核对");}
    private static EnterpriseException conflict(){return new EnterpriseException("TASK_CREATE_CONFLICT",409,"原任务创建意图不可更换");}
}
