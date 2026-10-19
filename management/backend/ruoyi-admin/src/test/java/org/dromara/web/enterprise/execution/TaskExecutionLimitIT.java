package org.dromara.web.enterprise.execution;

import cn.hutool.extra.spring.SpringUtil;
import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.command.CommandDigest;
import org.dromara.web.enterprise.gateway.*;
import org.dromara.web.enterprise.integration.AiJson;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.support.DefaultListableBeanFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.*;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.junit.jupiter.*;
import org.testcontainers.utility.MountableFile;
import tools.jackson.databind.json.JsonMapper;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.*;
import static org.dromara.web.enterprise.gateway.GatewayAccountingService.*;
import static org.junit.jupiter.api.Assertions.*;

/** Real PG component transactions. Explicit internal fixtures do not qualify Desktop or authorize Provider dispatch. */
@Tag("integration") @Testcontainers
class TaskExecutionLimitIT {
    private static final String PASSWORD=UUID.randomUUID().toString();
    private static final JsonMapper JSON=JsonMapper.builder().build();
    @Container static final GenericContainer<?> postgres=new GenericContainer<>("postgres:17-alpine")
        .withEnv("POSTGRES_DB","limits_test").withEnv("POSTGRES_USER","limits_test").withEnv("POSTGRES_PASSWORD",PASSWORD).withExposedPorts(5432)
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise").toAbsolutePath().normalize()),"/opt/enterprise-database")
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise/bootstrap.sh").toAbsolutePath().normalize()),"/docker-entrypoint-initdb.d/000-enterprise-bootstrap.sh")
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n",2));
    private JdbcTemplate jdbc;private EnterpriseStore store;private GatewayAccountingService accounting;
    private TaskExecutionLimitService limits;private String task,binding;
    @BeforeAll static void beans(){var beans=new DefaultListableBeanFactory();beans.registerSingleton("jsonMapper",JSON);new SpringUtil().postProcessBeanFactory(beans);}
    @BeforeEach void setup(){
        var source=new DriverManagerDataSource("jdbc:postgresql://"+postgres.getHost()+":"+postgres.getMappedPort(5432)+"/limits_test","limits_test",PASSWORD);
        jdbc=new JdbcTemplate(source);jdbc.execute("truncate enterprise_ai_task,enterprise_ai_provider,enterprise_ai_budget_account,enterprise_ai_body_capacity,enterprise_ai_gateway_service_identity,enterprise_ai_acceptance_envelope restart identity cascade");
        store=new EnterpriseStore(jdbc,new DataSourceTransactionManager(source),new CommandDigest(JSON,"outer","outer:"+Base64.getEncoder().encodeToString(new byte[32])));
        accounting=new GatewayAccountingService(store,new AiJson(JSON),"CNY","Asia/Shanghai");task=uuid();binding=uuid();
        store.tx(()->{
            new GatewayServiceIdentity(store).register(new GatewayServiceIdentity.Registration("limits-service","limits-gateway","b".repeat(64)));
            jdbc.update("insert into enterprise_ai_provider(id,name,current_config_version) values(20,'fixture',1)");
            jdbc.update("insert into enterprise_ai_provider_config_revision(provider_id,revision,protocol_profile_id,endpoint) values(20,1,'OPENAI_CHAT_COMPLETIONS_V1','https://provider.test/v1')");
            jdbc.update("insert into enterprise_ai_model(id,alias,display_name) values(100,'fixture','模型')");
            jdbc.update("insert into enterprise_ai_model_revision(model_id,revision,provider_id,provider_config_version,config_digest,snapshot) values(100,1,20,1,?,'{}')","a".repeat(64));
            jdbc.update("insert into enterprise_ai_price_revision(id,model_id,revision,model_revision,currency,effective_at,snapshot) values(1,100,1,1,'CNY',now(),'{}')");
            jdbc.update("insert into enterprise_ai_task(id,instance_id,subject_type,subject_id,created_session_ref,created_instance_id) values(?::uuid,1,'USER','1',?::uuid,?::uuid)",task,uuid(),uuid());return null;
        });
        accounting.configureCapacity(new Capacity(10000,1000,2000,60,30));
        accounting.configureAccount(new Scope(ScopeType.ENTERPRISE,"1"),"2026-10","10.00",0);
    }
    @Test void frozenPolicyAndOriginalPointerSurviveServiceReconstructionAndConfigurationChange(){
        open("3","120","2");var first=limits.snapshot(task);assertEquals(1L,first.currentGeneration());assertEquals("native-fixture",first.currentThread());assertEquals(2,first.pointerVersion());
        var call=accounting.recordReservation(input());dispatch(call);accounting.markUnknown(call.attemptId(),uuid(),"fixture:lost");
        var reconstructed=new TaskExecutionLimitService(store,"99","999","99");store.tx(()->{reconstructed.freezeConfigured(task);return null;});var current=reconstructed.snapshot(task);
        assertEquals(first.limits(),current.limits());assertEquals(1,current.consumedCalls());assertEquals(1,current.unresolvedConsumedCalls());assertTrue(current.activeTimeUpperBoundMillis()>=first.activeTimeUpperBoundMillis());
        assertEquals(1,count("enterprise_ai_task_execution_limit"));assertEquals(1,count("enterprise_ai_task_generation_clock"));
    }
    @Test void originalRequestReplayHoldsOnceAndOnlyConfirmedUnsentRejectionReleasesSlot(){
        open("1","120","10");var request=input();var call=accounting.recordReservation(request);assertEquals(call,accounting.recordReservation(request));assertEquals(1,limits.snapshot(task).heldCalls());
        code("TASK_CALL_LIMIT_EXCEEDED",()->accounting.recordReservation(input()));accounting.rejectBeforeDispatch(call.attemptId(),uuid(),"fixture:unsent");
        assertEquals(1,limits.snapshot(task).releasedCalls());assertEquals(0,limits.snapshot(task).consumedCalls());accounting.recordReservation(input());assertEquals(1,limits.snapshot(task).heldCalls());
        sqlDenied("TASK_CALL_IDENTITY_IMMUTABLE",()->jdbc.update("update enterprise_ai_task_attempt_call set state='HELD' where attempt_id=?::uuid",call.attemptId()));
    }
    @Test void concurrentLastSlotCompetitionRollsBackBodyBudgetAndAttemptTogether() throws Exception {
        open("1","120","10");var start=new CountDownLatch(1);var workers=Executors.newFixedThreadPool(2);
        try{var futures=new ArrayList<Future<String>>();for(int i=0;i<2;i++)futures.add(workers.submit(()->{start.await();try{accounting.recordReservation(input());return "OK";}catch(EnterpriseException failure){return failure.code();}}));
            start.countDown();var outcomes=new HashSet<String>();for(var future:futures)outcomes.add(future.get(15,TimeUnit.SECONDS));assertEquals(Set.of("OK","TASK_CALL_LIMIT_EXCEEDED"),outcomes);
            for(String table:List.of("enterprise_ai_request","enterprise_ai_attempt","enterprise_ai_capacity_reservation","enterprise_ai_body_chunk","enterprise_ai_task_attempt_call"))assertEquals(1,count(table),table);
            assertEquals(0,jdbc.queryForObject("select reserved from enterprise_ai_budget_account",BigDecimal.class).compareTo(new BigDecimal("0.1")));assertEquals(1,limits.snapshot(task).heldCalls());
        }finally{workers.shutdownNow();}
    }
    @Test void dispatchConsumesOnceAndUnknownSettlementOrRawWritersCannotResetCumulativeCalls(){
        open("1","120","10");var call=accounting.recordReservation(input());dispatch(call);assertEquals(1,limits.snapshot(task).consumedCalls());assertEquals(0,limits.snapshot(task).heldCalls());
        accounting.markUnknown(call.attemptId(),uuid(),"fixture:unknown");accounting.settleVerified(call.attemptId(),uuid(),"0.05","fixture:usage");assertEquals(1,limits.snapshot(task).consumedCalls());
        assertEquals(1,limits.snapshot(task).unresolvedConsumedCalls());code("TASK_CALL_LIMIT_EXCEEDED",()->accounting.recordReservation(input()));
        sqlDenied("TASK_ATTEMPT_CANNOT_REDISPATCH",()->state(call,"DISPATCHED"));sqlDenied("TASK_ATTEMPT_CANNOT_RESET",()->state(call,"RESERVED"));
        sqlDenied("TASK_CALL_IDENTITY_IMMUTABLE",()->jdbc.update("update enterprise_ai_task_attempt_call set state='RELEASED',consumed_at=null,consumed_sequence=null where attempt_id=?::uuid",call.attemptId()));
        sqlDenied("TASK_CALL_HISTORY_RETAINED",()->jdbc.update("delete from enterprise_ai_task_attempt_call where attempt_id=?::uuid",call.attemptId()));
        assertEquals(1L,jdbc.queryForObject("select consumed_sequence from enterprise_ai_task_attempt_call",Long.class));
    }
    @Test void realBodyWriteFailureRollsBackPreviouslyCreatedCallSlotAndAllReservations(){
        open("1","120","10");jdbc.execute("create function limits_body_failure() returns trigger language plpgsql as $$begin raise exception 'injected limits body failure';end$$");
        jdbc.execute("create trigger limits_body_failure before insert on enterprise_ai_body_chunk for each row execute function limits_body_failure()");
        try{sqlDenied("injected limits body failure",()->accounting.recordReservation(input()));}
        finally{jdbc.execute("drop trigger limits_body_failure on enterprise_ai_body_chunk");jdbc.execute("drop function limits_body_failure()");}
        for(String table:List.of("enterprise_ai_request","enterprise_ai_attempt","enterprise_ai_task_attempt_call","enterprise_ai_attempt_scope","enterprise_ai_reservation","enterprise_ai_ledger_entry","enterprise_ai_body_manifest","enterprise_ai_body_chunk","enterprise_ai_capacity_reservation"))assertEquals(0,count(table),table);
        assertEquals(0,jdbc.queryForObject("select reserved from enterprise_ai_budget_account",BigDecimal.class).signum());assertEquals(0L,jdbc.queryForObject("select occupied_bytes+reserved_bytes from enterprise_ai_body_capacity",Long.class));
        assertEquals(0,limits.snapshot(task).heldCalls());accounting.recordReservation(input());assertEquals(1,limits.snapshot(task).heldCalls());
    }
    @Test void knownSuccessResetsConsecutiveFailureOnlyAndUnresolvedCallsContinueToOccupyFailureRoom(){
        open("5","120","2");var first=accounting.recordReservation(input());var second=accounting.recordReservation(input());code("TASK_FAILURE_LIMIT_EXCEEDED",()->accounting.recordReservation(input()));
        dispatch(first);state(first,"FAILED");dispatch(second);state(second,"SUCCEEDED");var after=limits.snapshot(task);assertEquals(2,after.consumedCalls());assertEquals(0,after.knownFailuresAfterLastSuccess());
        var third=accounting.recordReservation(input());dispatch(third);accounting.markUnknown(third.attemptId(),uuid(),"fixture:lost");var fourth=accounting.recordReservation(input());
        code("TASK_FAILURE_LIMIT_EXCEEDED",()->accounting.recordReservation(input()));assertEquals(1,limits.snapshot(task).unresolvedConsumedCalls());dispatch(fourth);state(fourth,"FAILED");
        assertEquals(4,limits.snapshot(task).consumedCalls());assertEquals(1,limits.snapshot(task).knownFailuresAfterLastSuccess());code("TASK_FAILURE_LIMIT_EXCEEDED",()->accounting.recordReservation(input()));
        sqlDenied("TASK_ATTEMPT_TERMINAL_IMMUTABLE",()->state(fourth,"SUCCEEDED"));
    }
    @Test void realPgTimeUpperBoundBlocksNewReservationAndReservedDispatchWithoutReset() throws Exception {
        open("3","2","3");var call=accounting.recordReservation(input());Thread.sleep(2100);var elapsed=limits.snapshot(task);assertTrue(elapsed.activeTimeUpperBoundMillis()>=2000);
        code("TASK_ACTIVE_TIME_LIMIT_EXCEEDED",()->accounting.recordReservation(input()));code("TASK_ACTIVE_TIME_LIMIT_EXCEEDED",()->dispatch(call));
        sqlDenied("TASK_ACTIVE_TIME_LIMIT_EXCEEDED",()->state(call,"DISPATCHED"));assertEquals(1,limits.snapshot(task).heldCalls());assertEquals(0,limits.snapshot(task).consumedCalls());
        sqlDenied("TASK_GENERATION_CLOCK_IMMUTABLE",()->jdbc.update("update enterprise_ai_task_generation_clock set opened_at=clock_timestamp() where task_id=?::uuid",task));
    }
    @Test void laterKnownSuccessCannotEraseEarlierUnknownCallFromFailureRoom(){
        open("5","120","2");var unknown=accounting.recordReservation(input());var successful=accounting.recordReservation(input());
        dispatch(unknown);accounting.markUnknown(unknown.attemptId(),uuid(),"fixture:lost-before-success");dispatch(successful);state(successful,"SUCCEEDED");
        assertEquals(2,limits.snapshot(task).consumedCalls());assertEquals(1,limits.snapshot(task).unresolvedConsumedCalls());
        var next=accounting.recordReservation(input());code("TASK_FAILURE_LIMIT_EXCEEDED",()->accounting.recordReservation(input()));
        accounting.settleVerified(unknown.attemptId(),uuid(),"0.05","fixture:usage-before-execution-result");code("TASK_FAILURE_LIMIT_EXCEEDED",()->accounting.recordReservation(input()));
        state(unknown,"FAILED");assertEquals(0,limits.snapshot(task).unresolvedConsumedCalls());assertEquals(2,limits.snapshot(task).consumedCalls());assertEquals(1,limits.snapshot(task).heldCalls());
        accounting.recordReservation(input());assertEquals(2,limits.snapshot(task).heldCalls());assertNotEquals(next.attemptId(),unknown.attemptId());
    }
    @Test void closedMetadataRetainsUnknownClockAndCannotAuthorizeAnotherGenerationOrPointer(){
        open("3","120","3");jdbc.update("update enterprise_ai_generation set state='CLOSED' where task_id=?::uuid",task);var closed=limits.snapshot(task);assertTrue(closed.priorExecutionUnresolved());
        sqlDenied("TASK_PRIOR_EXECUTION_UNRESOLVED",()->generation(2,"another-native"));assertEquals(1,count("enterprise_ai_generation"));
        sqlDenied("NATIVE_TURN_CANNOT_REOPEN",()->jdbc.update("update enterprise_ai_generation set state='READY' where task_id=?::uuid",task));code("GATEWAY_BINDING_UNAVAILABLE",()->accounting.recordReservation(input()));
        code("TASK_PRIOR_EXECUTION_UNRESOLVED",()->store.tx(()->{limits.requireReservationCommit(task,1);return null;}));assertEquals(0,count("enterprise_ai_request"));
        sqlDenied("TASK_GENERATION_CLOCK_IMMUTABLE",()->jdbc.update("update enterprise_ai_task_generation_clock set state='OPEN' where task_id=?::uuid",task));
        sqlDenied("TASK_EXECUTION_POINTER_SOURCE_UNAVAILABLE",()->jdbc.update("update enterprise_ai_task_execution_pointer set generation=null,native_thread_id=null,version=version+1 where task_id=?::uuid",task));
        sqlDenied("TASK_EXECUTION_LIMIT_IMMUTABLE",()->jdbc.update("update enterprise_ai_task_execution_limit set max_calls=99 where task_id=?::uuid",task));assertTrue(limits.snapshot(task).activeTimeUpperBoundMillis()>=closed.activeTimeUpperBoundMillis());
    }
    @Test void taskClosureAloneBlocksOriginalHeldDispatchWithoutClosingClockOrReleasingCall(){
        open("3","120","3");var call=accounting.recordReservation(input());jdbc.update("update enterprise_ai_task set state='CLOSED',version=version+1 where id=?::uuid",task);
        code("TASK_NOT_READY",()->dispatch(call));sqlDenied("TASK_EXECUTION_POINTER_SOURCE_UNAVAILABLE",()->state(call,"DISPATCHED"));
        assertEquals(1,limits.snapshot(task).heldCalls());assertEquals(0,limits.snapshot(task).consumedCalls());assertEquals("OPEN",jdbc.queryForObject("select state from enterprise_ai_task_generation_clock",String.class));
    }
    @Test void latePolicyCannotManufactureZeroHistoryAndHalfWrittenLimitCannotCommit(){
        generation(1,"legacy-native");limits=new TaskExecutionLimitService(store,"3","120","2");code("TASK_EXECUTION_HISTORY_UNAVAILABLE",()->store.tx(()->{limits.freezeConfigured(task);return null;}));
        assertEquals(0,count("enterprise_ai_task_execution_limit"));code("TASK_LIMITS_NOT_CONFIGURED",()->limits.snapshot(task));
        String empty=uuid();jdbc.update("insert into enterprise_ai_task(id,instance_id,subject_type,subject_id,created_session_ref,created_instance_id) values(?::uuid,1,'USER','1',?::uuid,?::uuid)",empty,uuid(),uuid());var policy=TaskExecutionLimitService.parse("3","120","2").orElseThrow();
        sqlDenied("TASK_EXECUTION_SOURCE_INCOMPLETE",()->store.tx(()->{jdbc.update("insert into enterprise_ai_task_execution_limit(task_id,policy_ref,max_calls,max_active_millis,max_consecutive_failures) values(?::uuid,?,3,120000,2)",empty,policy.policyRef());return null;}));
        assertEquals(0,count("enterprise_ai_task_execution_limit"));
    }
    private void open(String calls,String seconds,String failures){limits=new TaskExecutionLimitService(store,calls,seconds,failures);store.tx(()->{limits.freezeConfigured(task);generation(1,"native-fixture");jdbc.update("insert into enterprise_ai_binding(id,task_id,generation,model_id,model_revision,purpose,state) values(?::uuid,?::uuid,1,100,1,'BUSINESS','ACTIVE')",binding,task);return null;});}
    private void generation(long number,String thread){jdbc.update("insert into enterprise_ai_generation(task_id,generation,session_ref,execution_instance_id,model_id,model_revision,policy_epoch,state,thread_id) values(?::uuid,?,?::uuid,?::uuid,100,1,1,'READY',?)",task,number,uuid(),uuid(),thread);}
    private RecordedRequest input(){byte[] body="{\"input\":\"限额\"}".getBytes(StandardCharsets.UTF_8);return new RecordedRequest("limits-gateway",uuid(),binding,1,"0.1",Instant.parse("2026-10-12T09:00:00Z"),body,hash(body),100,1,Map.of(),List.of(new Scope(ScopeType.ENTERPRISE,"1"),new Scope(ScopeType.USER,"1")));}
    private void dispatch(Receipt call){store.tx(()->{limits.requireDispatchCommit(call.attemptId());state(call,"DISPATCHED");return null;});}
    private void state(Receipt call,String value){jdbc.update("update enterprise_ai_attempt set dispatch_state=?,version=version+1 where id=?::uuid",value,call.attemptId());}
    private long count(String table){return jdbc.queryForObject("select count(*) from "+table,Long.class);}
    private static String uuid(){return UUID.randomUUID().toString();}
    private static void code(String expected,Runnable action){assertEquals(expected,assertThrows(EnterpriseException.class,action::run).code());}
    private static void sqlDenied(String expected,Runnable action){var failure=assertThrows(RuntimeException.class,action::run);var messages=new StringBuilder();for(Throwable cause=failure;cause!=null;cause=cause.getCause())messages.append(cause.getMessage()).append('\n');assertTrue(messages.toString().contains(expected),expected+": "+messages);}
}
