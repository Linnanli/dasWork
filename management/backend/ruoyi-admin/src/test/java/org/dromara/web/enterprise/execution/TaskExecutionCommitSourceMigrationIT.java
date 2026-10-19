package org.dromara.web.enterprise.execution;

import org.junit.jupiter.api.*;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.junit.jupiter.*;
import org.testcontainers.utility.MountableFile;
import java.nio.file.Path;
import java.security.KeyPairGenerator;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;

/** Real V034 upgrade, late DDL rollback and refusal to fabricate limits for inconsistent retained history. */
@Tag("integration") @Testcontainers
class TaskExecutionCommitSourceMigrationIT {
    @Container static final GenericContainer<?> postgres=new GenericContainer<>("postgres:17-alpine")
        .withEnv("POSTGRES_DB","migration_test").withEnv("POSTGRES_USER","migration_test").withEnv("POSTGRES_PASSWORD",UUID.randomUUID().toString())
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise").toAbsolutePath().normalize()),"/opt/enterprise-database")
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n",2));
    private String database,directory,history;
    private final Map<String,String> original=new LinkedHashMap<>();
    @BeforeEach void baseline() throws Exception {
        database="commit_sources_"+UUID.randomUUID().toString().replace("-","");directory="/tmp/"+database;
        assertEquals(0,postgres.execInContainer("createdb","-U","migration_test",database).getExitCode());
        var prepare=new StringBuilder("mkdir -p "+directory+"/migrations && cp /opt/enterprise-database/migrate.sh "+directory+"/ && cp");
        for(int i=1;i<=34;i++)prepare.append(" /opt/enterprise-database/migrations/V%03d__*.sql".formatted(i));
        prepare.append(" ").append(directory).append("/migrations/ && ").append(environment()).append(" bash ").append(directory).append("/migrate.sh");
        var result=shell(prepare.toString());assertEquals(0,result.getExitCode(),result.getStderr());
        sql("""
            begin;
            insert into enterprise_ai_provider(id,name,current_config_version) values(20,'historical-commit-source',1);
            insert into enterprise_ai_provider_config_revision(provider_id,revision,protocol_profile_id,endpoint) values(20,1,'OPENAI_CHAT_COMPLETIONS_V1','https://provider.test/v1');
            insert into enterprise_ai_model(id,alias,display_name) values(100,'historical-commit-source','Historical');
            insert into enterprise_ai_model_revision(model_id,revision,provider_id,provider_config_version,config_digest,snapshot) values(100,1,20,1,repeat('a',64),'{}');
            insert into enterprise_ai_task(id,instance_id,subject_type,subject_id,created_session_ref,created_instance_id)
            values('00000000-0000-4000-8000-000000000005',1,'USER','42','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000004');
            insert into enterprise_ai_generation(task_id,generation,session_ref,execution_instance_id,model_id,model_revision,policy_epoch,state,thread_id)
            values('00000000-0000-4000-8000-000000000005',1,'00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000004',100,1,1,'READY','historical-native');
            commit;
            """);
        history=sql("select string_agg(version||':'||checksum,',' order by version) from enterprise_schema_history");original.clear();
        for(String table:List.of("enterprise_ai_task","enterprise_ai_generation","enterprise_ai_control_state","enterprise_ai_desktop_identity"))original.put(table,sql("select row_to_json(s)::text from "+table+" s"));
        assertEquals(0,shell("cp /opt/enterprise-database/migrations/V035__ai_task_execution_commit_sources.sql "+directory+"/migrations/").getExitCode());
    }
    @Test void upgradeAndRepeatRetainHistoricalInternalRowsWithoutGrantingDesktopAuthority(){
        migrate();migrate();preserved();assertEquals("35",sql("select count(*) from enterprise_schema_history"));
        for(String table:List.of("enterprise_ai_task_execution_limit","enterprise_ai_task_execution_pointer","enterprise_ai_task_generation_clock","enterprise_ai_task_attempt_call","enterprise_ai_desktop_task_owner","enterprise_ai_native_credential"))assertEquals("0",sql("select count(*) from "+table));
        assertEquals("7",sql("select count(*) from pg_trigger where tgname in ('enterprise_ai_desktop_task_owner_execution_lock','enterprise_ai_task_request_source','enterprise_ai_desktop_task_owner_source','enterprise_ai_task_limit_control_root','enterprise_ai_task_pointer_control_root','enterprise_ai_task_clock_control_root','enterprise_ai_task_call_control_root')"));
    }
    @Test void lateDdlFailureRestoresOriginalFunctionsAndRemovesEarlierNewTriggers(){
        var lock=function("enterprise_ai_task_execution_lock");var guard=function("enterprise_ai_task_execution_source_guard");
        sql("create constraint trigger enterprise_ai_desktop_task_owner_source after insert on enterprise_ai_desktop_task_owner deferrable initially deferred for each row execute function enterprise_ai_task_execution_source_guard()");
        assertNotEquals(0,shell(environment()+" bash "+directory+"/migrate.sh").getExitCode());
        preserved();assertEquals(lock,function("enterprise_ai_task_execution_lock"));assertEquals(guard,function("enterprise_ai_task_execution_source_guard"));
        assertEquals("0",sql("select count(*) from pg_trigger where tgname in ('enterprise_ai_desktop_task_owner_execution_lock','enterprise_ai_task_request_source','enterprise_ai_task_limit_control_root','enterprise_ai_task_pointer_control_root','enterprise_ai_task_clock_control_root','enterprise_ai_task_call_control_root')"));
        sql("drop trigger enterprise_ai_desktop_task_owner_source on enterprise_ai_desktop_task_owner");migrate();migrate();preserved();
    }
    @Test void v034AllowsLateCaplessOwnerButUpgradeRefusesAndPreservesItsOriginalHistory() throws Exception {
        String key=Base64.getEncoder().encodeToString(KeyPairGenerator.getInstance("Ed25519").generateKeyPair().getPublic().getEncoded());
        sql("""
            insert into sys_user(user_id,user_name,nick_name) values(42,'historical.commit','Historical Commit');
            with moment as materialized(select clock_timestamp() now)
            insert into enterprise_ai_desktop_session(ref,instance_id,token_fingerprint,actor_id,auth_version,credential_generation,purpose,issued_at,expires_at)
            select '00000000-0000-4000-8000-000000000001',1,repeat('a',64),42,1,0,'NORMAL',now,now+interval '8 hours' from moment;
            with moment as materialized(select clock_timestamp() now)
            insert into enterprise_ai_execution_challenge(id,session_ref,request_id,execution_instance_id,public_key,key_fingerprint,nonce,issued_at,expires_at)
            select '00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000004','%s','%s',repeat('b',64),now,now+interval '60 seconds' from moment;
            update enterprise_ai_execution_challenge set consumed_at=clock_timestamp();
            insert into enterprise_ai_execution_instance(id,challenge_id,session_ref,public_key,key_fingerprint,registered_at,expires_at)
            select c.execution_instance_id,c.id,c.session_ref,c.public_key,c.key_fingerprint,c.consumed_at,s.expires_at from enterprise_ai_execution_challenge c join enterprise_ai_desktop_session s on s.ref=c.session_ref;
            with moment as materialized(select clock_timestamp() now)
            insert into enterprise_ai_task_create_challenge(id,operation_id,task_id,session_ref,execution_instance_id,actor_id,client_task_id,native_thread_id,body_hash,nonce,issued_at,expires_at)
            select '00000000-0000-4000-8000-000000000006','00000000-0000-4000-8000-000000000007','00000000-0000-4000-8000-000000000005','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000004',42,'00000000-0000-4000-8000-000000000008','historical-native',repeat('a',64),repeat('c',64),now,now+interval '60 seconds' from moment;
            update enterprise_ai_task_create_challenge set consumed_at=clock_timestamp();
            insert into enterprise_ai_desktop_task_owner(task_id,actor_id,operation_id,created_session_ref,created_instance_id,client_task_id)
            values('00000000-0000-4000-8000-000000000005',42,'00000000-0000-4000-8000-000000000007','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-000000000008');
            """.formatted(key,ExecutionProof.fingerprint(key)));
        assertEquals("1",sql("select count(*) from enterprise_ai_desktop_task_owner"));assertEquals("0",sql("select count(*) from enterprise_ai_task_execution_limit"));
        String owner=sql("select row_to_json(s)::text from enterprise_ai_desktop_task_owner s"),lock=function("enterprise_ai_task_execution_lock"),guard=function("enterprise_ai_task_execution_source_guard");
        var outcome=shell(environment()+" bash "+directory+"/migrate.sh");assertNotEquals(0,outcome.getExitCode());assertTrue(outcome.getStderr().contains("TASK_EXECUTION_HISTORY_REQUIRES_RECONCILIATION"));
        preserved();assertEquals(owner,sql("select row_to_json(s)::text from enterprise_ai_desktop_task_owner s"));
        assertEquals(lock,function("enterprise_ai_task_execution_lock"));assertEquals(guard,function("enterprise_ai_task_execution_source_guard"));
        assertEquals("0",sql("select count(*) from pg_trigger where tgname in ('enterprise_ai_desktop_task_owner_execution_lock','enterprise_ai_task_request_source','enterprise_ai_desktop_task_owner_source')"));
        assertEquals("0",sql("select count(*) from enterprise_ai_task_execution_limit"));
    }
    private String function(String name){return sql("select pg_get_functiondef('"+name+"()'::regprocedure)");}
    private void preserved(){assertEquals(history,sql("select string_agg(version||':'||checksum,',' order by version) from enterprise_schema_history where version<>'V035'"));original.forEach((table,value)->assertEquals(value,sql("select row_to_json(s)::text from "+table+" s"),table));}
    private String environment(){return "POSTGRES_HOST=/var/run/postgresql POSTGRES_DB="+database;}
    private void migrate(){var result=shell(environment()+" bash "+directory+"/migrate.sh");assertEquals(0,result.getExitCode(),result.getStderr());}
    private org.testcontainers.containers.Container.ExecResult shell(String command){try{return postgres.execInContainer("bash","-c",command);}catch(Exception failure){throw new IllegalStateException(failure);}}
    private String sql(String statement){try{var result=postgres.execInContainer("psql","-X","-At","-v","ON_ERROR_STOP=1","-U","migration_test","-d",database,"-c",statement);assertEquals(0,result.getExitCode(),result.getStderr());return result.getStdout().strip();}catch(Exception failure){throw new IllegalStateException(failure);}}
}
