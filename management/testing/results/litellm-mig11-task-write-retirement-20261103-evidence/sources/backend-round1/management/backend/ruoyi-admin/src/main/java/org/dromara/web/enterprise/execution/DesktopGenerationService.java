package org.dromara.web.enterprise.execution;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import java.util.*;
import static org.dromara.web.enterprise.execution.DesktopGenerationProof.*;

/** Current owner reads of original generation receipts; challenge/create and preparation producers have exited. */
@Service
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class DesktopGenerationService {
    private record Live(EnterpriseActor actor,EnterpriseSessions.DesktopOrigin origin) { }
    private final EnterpriseStore store;private final EnterpriseSessions sessions;private final AiJson json;
    public DesktopGenerationService(EnterpriseStore store,EnterpriseSessions sessions,AiJson json){this.store=store;this.sessions=sessions;this.json=json;}
    public Map<String,Object> operation(String operationId) {
        String id=AiJson.uuid(operationId).toString();var live=live();
        return store.tx(()->{var origin=commit(live);return receipt(id,origin.userId(),origin.enterpriseId());});
    }
    private Map<String,Object> receipt(String operation,long actor,String enterprise) {
        var rows=store.jdbc().queryForList("""
            select r.*,c.session_ref,c.execution_instance_id,c.expected_version,c.native_thread_id,c.body_hash
            from enterprise_ai_generation_control_receipt r join enterprise_ai_generation_challenge c using(operation_id)
            join enterprise_ai_desktop_task_owner o on o.task_id=r.task_id where r.operation_id=?::uuid and o.actor_id=?
            """,operation,actor);if(rows.size()!=1)throw missing();var row=rows.getFirst();
        Map<String,Object> out=new LinkedHashMap<>();out.put("schemaVersion",1);out.put("profile",PROFILE);out.put("operationId",operation);out.put("enterpriseId",enterprise);
        for(String field:List.of("task_id","session_ref","execution_instance_id","task_version","expected_version","native_thread_id","body_hash"))
            out.put(switch(field){case "task_id"->"taskId";case "session_ref"->"sessionRef";case "execution_instance_id"->"executionInstanceId";case "task_version"->"version";case "expected_version"->"expectedVersion";case "native_thread_id"->"nativeThreadId";default->"bodyHash";},row.get(field).toString());
        out.put("state",row.get("state"));out.put("errorCode",row.get("error_code"));out.put("httpStatus",row.get("http_status"));out.put("createdAt",EnterpriseStore.instant(row.get("created_at")).toString());
        if("PREPARED".equals(row.get("state"))) {
            var p=store.jdbc().queryForMap("select p.*,l.issued_at,l.issued_at+interval '300 seconds' expires_at from enterprise_ai_generation_preparation p join enterprise_ai_binding_lease l on l.id=p.lease_id where p.operation_id=?::uuid",operation);
            Map<String,Object> prepared=new LinkedHashMap<>();prepared.put("generation",p.get("generation").toString());
            if(p.get("predecessor_closure_operation_id")!=null)prepared.put("predecessorClosureOperationId",p.get("predecessor_closure_operation_id").toString());
            prepared.put("bindingId",p.get("binding_id").toString());prepared.put("credentialId",p.get("credential_id").toString());
            prepared.put("credentialDeliveryId",p.get("delivery_id").toString());prepared.put("credentialState","ISSUING");
            prepared.put("lease",Map.of("id",p.get("lease_id").toString(),"sequence","1","issuedAt",EnterpriseStore.instant(p.get("issued_at")).toString(),"expiresAt",EnterpriseStore.instant(p.get("expires_at")).toString()));
            out.put("preparation",prepared);
        }
        out.put("runtimeQualified",false);out.put("executionAuthorized",false);return out;
    }
    private Live live(){var actor=sessions.requireDesktop();return new Live(actor,sessions.requireDesktopOrigin(actor.userId(),actor.authVersion(),sessions.desktopOriginReference()));}
    private EnterpriseSessions.DesktopOrigin commit(Live live){return sessions.requireDesktopOriginCommit(live.actor().userId(),live.actor().authVersion(),live.origin().reference());}
    private Map<String,Object> challengeRow(String id) {var rows=store.jdbc().queryForList("select * from enterprise_ai_generation_challenge where id=?::uuid for update",id);if(rows.size()!=1)throw missing();return rows.getFirst();}
}
