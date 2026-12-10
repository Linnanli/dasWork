package org.dromara.web.enterprise.gateway;

import cn.hutool.extra.spring.SpringUtil;
import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.command.CommandDigest;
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
import java.nio.file.Path;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.*;
import static org.junit.jupiter.api.Assertions.*;

/** Actual PG ownership, lease history, CAS and rollback. Identity and model qualification are explicitly outside this temporal primitive. */
@Tag("integration") @Testcontainers
class GatewayBindingLeaseIT {
    private static final String PASSWORD=UUID.randomUUID().toString();private static final JsonMapper JSON=JsonMapper.builder().build();
    @Container static final GenericContainer<?> postgres=new GenericContainer<>("postgres:17-alpine")
        .withEnv("POSTGRES_DB","lease_test").withEnv("POSTGRES_USER","lease_test").withEnv("POSTGRES_PASSWORD",PASSWORD).withExposedPorts(5432)
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise").toAbsolutePath().normalize()),"/opt/enterprise-database")
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise/bootstrap.sh").toAbsolutePath().normalize()),"/docker-entrypoint-initdb.d/000-enterprise-bootstrap.sh")
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n",2));
    private JdbcTemplate jdbc;private EnterpriseStore store;private HistoricalGatewayBindingLeaseFixture leases;private String binding;
    @BeforeAll static void context(){var beans=new DefaultListableBeanFactory();beans.registerSingleton("jsonMapper",JSON);new SpringUtil().postProcessBeanFactory(beans);}
    @BeforeEach void setup(){var data=new DriverManagerDataSource("jdbc:postgresql://"+postgres.getHost()+":"+postgres.getMappedPort(5432)+"/lease_test","lease_test",PASSWORD);jdbc=new JdbcTemplate(data);
        jdbc.execute("truncate enterprise_ai_task,enterprise_ai_provider restart identity cascade");
        store=new EnterpriseStore(jdbc,new DataSourceTransactionManager(data),new CommandDigest(JSON,"outer","outer:"+Base64.getEncoder().encodeToString(new byte[32])));leases=new HistoricalGatewayBindingLeaseFixture(store);
        binding=NativeGatewayFixture.setup(store,new AiJson(JSON));}
    @Test void issueFreezesExistingGenerationOwnerAndReplayCannotResetOriginalFiveMinuteClock(){
        String id=uuid();var first=leases.issue(binding,id);assertEquals(300,Duration.between(first.issuedAt(),first.expiresAt()).toSeconds());assertEquals(first,leases.issue(binding,id));
        assertEquals(1L,jdbc.queryForObject("select count(*) from enterprise_ai_binding_lease_event",Long.class));
        code("BINDING_LEASE_CONFLICT",()->leases.issue(binding,uuid()));
        var owner=jdbc.queryForMap("select * from enterprise_ai_generation where task_id=?::uuid and generation=1",first.taskId());assertEquals(owner.get("session_ref").toString(),first.sessionRef());assertEquals(owner.get("execution_instance_id").toString(),first.executionInstanceId());
        assertFalse(jdbc.queryForObject("select enabled from enterprise_ai_model where id=200",Boolean.class));assertEquals(0L,jdbc.queryForObject("select count(*) from enterprise_ai_native_request_hold",Long.class));
    }
    @Test void concurrentRenewalsUseSequenceCasWithExactlyOneWinnerAndOneHistoryEntry() throws Exception {
        var first=leases.issue(binding,uuid());var gate=new CountDownLatch(1);
        try(var threads=Executors.newFixedThreadPool(2)){var a=threads.submit(()->renew(first,gate));var b=threads.submit(()->renew(first,gate));gate.countDown();assertEquals(1,(a.get(10,TimeUnit.SECONDS)?1:0)+(b.get(10,TimeUnit.SECONDS)?1:0));}
        var current=leases.get(first.id());assertEquals(2,current.sequence());assertEquals(first.issuedAt(),current.issuedAt());assertTrue(current.expiresAt().isAfter(first.expiresAt()));assertEquals(300,Duration.between(current.renewedAt(),current.expiresAt()).toSeconds());
        assertEquals(2L,jdbc.queryForObject("select count(*) from enterprise_ai_binding_lease_event",Long.class));
    }
    @Test void revocationIsPermanentAcrossNewJavaObjectsAndCannotProduceAnotherLeaseForTheSameBinding(){
        var first=leases.issue(binding,uuid());var revoked=leases.revoke(first.id());assertEquals("REVOKED",revoked.state());assertEquals(first.expiresAt(),revoked.expiresAt());assertEquals(revoked,leases.revoke(first.id()));
        var restart=new HistoricalGatewayBindingLeaseFixture(store);code("BINDING_LEASE_UNAVAILABLE",()->restart.renew(first.id(),revoked.sequence()));code("BINDING_LEASE_UNAVAILABLE",()->restart.issue(binding,first.id()));code("BINDING_LEASE_CONFLICT",()->restart.issue(binding,uuid()));
        assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update("update enterprise_ai_binding_lease set state='LIVE',revoked_at=null,sequence=sequence+1 where id=?::uuid",first.id()));
        assertEquals(2L,jdbc.queryForObject("select count(*) from enterprise_ai_binding_lease_event",Long.class));
    }
    @Test void matchingReferenceCannotBorrowAnotherBindingSessionOrExecutionInstance(){
        var first=leases.issue(binding,uuid());assertEquals(first,store.tx(()->leases.requireCurrent(first.id(),binding,first.sessionRef(),first.executionInstanceId())));
        code("BINDING_LEASE_UNAVAILABLE",()->store.tx(()->leases.requireCurrent(first.id(),binding,uuid(),first.executionInstanceId())));
        code("BINDING_LEASE_UNAVAILABLE",()->store.tx(()->leases.requireCurrent(first.id(),binding,first.sessionRef(),uuid())));
        code("BINDING_LEASE_UNAVAILABLE",()->store.tx(()->leases.requireCurrent(first.id(),uuid(),first.sessionRef(),first.executionInstanceId())));
    }
    @Test void stoppingGenerationRefusesRenewalAndCurrentAccessWithoutWaitingForNativeKeyCleanup(){
        var first=leases.issue(binding,uuid());jdbc.update("update enterprise_ai_generation set state='STOPPING' where task_id=?::uuid",first.taskId());
        code("BINDING_LEASE_UNAVAILABLE",()->leases.renew(first.id(),1));code("BINDING_LEASE_UNAVAILABLE",()->store.tx(()->leases.requireCurrent(first.id(),binding,first.sessionRef(),first.executionInstanceId())));
        assertEquals("REVOKED",leases.revoke(first.id()).state());assertEquals(first.expiresAt(),leases.get(first.id()).expiresAt());
    }
    @Test void sqlCannotRebindExtendBackdateOmitHistoryOrInventExpiryAndFailedTransactionLeavesOriginalLease(){
        var first=leases.issue(binding,uuid());for(String mutation:List.of("session_ref=gen_random_uuid()","expires_at=expires_at+interval '1 second'","renewed_at=renewed_at-interval '301 seconds',expires_at=expires_at-interval '301 seconds'","state='EXPIRED'"))
            assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update("update enterprise_ai_binding_lease set "+mutation+",sequence=sequence+1 where id=?::uuid",first.id()));
        assertThrows(RuntimeException.class,()->store.tx(()->{jdbc.update("with moment as materialized(select clock_timestamp() now) update enterprise_ai_binding_lease set renewed_at=now,expires_at=now+interval '300 seconds',sequence=sequence+1 from moment where id=?::uuid",first.id());return null;}));
        assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update("delete from enterprise_ai_binding_lease_event"));assertEquals(first,leases.get(first.id()));
        code("BINDING_LEASE_UNAVAILABLE",()->leases.expire(first.id()));
    }
    @Test void newPolicyEpochIsObservedOnRenewalWhileGenerationSnapshotAndOwnerRemainFrozen(){
        var first=leases.issue(binding,uuid());jdbc.update("update enterprise_ai_control_state set policy_epoch=policy_epoch+1 where instance_id=1");var renewed=leases.renew(first.id(),1);
        assertEquals(first.policyEpoch()+1,renewed.policyEpoch());assertEquals(first.taskId(),renewed.taskId());assertEquals(first.sessionRef(),renewed.sessionRef());assertEquals(first.executionInstanceId(),renewed.executionInstanceId());
        assertEquals(1L,jdbc.queryForObject("select policy_epoch from enterprise_ai_generation where task_id=?::uuid",Long.class,first.taskId()));
    }
    @Test void directSqlLeaseWriterWaitsForInstanceBeforeHoldingSharedAiControl() throws Exception {
        String leaseId=uuid();
        try(var worker=Executors.newSingleThreadExecutor()){
            Future<?> completed=store.tx(()->{store.lockInstance();var pending=worker.submit(()->store.tx(()->{
                jdbc.queryForObject("select set_config('application_name','native-lease-direct-sql-lock-order',true)",String.class);
                jdbc.update("""
                    with moment as materialized(select clock_timestamp() now)
                    insert into enterprise_ai_binding_lease(id,binding_id,task_id,generation,session_ref,execution_instance_id,policy_epoch,issued_at,renewed_at,expires_at)
                    select ?::uuid,b.id,b.task_id,b.generation,g.session_ref,g.execution_instance_id,c.policy_epoch,now,now,now+interval '300 seconds'
                    from enterprise_ai_binding b join enterprise_ai_generation g using(task_id,generation)
                    cross join enterprise_ai_control_state c cross join moment where b.id=?::uuid and c.instance_id=1
                    """,leaseId,binding);
                jdbc.update("insert into enterprise_ai_binding_lease_event(lease_id,sequence,event_type,policy_epoch,expires_at) select id,sequence,'ISSUED',policy_epoch,expires_at from enterprise_ai_binding_lease where id=?::uuid",leaseId);return null;}));
                long deadline=System.nanoTime()+TimeUnit.SECONDS.toNanos(5);boolean waiting=false;
                while(System.nanoTime()<deadline){jdbc.execute("select pg_stat_clear_snapshot()");
                    if(jdbc.queryForObject("select count(*) from pg_stat_activity where application_name='native-lease-direct-sql-lock-order' and wait_event_type='Lock'",Long.class)>0){waiting=true;break;}
                    try{Thread.sleep(10);}catch(InterruptedException failure){Thread.currentThread().interrupt();throw new IllegalStateException(failure);}}
                assertTrue(waiting,"The raw SQL trigger must first wait on the enterprise instance");jdbc.execute("set local lock_timeout='2s'");
                assertEquals(1L,jdbc.queryForObject("select instance_id from enterprise_ai_control_state where instance_id=1 for update",Long.class));return pending;});
            completed.get(10,TimeUnit.SECONDS);assertEquals("LIVE",leases.get(leaseId).state());
        }
    }
    @Test void pendingPreparationCanHoldLeaseWithoutBecomingAdmissionAuthority(){
        jdbc.update("update enterprise_ai_binding set state='PENDING' where id=?::uuid",binding);var first=leases.issue(binding,uuid());
        assertEquals(first,store.tx(()->leases.requirePreparing(first.id(),binding,first.sessionRef(),first.executionInstanceId())));
        code("BINDING_LEASE_UNAVAILABLE",()->store.tx(()->leases.requireCurrent(first.id(),binding,first.sessionRef(),first.executionInstanceId())));
        assertEquals(2,leases.renew(first.id(),1).sequence());assertEquals("PENDING",jdbc.queryForObject("select state from enterprise_ai_binding where id=?::uuid",String.class,binding));
        assertEquals(0L,jdbc.queryForObject("select count(*) from enterprise_ai_native_credential",Long.class));
    }
    private boolean renew(GatewayBindingLeaseService.Lease expected,CountDownLatch gate) throws Exception {gate.await();try{leases.renew(expected.id(),expected.sequence());return true;}catch(EnterpriseException failure){assertEquals("BINDING_LEASE_UNAVAILABLE",failure.code());return false;}}
    private static String uuid(){return UUID.randomUUID().toString();}
    private static void code(String value,Runnable action){assertEquals(value,assertThrows(EnterpriseException.class,action::run).code());}
}
