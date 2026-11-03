package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.execution.*;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.sql.Timestamp;
import java.util.*;
import static org.dromara.web.enterprise.execution.DesktopCredentialReplacementProof.*;

/** Signed renewal/preparation only. Receipts carry metadata, never Key material, adoption or model-send authority. */
@Service
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class DesktopCredentialReplacementService {
    private record Live(EnterpriseActor actor,EnterpriseSessions.DesktopOrigin origin){ }
    private final EnterpriseStore store;private final EnterpriseSessions sessions;private final ExecutionInstanceService instances;
    private final ObjectProvider<NativeBusinessRequestAuthority> authorities;private final ObjectProvider<NativeCredentialReplacementIntentService> replacements;
    private final SecureRandom random=new SecureRandom();
    public DesktopCredentialReplacementService(EnterpriseStore store,EnterpriseSessions sessions,ExecutionInstanceService instances,
        ObjectProvider<NativeBusinessRequestAuthority> authorities,ObjectProvider<NativeCredentialReplacementIntentService> replacements){
        this.store=store;this.sessions=sessions;this.instances=instances;this.authorities=authorities;this.replacements=replacements;
    }
    public Map<String,Object> challenge(Intent raw){var input=normalize(raw);var live=live();return store.tx(()->{
        var origin=commit(live);var proof=proof(origin,input.executionInstanceId());owned(input.taskId(),origin.userId());
        var old=store.jdbc().queryForList("select * from enterprise_ai_credential_replacement_challenge where operation_id=?::uuid for update",input.operationId());
        if(!old.isEmpty()){matches(old.getFirst(),input,origin);return challengeView(old.getFirst(),origin,proof);}
        if(!store.jdbc().queryForList("select id from enterprise_ai_operation where id=?::uuid union all select operation_id from enterprise_ai_task_create_challenge where operation_id=?::uuid union all select operation_id from enterprise_ai_generation_challenge where operation_id=?::uuid union all select operation_id from enterprise_ai_credential_challenge where operation_id=?::uuid union all select operation_id from enterprise_ai_credential_cleanup_challenge where operation_id=?::uuid union all select operation_id from enterprise_ai_generation_lifecycle_challenge where operation_id=?::uuid union all select operation_id from enterprise_ai_generation_closure_challenge where operation_id=?::uuid",input.operationId(),input.operationId(),input.operationId(),input.operationId(),input.operationId(),input.operationId(),input.operationId()).isEmpty())throw denied("REPLACEMENT_OPERATION_CONFLICT");
        int count=Objects.requireNonNull(store.jdbc().queryForObject("select count(*) from enterprise_ai_credential_replacement_challenge where session_ref=?::uuid and consumed_at is null and expires_at>clock_timestamp()",Integer.class,origin.reference()));
        if(count>=8)throw new EnterpriseException("REPLACEMENT_CHALLENGE_LIMIT",429,"待确认换 Key 请求过多");
        byte[] nonce=new byte[32];random.nextBytes(nonce);String id=UUID.randomUUID().toString();
        store.jdbc().update("""
            with moment as materialized(select clock_timestamp() now)
            insert into enterprise_ai_credential_replacement_challenge(id,operation_id,task_id,generation,preparation_operation_id,session_ref,execution_instance_id,actor_id,intent,body_hash,nonce,issued_at,expires_at)
            select ?::uuid,?::uuid,?::uuid,?,?::uuid,?::uuid,?::uuid,?,?::jsonb,?,?,now,least(now+interval '60 seconds',?::timestamptz,?::timestamptz) from moment
            """,id,input.operationId(),input.taskId(),AiJson.version(input.generation(),false),input.preparationOperationId(),origin.reference(),input.executionInstanceId(),origin.userId(),
            canonical(input),bodyHash(input),HexFormat.of().formatHex(nonce),Timestamp.from(origin.expiresAt()),proof.get("expires_at"));
        return challengeView(row(id),origin,proof);
    });}
    /** Signature consumption, lease CAS, candidate, original receipt and audit share one short PG transaction. */
    public Map<String,Object> prepare(Intent raw,String challengeId,String signature){var input=normalize(raw);String id=AiJson.uuid(challengeId).toString();var live=live();
        var result=store.tx(()->{
            var origin=commit(live);var proof=proof(origin,input.executionInstanceId());var task=owned(input.taskId(),origin.userId());
            var c=row(id);matches(c,input,origin);
            if(c.get("consumed_at")!=null)throw new EnterpriseException("REPLACEMENT_SIGNATURE_REPLAYED",409,"换 Key 签名已消费，请查询原操作");
            ExecutionProof.verify(proof.get("public_key").toString(),payload(challengeView(c,origin,proof)),signature);
            if(store.jdbc().update("update enterprise_ai_credential_replacement_challenge set consumed_at=clock_timestamp() where id=?::uuid and consumed_at is null and expires_at>clock_timestamp()",id)!=1)
                throw new EnterpriseException("REPLACEMENT_CHALLENGE_EXPIRED",409,"换 Key 挑战已到期");
            String original=null;EnterpriseException denial=null;NativeCredentialReplacementIntentService replacement=null;
            NativeBusinessRequestAuthority.ReplacementScope source=null;
            try{
                if(!input.expectedVersion().equals(task.get("version").toString()))throw denied("TASK_VERSION_CONFLICT");
                var sources=store.jdbc().queryForList("select * from enterprise_ai_generation_preparation where operation_id=?::uuid and task_id=?::uuid and generation=?",input.preparationOperationId(),input.taskId(),AiJson.version(input.generation(),false));
                if(sources.size()!=1)throw denied("REPLACEMENT_SOURCE_UNAVAILABLE");var p=sources.getFirst();
                if(!origin.reference().equals(p.get("runtime_session_ref").toString())||!input.executionInstanceId().equals(p.get("runtime_execution_instance_id").toString()))throw denied("REPLACEMENT_OWNER_CONFLICT");
                var leaves=store.jdbc().queryForList("""
                    select id from enterprise_ai_native_credential
                    where binding_id=?::uuid and lease_id=?::uuid and enterprise_ai_native_credential_is_execution_leaf(id)
                    """,p.get("binding_id").toString(),p.get("lease_id").toString());
                if(leaves.size()!=1)throw denied("REPLACEMENT_SOURCE_UNAVAILABLE");
                original=leaves.getFirst().get("id").toString();var authority=authorities.getIfUnique();replacement=replacements.getIfUnique();
                if(authority==null||replacement==null)throw new EnterpriseException("REPLACEMENT_RUNTIME_UNAVAILABLE",503,"换 Key 运行配置尚不可用");
                source=authority.requireReplacementSourceCommit(original,AiJson.version(input.expectedLeaseSequence(),false));
                if(!store.jdbc().queryForList("select credential_id from enterprise_ai_native_credential_replacement where replaces_credential_id=?::uuid",original).isEmpty())throw denied("NATIVE_CREDENTIAL_REPLACEMENT_CONFLICT");
                new GatewayBindingLeaseService(store).requireRenewalWindowCommit(p.get("lease_id").toString());
            }catch(EnterpriseException failure){if(failure.status()==401)throw failure;denial=failure;}
            NativeCredentialReplacementIntentService.Renewed prepared=null;
            if(denial==null)prepared=replacement.renewAndPrepareCurrentCommit(candidate(input.operationId(),"credential"),candidate(input.operationId(),"delivery"),original,source);
            store.jdbc().update("""
                insert into enterprise_ai_credential_replacement_receipt(operation_id,state,error_code,http_status,replaces_credential_id,credential_id,delivery_id,lease_id,lease_sequence_before,lease_sequence_after,lease_expires_at)
                values(?::uuid,?,?,?,?::uuid,?::uuid,?::uuid,?::uuid,?,?,?::timestamptz)
                """,input.operationId(),denial==null?"ACCEPTED":"REJECTED",denial==null?null:denial.code(),denial==null?200:denial.status(),
                denial==null?original:null,prepared==null?null:prepared.credential().id(),prepared==null?null:prepared.credential().deliveryId(),
                prepared==null?null:prepared.lease().id(),prepared==null?null:AiJson.version(input.expectedLeaseSequence(),false),prepared==null?null:prepared.lease().sequence(),prepared==null?null:Timestamp.from(prepared.lease().expiresAt()));
            var receipt=receipt(input.operationId(),origin);
            store.audit(live.actor(),denial==null?"PREPARE_DESKTOP_KEY_REPLACEMENT":"REJECT_DESKTOP_KEY_REPLACEMENT","AI_TASK",input.taskId(),null,DesktopCredentialAuditMetadata.from(receipt),"签名续租与候选准备；不证明新 Key 签发、采用或旧 Key 撤销");
            return receipt;
        });
        if("REJECTED".equals(result.get("state")))throw new EnterpriseException(result.get("errorCode").toString(),((Number)result.get("httpStatus")).intValue(),"换 Key 准备已拒绝，请查询原操作",Map.of("operationId",input.operationId()));
        return result;
    }
    /** Read-only original snapshot. A new owner session may recover it, never renew or receive material through GET. */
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
    private Map<String,Object> proof(EnterpriseSessions.DesktopOrigin origin,String id){instances.requireCurrentProofCommit(origin.userId(),origin.authVersion(),origin.reference(),id);return store.jdbc().queryForMap("select * from enterprise_ai_execution_instance where id=?::uuid and session_ref=?::uuid",id,origin.reference());}
    private Map<String,Object> owned(String id,long actor){var rows=store.jdbc().queryForList("select t.* from enterprise_ai_task t join enterprise_ai_desktop_task_owner o on o.task_id=t.id where t.id=?::uuid and o.actor_id=? for update of t",id,actor);if(rows.size()!=1)throw missing();return rows.getFirst();}
    private Map<String,Object> row(String id){var rows=store.jdbc().queryForList("select * from enterprise_ai_credential_replacement_challenge where id=?::uuid for update",id);if(rows.size()!=1)throw missing();return rows.getFirst();}
    private static void matches(Map<String,Object> row,Intent i,EnterpriseSessions.DesktopOrigin origin){if(EnterpriseStore.number(row.get("actor_id"))!=origin.userId())throw missing();if(!i.operationId().equals(row.get("operation_id").toString())||!origin.reference().equals(row.get("session_ref").toString())||!i.executionInstanceId().equals(row.get("execution_instance_id").toString())||!bodyHash(i).equals(row.get("body_hash")))throw denied("REPLACEMENT_INTENT_CONFLICT");}
    private Map<String,Object> challengeView(Map<String,Object> row,EnterpriseSessions.DesktopOrigin origin,Map<String,Object> proof){Map<String,Object> out=new LinkedHashMap<>();out.put("schemaVersion",1);out.put("profile",PROFILE);out.put("method","POST");out.put("path",path(row.get("task_id").toString(),row.get("generation").toString()));out.put("enterpriseId",origin.enterpriseId());out.put("keyFingerprint",proof.get("key_fingerprint"));
        for(String key:List.of("id","operation_id","task_id","generation","session_ref","execution_instance_id","body_hash","nonce"))out.put(switch(key){case "id"->"challengeId";case "operation_id"->"operationId";case "task_id"->"taskId";case "session_ref"->"sessionRef";case "execution_instance_id"->"executionInstanceId";case "body_hash"->"bodyHash";default->key;},row.get(key).toString());
        out.put("issuedAt",EnterpriseStore.instant(row.get("issued_at")).toString());out.put("expiresAt",EnterpriseStore.instant(row.get("expires_at")).toString());return out;}
    private static byte[] payload(Map<String,Object> c){return DesktopCredentialReplacementProof.payload(c.get("taskId").toString(),c.get("generation").toString(),c.get("bodyHash").toString(),c.get("nonce").toString(),c.get("issuedAt").toString(),c.get("expiresAt").toString(),c.get("enterpriseId").toString(),c.get("sessionRef").toString(),c.get("executionInstanceId").toString(),c.get("keyFingerprint").toString(),c.get("challengeId").toString(),c.get("operationId").toString());}
    private static String candidate(String operation,String kind){return UUID.nameUUIDFromBytes((PROFILE+":"+operation+":"+kind).getBytes(StandardCharsets.US_ASCII)).toString();}
    private static EnterpriseException denied(String code){return new EnterpriseException(code,409,"换 Key 的当前归属、版本或原准备来源无法核对");}
    private static EnterpriseException missing(){return new EnterpriseException("TASK_NOT_FOUND",404,"本人任务或原换 Key 操作无法核对");}
}
