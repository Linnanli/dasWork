package org.dromara.web.enterprise.execution;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import java.sql.Timestamp;
import java.util.*;
import static org.dromara.web.enterprise.execution.DesktopTaskProof.*;

/** Permanent original task/thread history and deadlines; task challenge/create producers have exited. */
@Service
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class DesktopTaskService {
    private record Live(EnterpriseActor actor,EnterpriseSessions.DesktopOrigin origin) { }
    private final EnterpriseStore store;private final EnterpriseSessions sessions;private final ExecutionInstanceService instances;private final TaskExecutionLimitService limits;
    public DesktopTaskService(EnterpriseStore store,EnterpriseSessions sessions,ExecutionInstanceService instances,TaskExecutionLimitService limits){this.store=store;this.sessions=sessions;this.instances=instances;this.limits=limits;}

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
}
