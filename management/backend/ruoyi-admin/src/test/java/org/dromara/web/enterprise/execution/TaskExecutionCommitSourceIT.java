package org.dromara.web.enterprise.execution;

import org.junit.jupiter.api.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.*;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.junit.jupiter.*;
import org.testcontainers.utility.MountableFile;
import java.nio.file.Path;
import java.security.KeyPairGenerator;
import java.sql.Connection;
import java.util.*;
import java.util.concurrent.*;
import static org.junit.jupiter.api.Assertions.*;

/** Actual PG ownership races. Source fixtures establish neither software qualification nor native execution permission. */
@Tag("integration") @Testcontainers
class TaskExecutionCommitSourceIT {
    private static final String PASSWORD=UUID.randomUUID().toString();
    @Container static final GenericContainer<?> postgres=new GenericContainer<>("postgres:17-alpine")
        .withEnv("POSTGRES_DB","commit_source_test").withEnv("POSTGRES_USER","commit_source_test").withEnv("POSTGRES_PASSWORD",PASSWORD).withExposedPorts(5432)
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise").toAbsolutePath().normalize()),"/opt/enterprise-database")
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise/bootstrap.sh").toAbsolutePath().normalize()),"/docker-entrypoint-initdb.d/000-enterprise-bootstrap.sh")
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n",2));
    private DriverManagerDataSource source;private JdbcTemplate jdbc;
    private record Owner(String task,String session,String instance,String operation,String client,String thread) { }
    @BeforeEach void setup() throws Exception {
        source=new DriverManagerDataSource("jdbc:postgresql://"+postgres.getHost()+":"+postgres.getMappedPort(5432)+"/commit_source_test","commit_source_test",PASSWORD);jdbc=new JdbcTemplate(source);
        jdbc.execute("truncate enterprise_ai_task,enterprise_ai_desktop_session,enterprise_ai_provider,enterprise_ai_gateway_service_identity restart identity cascade");
        jdbc.update("insert into sys_user(user_id,user_name,nick_name) values(42,'commit.source','Commit Source') on conflict(user_id) do nothing");
        jdbc.update("insert into enterprise_ai_gateway_service_identity(id,gateway_id,certificate_fingerprint) values('internal-source-fixture','internal-source-fixture',?)","d".repeat(64));
        try(var c=transaction("fixture_model")){var tx=template(c);
            tx.update("insert into enterprise_ai_provider(id,name,current_config_version) values(20,'fixture',1)");
            tx.update("insert into enterprise_ai_provider_config_revision(provider_id,revision,protocol_profile_id,endpoint) values(20,1,'OPENAI_CHAT_COMPLETIONS_V1','https://provider.test/v1')");
            tx.update("insert into enterprise_ai_model(id,alias,display_name) values(100,'fixture','模型')");
            tx.update("insert into enterprise_ai_model_revision(model_id,revision,provider_id,provider_config_version,config_digest,snapshot) values(100,1,20,1,?,'{}')","a".repeat(64));c.commit();
        }
    }
    @Test void caplessDesktopMetadataRemainsValidAndCannotCreateExecutionHistory() throws Exception {
        var owner=prepare(true);try(var c=transaction("metadata")){own(template(c),owner);c.commit();}
        denied("TASK_LIMITS_NOT_CONFIGURED",()->generation(jdbc,owner,owner.thread()));
        assertEquals(1,count("enterprise_ai_desktop_task_owner"));assertEquals(1,count("enterprise_ai_task_thread"));
        for(String table:List.of("enterprise_ai_generation","enterprise_ai_task_execution_limit","enterprise_ai_task_generation_clock","enterprise_ai_binding","enterprise_ai_native_credential"))assertEquals(0,count(table),table);
    }
    @Test void concurrentNewTaskMetadataCannotBecomeCaplessGenerationAfterForeignKeyOrControlWait() throws Exception {ownerWins(false);}
    @Test void concurrentOwnerOverExistingTaskCannotBeHiddenFromWaitingGeneration() throws Exception {ownerWins(true);}
    private void ownerWins(boolean existingTask) throws Exception {
        var owner=prepare(existingTask);var workers=Executors.newSingleThreadExecutor();String label="waiting_generation_"+uuid();
        try(var c=transaction("owner")){
            if(!existingTask)task(template(c),owner);own(template(c),owner);
            var result=workers.submit(()->{try(var contender=transaction(label)){generation(template(contender),owner,owner.thread());contender.commit();return "COMMITTED";}catch(Exception failure){return messages(failure);} });
            awaitLock(label);assertFalse(result.isDone(),"writer must actually wait for the owner transaction");c.commit();
            assertTrue(result.get(15,TimeUnit.SECONDS).contains("TASK_LIMITS_NOT_CONFIGURED"));assertEquals(1,count("enterprise_ai_desktop_task_owner"));assertEquals(0,count("enterprise_ai_generation"));
        }finally{workers.shutdownNow();}
    }
    @Test void generationCommittedFirstPreventsLateOwnerFromManufacturingMissingLimits() throws Exception {
        var owner=prepare(true);var workers=Executors.newSingleThreadExecutor();String label="waiting_owner_"+uuid();
        try(var c=transaction("legacy_generation")){
            generation(template(c),owner,owner.thread());
            var result=workers.submit(()->{try(var contender=transaction(label)){own(template(contender),owner);contender.commit();return "COMMITTED";}catch(Exception failure){return messages(failure);} });
            awaitLock(label);assertFalse(result.isDone());c.commit();assertTrue(result.get(15,TimeUnit.SECONDS).contains("TASK_LIMITS_NOT_CONFIGURED"));
            assertEquals(1,count("enterprise_ai_generation"));assertEquals(0,count("enterprise_ai_desktop_task_owner"));assertEquals(0,count("enterprise_ai_task_thread"));assertEquals(0,count("enterprise_ai_task_execution_limit"));
        }finally{workers.shutdownNow();}
    }
    @Test void rawLimitFreezeAndParallelOwnerUseTheSameRootControlTaskLockOrder() throws Exception {
        var internal=prepare(true);var desktop=prepare(true);var workers=Executors.newSingleThreadExecutor();String label="parallel_owner_"+uuid();
        try(var c=transaction("raw_limit_freeze")){
            limits(template(c),internal);
            var result=workers.submit(()->{try(var contender=transaction(label)){own(template(contender),desktop);contender.commit();return "COMMITTED";}catch(Exception failure){return messages(failure);} });
            awaitLock(label);assertFalse(result.isDone());generation(template(c),internal,internal.thread());c.commit();
            assertEquals("COMMITTED",result.get(15,TimeUnit.SECONDS));assertEquals(1,count("enterprise_ai_desktop_task_owner"));assertEquals(1,count("enterprise_ai_task_generation_clock"));
        }finally{workers.shutdownNow();}
    }
    @Test void originalNonDesktopRequestIsRetainedButCannotBeAdoptedAsCaplessDesktopHistory() throws Exception {
        var owner=prepare(true);generation(jdbc,owner,owner.thread());String binding=uuid();
        jdbc.update("insert into enterprise_ai_binding(id,task_id,generation,model_id,model_revision,purpose,state) values(?::uuid,?::uuid,1,100,1,'BUSINESS','PENDING')",binding,owner.task());
        request(jdbc,owner,binding);
        denied("TASK_LIMITS_NOT_CONFIGURED",()->{try(var c=transaction("late_owner")){own(template(c),owner);c.commit();}});
        assertEquals(1,count("enterprise_ai_request"));assertEquals(0,count("enterprise_ai_desktop_task_owner"));assertEquals(0,count("enterprise_ai_task_execution_limit"));
    }
    @Test void configuredDesktopOwnerThreadClockAndPointerCommitTogether() throws Exception {
        var owner=prepare(true);try(var c=transaction("configured")){var tx=template(c);limits(tx,owner);own(tx,owner);generation(tx,owner,owner.thread());c.commit();}
        assertEquals(1,count("enterprise_ai_desktop_task_owner"));assertEquals(1,count("enterprise_ai_task_execution_limit"));assertEquals(1,count("enterprise_ai_task_generation_clock"));
        assertEquals(owner.thread(),jdbc.queryForObject("select native_thread_id from enterprise_ai_task_execution_pointer",String.class));
        assertEquals(2L,jdbc.queryForObject("select version from enterprise_ai_task_execution_pointer",Long.class));
        assertEquals(0,count("enterprise_ai_native_credential"));assertEquals(0,count("enterprise_ai_binding_lease"));
    }
    @Test void lateOwnerCannotAdoptAnotherThreadEvenWithOriginalLimitsAndCounters() throws Exception {
        var owner=prepare(true);try(var c=transaction("internal_configured")){var tx=template(c);limits(tx,owner);generation(tx,owner,"another-task-thread");c.commit();}
        denied("TASK_THREAD_NOT_OWNED",()->{try(var c=transaction("late_wrong_thread")){own(template(c),owner);c.commit();}});
        assertEquals(0,count("enterprise_ai_desktop_task_owner"));assertEquals(1,count("enterprise_ai_task_generation_clock"));
        assertEquals("another-task-thread",jdbc.queryForObject("select native_thread_id from enterprise_ai_task_execution_pointer",String.class));
    }
    @Test void sameTransactionCannotAttachCaplessOwnerAfterLegacyGenerationAndRequest() throws Exception {
        var owner=prepare(true);
        denied("TASK_LIMITS_NOT_CONFIGURED",()->{try(var c=transaction("late_same_tx")){var tx=template(c);generation(tx,owner,owner.thread());String binding=uuid();
            tx.update("insert into enterprise_ai_binding(id,task_id,generation,model_id,model_revision,purpose,state) values(?::uuid,?::uuid,1,100,1,'BUSINESS','PENDING')",binding,owner.task());
            request(tx,owner,binding);own(tx,owner);c.commit();}});
        for(String table:List.of("enterprise_ai_generation","enterprise_ai_request","enterprise_ai_binding","enterprise_ai_desktop_task_owner","enterprise_ai_task_thread"))assertEquals(0,count(table),table);
    }
    @Test void staleRepeatableSnapshotsCannotWriteOrAdoptTaskExecutionSources() throws Exception {
        var owner=prepare(true);
        for(int isolation:List.of(Connection.TRANSACTION_REPEATABLE_READ,Connection.TRANSACTION_SERIALIZABLE)){
            denied("TASK_EXECUTION_ISOLATION_UNSUPPORTED",()->{try(var c=source.getConnection()){c.setTransactionIsolation(isolation);c.setAutoCommit(false);generation(template(c),owner,owner.thread());c.commit();}});
            denied("TASK_EXECUTION_ISOLATION_UNSUPPORTED",()->{try(var c=source.getConnection()){c.setTransactionIsolation(isolation);c.setAutoCommit(false);own(template(c),owner);c.commit();}});
        }
        assertEquals(0,count("enterprise_ai_generation"));assertEquals(0,count("enterprise_ai_desktop_task_owner"));
    }
    private Owner prepare(boolean existingTask) throws Exception {
        var owner=new Owner(uuid(),uuid(),uuid(),uuid(),uuid(),"native-source-"+uuid());
        String key=Base64.getEncoder().encodeToString(KeyPairGenerator.getInstance("Ed25519").generateKeyPair().getPublic().getEncoded());
        jdbc.update("""
            with moment as materialized(select clock_timestamp() now)
            insert into enterprise_ai_desktop_session(ref,instance_id,token_fingerprint,actor_id,auth_version,credential_generation,purpose,issued_at,expires_at)
            select ?::uuid,1,?,42,1,0,'NORMAL',now,now+interval '8 hours' from moment
            """,owner.session(),ExecutionProof.fingerprint(key));
        String challenge=uuid();jdbc.update("""
            with moment as materialized(select clock_timestamp() now)
            insert into enterprise_ai_execution_challenge(id,session_ref,request_id,execution_instance_id,public_key,key_fingerprint,nonce,issued_at,expires_at)
            select ?::uuid,?::uuid,?::uuid,?::uuid,?,?,?,now,now+interval '60 seconds' from moment
            """,challenge,owner.session(),uuid(),owner.instance(),key,ExecutionProof.fingerprint(key),"b".repeat(64));
        jdbc.update("update enterprise_ai_execution_challenge set consumed_at=clock_timestamp() where id=?::uuid",challenge);
        jdbc.update("insert into enterprise_ai_execution_instance(id,challenge_id,session_ref,public_key,key_fingerprint,registered_at,expires_at) select c.execution_instance_id,c.id,c.session_ref,c.public_key,c.key_fingerprint,c.consumed_at,s.expires_at from enterprise_ai_execution_challenge c join enterprise_ai_desktop_session s on s.ref=c.session_ref where c.id=?::uuid",challenge);
        jdbc.update("""
            with moment as materialized(select clock_timestamp() now)
            insert into enterprise_ai_task_create_challenge(id,operation_id,task_id,session_ref,execution_instance_id,actor_id,client_task_id,native_thread_id,body_hash,nonce,issued_at,expires_at)
            select ?::uuid,?::uuid,?::uuid,?::uuid,?::uuid,42,?::uuid,?,?,?,now,now+interval '60 seconds' from moment
            """,uuid(),owner.operation(),owner.task(),owner.session(),owner.instance(),owner.client(),owner.thread(),"a".repeat(64),"c".repeat(64));
        jdbc.update("update enterprise_ai_task_create_challenge set consumed_at=clock_timestamp() where operation_id=?::uuid",owner.operation());
        if(existingTask)task(jdbc,owner);return owner;
    }
    private void task(JdbcTemplate tx,Owner owner){tx.update("insert into enterprise_ai_task(id,instance_id,subject_type,subject_id,created_session_ref,created_instance_id) values(?::uuid,1,'USER','42',?::uuid,?::uuid)",owner.task(),owner.session(),owner.instance());}
    private void own(JdbcTemplate tx,Owner owner){
        tx.update("insert into enterprise_ai_desktop_task_owner(task_id,actor_id,operation_id,created_session_ref,created_instance_id,client_task_id) values(?::uuid,42,?::uuid,?::uuid,?::uuid,?::uuid)",owner.task(),owner.operation(),owner.session(),owner.instance(),owner.client());
        tx.update("insert into enterprise_ai_task_thread(instance_id,native_thread_id,task_id,subject_type,subject_id) values(1,?,?::uuid,'USER','42')",owner.thread(),owner.task());
    }
    private void limits(JdbcTemplate tx,Owner owner){var policy=TaskExecutionLimitService.parse("3","120","2").orElseThrow();
        tx.update("insert into enterprise_ai_task_execution_limit(task_id,policy_ref,max_calls,max_active_millis,max_consecutive_failures) values(?::uuid,?,3,120000,2)",owner.task(),policy.policyRef());
        tx.update("insert into enterprise_ai_task_execution_pointer(task_id) values(?::uuid)",owner.task());}
    private void generation(JdbcTemplate tx,Owner owner,String thread){tx.update("insert into enterprise_ai_generation(task_id,generation,session_ref,execution_instance_id,model_id,model_revision,policy_epoch,state,thread_id) values(?::uuid,1,?::uuid,?::uuid,100,1,1,'READY',?)",owner.task(),owner.session(),owner.instance(),thread);}
    private void request(JdbcTemplate tx,Owner owner,String binding){tx.update("insert into enterprise_ai_request(id,gateway_id,exchange_id,task_id,generation,binding_id,purpose,model_id,model_revision,received_at,payload_hash,admission_hash,organization_snapshot) values(?::uuid,'internal-source-fixture',?::uuid,?::uuid,1,?::uuid,'BUSINESS',100,1,clock_timestamp(),?,?,'{}')",uuid(),uuid(),owner.task(),binding,"a".repeat(64),"b".repeat(64));}
    private Connection transaction(String label) throws Exception {var c=source.getConnection();c.setAutoCommit(false);template(c).queryForObject("select set_config('application_name',?,false)",String.class,label);return c;}
    private JdbcTemplate template(Connection connection){return new JdbcTemplate(new SingleConnectionDataSource(connection,true));}
    private void awaitLock(String label) throws Exception {long end=System.nanoTime()+TimeUnit.SECONDS.toNanos(10);while(System.nanoTime()<end){
        if(Boolean.TRUE.equals(jdbc.queryForObject("select exists(select 1 from pg_stat_activity where application_name=? and wait_event_type='Lock')",Boolean.class,label)))return;
        Thread.sleep(20);
    }fail("no actual PG lock wait observed for "+label);}
    private long count(String table){return jdbc.queryForObject("select count(*) from "+table,Long.class);}
    private static String uuid(){return UUID.randomUUID().toString();}
    private static String messages(Throwable failure){var result=new StringBuilder();for(Throwable cause=failure;cause!=null;cause=cause.getCause())result.append(cause.getMessage()).append('\n');return result.toString();}
    private interface Action {void run() throws Exception;}
    private static void denied(String expected,Action action){assertTrue(messages(assertThrows(Exception.class,action::run)).contains(expected),expected);}
}
