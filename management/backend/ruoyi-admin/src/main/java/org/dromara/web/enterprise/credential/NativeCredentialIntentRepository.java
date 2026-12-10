package org.dromara.web.enterprise.credential;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.gateway.NativeCredentialApiAdapter;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import java.time.Instant;
import java.util.*;
import static org.dromara.web.enterprise.credential.NativeSecretContentHmac.*;

/** Durable non-secret authority. A send claim survives crashes and is never available to an outbox takeover. */
@Component
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class NativeCredentialIntentRepository {
    public record Plan(Intent content,Stamp stamp,long providerConfigVersion,String sendState,long version,
                       String sendClaim,Instant claimedAt,Instant writeAckAt,String observedPresence,Instant observedAt) {
        public NativeCredentialApiAdapter.Reference reference(){return new NativeCredentialApiAdapter.Reference(content.providerId(),content.credentialVersion(),content.originCommandId(),content.operationId());}
        @Override public String toString(){return "NativeCredentialIntent[operationId="+content.operationId()+",sendState="+sendState+",content=<redacted>]";}
    }
    public record Claim(String operationId,String token,NativeCredentialApiAdapter.Reference reference) { }
    private final EnterpriseStore store;private final AiJson json;
    public NativeCredentialIntentRepository(EnterpriseStore store,AiJson json){this.store=store;this.json=json;}
    public boolean providerStillMatches(Plan plan){
        Integer matches=store.jdbc().queryForObject("""
            select count(*) from enterprise_ai_provider where id=? and version=? and current_config_version=?
             and current_credential_version is not distinct from ?::bigint and state<>'ARCHIVED'
            """,Integer.class,plan.content().providerId(),Long.parseLong(plan.content().expectedVersion()),plan.providerConfigVersion(),plan.content().baseCredentialVersion());
        return Integer.valueOf(1).equals(matches);
    }
    public Optional<Plan> byCommand(String command){return find("origin_command_id=?",command);}
    public Plan get(String operationId){return find("operation_id=?::uuid",AiJson.uuid(operationId).toString()).orElseThrow(()->new EnterpriseException("NOT_FOUND",404,"原生凭据意图不存在"));}
    private Optional<Plan> find(String filter,Object id){
        var rows=store.jdbc().queryForList("select * from enterprise_ai_native_provider_credential where "+filter,id);
        return rows.isEmpty()?Optional.empty():Optional.of(plan(rows.getFirst()));
    }
    public void register(Intent content,Stamp stamp,long config){
        requireTransaction();store.jdbc().update("""
            insert into enterprise_ai_native_provider_credential(operation_id,origin_command_id,actor_id,provider_id,credential_version,
              base_credential_version,provider_config_version,expected_provider_version,preview_id,field_plan,
              content_hmac,content_key_id,content_algorithm,content_canonical_version)
            values(?::uuid,?,?,?,?,?,?,?,?::uuid,?::jsonb,?,?,?,?)
            """,content.operationId(),content.originCommandId(),content.actorId(),content.providerId(),content.credentialVersion(),content.baseCredentialVersion(),
            config,Long.parseLong(content.expectedVersion()),content.previewId(),json.write(content.fields()),stamp.hash(),stamp.keyId(),stamp.algorithm(),stamp.canonicalVersion());
    }
    /** Must follow current actor/provider/operation checks in the same short transaction. */
    public Claim claim(EnterpriseActor actor,String session,String command,Plan original,long operationVersion,boolean recovery){
        requireTransaction();Plan current=get(original.content().operationId());if(!"NOT_STARTED".equals(current.sendState()))throw unavailable();
        String id=current.content().operationId(),token=UUID.randomUUID().toString();
        int moved=store.jdbc().update("""
            update enterprise_ai_operation set version=version+1,state='RUNNING',phase='APPLYING_NATIVE',error_code=null,updated_at=clock_timestamp()
             where id=?::uuid and version=? and not cancel_requested and execution_backend='LITELLM_DB_API'
              and ((state='ACCEPTED' and phase='APPLYING_NATIVE') or (state='RUNNING' and phase in ('APPLYING_NATIVE','WAITING_FOR_SECRET')))
            """,id,operationVersion);
        if(moved!=1)throw unavailable();
        if(recovery)store.jdbc().update("""
            insert into enterprise_ai_operation_authorization(id,operation_id,operation_version,command_id,actor_id,actor_login,
              actor_auth_version,origin_session_ref,action) values(?::uuid,?::uuid,?,?,?,?,?,?::uuid,'RESUBMIT_SECRET')
            """,UUID.randomUUID().toString(),id,operationVersion+1,command,actor.userId(),actor.login(),actor.authVersion(),session);
        int claimed=store.jdbc().update("""
            update enterprise_ai_native_provider_credential set version=version+1,send_state='SEND_CLAIMED',send_claim=?::uuid,
              sender_command_id=?,sender_actor_id=?,sender_session_ref=?::uuid,claimed_at=clock_timestamp(),updated_at=clock_timestamp()
             where operation_id=?::uuid and version=? and send_state='NOT_STARTED'
            """,token,command,actor.userId(),session,id,current.version());
        if(claimed!=1)throw unavailable();enqueue(id,operationVersion+1);
        return new Claim(id,token,current.reference());
    }
    /** Facts from the original sender can be retained after cancellation, lease loss or session expiry. */
    public void acknowledge(Claim claim,NativeCredentialApiAdapter.WriteAcknowledgement ack){
        if(ack==null || !claim.reference().equals(ack.reference()))throw unavailable();
        store.tx(()->{store.lockInstance();lockOperation(claim.operationId());Plan current=get(claim.operationId());
            if(!claim.token().equals(current.sendClaim()))throw unavailable();
            if(current.writeAckAt()==null){store.jdbc().update("""
                update enterprise_ai_native_provider_credential set write_ack_at=clock_timestamp(),version=version+1,updated_at=clock_timestamp()
                 where operation_id=?::uuid and send_claim=?::uuid and write_ack_at is null
                """,claim.operationId(),claim.token());wake(claim.operationId());}return null;});
    }
    public void uncertain(Claim claim){store.tx(()->{store.lockInstance();lockOperation(claim.operationId());if(!claim.token().equals(get(claim.operationId()).sendClaim()))throw unavailable();wake(claim.operationId());return null;});}
    /** Masked presence is observation only and never synthesizes a write ACK. */
    public void observe(String operationId,boolean present){store.tx(()->{store.lockInstance();lockOperation(operationId);
        store.jdbc().update("""
            update enterprise_ai_native_provider_credential set observed_presence=?,observed_at=clock_timestamp(),version=version+1,updated_at=clock_timestamp()
             where operation_id=?::uuid and send_state='SEND_CLAIMED'
            """,present?"PRESENT":"ABSENT",operationId);return null;});}
    public Map<String,Object> lockOperation(String operationId){
        requireTransaction();var rows=store.jdbc().queryForList("select * from enterprise_ai_operation where id=?::uuid for update",AiJson.uuid(operationId).toString());
        if(rows.isEmpty())throw new EnterpriseException("NOT_FOUND",404,"操作不存在");return rows.getFirst();
    }
    private void wake(String id){var rows=store.jdbc().queryForList("""
        update enterprise_ai_operation set version=version+1,state='RUNNING',updated_at=clock_timestamp()
         where id=?::uuid and state not in ('SUCCEEDED','FAILED','CANCELLED') returning version
        """,id);if(!rows.isEmpty())enqueue(id,EnterpriseStore.number(rows.getFirst().get("version")));}
    private void enqueue(String id,long version){store.jdbc().update("""
        insert into enterprise_ai_integration_outbox(id,operation_id,aggregate_version,event_type) values(?::uuid,?::uuid,?,'RECONCILE')
        """,UUID.randomUUID().toString(),id,version);}
    private Plan plan(Map<String,Object> row){
        var content=new Intent(EnterpriseStore.number(row.get("enterprise_id")),EnterpriseStore.number(row.get("actor_id")),row.get("origin_command_id").toString(),
            row.get("operation_id").toString(),EnterpriseStore.number(row.get("provider_id")),EnterpriseStore.number(row.get("credential_version")),
            row.get("base_credential_version")==null?null:EnterpriseStore.number(row.get("base_credential_version")),row.get("expected_provider_version").toString(),
            row.get("preview_id").toString(),List.of(new FieldPlan("apiKey",Action.REPLACE)));
        return new Plan(content,new Stamp(row.get("content_hmac").toString(),row.get("content_key_id").toString(),row.get("content_algorithm").toString(),row.get("content_canonical_version").toString()),
            EnterpriseStore.number(row.get("provider_config_version")),row.get("send_state").toString(),EnterpriseStore.number(row.get("version")),text(row.get("send_claim")),
            instant(row.get("claimed_at")),instant(row.get("write_ack_at")),row.get("observed_presence").toString(),instant(row.get("observed_at")));
    }
    private static Instant instant(Object value){return value==null?null:EnterpriseStore.instant(value);}
    private static String text(Object value){return value==null?null:value.toString();}
    private static EnterpriseException unavailable(){return new EnterpriseException("NATIVE_SEND_NOT_ALLOWED",409,"原凭据意图已取得发送机会或当前事实不允许发送");}
    private static void requireTransaction(){if(!TransactionSynchronizationManager.isActualTransactionActive())throw new IllegalStateException("Native credential authority requires a short transaction");}
}
