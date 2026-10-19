package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.command.CommandDigest;
import org.junit.jupiter.api.*;
import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.*;
import org.springframework.transaction.TransactionException;
import org.springframework.transaction.support.*;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.junit.jupiter.*;
import org.testcontainers.utility.MountableFile;
import tools.jackson.databind.json.JsonMapper;
import java.nio.file.Path;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

/** Actual isolated PG transactions/constraints/concurrency. Native response values in this class are explicit fixtures. */
@Tag("integration") @Testcontainers
class NativeProcessQuiescenceRepositoryIT {
    private static final String PASSWORD=UUID.randomUUID().toString();
    @Container static final GenericContainer<?> postgres=new GenericContainer<>("postgres:17-alpine").withExposedPorts(5432)
        .withEnv("POSTGRES_DB","native_process_journal").withEnv("POSTGRES_USER","native_process_journal").withEnv("POSTGRES_PASSWORD",PASSWORD)
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise").toAbsolutePath().normalize()),"/opt/enterprise-database")
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise/bootstrap.sh").toAbsolutePath().normalize()),"/docker-entrypoint-initdb.d/001-bootstrap.sh")
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n",2));
    private DriverManagerDataSource source;private JdbcTemplate jdbc;private EnterpriseStore store;private NativeProcessQuiescenceRepository journal;
    private final String process=uuid(),channel="a".repeat(64);
    @BeforeEach void setup(){
        source=new DriverManagerDataSource("jdbc:postgresql://"+postgres.getHost()+":"+postgres.getMappedPort(5432)+"/native_process_journal","native_process_journal",PASSWORD);
        jdbc=new JdbcTemplate(source);jdbc.execute("truncate enterprise_ai_native_process_quiesce cascade");
        store=store(new DataSourceTransactionManager(source));journal=new NativeProcessQuiescenceRepository(store);
    }
    @Test void originalIntentIsCommittedBeforeSendOpportunityReturnsAndCannotBeReset(){
        var first=reserve();assertTrue(first.sendOnce());
        assertEquals(first.intent().quiesceId(),new JdbcTemplate(source).queryForObject("select quiesce_id::text from enterprise_ai_native_process_quiesce",String.class));
        var replay=new NativeProcessQuiescenceRepository(store).reserve(channel,accepting());assertFalse(replay.sendOnce());assertEquals(first.intent(),replay.intent());
        assertEquals(0,journal.get(first.intent().id()).facts().size());
    }
    @Test void concurrentReservationsGiveExactlyOneCommittedOpportunity() throws Exception {
        try(var pool=Executors.newFixedThreadPool(6)){
            var ready=new CountDownLatch(6);var go=new CountDownLatch(1);var futures=new ArrayList<Future<NativeProcessQuiescenceRepository.Reservation>>();
            for(int n=0;n<6;n++)futures.add(pool.submit(()->{ready.countDown();assertTrue(go.await(10,TimeUnit.SECONDS));return new NativeProcessQuiescenceRepository(store).reserve(channel,accepting());}));
            assertTrue(ready.await(10,TimeUnit.SECONDS));go.countDown();var results=new ArrayList<NativeProcessQuiescenceRepository.Reservation>();
            for(var future:futures)results.add(future.get(20,TimeUnit.SECONDS));
            assertEquals(1,results.stream().filter(NativeProcessQuiescenceRepository.Reservation::sendOnce).count());
            assertEquals(1,results.stream().map(r->r.intent().id()).distinct().count());assertEquals(1,count("enterprise_ai_native_process_quiesce"));
        }
    }
    @Test void rollbackBeforeCommitCannotReturnOpportunityOrIssueNativeWrite(){
        var manager=new DataSourceTransactionManager(source){@Override protected void doCommit(DefaultTransactionStatus status){throw new org.springframework.transaction.TransactionSystemException("explicit commit failure");}};
        manager.setRollbackOnCommitFailure(true);var api=api();var failing=new NativeProcessQuiescenceService(new NativeProcessQuiescenceRepository(store(manager)),api);
        assertThrows(TransactionException.class,()->failing.begin(process));assertEquals(0,count("enterprise_ai_native_process_quiesce"));verify(api,never()).quiesce(any(),any());
    }
    @Test void enclosingTransactionCannotLeakRolledBackSendOpportunity(){
        assertThrows(IllegalStateException.class,()->store.tx(()->journal.reserve(channel,accepting())));assertEquals(0,count("enterprise_ai_native_process_quiesce"));
    }
    @Test void endpointChangeOrAliasCannotAllocateAnotherIntentForTheSameProcess(){
        var original=reserve().intent();var changed=journal.reserve("b".repeat(64),accepting());
        assertFalse(changed.sendOnce());assertEquals(original,changed.intent());assertEquals(channel,changed.intent().channelDigest());assertEquals(1,count("enterprise_ai_native_process_quiesce"));
    }
    @Test void originalAckReadAndUnknownRemainSeparateAppendOnlyFacts(){
        var original=reserve().intent();journal.acknowledge(original.id(),observed(original,"QUIESCING",1,0));
        var first=journal.get(original.id()).facts().getFirst();journal.observe(original.id(),observed(original,"QUIESCING",0,0));journal.unknown(original.id());
        journal.acknowledge(original.id(),observed(original,"QUIESCING",0,0));var facts=journal.get(original.id()).facts();
        assertEquals(3,facts.size());assertEquals(first,facts.getFirst());assertEquals("ACK",facts.getFirst().kind());assertFalse(facts.getFirst().observation().handlerDrained());
        assertEquals("OBSERVATION",facts.get(1).kind());assertTrue(facts.get(1).observation().handlerDrained());assertEquals("UNKNOWN",facts.getLast().kind());assertNull(facts.getLast().observation());
    }
    @Test void mismatchedProcessIntentNegativeCountsAndForgedDrainCannotBecomeFacts(){
        var original=reserve().intent();
        for(var invalid:List.of(new NativeProcessApiAdapter.Observation(uuid(),"QUIESCING",original.quiesceId(),0,0,true,Instant.now()),
            new NativeProcessApiAdapter.Observation(process,"QUIESCING",uuid(),0,0,true,Instant.now()),
            new NativeProcessApiAdapter.Observation(process,"QUIESCING",original.quiesceId(),-1,0,false,Instant.now()),
            new NativeProcessApiAdapter.Observation(process,"QUIESCING",original.quiesceId(),0,1,true,Instant.now())))
            assertThrows(EnterpriseException.class,()->journal.observe(original.id(),invalid));
        assertThrows(EnterpriseException.class,()->journal.acknowledge(original.id(),accepting()));assertEquals(0,count("enterprise_ai_native_process_quiesce_fact"));
    }
    @Test void databaseRejectsMutationForeignIntentAndMalformedFacts(){
        var original=reserve().intent();journal.unknown(original.id());
        for(String sql:List.of("update enterprise_ai_native_process_quiesce set quiesce_id='"+uuid()+"'","delete from enterprise_ai_native_process_quiesce",
            "update enterprise_ai_native_process_quiesce_fact set kind='OBSERVATION'","delete from enterprise_ai_native_process_quiesce_fact"))assertThrows(DataAccessException.class,()->jdbc.update(sql));
        for(String kind:List.of("ACK","OBSERVATION","UNSUPPORTED"))assertThrows(DataAccessException.class,()->jdbc.update("insert into enterprise_ai_native_process_quiesce_fact(id,intent_id,kind,scope) values(?::uuid,?::uuid,?,'PROCESS_LOCAL_HANDLERS')",uuid(),original.id(),kind));
        assertThrows(DataAccessException.class,()->jdbc.update("insert into enterprise_ai_native_process_quiesce_fact(id,intent_id,kind,scope) values(?::uuid,?::uuid,'UNKNOWN','GLOBAL')",uuid(),original.id()));
        assertThrows(DataAccessException.class,()->jdbc.update("""
            insert into enterprise_ai_native_process_quiesce_fact(id,intent_id,kind,scope,observed_process_id,observed_quiesce_id,native_state,active_handlers,uncertain_handlers,handler_drained,observed_at)
            values(?::uuid,?::uuid,'ACK','PROCESS_LOCAL_HANDLERS',?::uuid,?::uuid,'QUIESCING',0,0,true,now())
            """,uuid(),original.id(),process,uuid()));
        assertEquals(1,count("enterprise_ai_native_process_quiesce_fact"));
    }
    @Test void lostWriteAckSurvivesNewCoordinatorAndOnlyReadsOriginalResult(){
        var api=api();var nativeState=new AtomicReference<NativeProcessApiAdapter.Observation>(accepting());var writes=new AtomicInteger();
        when(api.observe(process)).thenAnswer(call->nativeState.get());when(api.quiesce(eq(process),any())).thenAnswer(call->{
            writes.incrementAndGet();assertFalse(TransactionSynchronizationManager.isActualTransactionActive());
            nativeState.set(new NativeProcessApiAdapter.Observation(process,"QUIESCING",call.getArgument(1),0,0,true,Instant.now()));
            throw new EnterpriseException("NATIVE_PROCESS_RESULT_UNKNOWN",503,"explicit lost reply");});
        var first=new NativeProcessQuiescenceService(journal,api).begin(process);assertEquals("UNKNOWN",first.facts().getLast().kind());
        var replay=new NativeProcessQuiescenceService(new NativeProcessQuiescenceRepository(store),api).begin(process);
        assertEquals(first.intent(),replay.intent());assertEquals(1,writes.get());assertTrue(replay.facts().getLast().observation().handlerDrained());
        assertTrue(replay.facts().stream().noneMatch(f->f.kind().equals("ACK")));
    }
    @Test void crashAfterCommitBeforeSendLeavesAcceptingProcessUnsentWithoutRetry(){
        var original=reserve().intent();var api=api();var replay=new NativeProcessQuiescenceService(journal,api).begin(process);
        assertEquals(original,replay.intent());assertEquals("ACCEPTING",replay.facts().getLast().observation().state());assertFalse(replay.facts().getLast().observation().handlerDrained());verify(api,never()).quiesce(any(),any());
    }
    @Test void changedPinnedChannelOnlyRecordsUnknownWithoutReadingOrWriting(){
        var original=reserve().intent();var api=api();when(api.channelDigest()).thenReturn("b".repeat(64));
        var result=new NativeProcessQuiescenceService(journal,api).reconcile(original.id());assertEquals("UNKNOWN",result.facts().getLast().kind());verify(api,never()).observe(any());verify(api,never()).quiesce(any(),any());
    }
    @Test void restartOrMissingProcessCannotRetargetTheOriginalOrCreateNewIntent(){
        var original=reserve().intent();var api=api();when(api.observe(process)).thenThrow(NativeProcessQuiescenceRepository.unavailable());
        var service=new NativeProcessQuiescenceService(journal,api);assertThrows(EnterpriseException.class,()->service.begin(process));
        assertEquals("UNKNOWN",service.reconcile(original.id()).facts().getLast().kind());assertEquals(1,count("enterprise_ai_native_process_quiesce"));verify(api,never()).quiesce(any(),any());
    }
    @Test void uncertaintyAndStoppedStateNeverBecomeACompleteDrain(){
        var original=reserve().intent();journal.acknowledge(original.id(),observed(original,"QUIESCING",0,1));journal.observe(original.id(),observed(original,"STOPPED",0,0));journal.unknown(original.id());
        assertTrue(journal.get(original.id()).facts().stream().filter(f->f.observation()!=null).noneMatch(f->f.observation().handlerDrained()));
    }
    @Test void externalCoordinatorRefusesOuterTransactionBeforeAnyNativeReadOrWrite(){
        var original=reserve().intent();var api=api();var service=new NativeProcessQuiescenceService(journal,api);
        assertThrows(IllegalStateException.class,()->store.tx(()->service.begin(process)));assertThrows(IllegalStateException.class,()->store.tx(()->service.reconcile(original.id())));
        verify(api,never()).observe(any());verify(api,never()).quiesce(any(),any());
    }
    @Test void knownNonAcceptingProcessCannotAllocateANewStopIntent(){
        for(String state:List.of("QUIESCING","STOPPED","STARTING","FAILED"))
            assertThrows(EnterpriseException.class,()->journal.reserve(channel,new NativeProcessApiAdapter.Observation(process,state,state.equals("QUIESCING")?uuid():null,0,0,state.equals("QUIESCING"),Instant.now())));
        assertEquals(0,count("enterprise_ai_native_process_quiesce"));
    }
    @Test void actualCoordinatorSeesCommittedOriginalBeforeItsSingleWrite(){
        var api=api();var writes=new AtomicInteger();when(api.quiesce(eq(process),any())).thenAnswer(call->{
            assertFalse(TransactionSynchronizationManager.isActualTransactionActive());writes.incrementAndGet();
            assertEquals((String)call.getArgument(1),new JdbcTemplate(source).queryForObject("select quiesce_id::text from enterprise_ai_native_process_quiesce",String.class));
            return new NativeProcessApiAdapter.Observation(process,"QUIESCING",call.getArgument(1),0,0,true,Instant.now());});
        var result=new NativeProcessQuiescenceService(journal,api).begin(process);assertEquals(1,writes.get());assertEquals("ACK",result.facts().getFirst().kind());assertTrue(result.facts().getFirst().observation().handlerDrained());
    }
    private NativeProcessApiAdapter api(){var api=mock(NativeProcessApiAdapter.class);when(api.channelDigest()).thenReturn(channel);when(api.observe(process)).thenReturn(accepting());return api;}
    private NativeProcessQuiescenceRepository.Reservation reserve(){return journal.reserve(channel,accepting());}
    private NativeProcessApiAdapter.Observation accepting(){return new NativeProcessApiAdapter.Observation(process,"ACCEPTING",null,0,0,false,Instant.now());}
    private NativeProcessApiAdapter.Observation observed(NativeProcessQuiescenceRepository.Intent original,String state,long active,long uncertain){return new NativeProcessApiAdapter.Observation(process,state,original.quiesceId(),active,uncertain,state.equals("QUIESCING")&&active==0&&uncertain==0,Instant.now());}
    private EnterpriseStore store(DataSourceTransactionManager manager){return new EnterpriseStore(jdbc,manager,new CommandDigest(JsonMapper.builder().build(),"fixture","fixture:"+Base64.getEncoder().encodeToString(new byte[32])));}
    private int count(String table){return Objects.requireNonNull(jdbc.queryForObject("select count(*) from "+table,Integer.class));}
    private static String uuid(){return UUID.randomUUID().toString();}
}
