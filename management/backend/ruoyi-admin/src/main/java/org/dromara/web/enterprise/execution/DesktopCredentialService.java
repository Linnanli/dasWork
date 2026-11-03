package org.dromara.web.enterprise.execution;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import java.util.*;
import static org.dromara.web.enterprise.execution.DesktopCredentialProof.*;

/** Original operation metadata only; task credential challenge, issue and claim producers have exited. */
@Service
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class DesktopCredentialService {
    private record Live(EnterpriseActor actor,EnterpriseSessions.DesktopOrigin origin){ }
    private final EnterpriseStore store;private final EnterpriseSessions sessions;
    public DesktopCredentialService(EnterpriseStore store,EnterpriseSessions sessions){this.store=store;this.sessions=sessions;}
    public Map<String,Object> operation(String operationId) {
        String id=AiJson.uuid(operationId).toString();var live=live();
        return store.tx(()->{var origin=commit(live);return receipt(id,origin.userId(),origin.enterpriseId());});
    }
    private Map<String,Object> receipt(String operation,long actor,String enterprise) {
        var rows=store.jdbc().queryForList("select r.*,c.preparation_operation_id requested_preparation,c.session_ref,c.execution_instance_id,c.expected_version,c.body_hash from enterprise_ai_credential_control_receipt r join enterprise_ai_credential_challenge c using(operation_id) join enterprise_ai_desktop_task_owner o on o.task_id=r.task_id where r.operation_id=?::uuid and o.actor_id=?",operation,actor);
        if(rows.size()!=1)throw missing();var row=rows.getFirst();Map<String,Object> out=new LinkedHashMap<>();
        out.put("schemaVersion",1);out.put("profile",profile(row.get("action").toString()));out.put("operationId",operation);out.put("enterpriseId",enterprise);out.put("action",row.get("action"));
        for(String field:List.of("task_id","session_ref","execution_instance_id","expected_version","task_version","requested_preparation","body_hash"))out.put(switch(field){case "task_id"->"taskId";case "session_ref"->"sessionRef";case "execution_instance_id"->"executionInstanceId";case "expected_version"->"expectedVersion";case "task_version"->"version";case "requested_preparation"->"preparationOperationId";default->"bodyHash";},row.get(field).toString());
        out.put("state",row.get("state"));out.put("errorCode",row.get("error_code"));out.put("httpStatus",row.get("http_status"));out.put("createdAt",EnterpriseStore.instant(row.get("created_at")).toString());out.put("executionAuthorized",false);
        if("ACCEPTED".equals(row.get("state"))){var c=store.jdbc().queryForMap("select state,version,cleanup_state from enterprise_ai_native_credential where id=?::uuid",row.get("credential_id").toString());out.put("credential",Map.of("id",row.get("credential_id").toString(),"deliveryId",row.get("delivery_id").toString(),"state",c.get("state"),"version",c.get("version").toString(),"cleanupState",c.get("cleanup_state")));}
        return out;
    }
    private Live live(){var actor=sessions.requireDesktop();return new Live(actor,sessions.requireDesktopOrigin(actor.userId(),actor.authVersion(),sessions.desktopOriginReference()));}
    private EnterpriseSessions.DesktopOrigin commit(Live live){return sessions.requireDesktopOriginCommit(live.actor().userId(),live.actor().authVersion(),live.origin().reference());}
    private static EnterpriseException missing(){return new EnterpriseException("TASK_NOT_FOUND",404,"本人任务或凭据操作无法核对");}
}
