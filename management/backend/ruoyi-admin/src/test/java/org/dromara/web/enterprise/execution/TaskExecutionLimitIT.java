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
    private JdbcTemplate jdbc;private EnterpriseStore store;
    private HistoricalTaskExecutionLimitFixture limits;private String task,binding;
    @BeforeAll static void beans(){var beans=new DefaultListableBeanFactory();beans.registerSingleton("jsonMapper",JSON);new SpringUtil().postProcessBeanFactory(beans);}
    @BeforeEach void setup(){
        var source=new DriverManagerDataSource("jdbc:postgresql://"+postgres.getHost()+":"+postgres.getMappedPort(5432)+"/limits_test","limits_test",PASSWORD);
        jdbc=new JdbcTemplate(source);jdbc.execute("truncate enterprise_ai_task,enterprise_ai_provider,enterprise_ai_gateway_service_identity restart identity cascade");
        store=new EnterpriseStore(jdbc,new DataSourceTransactionManager(source),new CommandDigest(JSON,"outer","outer:"+Base64.getEncoder().encodeToString(new byte[32])));
        task=uuid();binding=uuid();
        store.tx(()->{
            new GatewayServiceIdentity(store).register(new GatewayServiceIdentity.Registration("limits-service","limits-gateway","b".repeat(64)));
            jdbc.update("insert into enterprise_ai_provider(id,name,current_config_version) values(20,'fixture',1)");
            jdbc.update("insert into enterprise_ai_provider_config_revision(provider_id,revision,protocol_profile_id,endpoint) values(20,1,'OPENAI_CHAT_COMPLETIONS_V1','https://provider.test/v1')");
            jdbc.update("insert into enterprise_ai_model(id,alias,display_name) values(100,'fixture','模型')");
            jdbc.update("insert into enterprise_ai_model_revision(model_id,revision,provider_id,provider_config_version,config_digest,snapshot) values(100,1,20,1,?,'{}')","a".repeat(64));
            jdbc.update("insert into enterprise_ai_task(id,instance_id,subject_type,subject_id,created_session_ref,created_instance_id) values(?::uuid,1,'USER','1',?::uuid,?::uuid)",task,uuid(),uuid());return null;
        });
    }
    @Test void frozenPolicyAndOriginalPointerSurviveServiceReconstructionAndConfigurationChange(){
        open("3","120","2");var first=limits.snapshot(task);assertEquals(1L,first.currentGeneration());assertEquals("native-fixture",first.currentThread());assertEquals(2,first.pointerVersion());
        var reconstructed=new HistoricalTaskExecutionLimitFixture(store,"99","999","99");store.tx(()->{reconstructed.freezeConfigured(task);return null;});var current=reconstructed.snapshot(task);
        assertEquals(first.limits(),current.limits());assertEquals(0,current.consumedCalls());assertEquals(0,current.unresolvedConsumedCalls());assertTrue(current.activeTimeUpperBoundMillis()>=first.activeTimeUpperBoundMillis());
        assertEquals(1,count("enterprise_ai_task_execution_limit"));assertEquals(1,count("enterprise_ai_task_generation_clock"));
    }
    @Test void frozenEmptyTaskHasNoManufacturedGenerationOrExecutionTime(){
        limits=new HistoricalTaskExecutionLimitFixture(store,"3","120","2");store.tx(()->{limits.freezeConfigured(task);return null;});
        var current=limits.snapshot(task);assertNull(current.currentGeneration());assertNull(current.currentThread());
        assertEquals(1,current.pointerVersion());assertEquals(0,current.activeTimeUpperBoundMillis());assertFalse(current.priorExecutionUnresolved());
        assertEquals(0,current.consumedCalls());assertEquals(0,current.heldCalls());assertEquals(0,current.releasedCalls());
        assertEquals(0,current.knownFailuresAfterLastSuccess());assertEquals(0,current.unresolvedConsumedCalls());assertNotNull(current.asOf());
        code("TASK_PRIOR_EXECUTION_UNRESOLVED",()->store.tx(()->limits.capActiveDeadlineCommit(task,Instant.now().plusSeconds(5))));
        assertEquals(0,count("enterprise_ai_generation"));assertEquals(0,count("enterprise_ai_task_generation_clock"));
    }
    @Test void repeatedSnapshotUsesOnePgMomentAndSeesClockWithdrawalWithinTheSameTransaction(){
        open("3","120","2");store.tx(()->{
            var first=limits.snapshotCommit(task);
            try{Thread.sleep(25);}catch(InterruptedException interrupted){Thread.currentThread().interrupt();throw new IllegalStateException(interrupted);}
            jdbc.update("update enterprise_ai_task_generation_clock set state='UNKNOWN' where task_id=?::uuid",task);
            var second=limits.snapshotCommit(task);assertTrue(second.asOf().isAfter(first.asOf()));assertTrue(second.priorExecutionUnresolved());
            var opened=EnterpriseStore.instant(jdbc.queryForObject("select opened_at from enterprise_ai_task_generation_clock where task_id=?::uuid",java.sql.Timestamp.class,task));
            long micros=java.time.Duration.between(opened,second.asOf()).toNanos()/1000;
            assertEquals((micros+999)/1000,second.activeTimeUpperBoundMillis());assertTrue(second.activeTimeUpperBoundMillis()>first.activeTimeUpperBoundMillis());
            code("TASK_PRIOR_EXECUTION_UNRESOLVED",()->limits.capActiveDeadlineCommit(task,second.asOf().plusSeconds(5)));
            return null;
        });
    }
    @Test void closedMetadataRetainsUnknownClockAndCannotAuthorizeAnotherGenerationOrPointer(){
        open("3","120","3");jdbc.update("update enterprise_ai_generation set state='CLOSED' where task_id=?::uuid",task);var closed=limits.snapshot(task);assertTrue(closed.priorExecutionUnresolved());
        sqlDenied("TASK_PRIOR_EXECUTION_UNRESOLVED",()->generation(2,"another-native"));assertEquals(1,count("enterprise_ai_generation"));
        sqlDenied("NATIVE_TURN_CANNOT_REOPEN",()->jdbc.update("update enterprise_ai_generation set state='READY' where task_id=?::uuid",task));
        code("TASK_PRIOR_EXECUTION_UNRESOLVED",()->store.tx(()->{limits.requireNativeHoldCommit(task,1);return null;}));assertEquals(0,count("enterprise_ai_native_request_hold"));
        sqlDenied("TASK_GENERATION_CLOCK_IMMUTABLE",()->jdbc.update("update enterprise_ai_task_generation_clock set state='OPEN' where task_id=?::uuid",task));
        sqlDenied("TASK_EXECUTION_POINTER_SOURCE_UNAVAILABLE",()->jdbc.update("update enterprise_ai_task_execution_pointer set generation=null,native_thread_id=null,version=version+1 where task_id=?::uuid",task));
        sqlDenied("TASK_EXECUTION_LIMIT_IMMUTABLE",()->jdbc.update("update enterprise_ai_task_execution_limit set max_calls=99 where task_id=?::uuid",task));assertTrue(limits.snapshot(task).activeTimeUpperBoundMillis()>=closed.activeTimeUpperBoundMillis());
    }
    @Test void latePolicyCannotManufactureZeroHistoryAndHalfWrittenLimitCannotCommit(){
        generation(1,"unfrozen-native");limits=new HistoricalTaskExecutionLimitFixture(store,"3","120","2");code("TASK_EXECUTION_HISTORY_UNAVAILABLE",()->store.tx(()->{limits.freezeConfigured(task);return null;}));
        assertEquals(0,count("enterprise_ai_task_execution_limit"));code("TASK_LIMITS_NOT_CONFIGURED",()->limits.snapshot(task));
        String empty=uuid();jdbc.update("insert into enterprise_ai_task(id,instance_id,subject_type,subject_id,created_session_ref,created_instance_id) values(?::uuid,1,'USER','1',?::uuid,?::uuid)",empty,uuid(),uuid());var policy=HistoricalTaskExecutionLimitFixture.parse("3","120","2").orElseThrow();
        sqlDenied("TASK_EXECUTION_SOURCE_INCOMPLETE",()->store.tx(()->{jdbc.update("insert into enterprise_ai_task_execution_limit(task_id,policy_ref,max_calls,max_active_millis,max_consecutive_failures) values(?::uuid,?,3,120000,2)",empty,policy.policyRef());return null;}));
        assertEquals(0,count("enterprise_ai_task_execution_limit"));
    }
    private void open(String calls,String seconds,String failures){limits=new HistoricalTaskExecutionLimitFixture(store,calls,seconds,failures);store.tx(()->{limits.freezeConfigured(task);generation(1,"native-fixture");jdbc.update("insert into enterprise_ai_binding(id,task_id,generation,model_id,model_revision,purpose,state) values(?::uuid,?::uuid,1,100,1,'BUSINESS','ACTIVE')",binding,task);return null;});}
    private void generation(long number,String thread){jdbc.update("insert into enterprise_ai_generation(task_id,generation,session_ref,execution_instance_id,model_id,model_revision,policy_epoch,state,thread_id) values(?::uuid,?,?::uuid,?::uuid,100,1,1,'READY',?)",task,number,uuid(),uuid(),thread);}
    private long count(String table){return jdbc.queryForObject("select count(*) from "+table,Long.class);}
    private static String uuid(){return UUID.randomUUID().toString();}
    private static void code(String expected,Runnable action){assertEquals(expected,assertThrows(EnterpriseException.class,action::run).code());}
    private static void sqlDenied(String expected,Runnable action){var failure=assertThrows(RuntimeException.class,action::run);var messages=new StringBuilder();for(Throwable cause=failure;cause!=null;cause=cause.getCause())messages.append(cause.getMessage()).append('\n');assertTrue(messages.toString().contains(expected),expected+": "+messages);}
}
