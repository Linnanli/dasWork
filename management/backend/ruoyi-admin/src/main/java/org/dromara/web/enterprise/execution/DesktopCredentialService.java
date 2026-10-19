package org.dromara.web.enterprise.execution;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.gateway.*;
import org.dromara.web.enterprise.integration.AiJson;
import org.dromara.web.enterprise.model.DesktopModelCatalogService;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import java.security.SecureRandom;
import java.sql.Timestamp;
import java.util.*;
import static org.dromara.web.enterprise.execution.DesktopCredentialProof.*;

/** Public signed owner of original prepared credentials. Ordinary receipts never contain or replay Key material. */
@Service
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class DesktopCredentialService {
    private record Live(EnterpriseActor actor,EnterpriseSessions.DesktopOrigin origin) { }
    private record Accepted(Intent intent,Live live,Map<String,Object> source,NativeCredentialRuntime runtime) { }
    private final EnterpriseStore store;private final EnterpriseSessions sessions;private final ExecutionInstanceService instances;
    private final ExecutionAdmissionPolicy admissionPolicy;private final DesktopModelCatalogService catalog;
    private final ObjectProvider<NativeCredentialRuntime> runtimes;private final SecureRandom random=new SecureRandom();
    public DesktopCredentialService(EnterpriseStore store,EnterpriseSessions sessions,ExecutionInstanceService instances,
        ExecutionAdmissionPolicy admissionPolicy,DesktopModelCatalogService catalog,ObjectProvider<NativeCredentialRuntime> runtimes) {
        this.store=store;this.sessions=sessions;this.instances=instances;this.admissionPolicy=admissionPolicy;this.catalog=catalog;this.runtimes=runtimes;
    }
    public Map<String,Object> challenge(Intent raw) {
        var input=normalize(raw);String hash=bodyHash(input);var live=live();
        return store.tx(()->{
            var origin=commit(live);var proof=proof(origin,input.executionInstanceId());task(input.taskId(),origin.userId());
            var old=store.jdbc().queryForList("select * from enterprise_ai_credential_challenge where operation_id=?::uuid for update",input.operationId());
            if(!old.isEmpty()){matches(old.getFirst(),input,origin,hash);return challengeView(old.getFirst(),origin,proof);}
            if(!store.jdbc().queryForList("select id from enterprise_ai_operation where id=?::uuid union all select operation_id from enterprise_ai_task_create_challenge where operation_id=?::uuid union all select operation_id from enterprise_ai_generation_challenge where operation_id=?::uuid",input.operationId(),input.operationId(),input.operationId()).isEmpty())throw conflict();
            int count=Objects.requireNonNull(store.jdbc().queryForObject("select count(*) from enterprise_ai_credential_challenge where session_ref=?::uuid and consumed_at is null and expires_at>clock_timestamp()",Integer.class,origin.reference()));
            if(count>=8)throw new EnterpriseException("CREDENTIAL_CHALLENGE_LIMIT",429,"待确认凭据请求过多");
            String id=UUID.randomUUID().toString();byte[] nonce=new byte[32];random.nextBytes(nonce);
            store.jdbc().update("""
                with moment as materialized(select clock_timestamp() now)
                insert into enterprise_ai_credential_challenge(id,operation_id,task_id,session_ref,execution_instance_id,actor_id,preparation_operation_id,expected_version,action,intent,body_hash,nonce,issued_at,expires_at)
                select ?::uuid,?::uuid,?::uuid,?::uuid,?::uuid,?,?::uuid,?,?,?::jsonb,?,?,now,least(now+interval '60 seconds',?::timestamptz,?::timestamptz) from moment
                """,id,input.operationId(),input.taskId(),origin.reference(),input.executionInstanceId(),origin.userId(),input.preparationOperationId(),
                AiJson.version(input.expectedVersion(),false),input.action(),canonical(input),hash,HexFormat.of().formatHex(nonce),Timestamp.from(origin.expiresAt()),proof.get("expires_at"));
            return challengeView(challengeRow(id),origin,proof);
        });
    }
    /** Authorization commits first. Key generation is a separate one-send action with fresh authority checks. */
    public Map<String,Object> issue(Intent raw,String challengeId,String signature) {
        var input=normalize(raw);if(!"ISSUE".equals(input.action()))throw AiJson.invalid();var accepted=authorize(input,challengeId,signature);
        scoped(accepted).execute(accepted.source().get("credential_id").toString());return operation(input.operationId());
    }
    /** Only the request that consumed this signature can receive the original temporary material. GET cannot retry it. */
    public void claim(Intent raw,String challengeId,String signature,LiteLlmAdminAdapter.KeyConsumer recipient) {
        var input=normalize(raw);if(!"CLAIM".equals(input.action())||recipient==null)throw AiJson.invalid();var accepted=authorize(input,challengeId,signature);
        scoped(accepted).claim(accepted.source().get("delivery_id").toString(),accepted.live().origin().reference(),input.executionInstanceId(),recipient);
    }
    public Map<String,Object> operation(String operationId) {
        String id=AiJson.uuid(operationId).toString();var live=live();
        return store.tx(()->{var origin=commit(live);return receipt(id,origin.userId(),origin.enterpriseId());});
    }
    private Accepted authorize(Intent input,String challengeId,String signature) {
        String id=AiJson.uuid(challengeId).toString(),hash=bodyHash(input);var live=live();
        var accepted=store.tx(()->{
            var origin=commit(live);var proof=proof(origin,input.executionInstanceId());var current=task(input.taskId(),origin.userId());
            var challenge=challengeRow(id);matches(challenge,input,origin,hash);
            if(challenge.get("consumed_at")!=null)throw new EnterpriseException("CREDENTIAL_SIGNATURE_REPLAYED",409,"凭据签名已消费，请查询原操作");
            ExecutionProof.verify(proof.get("public_key").toString(),payload(challengeView(challenge,origin,proof)),signature);
            if(store.jdbc().update("update enterprise_ai_credential_challenge set consumed_at=clock_timestamp() where id=?::uuid and consumed_at is null and expires_at>clock_timestamp()",id)!=1)
                throw new EnterpriseException("CREDENTIAL_CHALLENGE_EXPIRED",409,"凭据挑战已到期");
            Map<String,Object> source=null;NativeCredentialRuntime runtime=null;EnterpriseException denial=null;
            try{
                if(!input.expectedVersion().equals(current.get("version").toString()))throw denied("TASK_VERSION_CONFLICT",409);
                if(!"READY".equals(current.get("state")))throw denied("TASK_NOT_READY",409);
                source=requireSourceCommit(input,origin,proof);runtime=runtime();
                if(!store.jdbc().queryForList("select operation_id from enterprise_ai_credential_control_receipt where preparation_operation_id=?::uuid and action=? and state='ACCEPTED'",input.preparationOperationId(),input.action()).isEmpty())throw denied("CREDENTIAL_OPERATION_EXISTS",409);
                if("ISSUE".equals(input.action())) {
                    if(!"ISSUING".equals(store.jdbc().queryForObject("select state from enterprise_ai_native_credential where id=?::uuid",String.class,source.get("credential_id").toString())))throw denied("CREDENTIAL_SOURCE_UNAVAILABLE",410);
                }else if(!Boolean.TRUE.equals(store.jdbc().queryForObject("select exists(select 1 from enterprise_ai_native_credential c join enterprise_ai_native_delivery d on d.id=c.delivery_id where c.id=?::uuid and c.state='ACTIVE' and c.native_expires_at>clock_timestamp() and d.state='AVAILABLE' and d.expires_at>clock_timestamp())",Boolean.class,source.get("credential_id").toString())))throw denied("CREDENTIAL_SOURCE_UNAVAILABLE",410);
            }catch(EnterpriseException failure){if(failure.status()==401)throw failure;denial=failure;}
            store.jdbc().update("""
                insert into enterprise_ai_credential_control_receipt(operation_id,task_id,task_version,action,state,error_code,http_status,preparation_operation_id,credential_id,delivery_id)
                values(?::uuid,?::uuid,?,?,?,?,?,?::uuid,?::uuid,?::uuid)
                """,input.operationId(),input.taskId(),current.get("version"),input.action(),denial==null?"ACCEPTED":"REJECTED",denial==null?null:denial.code(),denial==null?200:denial.status(),
                denial==null?input.preparationOperationId():null,denial==null?source.get("credential_id").toString():null,denial==null?source.get("delivery_id").toString():null);
            var result=receipt(input.operationId(),origin.userId(),origin.enterpriseId());
            store.audit(live.actor(),denial==null?"AUTHORIZE_DESKTOP_CREDENTIAL":"REJECT_DESKTOP_CREDENTIAL","AI_TASK",input.taskId(),null,DesktopCredentialAuditMetadata.from(result),"已签名凭据请求的原准备来源结果");
            return denial==null?new Accepted(input,live,source,runtime):null;
        });
        if(accepted==null){var result=operation(input.operationId());throw new EnterpriseException(result.get("errorCode").toString(),((Number)result.get("httpStatus")).intValue(),"凭据请求已拒绝，可查询原操作回执",Map.of("operationId",input.operationId()));}
        return accepted;
    }
    private GatewayCredentialService scoped(Accepted accepted) {
        return accepted.runtime().coordinator().withCurrentAuthority(()->{
            var origin=commit(accepted.live());var proof=proof(origin,accepted.intent().executionInstanceId());task(accepted.intent().taskId(),origin.userId());
            requireSourceCommit(accepted.intent(),origin,proof);
        });
    }
    private Map<String,Object> requireSourceCommit(Intent input,EnterpriseSessions.DesktopOrigin origin,Map<String,Object> proof) {
        var now=Objects.requireNonNull(store.jdbc().queryForObject("select clock_timestamp()",Timestamp.class)).toInstant();
        var rows=store.jdbc().queryForList("select p.*,g.model_id,g.model_revision,g.thread_id from enterprise_ai_generation_preparation p join enterprise_ai_generation g using(task_id,generation) where p.operation_id=?::uuid and p.task_id=?::uuid",input.preparationOperationId(),input.taskId());
        if(rows.size()!=1)throw denied("CREDENTIAL_PREPARATION_UNAVAILABLE",409);var p=rows.getFirst();
        if(!origin.reference().equals(p.get("runtime_session_ref").toString())||!input.executionInstanceId().equals(p.get("runtime_execution_instance_id").toString())
            ||!input.expectedVersion().equals(p.get("task_version").toString())
            ||!Boolean.TRUE.equals(store.jdbc().queryForObject("select enterprise_ai_prepared_credential_source_is_current(?::uuid)",Boolean.class,p.get("binding_id").toString())))throw denied("CREDENTIAL_SOURCE_UNAVAILABLE",410);
        admissionPolicy.requireCurrent(new ExecutionRuntimeQualification.Scope(origin.enterpriseId(),origin.userId(),origin.authVersion(),origin.reference(),input.executionInstanceId(),proof.get("key_fingerprint").toString(),now),p);
        final DesktopModelCatalogService.Catalog current;
        try{current=catalog.currentCommit(origin);}catch(EnterpriseException failure){if(failure.status()==401)throw failure;throw denied("MODEL_CATALOG_UNAVAILABLE",503);}
        var model=current.models().stream().filter(item->item.id().equals(p.get("model_id").toString())).findFirst();
        if(model.isEmpty()||!current.policyEpoch().equals(p.get("policy_epoch").toString())||!current.catalogVersion().equals(p.get("catalog_version").toString())
            ||!model.get().revision().equals(p.get("model_revision").toString())||!model.get().priceRevision().equals(p.get("price_revision").toString())
            ||!model.get().capabilityDigest().equals(p.get("capability_digest")))throw denied("MODEL_RESELECT_REQUIRED",409);
        return p;
    }
    private NativeCredentialRuntime runtime() {var value=runtimes.getIfUnique();if(value==null)throw denied("NATIVE_CREDENTIAL_RUNTIME_UNAVAILABLE",503);value.coordinator();return value;}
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
    private Map<String,Object> proof(EnterpriseSessions.DesktopOrigin origin,String id){instances.requireCurrentProofCommit(origin.userId(),origin.authVersion(),origin.reference(),id);return store.jdbc().queryForMap("select * from enterprise_ai_execution_instance where id=?::uuid and session_ref=?::uuid",id,origin.reference());}
    private Map<String,Object> task(String id,long actor){var rows=store.jdbc().queryForList("select t.* from enterprise_ai_task t join enterprise_ai_desktop_task_owner o on o.task_id=t.id where t.id=?::uuid and o.actor_id=? for update of t",id,actor);if(rows.size()!=1)throw missing();return rows.getFirst();}
    private Map<String,Object> challengeRow(String id){var rows=store.jdbc().queryForList("select * from enterprise_ai_credential_challenge where id=?::uuid for update",id);if(rows.size()!=1)throw missing();return rows.getFirst();}
    private void matches(Map<String,Object> row,Intent input,EnterpriseSessions.DesktopOrigin origin,String hash){
        if(EnterpriseStore.number(row.get("actor_id"))!=origin.userId())throw missing();
        if(!origin.reference().equals(row.get("session_ref").toString())||!input.executionInstanceId().equals(row.get("execution_instance_id").toString())||!input.operationId().equals(row.get("operation_id").toString())||!hash.equals(row.get("body_hash")))throw conflict();
    }
    private Map<String,Object> challengeView(Map<String,Object> row,EnterpriseSessions.DesktopOrigin origin,Map<String,Object> proof){
        Map<String,Object> out=new LinkedHashMap<>();String action=row.get("action").toString();out.put("schemaVersion",1);out.put("profile",profile(action));out.put("method","POST");out.put("path",path(row.get("task_id").toString(),action));out.put("action",action);
        out.put("challengeId",row.get("id").toString());out.put("operationId",row.get("operation_id").toString());out.put("taskId",row.get("task_id").toString());out.put("enterpriseId",origin.enterpriseId());out.put("sessionRef",origin.reference());out.put("executionInstanceId",row.get("execution_instance_id").toString());out.put("keyFingerprint",proof.get("key_fingerprint"));out.put("bodyHash",row.get("body_hash"));out.put("nonce",row.get("nonce"));out.put("issuedAt",EnterpriseStore.instant(row.get("issued_at")).toString());out.put("expiresAt",EnterpriseStore.instant(row.get("expires_at")).toString());return out;
    }
    private static byte[] payload(Map<String,Object> c){return DesktopCredentialProof.payload(c.get("action").toString(),c.get("taskId").toString(),c.get("bodyHash").toString(),c.get("nonce").toString(),c.get("issuedAt").toString(),c.get("expiresAt").toString(),c.get("enterpriseId").toString(),c.get("sessionRef").toString(),c.get("executionInstanceId").toString(),c.get("keyFingerprint").toString(),c.get("challengeId").toString(),c.get("operationId").toString());}
    private static EnterpriseException denied(String code,int status){return new EnterpriseException(code,status,"原准备凭据当前来源或资格不可核对");}
    private static EnterpriseException missing(){return new EnterpriseException("TASK_NOT_FOUND",404,"本人任务或凭据操作无法核对");}
    private static EnterpriseException conflict(){return new EnterpriseException("CREDENTIAL_CONTROL_CONFLICT",409,"原凭据操作意图不可更换");}
}
