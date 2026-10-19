package org.dromara.web.enterprise.execution;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.gateway.*;
import org.dromara.web.enterprise.integration.AiJson;
import java.security.KeyPairGenerator;
import java.security.KeyPair;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.*;
import static org.dromara.web.enterprise.execution.DesktopGenerationProof.*;

/** Real preparation owner with explicitly internal PG evidence, never a trusted issuer or public qualification bean. */
public final class DesktopPreparedCredentialFixture {
    public record Prepared(String task,String session,String instance,String binding,String lease,String credential,String delivery) { }
    private DesktopPreparedCredentialFixture() { }
    public static Prepared prepare(EnterpriseStore store,AiJson json,long qualificationSeconds) throws Exception {
        return prepare(store,json,qualificationSeconds,"120");
    }
    public static Prepared prepare(EnterpriseStore store,AiJson json,long qualificationSeconds,String maxActiveSeconds) throws Exception {
        return prepare(store,json,qualificationSeconds,maxActiveSeconds,KeyPairGenerator.getInstance("Ed25519").generateKeyPair(),null);
    }
    public static Prepared prepare(EnterpriseStore store,AiJson json,long qualificationSeconds,String maxActiveSeconds,KeyPair signingKey,NativeKeyBindingResolver resolver) throws Exception {
        return prepare(store,json,qualificationSeconds,maxActiveSeconds,signingKey,resolver,null);
    }
    public static Prepared prepare(EnterpriseStore store,AiJson json,long qualificationSeconds,String maxActiveSeconds,KeyPair signingKey,NativeKeyBindingResolver resolver,GatewayCredentialOwnership ownership) throws Exception {
        return prepare(store,json,qualificationSeconds,maxActiveSeconds,signingKey,resolver,ownership,false);
    }
    public static Prepared prepare(EnterpriseStore store,AiJson json,long qualificationSeconds,String maxActiveSeconds,KeyPair signingKey,NativeKeyBindingResolver resolver,GatewayCredentialOwnership ownership,boolean business) throws Exception {
        return prepare(store,json,qualificationSeconds,maxActiveSeconds,signingKey,resolver,ownership,business,"3","2");
    }
    public static Prepared prepare(EnterpriseStore store,AiJson json,long qualificationSeconds,String maxActiveSeconds,KeyPair signingKey,NativeKeyBindingResolver resolver,GatewayCredentialOwnership ownership,boolean business,String maxCalls,String maxFailures) throws Exception {
        var jdbc=store.jdbc();String task=uuid(),session=uuid(),instance=uuid(),createOperation=uuid(),client=uuid(),thread="prepared-native-fixture-"+uuid();
        String key=Base64.getEncoder().encodeToString(signingKey.getPublic().getEncoded());
        var limits=new TaskExecutionLimitService(store,maxCalls,maxActiveSeconds,maxFailures);
        store.tx(()->{jdbc.update("insert into sys_user(user_id,user_name,nick_name,account_status) values(42,'prepared.credential.fixture','Prepared Fixture','ACTIVE') on conflict(user_id) do update set status='0',del_flag='0',account_status='ACTIVE',credential_kind=null,auth_version=1");
            if(resolver==null)jdbc.update("update enterprise_ai_model set active_revision=1,active_price_revision=1,active_release_id=?::uuid where id=200",uuid());return null;});
        return store.tx(()->{
            jdbc.update("with moment as materialized(select clock_timestamp() now) insert into enterprise_ai_desktop_session(ref,instance_id,token_fingerprint,actor_id,auth_version,credential_generation,purpose,issued_at,expires_at) select ?::uuid,1,?,42,1,0,'NORMAL',now,now+interval '8 hours' from moment",session,ExecutionProof.fingerprint(key));
            String challenge=uuid();
            jdbc.update("with moment as materialized(select clock_timestamp() now) insert into enterprise_ai_execution_challenge(id,session_ref,request_id,execution_instance_id,public_key,key_fingerprint,nonce,issued_at,expires_at) select ?::uuid,?::uuid,?::uuid,?::uuid,?,?,?,now,now+interval '60 seconds' from moment",challenge,session,uuid(),instance,key,ExecutionProof.fingerprint(key),"b".repeat(64));
            jdbc.update("update enterprise_ai_execution_challenge set consumed_at=clock_timestamp() where id=?::uuid",challenge);
            jdbc.update("insert into enterprise_ai_execution_instance(id,challenge_id,session_ref,public_key,key_fingerprint,registered_at,expires_at) select c.execution_instance_id,c.id,c.session_ref,c.public_key,c.key_fingerprint,c.consumed_at,s.expires_at from enterprise_ai_execution_challenge c join enterprise_ai_desktop_session s on s.ref=c.session_ref where c.id=?::uuid",challenge);
            jdbc.update("with moment as materialized(select clock_timestamp() now) insert into enterprise_ai_task_create_challenge(id,operation_id,task_id,session_ref,execution_instance_id,actor_id,client_task_id,native_thread_id,body_hash,nonce,issued_at,expires_at) select ?::uuid,?::uuid,?::uuid,?::uuid,?::uuid,42,?::uuid,?,?,?,now,now+interval '60 seconds' from moment",uuid(),createOperation,task,session,instance,client,thread,"a".repeat(64),"c".repeat(64));
            jdbc.update("update enterprise_ai_task_create_challenge set consumed_at=clock_timestamp() where operation_id=?::uuid",createOperation);
            jdbc.update("insert into enterprise_ai_task(id,instance_id,subject_type,subject_id,created_session_ref,created_instance_id) values(?::uuid,1,'USER','42',?::uuid,?::uuid)",task,session,instance);
            limits.freezeConfigured(task);
            jdbc.update("insert into enterprise_ai_desktop_task_owner(task_id,actor_id,operation_id,created_session_ref,created_instance_id,client_task_id) values(?::uuid,42,?::uuid,?::uuid,?::uuid,?::uuid)",task,createOperation,session,instance,client);
            jdbc.update("insert into enterprise_ai_task_thread(instance_id,native_thread_id,task_id,subject_type,subject_id) values(1,?,?::uuid,'USER','42')",thread,task);
            var control=jdbc.queryForMap("select policy_epoch,catalog_version from enterprise_ai_control_state where instance_id=1");
            var m=jdbc.queryForMap("select m.active_revision,m.active_price_revision,r.snapshot from enterprise_ai_model m join enterprise_ai_model_revision r on r.model_id=m.id and r.revision=m.active_revision where m.id=200");
            String capability="c".repeat(64);
            if(resolver!=null){var revision=json.read(m.get("snapshot").toString(),org.dromara.web.enterprise.model.AiCatalogContracts.RevisionView.class);var capabilities=new org.dromara.web.enterprise.model.DesktopModelCatalogService.Capabilities(revision.inputTypes(),revision.requiredCapabilities(),revision.contextTokens(),revision.maxOutputTokens());capability=ExecutionProof.hash(json.write(List.of("200",m.get("active_revision").toString(),m.get("active_price_revision").toString(),capabilities)).getBytes(java.nio.charset.StandardCharsets.UTF_8));}
            var intent=new Intent(1,uuid(),task,"1",instance,thread,"REUSE",null,new Selection("200",m.get("active_revision").toString(),m.get("active_price_revision").toString(),control.get("policy_epoch").toString(),control.get("catalog_version").toString(),capability));
            jdbc.update("with moment as materialized(select clock_timestamp() now) insert into enterprise_ai_generation_challenge(id,operation_id,task_id,session_ref,execution_instance_id,actor_id,native_thread_id,expected_version,intent,body_hash,nonce,issued_at,expires_at) select ?::uuid,?::uuid,?::uuid,?::uuid,?::uuid,42,?,1,?::jsonb,?,?,now,now+interval '60 seconds' from moment",uuid(),intent.operationId(),task,session,instance,thread,canonical(intent),bodyHash(intent),"b".repeat(64));
            jdbc.update("update enterprise_ai_generation_challenge set consumed_at=clock_timestamp() where operation_id=?::uuid",intent.operationId());
            Instant now=EnterpriseStore.instant(jdbc.queryForObject("select clock_timestamp()",Timestamp.class));
            var evidence=new ExecutionRuntimeQualification.Evidence("pg-component-fixture:no-runtime-attestation","1",jdbc.queryForObject("select public_id::text from enterprise_ai_desktop_identity where instance_id=1",String.class),42,1,session,instance,ExecutionProof.fingerprint(key),now,now.plusSeconds(qualificationSeconds));
            var admission=business?new ExecutionAdmissionPolicy(new ExecutionRuntimeQualificationGate(List.of()),"TRUSTED_MAIN_V1").prepare(
                new ExecutionRuntimeQualification.Scope(evidence.enterpriseId(),42,1,session,instance,evidence.keyFingerprint(),now),now.plusSeconds(qualificationSeconds)):ExecutionAdmissionPolicy.Admission.independent(evidence);
            if(resolver==null)new DesktopGenerationPreparationService(store,limits,json).prepareCommit(intent,admission);
            else {var beans=new org.springframework.beans.factory.support.DefaultListableBeanFactory();beans.registerSingleton("nativeKeyBindingResolver",resolver);if(ownership!=null)beans.registerSingleton("gatewayCredentialOwnership",ownership);new DesktopGenerationPreparationService(store,limits,json,beans.getBeanProvider(NativeKeyBindingResolver.class),beans.getBeanProvider(GatewayCredentialOwnership.class)).prepareCommit(intent,admission);}
            var p=jdbc.queryForMap("select * from enterprise_ai_generation_preparation where task_id=?::uuid",task);
            return new Prepared(task,session,instance,p.get("binding_id").toString(),p.get("lease_id").toString(),p.get("credential_id").toString(),p.get("delivery_id").toString());
        });
    }
    private static String uuid(){return UUID.randomUUID().toString();}
}
