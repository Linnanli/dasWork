package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import java.util.*;
import static org.dromara.web.enterprise.execution.DesktopReplacementKeyProof.*;

/** Original operation metadata only; replacement preparation, issue and claim producers have exited. */
@Service
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class DesktopReplacementKeyService {
    private record Live(EnterpriseActor actor,EnterpriseSessions.DesktopOrigin origin){ }
    private final EnterpriseStore store;private final EnterpriseSessions sessions;
    public DesktopReplacementKeyService(EnterpriseStore store,EnterpriseSessions sessions){this.store=store;this.sessions=sessions;}
    public Map<String,Object> operation(String operation){String id=AiJson.uuid(operation).toString();var live=live();return store.tx(()->receipt(id,commit(live)));}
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
    private static EnterpriseException missing(){return new EnterpriseException("TASK_NOT_FOUND",404,"本人任务或候选 Key 操作无法核对");}
}
