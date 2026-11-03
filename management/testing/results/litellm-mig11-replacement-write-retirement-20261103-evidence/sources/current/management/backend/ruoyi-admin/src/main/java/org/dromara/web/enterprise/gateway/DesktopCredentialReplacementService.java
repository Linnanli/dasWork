package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import java.util.*;
import static org.dromara.web.enterprise.execution.DesktopCredentialReplacementProof.*;

/** Original operation metadata only; replacement preparation, issue and claim producers have exited. */
@Service
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class DesktopCredentialReplacementService {
    private record Live(EnterpriseActor actor,EnterpriseSessions.DesktopOrigin origin){ }
    private final EnterpriseStore store;private final EnterpriseSessions sessions;
    public DesktopCredentialReplacementService(EnterpriseStore store,EnterpriseSessions sessions){this.store=store;this.sessions=sessions;}
    public Map<String,Object> operation(String operation){String id=AiJson.uuid(operation).toString();var live=live();return store.tx(()->receipt(id,commit(live)));}
    private Map<String,Object> receipt(String id,EnterpriseSessions.DesktopOrigin origin){
        var rows=store.jdbc().queryForList("""
            select r.*,c.task_id,c.generation,c.preparation_operation_id,c.session_ref,c.execution_instance_id,c.body_hash,c.intent->>'expectedVersion' expected_version,c.intent->>'expectedLeaseSequence' expected_sequence
            from enterprise_ai_credential_replacement_receipt r join enterprise_ai_credential_replacement_challenge c using(operation_id)
            join enterprise_ai_desktop_task_owner o on o.task_id=c.task_id where r.operation_id=?::uuid and o.actor_id=?
            """,id,origin.userId());if(rows.size()!=1)throw missing();var row=rows.getFirst();
        Map<String,Object> out=new LinkedHashMap<>();out.put("schemaVersion",1);out.put("profile",PROFILE);out.put("operationId",id);out.put("enterpriseId",origin.enterpriseId());
        for(String key:List.of("task_id","generation","preparation_operation_id","session_ref","execution_instance_id","body_hash","expected_version","expected_sequence"))out.put(switch(key){case "task_id"->"taskId";case "preparation_operation_id"->"preparationOperationId";case "session_ref"->"sessionRef";case "execution_instance_id"->"executionInstanceId";case "body_hash"->"bodyHash";case "expected_version"->"expectedVersion";case "expected_sequence"->"expectedLeaseSequence";default->key;},row.get(key).toString());
        out.put("state",row.get("state"));out.put("errorCode",row.get("error_code"));out.put("httpStatus",row.get("http_status"));out.put("createdAt",EnterpriseStore.instant(row.get("created_at")).toString());
        out.put("executionAuthorized",false);out.put("adoptionState","UNCONFIRMED");out.put("oldKeyRevocationState","NOT_REQUESTED");
        if("ACCEPTED".equals(row.get("state"))){out.put("credential",Map.of("id",row.get("credential_id").toString(),"deliveryId",row.get("delivery_id").toString(),"replacesCredentialId",row.get("replaces_credential_id").toString(),"preparedState","ISSUING"));
            out.put("lease",Map.of("id",row.get("lease_id").toString(),"sequenceBefore",row.get("lease_sequence_before").toString(),"sequenceAfter",row.get("lease_sequence_after").toString(),"expiresAt",EnterpriseStore.instant(row.get("lease_expires_at")).toString()));}
        return out;
    }
    private Live live(){var actor=sessions.requireDesktop();return new Live(actor,sessions.requireDesktopOrigin(actor.userId(),actor.authVersion(),sessions.desktopOriginReference()));}
    private EnterpriseSessions.DesktopOrigin commit(Live live){store.lockInstance();var origin=sessions.requireDesktopOriginCommit(live.actor().userId(),live.actor().authVersion(),live.origin().reference());store.jdbc().queryForMap("select instance_id from enterprise_ai_control_state where instance_id=1 for update");return origin;}
    private static EnterpriseException missing(){return new EnterpriseException("TASK_NOT_FOUND",404,"本人任务或原换 Key 操作无法核对");}
}
