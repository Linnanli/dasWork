package org.dromara.web.enterprise.execution;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.AiJson;
import org.dromara.web.enterprise.model.DesktopModelCatalogService;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import java.security.SecureRandom;
import java.sql.Timestamp;
import java.util.*;
import static org.dromara.web.enterprise.execution.DesktopGenerationProof.*;

/** Signed generation preparation and durable original outcomes. PREPARED never authorizes admission, native turn or dispatch. */
@Service
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class DesktopGenerationService {
    private record Live(EnterpriseActor actor,EnterpriseSessions.DesktopOrigin origin) { }
    private record Assessment(EnterpriseException denial,ExecutionAdmissionPolicy.Admission admission) { }
    private final EnterpriseStore store;private final EnterpriseSessions sessions;private final ExecutionInstanceService instances;
    private final ExecutionAdmissionPolicy admissionPolicy;private final DesktopModelCatalogService catalog;private final AiJson json;
    private final TaskExecutionLimitService limits;private final DesktopGenerationPreparationService preparation;
    private final SecureRandom random=new SecureRandom();
    public DesktopGenerationService(EnterpriseStore store,EnterpriseSessions sessions,ExecutionInstanceService instances,
        ExecutionAdmissionPolicy admissionPolicy,DesktopModelCatalogService catalog,AiJson json,
        TaskExecutionLimitService limits,DesktopGenerationPreparationService preparation) {
        this.store=store;this.sessions=sessions;this.instances=instances;this.admissionPolicy=admissionPolicy;this.catalog=catalog;this.json=json;
        this.limits=limits;this.preparation=preparation;
    }
    public Map<String,Object> challenge(Intent raw) {
        Intent input=normalize(raw);String hash=bodyHash(input);var live=live();
        return store.tx(()-> {
            var origin=commit(live);var proof=proof(origin,input.executionInstanceId());task(input.taskId(),origin.userId());thread(input);
            var old=store.jdbc().queryForList("select * from enterprise_ai_generation_challenge where operation_id=?::uuid for update",input.operationId());
            if(!old.isEmpty()){matches(old.getFirst(),input,origin,hash);return challengeView(old.getFirst(),origin,proof);}
            requireOperationAvailable(input.operationId());
            Integer pending=store.jdbc().queryForObject("select count(*) from enterprise_ai_generation_challenge where session_ref=?::uuid and consumed_at is null and expires_at>clock_timestamp()",Integer.class,origin.reference());
            if(pending!=null&&pending>=8)throw new EnterpriseException("GENERATION_CHALLENGE_LIMIT",429,"待确认代次请求过多");
            String id=UUID.randomUUID().toString();byte[] nonce=new byte[32];random.nextBytes(nonce);
            store.jdbc().update("""
                with moment as materialized(select clock_timestamp() now)
                insert into enterprise_ai_generation_challenge(id,operation_id,task_id,session_ref,execution_instance_id,actor_id,native_thread_id,expected_version,intent,body_hash,nonce,issued_at,expires_at)
                select ?::uuid,?::uuid,?::uuid,?::uuid,?::uuid,?,?,?,?::jsonb,?,?,now,least(now+interval '60 seconds',?::timestamptz,?::timestamptz) from moment
                """,id,input.operationId(),input.taskId(),origin.reference(),input.executionInstanceId(),origin.userId(),input.nativeThreadId(),AiJson.version(input.expectedVersion(),false),
                canonical(input),hash,HexFormat.of().formatHex(nonce),Timestamp.from(origin.expiresAt()),proof.get("expires_at"));
            return challengeView(challengeRow(id),origin,proof);
        });
    }
    /** Valid signatures, original outcome and audit commit together. Replaying the operation never prepares again. */
    public Map<String,Object> create(Intent raw,String challengeId,String signature) {
        Intent input=normalize(raw);String id=AiJson.uuid(challengeId).toString(),hash=bodyHash(input);var live=live();
        Map<String,Object> receipt=store.tx(()-> {
            var origin=commit(live);var proof=proof(origin,input.executionInstanceId());var current=task(input.taskId(),origin.userId());thread(input);
            var challenge=challengeRow(id);matches(challenge,input,origin,hash);
            if(challenge.get("consumed_at")!=null)throw new EnterpriseException("GENERATION_SIGNATURE_REPLAYED",409,"代次签名已消费，请查询原操作");
            ExecutionProof.verify(proof.get("public_key").toString(),payload(challengeView(challenge,origin,proof)),signature);
            if(store.jdbc().update("update enterprise_ai_generation_challenge set consumed_at=clock_timestamp() where id=?::uuid and consumed_at is null and expires_at>clock_timestamp()",id)!=1)
                throw new EnterpriseException("GENERATION_CHALLENGE_EXPIRED",409,"代次挑战已到期");
            var assessed=assess(input,current,origin,proof);var denial=assessed.denial();
            if(denial==null)preparation.prepareCommit(input,assessed.admission());
            else store.jdbc().update("insert into enterprise_ai_generation_control_receipt(operation_id,task_id,task_version,state,error_code,http_status) values(?::uuid,?::uuid,?,'REJECTED',?,?)",
                input.operationId(),input.taskId(),current.get("version"),denial.code(),denial.status());
            var result=receipt(input.operationId(),origin.userId(),origin.enterpriseId());
            store.audit(live.actor(),denial==null?"PREPARE_DESKTOP_GENERATION":"REJECT_DESKTOP_GENERATION","AI_TASK",input.taskId(),null,result,"已签名代次请求的原准备结果");
            return result;
        });
        if("REJECTED".equals(receipt.get("state")))throw new EnterpriseException(receipt.get("errorCode").toString(),((Number)receipt.get("httpStatus")).intValue(),"代次请求已拒绝，可查询原操作回执",Map.of("operationId",input.operationId()));
        return receipt;
    }
    public Map<String,Object> operation(String operationId) {
        String id=AiJson.uuid(operationId).toString();var live=live();
        return store.tx(()->{var origin=commit(live);return receipt(id,origin.userId(),origin.enterpriseId());});
    }
    private Assessment assess(Intent input,Map<String,Object> current,EnterpriseSessions.DesktopOrigin origin,Map<String,Object> proof) {
        if(!input.expectedVersion().equals(current.get("version").toString()))return rejected("TASK_VERSION_CONFLICT",409);
        if(!(input.resumeFromGeneration()==null?"READY":"CLOSED").equals(current.get("state")))return rejected("TASK_NOT_READY",409);
        if(!store.jdbc().queryForList("select generation from enterprise_ai_generation where task_id=?::uuid and state in ('PREPARED','READY','RUNNING','STOPPING')",input.taskId()).isEmpty())return rejected("GENERATION_ACTIVE",409);
        var now=Objects.requireNonNull(store.jdbc().queryForObject("select clock_timestamp()",Timestamp.class)).toInstant();
        final ExecutionAdmissionPolicy.Admission admission;
        try {
            admission=admissionPolicy.prepare(new ExecutionRuntimeQualification.Scope(origin.enterpriseId(),origin.userId(),origin.authVersion(),origin.reference(),input.executionInstanceId(),proof.get("key_fingerprint").toString(),now),
                origin.expiresAt().isBefore(EnterpriseStore.instant(proof.get("expires_at")))?origin.expiresAt():EnterpriseStore.instant(proof.get("expires_at")));
        }catch(EnterpriseException failure){return rejected(failure.code(),failure.status());}
        var choice=input.selection();
        if(choice==null)return rejected("MODEL_RESELECT_REQUIRED",409);
        // The original scope is locked throughout this current catalog/policy calculation; caller choices are never grants.
        var models=catalog.currentCommit(origin);var model=models.models().stream().filter(item->item.id().equals(choice.modelId())).findFirst();
        if(!choice.policyEpoch().equals(models.policyEpoch())||!choice.catalogVersion().equals(models.catalogVersion())||model.isEmpty()
            ||!choice.revision().equals(model.get().revision())||!choice.priceRevision().equals(model.get().priceRevision())||!choice.capabilityDigest().equals(model.get().capabilityDigest()))return rejected("MODEL_RESELECT_REQUIRED",409);
        if(!"REUSE".equals(input.contextMode()))return rejected("GENERATION_RECOVERY_UNAVAILABLE",409);
        if(input.resumeFromGeneration()==null&&!store.jdbc().queryForList("select generation from enterprise_ai_generation where task_id=?::uuid",input.taskId()).isEmpty())return rejected("GENERATION_RECOVERY_UNAVAILABLE",409);
        try{limits.requirePreparationCommit(input.taskId(),input.resumeFromGeneration(),input.nativeThreadId());}catch(EnterpriseException failure){return rejected(failure.code(),failure.status());}
        return new Assessment(null,admission);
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
    private Map<String,Object> task(String task,long actor) {
        var rows=store.jdbc().queryForList("select t.* from enterprise_ai_task t join enterprise_ai_desktop_task_owner o on o.task_id=t.id where t.id=?::uuid and o.actor_id=? for update of t",task,actor);
        if(rows.size()!=1)throw missing();return rows.getFirst();
    }
    private void thread(Intent input) {
        if(store.jdbc().queryForList("select native_thread_id from enterprise_ai_task_thread where task_id=?::uuid and native_thread_id=?",input.taskId(),input.nativeThreadId()).size()!=1)
            throw new EnterpriseException("TASK_THREAD_NOT_OWNED",409,"原生会话尚未核对为本任务所有");
    }
    private Map<String,Object> proof(EnterpriseSessions.DesktopOrigin origin,String id) {
        instances.requireCurrentProofCommit(origin.userId(),origin.authVersion(),origin.reference(),id);
        return store.jdbc().queryForMap("select * from enterprise_ai_execution_instance where id=?::uuid and session_ref=?::uuid",id,origin.reference());
    }
    private Map<String,Object> challengeRow(String id) {var rows=store.jdbc().queryForList("select * from enterprise_ai_generation_challenge where id=?::uuid for update",id);if(rows.size()!=1)throw missing();return rows.getFirst();}
    private void matches(Map<String,Object> row,Intent input,EnterpriseSessions.DesktopOrigin origin,String hash) {
        if(EnterpriseStore.number(row.get("actor_id"))!=origin.userId())throw missing();
        if(!input.taskId().equals(row.get("task_id").toString())||!origin.reference().equals(row.get("session_ref").toString())||!input.executionInstanceId().equals(row.get("execution_instance_id").toString())
            ||!input.operationId().equals(row.get("operation_id").toString())||!hash.equals(row.get("body_hash")))throw conflict();
    }
    private Map<String,Object> challengeView(Map<String,Object> row,EnterpriseSessions.DesktopOrigin origin,Map<String,Object> proof) {
        Map<String,Object> out=new LinkedHashMap<>();out.put("schemaVersion",1);out.put("profile",PROFILE);out.put("method","POST");out.put("path",path(row.get("task_id").toString()));
        out.put("challengeId",row.get("id").toString());out.put("operationId",row.get("operation_id").toString());out.put("taskId",row.get("task_id").toString());out.put("executionInstanceId",row.get("execution_instance_id").toString());
        out.put("enterpriseId",origin.enterpriseId());out.put("sessionRef",origin.reference());out.put("keyFingerprint",proof.get("key_fingerprint"));out.put("bodyHash",row.get("body_hash"));out.put("nonce",row.get("nonce"));
        out.put("issuedAt",EnterpriseStore.instant(row.get("issued_at")).toString());out.put("expiresAt",EnterpriseStore.instant(row.get("expires_at")).toString());return out;
    }
    private static byte[] payload(Map<String,Object> c){return DesktopGenerationProof.payload(c.get("taskId").toString(),c.get("bodyHash").toString(),c.get("nonce").toString(),c.get("issuedAt").toString(),c.get("expiresAt").toString(),c.get("enterpriseId").toString(),c.get("sessionRef").toString(),c.get("executionInstanceId").toString(),c.get("keyFingerprint").toString(),c.get("challengeId").toString(),c.get("operationId").toString());}
    private Live live(){var actor=sessions.requireDesktop();return new Live(actor,sessions.requireDesktopOrigin(actor.userId(),actor.authVersion(),sessions.desktopOriginReference()));}
    private EnterpriseSessions.DesktopOrigin commit(Live live){return sessions.requireDesktopOriginCommit(live.actor().userId(),live.actor().authVersion(),live.origin().reference());}
    private void requireOperationAvailable(String id) {
        if(!store.jdbc().queryForList("select operation_id from enterprise_ai_task_create_challenge where operation_id=?::uuid union all select id from enterprise_ai_operation where id=?::uuid union all select operation_id from enterprise_ai_credential_challenge where operation_id=?::uuid",id,id,id).isEmpty())throw conflict();
    }
    private static EnterpriseException missing(){return new EnterpriseException("TASK_NOT_FOUND",404,"本人任务或代次操作无法核对");}
    private static EnterpriseException conflict(){return new EnterpriseException("GENERATION_CREATE_CONFLICT",409,"原代次操作意图不可更换");}
    private static Assessment rejected(String code,int status){return new Assessment(new EnterpriseException(code,status,"代次请求未取得运行授权"),null);}
}
