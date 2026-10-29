package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.command.CommandDigest;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.*;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.junit.jupiter.*;
import org.testcontainers.utility.MountableFile;
import tools.jackson.databind.json.JsonMapper;
import java.nio.file.Path;
import java.nio.file.Files;
import java.security.Signature;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.dromara.web.enterprise.gateway.NativeFleetFixture.*;

/** Actual isolated PostgreSQL/constraints/concurrency. Signed container metadata and collector keys are explicit fixtures. */
@Tag("integration") @Testcontainers
class NativeFleetObservationIT {
    private static final String PASSWORD=UUID.randomUUID().toString();
    @Container static final GenericContainer<?> postgres=new GenericContainer<>("postgres:17-alpine").withExposedPorts(5432)
        .withEnv("POSTGRES_DB","native_fleet").withEnv("POSTGRES_USER","native_fleet").withEnv("POSTGRES_PASSWORD",PASSWORD)
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise").toAbsolutePath().normalize()),"/opt/enterprise-database")
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise/bootstrap.sh").toAbsolutePath().normalize()),"/docker-entrypoint-initdb.d/001-bootstrap.sh")
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n",2));
    @TempDir Path root;private JdbcTemplate jdbc;private EnterpriseStore store;private NativeFleetFixture f;private NativeFleetTrust trust;private NativeFleetService service;private NativeProcessCensusService census;private NativeHostPidMapService pidMaps;
    private static final EnterpriseActor ADMIN=new EnterpriseActor(2,"fleet.fixture.admin",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.WEB);
    @BeforeEach void setup() throws Exception {
        var source=new DriverManagerDataSource("jdbc:postgresql://"+postgres.getHost()+":"+postgres.getMappedPort(5432)+"/native_fleet","native_fleet",PASSWORD);
        jdbc=new JdbcTemplate(source);jdbc.execute("truncate enterprise_ai_native_model_check_fleet_source,enterprise_ai_native_direct_ingress,enterprise_ai_native_host_pid_map,enterprise_ai_native_process_census,enterprise_ai_native_fleet_observation");
        jdbc.update("insert into sys_user(user_id,user_name,nick_name,account_status) values(2,'fleet.fixture.admin','Fleet fixture','ACTIVE') on conflict(user_id) do update set account_status='ACTIVE',auth_version=1");
        jdbc.update("insert into sys_user_role(user_id,role_id) select 2,role_id from sys_role where role_key='ENTERPRISE_ADMIN' on conflict do nothing");
        store=new EnterpriseStore(jdbc,new DataSourceTransactionManager(source),new CommandDigest(JsonMapper.builder().build(),"fixture","fixture:"+Base64.getEncoder().encodeToString(new byte[32])));
        f=new NativeFleetFixture(root,jdbc.queryForObject("select public_id::text from enterprise_ai_desktop_identity where instance_id=1",String.class),now(),1);
        trust=f.load();service=new NativeFleetService(store,trust);census=new NativeProcessCensusService(store,trust);pidMaps=new NativeHostPidMapService(store,trust);
    }
    @BeforeAll static void jsonContext(){var beans=new org.springframework.beans.factory.support.DefaultListableBeanFactory();beans.registerSingleton("jsonMapper",JsonMapper.builder().build());new cn.hutool.extra.spring.SpringUtil().postProcessBeanFactory(beans);}
    @Test void atomicPublicationPreservesFourOriginalsAndOriginalReplayReceipts() throws Exception {
        var ingress=directIngress();var publication=publication(store,ingress);var batch=batch(now().minusSeconds(2),false);
        var first=publication.ingest(ADMIN,"fixture-collector",batch);
        assertEquals(first,publication.ingest(ADMIN,"fixture-collector",batch));assertObservationCounts(1);
        assertArrayEquals(batch.fleet().raw(),jdbc.queryForObject("select snapshot_bytes from enterprise_ai_native_fleet_observation",byte[].class));
        assertArrayEquals(batch.census().raw(),jdbc.queryForObject("select census_bytes from enterprise_ai_native_process_census",byte[].class));
        assertArrayEquals(batch.pidMap().raw(),jdbc.queryForObject("select pid_map_bytes from enterprise_ai_native_host_pid_map",byte[].class));
        assertArrayEquals(batch.ingress().raw(),jdbc.queryForObject("select observation_bytes from enterprise_ai_native_direct_ingress",byte[].class));
        for(var pair:List.of(Map.entry("enterprise_ai_native_fleet_observation",batch.fleet()),Map.entry("enterprise_ai_native_process_census",batch.census()),
            Map.entry("enterprise_ai_native_host_pid_map",batch.pidMap()),Map.entry("enterprise_ai_native_direct_ingress",batch.ingress())))
            assertArrayEquals(Base64.getDecoder().decode(pair.getValue().signature()),jdbc.queryForObject("select signature from "+pair.getKey(),byte[].class));
        var source=ingress.observe(ingressWorkers());ingress.requireCurrent(source);
        assertEquals("UNVERIFIED",first.fleet().retirementConclusion());
    }
    @Test void atomicPublicationRejectsInvalidLastSignatureAndUnrelatedParentWithoutPublishing() throws Exception {
        var publication=publication(store,directIngress());var batch=batch(now().minusSeconds(2),false);
        var forged=new NativeObservationPublicationService.SignedOriginal(batch.fleet().signature(),batch.ingress().raw());
        assertThrows(EnterpriseException.class,()->publication.ingest(ADMIN,"fixture-collector",
            new NativeObservationPublicationService.Batch(batch.fleet(),batch.census(),batch.pidMap(),forged)));
        assertObservationCounts(0);
        var other=batch(now().minusSeconds(1),false);
        assertThrows(EnterpriseException.class,()->publication.ingest(ADMIN,"fixture-collector",
            new NativeObservationPublicationService.Batch(batch.fleet(),other.census(),other.pidMap(),batch.ingress())));
        assertObservationCounts(0);
    }
    @Test void atomicPublicationRollsBackEarlierInsertsWhenSignedLastChildContradictsItsParent() throws Exception {
        var publication=publication(store,directIngress());var bad=batch(now().minusSeconds(2),true);
        assertThrows(EnterpriseException.class,()->publication.ingest(ADMIN,"fixture-collector",bad));assertObservationCounts(0);
        assertNotNull(publication.ingest(ADMIN,"fixture-collector",batch(now().minusSeconds(1),false)));assertObservationCounts(1);
    }
    @Test void atomicPublicationRechecksCurrentActorAndRetainsSingleImportTransactionBoundaries() throws Exception {
        var ingress=directIngress();var publication=publication(store,ingress);var batch=batch(now().minusSeconds(2),false);
        assertThrows(IllegalStateException.class,()->store.tx(()->publication.ingest(ADMIN,"fixture-collector",batch)));
        assertThrows(IllegalStateException.class,()->store.tx(()->service.ingest(ADMIN,"fixture-collector",batch.fleet().signature(),batch.fleet().raw())));
        assertThrows(IllegalStateException.class,()->store.tx(()->census.ingest(ADMIN,"fixture-collector",batch.census().signature(),batch.census().raw())));
        assertThrows(IllegalStateException.class,()->store.tx(()->pidMaps.ingest(ADMIN,"fixture-collector",batch.pidMap().signature(),batch.pidMap().raw())));
        assertThrows(IllegalStateException.class,()->store.tx(()->ingress.ingest(ADMIN,"fixture-collector",batch.ingress().signature(),batch.ingress().raw())));
        jdbc.update("update sys_user set auth_version=2 where user_id=2");
        assertThrows(EnterpriseException.class,()->publication.ingest(ADMIN,"fixture-collector",batch));assertObservationCounts(0);
    }
    @Test void atomicPublicationCommitFailureDoesNotRetainAnyOriginal() throws Exception {
        var manager=new DataSourceTransactionManager(Objects.requireNonNull(jdbc.getDataSource())) {
            @Override protected void doCommit(org.springframework.transaction.support.DefaultTransactionStatus status) {
                throw new org.springframework.transaction.TransactionSystemException("explicit batch commit failure");
            }
        };
        manager.setRollbackOnCommitFailure(true);
        var failing=new EnterpriseStore(jdbc,manager,new CommandDigest(JsonMapper.builder().build(),"fixture","fixture:"+Base64.getEncoder().encodeToString(new byte[32])));
        var publication=publication(failing,directIngress());var batch=batch(now().minusSeconds(2),false);
        assertThrows(org.springframework.transaction.TransactionException.class,()->publication.ingest(ADMIN,"fixture-collector",batch));assertObservationCounts(0);
    }
    @Test void concurrentCurrentReadCannotSeeTheGapBetweenFleetAndChildPublication() throws Exception {
        var ingress=directIngress();var original=seedIngressParent(now().minusSeconds(8));byte[] raw=bytes(ingressDocument(original,now().minusSeconds(6)));
        ingress.ingest(ADMIN,"fixture-collector",signIngress(raw),raw);var source=ingress.observe(ingressWorkers());
        var fleetInserted=new CountDownLatch(1);var release=new CountDownLatch(1);var readStarted=new CountDownLatch(1);
        var lockedCalls=new java.util.concurrent.atomic.AtomicInteger();
        var pausing=new EnterpriseStore(jdbc,new DataSourceTransactionManager(Objects.requireNonNull(jdbc.getDataSource())),
            new CommandDigest(JsonMapper.builder().build(),"fixture","fixture:"+Base64.getEncoder().encodeToString(new byte[32]))) {
            @Override public Map<String,Object> lockInstance() {
                var row=super.lockInstance();
                if(lockedCalls.incrementAndGet()==2) {
                    fleetInserted.countDown();
                    try {assertTrue(release.await(5,TimeUnit.SECONDS));}catch(InterruptedException e){Thread.currentThread().interrupt();throw new IllegalStateException(e);}
                }
                return row;
            }
        };
        var publication=publication(pausing,ingress);var batch=batch(now().minusSeconds(1),false);var pool=Executors.newFixedThreadPool(2);
        try {
            var write=pool.submit(()->publication.ingest(ADMIN,"fixture-collector",batch));assertTrue(fleetInserted.await(5,TimeUnit.SECONDS));
            // A separate connection sees the previous complete generation while the new fleet row is uncommitted.
            assertObservationCounts(1);
            var read=pool.submit(()->{readStarted.countDown();ingress.requireCurrent(source);return true;});assertTrue(readStarted.await(5,TimeUnit.SECONDS));
            assertThrows(TimeoutException.class,()->read.get(150,TimeUnit.MILLISECONDS));
            release.countDown();assertNotNull(write.get(10,TimeUnit.SECONDS));assertTrue(read.get(10,TimeUnit.SECONDS));assertObservationCounts(2);
        }finally {release.countDown();pool.shutdownNow();assertTrue(pool.awaitTermination(5,TimeUnit.SECONDS));}
    }
    private NativeObservationPublicationService publication(EnterpriseStore target,NativeDirectIngressService ingress) {
        return new NativeObservationPublicationService(target,new NativeFleetService(target,trust),new NativeProcessCensusService(target,trust),new NativeHostPidMapService(target,trust),ingress);
    }
    private NativeObservationPublicationService.Batch batch(Instant time,boolean wrongContainer) throws Exception {
        var fleet=f.snapshot(time,true);var census=f.census(fleet,time.plusMillis(100));var map=f.pidMap(census,time.plusMillis(200));
        var ingress=ingressDocument(fleet,time.plusMillis(300));if(wrongContainer)ingress.put("containerId","f".repeat(64));
        byte[] a=bytes(fleet),b=bytes(census),c=bytes(map),d=bytes(ingress);
        return new NativeObservationPublicationService.Batch(new NativeObservationPublicationService.SignedOriginal(f.sign(a),a),
            new NativeObservationPublicationService.SignedOriginal(f.signCensus(b),b),new NativeObservationPublicationService.SignedOriginal(f.signPidMap(c),c),
            new NativeObservationPublicationService.SignedOriginal(signIngress(d),d));
    }
    private void assertObservationCounts(int expected) {
        for(String table:List.of("enterprise_ai_native_fleet_observation","enterprise_ai_native_process_census","enterprise_ai_native_host_pid_map","enterprise_ai_native_direct_ingress"))
            assertEquals(expected,jdbc.queryForObject("select count(*) from "+table,Integer.class),table);
    }
    @Test void signedV2ExecutableMapPersistsBothProcessesAndCannotUseLegacySignature() throws Exception {
        seedProfileParent(now().minusSeconds(5),"d".repeat(64));
        byte[] raw=jdbc.queryForObject("select pid_map_bytes from enterprise_ai_native_host_pid_map",byte[].class);
        assertEquals(2,NativeHostPidMap.parse(raw,JSON).schemaVersion());
        assertThrows(EnterpriseException.class,()->pidMaps.ingest(ADMIN,"fixture-collector",f.signPidMap(raw),raw));
        String signature=signProfileMap(raw);
        var receipt=pidMaps.ingest(ADMIN,"fixture-collector",signature,raw);
        assertEquals(receipt,pidMaps.get(ADMIN,receipt.captureId()));
        assertArrayEquals(raw,jdbc.queryForObject("select pid_map_bytes from enterprise_ai_native_host_pid_map",byte[].class));
        assertArrayEquals(Base64.getDecoder().decode(signature),jdbc.queryForObject("select signature from enterprise_ai_native_host_pid_map",byte[].class));
        var processes=pidMaps.currentMaps().hosts().getFirst().containers().getFirst().processes();
        assertEquals(2,processes.size());assertEquals("python3.13",processes.getFirst().executableName());
        assertEquals("d".repeat(64),processes.getLast().executableSha256());
        assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_native_host_pid_map set pid_map_bytes='changed'::bytea"));
        assertEquals("UNVERIFIED",receipt.retirementConclusion());
    }
    @Test void historicalIngressRevalidatesSignedHelperProfileEvenWhenEntryIdentityIsUnchanged() throws Exception {
        var original=seedProfileParent(now().minusSeconds(6),"d".repeat(64));
        var specification=new NativeWorkerChannelService.ChannelSpec(f.hosts.getFirst(),container(original).get("id").toString(),
            "https://127.0.0.1:14000","c".repeat(64));
        var profile=new NativeWorkerChannelService.ProcessProfile(NativeWorkerChannelService.PRISMA_PROFILE,
            "sha256:"+"b".repeat(64),"a".repeat(64),"d".repeat(64));
        var document=new NativeWorkerChannelService.Document(2,NativeWorkerChannelService.KIND_V2,digest(f.manifest),List.of(specification),profile);
        document=NativeWorkerChannelService.parse(bytes(document),JSON,digest(f.manifest),Set.copyOf(f.hosts),Set.of(profile.imageId()));
        var probe=org.mockito.Mockito.mock(NativeWorkerChannelService.Probe.class);
        var channels=new NativeWorkerChannelService(pidMaps::currentMaps,document,List.of(new NativeWorkerChannelService.Channel(specification,probe)));
        Path path=root.resolve("route.json");Files.write(path,bytes(directRoute()));
        var ingress=new NativeDirectIngressService(store,trust,pidMaps,JSON,path.toString(),digest(directRoute()),"https://127.0.0.1:14000/v1",channels);
        byte[] raw=bytes(ingressDocument(original,now().minusSeconds(2)));
        ingress.ingest(ADMIN,"fixture-collector",signIngress(raw),raw);
        var observed=ingressWorkers();var source=ingress.observe(observed);ingress.requireCurrent(source);
        assertThrows(EnterpriseException.class,()->directIngress().observe(observed),"Legacy single-process mode must reject both OS processes");
        var changed=seedProfileParent(now().minusSeconds(1),"e".repeat(64));
        byte[] current=bytes(ingressDocument(changed,now()));ingress.ingest(ADMIN,"fixture-collector",signIngress(current),current);
        assertThrows(EnterpriseException.class,()->ingress.requireCurrent(source),"Same worker cannot borrow an old admission after its helper changes");
        org.mockito.Mockito.verifyNoInteractions(probe);
    }
    @SuppressWarnings("unchecked") private Map<String,Object> seedProfileParent(Instant time,String helperSha) throws Exception {
        var original=f.snapshot(time,true);byte[] raw=bytes(original);service.ingest(ADMIN,"fixture-collector",f.sign(raw),raw);
        var sampled=f.census(original,time.plusMillis(100));
        var old=(Map<String,Object>)((List<?>)sampled.get("containers")).getFirst();
        var entry=(Map<String,Object>)((List<?>)old.get("before")).getFirst();
        var helper=new LinkedHashMap<>(entry);helper.put("engineHostPid",101L);helper.put("parentEngineHostPid",100L);
        var sample=new LinkedHashMap<>(old);sample.put("before",List.of(entry,helper));sample.put("after",List.of(entry,helper));
        sampled.put("containers",List.of(sample));byte[] sampleRaw=bytes(sampled);
        census.ingest(ADMIN,"fixture-collector",f.signCensus(sampleRaw),sampleRaw);
        var map=f.pidMap(sampled,time.plusMillis(200));map.put("schemaVersion",2);map.put("kind",NativeHostPidMap.KIND_V2);
        var first=(Map<String,Object>)((List<?>)((Map<?,?>)((List<?>)map.get("containers")).getFirst()).get("processes")).getFirst();
        first.put("executableName","python3.13");first.put("executableSha256","a".repeat(64));
        var second=new LinkedHashMap<>(helper);second.put("namespacePid",2L);second.put("hostStartTicks",778L);
        second.put("executableName","query-engine-debian-openssl-3.0.x");second.put("executableSha256",helperSha);
        map.put("containers",List.of(Map.of("containerId",old.get("containerId"),"entryEngineHostPid",100L,"processes",List.of(first,second))));
        byte[] mapRaw=bytes(map);pidMaps.ingest(ADMIN,"fixture-collector",signProfileMap(mapRaw),mapRaw);return original;
    }
    private String signProfileMap(byte[] raw) throws Exception {
        var signer=Signature.getInstance("Ed25519");signer.initSign(f.keys.getPrivate());
        signer.update(NativeHostPidMap.signaturePayload("fixture-collector",NativeFleetCodec.hash(raw),2));
        return Base64.getEncoder().encodeToString(signer.sign());
    }
    @Test void directIngressRequiresActualSignedRouteAndCurrentPidChainWithoutGrantingQualification() throws Exception {
        var original=seedIngressParent(now().minusSeconds(5));var ingress=directIngress();
        var document=ingressDocument(original,now().minusSeconds(1));byte[] raw=bytes(document);
        var receipt=ingress.ingest(ADMIN,"fixture-collector",signIngress(raw),raw);
        assertEquals(receipt,ingress.ingest(ADMIN,"fixture-collector",signIngress(raw),raw));
        assertEquals(receipt,ingress.get(ADMIN,receipt.captureId()));
        assertEquals("ED25519_VERIFIED",receipt.sourceAuthentication());
        assertArrayEquals(raw,jdbc.queryForObject("select observation_bytes from enterprise_ai_native_direct_ingress",byte[].class));
        var observed=ingressWorkers();var source=ingress.observe(observed);ingress.requireCurrent(source);
        store.tx(()->{ingress.requireCurrentCommit(source);return null;});
        assertThrows(IllegalStateException.class,()->ingress.requireCurrentCommit(source));
        for(String sql:List.of("update enterprise_ai_native_direct_ingress set recorded_at=clock_timestamp()", "delete from enterprise_ai_native_direct_ingress"))
            assertThrows(DataAccessException.class,()->jdbc.update(sql));
        assertTrue(service.current(ADMIN).blockedReasons().contains("NATIVE_PROCESS_SET_NOT_CONNECTED"));
        assertEquals("UNVERIFIED",service.current(ADMIN).retirementConclusion());
    }
    @Test void backgroundIngressAndPidMapObservationDoesNotWaitForBusinessWritesOrAcceptSupersededSources() throws Exception {
        var original=seedIngressParent(now().minusSeconds(5));var ingress=directIngress();
        byte[] raw=bytes(ingressDocument(original,now().minusSeconds(1)));
        ingress.ingest(ADMIN,"fixture-collector",signIngress(raw),raw);var observed=ingressWorkers();var source=ingress.observe(observed);
        var locked=new CountDownLatch(1);var release=new CountDownLatch(1);
        var writer=CompletableFuture.runAsync(()->store.tx(()->{
            store.lockInstance();locked.countDown();
            try{assertTrue(release.await(10,TimeUnit.SECONDS));}catch(InterruptedException failure){Thread.currentThread().interrupt();throw new AssertionError(failure);}
            return null;
        }));
        assertTrue(locked.await(5,TimeUnit.SECONDS));
        var read=CompletableFuture.runAsync(()->{ingress.observeCurrent(source);assertEquals(source.captureId(),ingress.observe(observed).captureId());assertEquals(1,pidMaps.observeCurrentMaps().hosts().size());});
        try{read.get(2,TimeUnit.SECONDS);}finally{release.countDown();writer.get(5,TimeUnit.SECONDS);read.get(5,TimeUnit.SECONDS);}
        var newer=f.snapshot(now(),true);byte[] next=bytes(newer);service.ingest(ADMIN,"fixture-collector",f.sign(next),next);
        assertThrows(EnterpriseException.class,()->ingress.observeCurrent(source));
        assertThrows(EnterpriseException.class,()->ingress.requireCurrent(source));
        assertThrows(EnterpriseException.class,pidMaps::observeCurrentMaps);
    }
    @Test void backgroundPidMapReadKeepsOneGenerationAcrossConcurrentAtomicRefresh() throws Exception {
        concurrentBackgroundRefresh("PID_MAP");
    }
    @Test void backgroundIngressReadKeepsOneGenerationAcrossConcurrentAtomicRefresh() throws Exception {
        concurrentBackgroundRefresh("INGRESS");
    }
    @Test void backgroundHistoricalIngressReadKeepsOneGenerationAcrossConcurrentAtomicRefresh() throws Exception {
        concurrentBackgroundRefresh("HISTORICAL");
    }
    private void concurrentBackgroundRefresh(String mode) throws Exception {
        var ingress=directIngress();var publication=publication(store,ingress);
        var original=publication.ingest(ADMIN,"fixture-collector",batch(now().minusSeconds(4),false));
        var observed=ingressWorkers();var source=ingress.observe(observed);
        var headRead=new CountDownLatch(1);var refreshed=new CountDownLatch(1);
        var once=new java.util.concurrent.atomic.AtomicBoolean();
        String table=mode.equals("PID_MAP")?"enterprise_ai_native_host_pid_map where collector_id=":"enterprise_ai_native_direct_ingress where manifest_sha256=";
        var sourceData=Objects.requireNonNull(jdbc.getDataSource());
        var readingJdbc=new JdbcTemplate(sourceData) {
            @Override public List<Map<String,Object>> queryForList(String sql,Object... args) {
                var rows=super.queryForList(sql,args);
                if(sql.contains(" from "+table) && once.compareAndSet(false,true)) {
                    headRead.countDown();
                    try{assertTrue(refreshed.await(5,TimeUnit.SECONDS));}
                    catch(InterruptedException failure){Thread.currentThread().interrupt();throw new AssertionError(failure);}
                }
                return rows;
            }
        };
        var readingStore=new EnterpriseStore(readingJdbc,new DataSourceTransactionManager(sourceData),
            new CommandDigest(JsonMapper.builder().build(),"fixture","fixture:"+Base64.getEncoder().encodeToString(new byte[32]))) {
            @Override public Map<String,Object> lockInstance(){throw new AssertionError("Background source observation must not reserve the business root lock");}
        };
        var readingMaps=new NativeHostPidMapService(readingStore,trust);
        var readingIngress=new NativeDirectIngressService(readingStore,trust,readingMaps,JSON,root.resolve("route.json").toString(),digest(directRoute()),"https://127.0.0.1:14000/v1");
        var pool=Executors.newSingleThreadExecutor();
        try {
            var read=pool.submit(()->{
                if(mode.equals("PID_MAP"))assertEquals(original.pidMap().captureId(),readingMaps.observeCurrentMaps().hosts().getFirst().mapCaptureId());
                else if(mode.equals("INGRESS"))assertEquals(original.ingress().captureId(),readingIngress.observe(observed).captureId());
                else readingIngress.observeCurrent(source);
                return true;
            });
            assertTrue(headRead.await(5,TimeUnit.SECONDS));
            // The publisher must commit while the original reader is paused between its related queries.
            var next=publication.ingest(ADMIN,"fixture-collector",batch(now().minusSeconds(1),false));
            refreshed.countDown();assertTrue(read.get(5,TimeUnit.SECONDS));assertObservationCounts(2);
            assertEquals(next.pidMap().captureId(),readingMaps.observeCurrentMaps().hosts().getFirst().mapCaptureId());
            assertThrows(EnterpriseException.class,()->readingIngress.observe(observed),"A later observation must reject the superseded capture");
            ingress.requireCurrent(source);
        }finally{refreshed.countDown();pool.shutdownNow();assertTrue(pool.awaitTermination(5,TimeUnit.SECONDS));}
    }
    @Test void backgroundSourceReadJoinsCurrentBusinessTransactionAndSeesItsUncommittedChanges() throws Exception {
        var original=seedIngressParent(now().minusSeconds(6));
        byte[] next=bytes(f.census(original,now().minusSeconds(1)));
        var replacement=census.prepare(ADMIN,"fixture-collector",f.signCensus(next),next);
        assertThrows(EnterpriseException.class,()->store.tx(()->{
            pidMaps.observeCurrentMaps();census.commit(ADMIN,replacement);pidMaps.observeCurrentMaps();return null;
        }));
        assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_ai_native_process_census",Integer.class));
    }
    @Test void directIngressRefusesWrongSignatureRouteSourceAndProcessEvenWithValidCollector() throws Exception {
        var original=seedIngressParent(now().minusSeconds(5));var ingress=directIngress();
        var document=ingressDocument(original,now().minusSeconds(1));byte[] raw=bytes(document);
        assertEquals("NATIVE_DIRECT_INGRESS_SOURCE_UNTRUSTED",assertThrows(EnterpriseException.class,
            ()->ingress.ingest(ADMIN,"fixture-collector",f.sign(raw),raw)).code());
        document.put("routeSha256","f".repeat(64));byte[] wrongRoute=bytes(document);
        assertThrows(EnterpriseException.class,()->ingress.ingest(ADMIN,"fixture-collector",signIngress(wrongRoute),wrongRoute));
        document=ingressDocument(original,now().minusSeconds(1));document.put("containerId","f".repeat(64));byte[] wrongContainer=bytes(document);
        assertThrows(EnterpriseException.class,()->ingress.ingest(ADMIN,"fixture-collector",signIngress(wrongContainer),wrongContainer));
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_native_direct_ingress",Integer.class));
        ingress.ingest(ADMIN,"fixture-collector",signIngress(raw),raw);
        var valid=ingressWorkers();var w=valid.channels().workers().getFirst();
        var wrongWorker=new NativeWorkerIdentityService.Match(w.processId(),w.channelDigest(),w.hostId(),w.containerId(),w.mapCaptureId(),w.censusCaptureId(),
            w.engineHostPid(),2,w.pidNamespaceInode(),w.hostStartTicks(),w.observedAt(),"UNVERIFIED");
        var channels=new NativeWorkerChannelService.Observed(valid.channels().manifestSha256(),valid.channels().trustSha256(),now(),List.of(wrongWorker),"UNVERIFIED");
        assertThrows(EnterpriseException.class,()->ingress.observe(new NativeWorkerChannelService.ModelObserved(channels,valid.adoptions(),valid.priceRetentions())));
    }
    @Test void directIngressRefreshRetainsOriginalProcessButNewUnreconciledSourceInvalidatesIt() throws Exception {
        var original=seedIngressParent(now().minusSeconds(6));var ingress=directIngress();
        var document=ingressDocument(original,now().minusSeconds(2));byte[] raw=bytes(document);
        ingress.ingest(ADMIN,"fixture-collector",signIngress(raw),raw);var source=ingress.observe(ingressWorkers());
        // A new snapshot supersedes the old chain before a new ingress/map is available.
        var newer=f.snapshot(now().minusMillis(500),true);byte[] next=bytes(newer);
        service.ingest(ADMIN,"fixture-collector",f.sign(next),next);
        assertThrows(EnterpriseException.class,()->ingress.requireCurrent(source));
        var process=f.census(newer,now().minusMillis(300));byte[] processRaw=bytes(process);
        census.ingest(ADMIN,"fixture-collector",f.signCensus(processRaw),processRaw);
        var map=f.pidMap(process,now().minusMillis(100));byte[] mapRaw=bytes(map);
        pidMaps.ingest(ADMIN,"fixture-collector",f.signPidMap(mapRaw),mapRaw);
        var refreshed=ingressDocument(newer,now());byte[] refreshRaw=bytes(refreshed);
        ingress.ingest(ADMIN,"fixture-collector",signIngress(refreshRaw),refreshRaw);
        ingress.requireCurrent(source);
        // Same endpoint/container with a changed native start identity cannot borrow the old check.
        var wrong=new NativeDirectIngressService.Source(source.captureId(),source.ingressSha256(),source.routeSha256(),
            new NativeWorkerIdentityService.Match(source.worker().processId(),source.worker().channelDigest(),source.worker().hostId(),source.worker().containerId(),
                source.worker().mapCaptureId(),source.worker().censusCaptureId(),source.worker().engineHostPid(),1,source.worker().pidNamespaceInode(),778,
                source.worker().observedAt(),"UNVERIFIED"),source.observedAt(),source.usableUntil());
        assertThrows(EnterpriseException.class,()->ingress.requireCurrent(wrong));
    }
    @Test void directIngressCannotUseExpiredCaptureOrOldWorkerObservation() throws Exception {
        var original=seedIngressParent(now().minusSeconds(90));var ingress=directIngress();
        byte[] expired=bytes(ingressDocument(original,now().minusSeconds(70)));
        assertThrows(EnterpriseException.class,()->ingress.ingest(ADMIN,"fixture-collector",signIngress(expired),expired));
        byte[] fresh=bytes(ingressDocument(original,now().minusSeconds(1)));
        ingress.ingest(ADMIN,"fixture-collector",signIngress(fresh),fresh);var valid=ingressWorkers();
        var old=new NativeWorkerChannelService.Observed(valid.channels().manifestSha256(),valid.channels().trustSha256(),now().minusSeconds(11),valid.channels().workers(),"UNVERIFIED");
        assertThrows(EnterpriseException.class,()->ingress.observe(new NativeWorkerChannelService.ModelObserved(old,valid.adoptions(),valid.priceRetentions())));
    }
    @Test void nativeTeamAuthenticationSnapshotUsesActualIngressWithoutUnrelatedPriceEvidence() throws Exception {
        var ingress=directIngress();var original=seedIngressParent(now().minusSeconds(5));
        byte[] raw=bytes(ingressDocument(original,now().minusSeconds(2)));ingress.ingest(ADMIN,"fixture-collector",signIngress(raw),raw);
        var channels=ingressWorkers().channels();Instant at=now();
        var team=new NativeV1AdminAdapter.ProcessTeamAuthenticationObservation(channels.workers().getFirst().processId(),
            new NativeV1AdminAdapter.TeamModelAccessObservation("dw-team","dw-org",List.of(),true,at));
        var source=ingress.observe(new NativeWorkerChannelService.TeamObserved(channels,List.of(team)));
        assertEquals(at,source.observedAt());ingress.requireCurrent(source);
        store.tx(()->{ingress.requireCurrentCommit(source);return null;});
    }
    @Test void nativeTeamAuthenticationReobservesAfterAtomicRefreshOfTheSameSignedProcess() throws Exception {
        teamAuthenticationRefresh(false);
    }
    @Test void nativeTeamAuthenticationReobservesWhenAtomicRefreshCommitsAtIngressHandoff() throws Exception {
        teamAuthenticationRefresh(true);
    }
    private void teamAuthenticationRefresh(boolean atHandoff) throws Exception {
        var ingress=directIngress();var publication=publication(store,ingress);
        publication.ingest(ADMIN,"fixture-collector",batch(now().minusSeconds(3),false));
        var current=pidMaps.currentMaps();var host=current.hosts().getFirst();var container=host.containers().getFirst();
        var process=container.processes().getFirst();String processId=UUID.randomUUID().toString();
        var identity=new NativeProcessApiAdapter.ProcessIdentity(new NativeProcessApiAdapter.Observation(processId,"ACCEPTING",null,0,0,false,now()),
            process.namespacePid().intValue(),process.pidNamespaceInode(),process.hostStartTicks());
        var probe=org.mockito.Mockito.mock(NativeWorkerChannelService.Probe.class);
        org.mockito.Mockito.when(probe.channelDigest()).thenReturn("e".repeat(64));
        org.mockito.Mockito.when(probe.inspect(org.mockito.ArgumentMatchers.any(java.time.Duration.class))).thenReturn(identity);
        org.mockito.Mockito.when(probe.inspect(org.mockito.ArgumentMatchers.eq(processId),org.mockito.ArgumentMatchers.any(java.time.Duration.class))).thenReturn(identity);
        var scope=new NativeModelAccessContract.TeamScope("dw-team","dw-org",List.of());
        var calls=new java.util.concurrent.atomic.AtomicInteger();
        var refreshed=new java.util.concurrent.atomic.AtomicReference<NativeObservationPublicationService.Receipt>();
        org.mockito.Mockito.when(probe.inspectTeamAuthentication(org.mockito.ArgumentMatchers.eq(processId),org.mockito.ArgumentMatchers.eq("dw-team"),
            org.mockito.ArgumentMatchers.eq("dw-org"),org.mockito.ArgumentMatchers.any(java.time.Duration.class))).thenAnswer(call->{
                assertFalse(org.springframework.transaction.support.TransactionSynchronizationManager.isActualTransactionActive());
                if(calls.incrementAndGet()==1 && !atHandoff)refreshed.set(publication.ingest(ADMIN,"fixture-collector",batch(now().minusSeconds(1),false)));
                return new NativeV1AdminAdapter.ProcessTeamAuthenticationObservation(processId,
                    new NativeV1AdminAdapter.TeamModelAccessObservation("dw-team","dw-org",List.of(),true,now()));
            });
        var channel=new NativeWorkerChannelService.ChannelSpec(host.hostId(),container.containerId(),"https://127.0.0.1:14000","c".repeat(64));
        var document=new NativeWorkerChannelService.Document(1,NativeWorkerChannelService.KIND,current.manifestSha256(),List.of(channel));
        var channels=new NativeWorkerChannelService(pidMaps::currentMaps,document,List.of(new NativeWorkerChannelService.Channel(channel,probe)));
        var bindings=new java.util.concurrent.atomic.AtomicInteger();
        var bound=channels.observeDeclaredTeamWithin(scope,java.time.Duration.ofSeconds(8),observed->{
            if(atHandoff && bindings.incrementAndGet()==1) {
                try{refreshed.set(publication.ingest(ADMIN,"fixture-collector",batch(now().minusSeconds(1),false)));}
                catch(Exception failure){throw new IllegalStateException(failure);}
            }
            return ingress.observe(observed);
        });
        var observed=bound.observed();
        assertEquals(2,calls.get());assertEquals(refreshed.get().pidMap().captureId(),observed.channels().workers().getFirst().mapCaptureId());
        var source=bound.binding();assertEquals(refreshed.get().ingress().captureId(),source.captureId());
        store.tx(()->{ingress.requireCurrentCommit(source);return null;});assertObservationCounts(2);
    }
    @Test void nativeTeamAuthenticationCannotBorrowAnotherWorkerStaleSnapshotOrMissingServingEntry() throws Exception {
        var ingress=directIngress();var original=seedIngressParent(now().minusSeconds(5));
        byte[] raw=bytes(ingressDocument(original,now().minusSeconds(2)));ingress.ingest(ADMIN,"fixture-collector",signIngress(raw),raw);
        var channels=ingressWorkers().channels();String process=channels.workers().getFirst().processId();
        for(var team:List.of(new NativeV1AdminAdapter.ProcessTeamAuthenticationObservation(UUID.randomUUID().toString(),
                new NativeV1AdminAdapter.TeamModelAccessObservation("dw-team","dw-org",List.of(),true,now())),
            new NativeV1AdminAdapter.ProcessTeamAuthenticationObservation(process,
                new NativeV1AdminAdapter.TeamModelAccessObservation("dw-team","dw-org",List.of(),true,now().minusSeconds(11))),
            new NativeV1AdminAdapter.ProcessTeamAuthenticationObservation(process,
                new NativeV1AdminAdapter.TeamModelAccessObservation("dw-team","dw-org",List.of(),true,now().plusSeconds(5)))))
            assertThrows(EnterpriseException.class,()->ingress.observe(new NativeWorkerChannelService.TeamObserved(channels,List.of(team))));
        var missing=new NativeDirectIngressService(store,trust,pidMaps,JSON,"","","https://127.0.0.1:14000/v1");
        var team=new NativeV1AdminAdapter.ProcessTeamAuthenticationObservation(process,
            new NativeV1AdminAdapter.TeamModelAccessObservation("dw-team","dw-org",List.of(),true,now()));
        assertThrows(EnterpriseException.class,()->missing.observe(new NativeWorkerChannelService.TeamObserved(channels,List.of(team))));
        assertThrows(EnterpriseException.class,()->ingress.observe(new NativeWorkerChannelService.TeamObserved(channels,List.of())));
    }
    @Test void directIngressRechecksNewParentPublishedAfterEarlierReadInSameTransaction() throws Exception {
        var original=seedIngressParent(now().minusSeconds(6));var ingress=directIngress();
        byte[] raw=bytes(ingressDocument(original,now().minusSeconds(3)));
        ingress.ingest(ADMIN,"fixture-collector",signIngress(raw),raw);var source=ingress.observe(ingressWorkers());
        byte[] next=bytes(f.snapshot(now().minusSeconds(1),true));
        var replacement=service.prepare(ADMIN,"fixture-collector",f.sign(next),next);
        var failure=assertThrows(EnterpriseException.class,()->store.tx(()->{
            ingress.requireCurrentCommit(source);
            service.commit(ADMIN,replacement);
            ingress.requireCurrentCommit(source);return null;
        }));
        assertEquals("NATIVE_DIRECT_INGRESS_UNAVAILABLE",failure.code());
        assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_ai_native_fleet_observation",Integer.class));
        ingress.requireCurrent(source);
    }
    private Map<String,Object> seedIngressParent(Instant time) throws Exception {
        var original=f.snapshot(time,true);byte[] raw=bytes(original);service.ingest(ADMIN,"fixture-collector",f.sign(raw),raw);
        var process=f.census(original,time.plusMillis(100));byte[] processRaw=bytes(process);
        census.ingest(ADMIN,"fixture-collector",f.signCensus(processRaw),processRaw);
        var map=f.pidMap(process,time.plusMillis(200));byte[] mapRaw=bytes(map);
        pidMaps.ingest(ADMIN,"fixture-collector",f.signPidMap(mapRaw),mapRaw);return original;
    }
    private Map<String,Object> directRoute() {
        return Map.of("schemaVersion",1,"kind",NativeDirectIngress.ROUTE,"profile",NativeDirectIngress.PROFILE,
            "enterpriseId",f.enterprise,"environment","isolated-fixture","manifestSha256",digest(f.manifest),"hostId",f.hosts.getFirst(),"origin","https://127.0.0.1:14000");
    }
    private NativeDirectIngressService directIngress() throws Exception {
        Path path=root.resolve("route.json");Files.write(path,bytes(directRoute()));
        return new NativeDirectIngressService(store,trust,pidMaps,JSON,path.toString(),digest(directRoute()),"https://127.0.0.1:14000/v1");
    }
    private Map<String,Object> ingressDocument(Map<String,Object> original,Instant time) {
        var c=container(original);var d=new LinkedHashMap<String,Object>();
        d.put("schemaVersion",1);d.put("kind",NativeDirectIngress.KIND);d.put("profile",NativeDirectIngress.PROFILE);d.put("captureId",UUID.randomUUID().toString());
        d.put("enterpriseId",f.enterprise);d.put("environment","isolated-fixture");d.put("manifestSha256",digest(f.manifest));d.put("routeSha256",digest(directRoute()));
        d.put("sourceCaptureId",original.get("captureId"));d.put("sourceSnapshotSha256",digest(original));d.put("hostId",f.hosts.getFirst());
        d.put("dockerEngineId","engine-0");d.put("origin","https://127.0.0.1:14000");d.put("containerId",c.get("id"));d.put("imageId",c.get("imageId"));
        d.put("entryEngineHostPid",c.get("pid"));d.put("containerStartedAt",c.get("startedAt"));d.put("restartCount",0);d.put("commandSha256","a".repeat(64));
        d.put("startedAt",time.minusMillis(50).toString());d.put("finishedAt",time.toString());return d;
    }
    private String signIngress(byte[] raw) throws Exception {
        var signer=Signature.getInstance("Ed25519");signer.initSign(f.keys.getPrivate());
        signer.update(NativeDirectIngress.signaturePayload("fixture-collector",NativeFleetCodec.hash(raw)));
        return Base64.getEncoder().encodeToString(signer.sign());
    }
    private NativeWorkerChannelService.ModelObserved ingressWorkers() {
        var maps=pidMaps.currentMaps();var h=maps.hosts().getFirst();var c=h.containers().getFirst();var p=c.processes().getFirst();
        var w=new NativeWorkerIdentityService.Match(UUID.randomUUID().toString(),"e".repeat(64),h.hostId(),c.containerId(),h.mapCaptureId(),h.censusCaptureId(),
            p.engineHostPid(),p.namespacePid().intValue(),p.pidNamespaceInode(),p.hostStartTicks(),now(),"UNVERIFIED");
        var observed=new NativeWorkerChannelService.Observed(maps.manifestSha256(),maps.trustSha256(),now(),List.of(w),"UNVERIFIED");
        var adopted=new NativeProcessApiAdapter.ModelAdoption(UUID.randomUUID().toString(),"dw-model-1-r1-p1","LITELLM_NATIVE_V1","1","1","1","c".repeat(64));
        return new NativeWorkerChannelService.ModelObserved(observed,List.of(adopted),List.of(NativeProcessApiAdapter.PriceRetention.expected()));
    }
    @Test void signedHostPidMapKeepsOriginalBytesAndCurrentChainWithoutGrantingRetirement() throws Exception {
        String gate=jdbc.queryForObject("select pg_get_viewdef('enterprise_ai_revision_retirement_dependency'::regclass,true)",String.class);
        assertEquals("NATIVE_PID_MAP_CURRENT_UNAVAILABLE",assertThrows(EnterpriseException.class,pidMaps::currentMaps).code());
        var source=f.snapshot(now().minusSeconds(4),true);byte[] sourceRaw=bytes(source);
        service.ingest(ADMIN,"fixture-collector",f.sign(sourceRaw),sourceRaw);
        var process=f.census(source,now().minusSeconds(3));byte[] processRaw=bytes(process);
        census.ingest(ADMIN,"fixture-collector",f.signCensus(processRaw),processRaw);
        var document=f.pidMap(process,now().minusSeconds(2));byte[] raw=bytes(document);String signature=f.signPidMap(raw);
        var first=pidMaps.ingest(ADMIN,"fixture-collector",signature,raw);
        assertEquals(first,pidMaps.ingest(ADMIN,"fixture-collector",signature,raw));
        assertEquals(first,pidMaps.get(ADMIN,first.captureId()));
        assertEquals("ED25519_VERIFIED",first.sourceAuthentication());
        assertEquals("UNVERIFIED",first.retirementConclusion());
        assertArrayEquals(raw,jdbc.queryForObject("select pid_map_bytes from enterprise_ai_native_host_pid_map",byte[].class));
        assertArrayEquals(Base64.getDecoder().decode(signature),jdbc.queryForObject("select signature from enterprise_ai_native_host_pid_map",byte[].class));
        var current=pidMaps.currentMaps();assertEquals("UNVERIFIED",current.retirementConclusion());
        assertEquals(1,current.hosts().size());
        assertEquals(1L,current.hosts().getFirst().containers().getFirst().processes().getFirst().namespacePid());
        assertEquals(777L,current.hosts().getFirst().containers().getFirst().processes().getFirst().hostStartTicks());
        for(String sql:List.of("update enterprise_ai_native_host_pid_map set recorded_at=clock_timestamp()",
            "delete from enterprise_ai_native_host_pid_map"))assertThrows(DataAccessException.class,()->jdbc.update(sql));
        assertEquals(gate,jdbc.queryForObject("select pg_get_viewdef('enterprise_ai_revision_retirement_dependency'::regclass,true)",String.class));
        assertTrue(service.current(ADMIN).blockedReasons().contains("NATIVE_PROCESS_SET_NOT_CONNECTED"));
        var replacement=f.snapshot(now().minusSeconds(1),true);byte[] replacementRaw=bytes(replacement);
        service.ingest(ADMIN,"fixture-collector",f.sign(replacementRaw),replacementRaw);
        assertEquals("NATIVE_PID_MAP_CURRENT_UNAVAILABLE",assertThrows(EnterpriseException.class,pidMaps::currentMaps).code());
    }
    @Test void hostPidMapRejectsForgedSignatureAndMismatchedProcessIdentity() throws Exception {
        var source=f.snapshot(now().minusSeconds(4),true);byte[] sourceRaw=bytes(source);
        service.ingest(ADMIN,"fixture-collector",f.sign(sourceRaw),sourceRaw);
        var process=f.census(source,now().minusSeconds(3));byte[] processRaw=bytes(process);
        census.ingest(ADMIN,"fixture-collector",f.signCensus(processRaw),processRaw);
        var document=f.pidMap(process,now().minusSeconds(2));byte[] raw=bytes(document);
        assertEquals("NATIVE_PID_MAP_SOURCE_UNTRUSTED",assertThrows(EnterpriseException.class,
            ()->pidMaps.ingest(ADMIN,"fixture-collector",f.signCensus(raw),raw)).code());
        @SuppressWarnings("unchecked") var containers=(List<Map<String,Object>>)document.get("containers");
        @SuppressWarnings("unchecked") var processes=(List<Map<String,Object>>)containers.getFirst().get("processes");
        processes.getFirst().put("pidNamespaceInode",123L);
        byte[] changed=bytes(document);
        assertEquals("NATIVE_PID_MAP_SOURCE_UNAVAILABLE",assertThrows(EnterpriseException.class,
            ()->pidMaps.ingest(ADMIN,"fixture-collector",f.signPidMap(changed),changed)).code());
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_native_host_pid_map",Integer.class));
    }
    @Test void hostPidMapRechecksNewCensusPublishedAfterEarlierReadInSameTransaction() throws Exception {
        var original=seedIngressParent(now().minusSeconds(6));
        byte[] next=bytes(f.census(original,now().minusSeconds(1)));
        var replacement=census.prepare(ADMIN,"fixture-collector",f.signCensus(next),next);
        var failure=assertThrows(EnterpriseException.class,()->store.tx(()->{
            pidMaps.currentMaps();census.commit(ADMIN,replacement);pidMaps.currentMaps();return null;
        }));
        assertEquals("NATIVE_PID_MAP_CURRENT_UNAVAILABLE",failure.code());
        assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_ai_native_process_census",Integer.class));
        assertEquals(1,pidMaps.currentMaps().hosts().size());
    }
    @Test void currentProcessSamplesRequireLatestSignedSourceAndNeverBecomeRetirementProof() throws Exception {
        assertEquals("NATIVE_PROCESS_CENSUS_CURRENT_UNAVAILABLE",assertThrows(EnterpriseException.class,census::currentSamples).code());
        var source=f.snapshot(now().minusSeconds(4),true);byte[] sourceRaw=bytes(source);
        service.ingest(ADMIN,"fixture-collector",f.sign(sourceRaw),sourceRaw);
        assertEquals("NATIVE_PROCESS_CENSUS_CURRENT_UNAVAILABLE",assertThrows(EnterpriseException.class,census::currentSamples).code());
        var document=f.census(source,now().minusSeconds(3));byte[] raw=bytes(document);
        census.ingest(ADMIN,"fixture-collector",f.signCensus(raw),raw);
        var current=census.currentSamples();assertEquals("UNVERIFIED",current.retirementConclusion());
        assertEquals(1,current.hosts().size());assertEquals(source.get("captureId"),current.hosts().getFirst().sourceCaptureId());
        assertEquals(1,current.hosts().getFirst().containers().size());
        assertEquals(100L,current.hosts().getFirst().containers().getFirst().entryEngineHostPid());
        assertTrue(service.current(ADMIN).blockedReasons().contains("NATIVE_PROCESS_SET_NOT_CONNECTED"));
        var replacement=f.snapshot(now().minusSeconds(1),true);byte[] replacementRaw=bytes(replacement);
        service.ingest(ADMIN,"fixture-collector",f.sign(replacementRaw),replacementRaw);
        assertEquals("NATIVE_PROCESS_CENSUS_CURRENT_UNAVAILABLE",assertThrows(EnterpriseException.class,census::currentSamples).code());
    }
    @Test void changedProcessSamplesCannotBeProjectedAsCurrent() throws Exception {
        var source=f.snapshot(now().minusSeconds(2),true);byte[] sourceRaw=bytes(source);
        service.ingest(ADMIN,"fixture-collector",f.sign(sourceRaw),sourceRaw);
        var document=f.census(source,now().minusSeconds(1));
        @SuppressWarnings("unchecked") var containers=(List<Map<String,Object>>)document.get("containers");
        var changed=new LinkedHashMap<String,Object>(containers.getFirst());
        changed.put("after",List.of(Map.of("engineHostPid",9999L,"parentEngineHostPid",2L,"pidNamespaceInode",4026534049L)));
        document.put("containers",List.of(changed));document.put("observationIssues",List.of("PROCESS_SET_CHANGED_DURING_CENSUS"));
        byte[] raw=bytes(document);var receipt=census.ingest(ADMIN,"fixture-collector",f.signCensus(raw),raw);
        assertFalse(receipt.observationComplete());
        assertEquals("NATIVE_PROCESS_CENSUS_CURRENT_UNAVAILABLE",assertThrows(EnterpriseException.class,census::currentSamples).code());
    }
    @Test void oneHostProcessSampleCannotCoverAnUnobservedSecondHost() throws Exception {
        f=new NativeFleetFixture(root.resolve("two-process-hosts"),f.enterprise,now(),2);
        var secondKey=java.security.KeyPairGenerator.getInstance("Ed25519").generateKeyPair();
        f.trust.put("collectors",List.of(Map.of("id","fixture-collector","publicKey",Base64.getEncoder().encodeToString(f.keys.getPublic().getEncoded()),"hostIds",List.of(f.hosts.getFirst())),
            Map.of("id","second-collector","publicKey",Base64.getEncoder().encodeToString(secondKey.getPublic().getEncoded()),"hostIds",List.of(f.hosts.getLast()))));
        trust=f.load();service=new NativeFleetService(store,trust);census=new NativeProcessCensusService(store,trust);pidMaps=new NativeHostPidMapService(store,trust);
        var source=f.snapshot(now().minusSeconds(2),true);byte[] sourceRaw=bytes(source);
        service.ingest(ADMIN,"fixture-collector",f.sign(sourceRaw),sourceRaw);
        var document=f.census(source,now().minusSeconds(1));byte[] raw=bytes(document);
        census.ingest(ADMIN,"fixture-collector",f.signCensus(raw),raw);
        assertEquals("NATIVE_PROCESS_CENSUS_CURRENT_UNAVAILABLE",assertThrows(EnterpriseException.class,census::currentSamples).code());
        var mapped=f.pidMap(document,now());byte[] mappedRaw=bytes(mapped);
        pidMaps.ingest(ADMIN,"fixture-collector",f.signPidMap(mappedRaw),mappedRaw);
        assertEquals("NATIVE_PID_MAP_CURRENT_UNAVAILABLE",assertThrows(EnterpriseException.class,pidMaps::currentMaps).code());
    }
    @Test void signedProcessCensusRetainsOriginalBytesAndNeverGrantsRetirement() throws Exception {
        String view=jdbc.queryForObject("select pg_get_viewdef('enterprise_ai_revision_retirement_dependency'::regclass,true)",String.class);
        var source=f.snapshot(now().minusSeconds(2),true);byte[] sourceRaw=bytes(source);
        var parent=service.ingest(ADMIN,"fixture-collector",f.sign(sourceRaw),sourceRaw);
        var document=f.census(source,now().minusSeconds(1));byte[] raw=bytes(document);String sig=f.signCensus(raw);
        var first=census.ingest(ADMIN,"fixture-collector",sig,raw);
        assertEquals(first,census.ingest(ADMIN,"fixture-collector",sig,raw));assertEquals(first,census.get(ADMIN,first.captureId()));
        assertEquals(parent.captureId(),first.sourceCaptureId());assertEquals("UNVERIFIED",first.retirementConclusion());
        assertEquals("ED25519_VERIFIED",first.sourceAuthentication());assertTrue(first.observationComplete());
        assertArrayEquals(raw,jdbc.queryForObject("select census_bytes from enterprise_ai_native_process_census",byte[].class));
        assertArrayEquals(Base64.getDecoder().decode(sig),jdbc.queryForObject("select signature from enterprise_ai_native_process_census",byte[].class));
        for(String sql:List.of("update enterprise_ai_native_process_census set recorded_at=clock_timestamp()",
            "delete from enterprise_ai_native_process_census"))assertThrows(DataAccessException.class,()->jdbc.update(sql));
        assertEquals(view,jdbc.queryForObject("select pg_get_viewdef('enterprise_ai_revision_retirement_dependency'::regclass,true)",String.class));
        assertTrue(service.current(ADMIN).blockedReasons().contains("NATIVE_PROCESS_SET_NOT_CONNECTED"));
    }
    @Test void processCensusRejectsWrongDomainSourceAndContradictorySamples() throws Exception {
        var source=f.snapshot(now().minusSeconds(2),true);byte[] sourceRaw=bytes(source);
        service.ingest(ADMIN,"fixture-collector",f.sign(sourceRaw),sourceRaw);
        var document=f.census(source,now().minusSeconds(1));byte[] raw=bytes(document);String snapshotSignature=f.sign(raw);byte[] wrongDomain=raw;
        assertThrows(EnterpriseException.class,()->census.ingest(ADMIN,"fixture-collector",snapshotSignature,wrongDomain));
        document.put("sourceSnapshotSha256","a".repeat(64));raw=bytes(document);String wrongSourceSig=f.signCensus(raw);byte[] wrongSource=raw;
        assertEquals("NATIVE_PROCESS_CENSUS_SOURCE_UNAVAILABLE",assertThrows(EnterpriseException.class,
            ()->census.ingest(ADMIN,"fixture-collector",wrongSourceSig,wrongSource)).code());
        document=f.census(source,now().minusSeconds(1));
        @SuppressWarnings("unchecked") var containers=(List<Map<String,Object>>)document.get("containers");
        var altered=new LinkedHashMap<String,Object>(containers.getFirst());altered.put("after",List.of(Map.of("engineHostPid",9999L,"parentEngineHostPid",2L,"pidNamespaceInode",4026534049L)));
        document.put("containers",List.of(altered));raw=bytes(document);byte[] contradictory=raw;String wrongSig=f.signCensus(raw);
        assertEquals("NATIVE_PROCESS_CENSUS_SOURCE_UNTRUSTED",assertThrows(EnterpriseException.class,
            ()->census.ingest(ADMIN,"fixture-collector",wrongSig,contradictory)).code());
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_native_process_census",Integer.class));
    }
    @Test void committedOriginalBytesReceiptAndSignatureAreImmutableAndReplayDoesNotRenew() throws Exception {
        byte[] raw=bytes(f.snapshot(now().minusSeconds(1),false));String sig=f.sign(raw);var first=service.ingest(ADMIN,"fixture-collector",sig,raw);
        assertEquals(first,new NativeFleetService(store,trust).ingest(ADMIN,"fixture-collector",sig,raw));assertEquals(first,service.get(ADMIN,first.captureId()));assertEquals(1,count());
        assertArrayEquals(raw,jdbc.queryForObject("select snapshot_bytes from enterprise_ai_native_fleet_observation",byte[].class));
        assertArrayEquals(Base64.getDecoder().decode(sig),jdbc.queryForObject("select signature from enterprise_ai_native_fleet_observation",byte[].class));
        assertEquals("9007199254740993",first.manifestRevision());assertEquals("ED25519_VERIFIED",first.sourceAuthentication());assertEquals("UNVERIFIED",first.retirementConclusion());
        for(String sql:List.of("update enterprise_ai_native_fleet_observation set recorded_at=clock_timestamp()","update enterprise_ai_native_fleet_observation set snapshot_bytes='bad'::bytea","delete from enterprise_ai_native_fleet_observation"))assertThrows(DataAccessException.class,()->jdbc.update(sql));
        assertEquals(first,service.get(ADMIN,first.captureId()));
    }
    @Test void oldNewCapturesRetainOriginalIdentityAndRejectRollbackOrReusedCapture() throws Exception {
        Instant start=now().minusSeconds(10);var a=f.snapshot(start,false);byte[] raw=bytes(a);var first=service.ingest(ADMIN,"fixture-collector",f.sign(raw),raw);
        var b=f.snapshot(start.plusSeconds(2),false);container(b).put("id","f".repeat(64));row(b).put("listedContainerIds",List.of("f".repeat(64)));row(b).put("finalListedContainerIds",List.of("f".repeat(64)));
        byte[] replacement=bytes(b);var second=service.ingest(ADMIN,"fixture-collector",f.sign(replacement),replacement);
        assertNotEquals(first.captureId(),second.captureId());assertEquals(first,service.get(ADMIN,first.captureId()));assertEquals(second,service.current(ADMIN).observations().getFirst());
        byte[] old=bytes(f.snapshot(start.plusSeconds(1),false));assertThrows(EnterpriseException.class,()->service.ingest(ADMIN,"fixture-collector",f.sign(old),old));
        a.put("finishedAt",start.plusMillis(1).toString());byte[] reused=bytes(a);assertThrows(EnterpriseException.class,()->service.ingest(ADMIN,"fixture-collector",f.sign(reused),reused));assertEquals(2,count());
    }
    @Test void currentCoverageKeepsMissingHostAndEveryNonMetadataRetirementGap() throws Exception {
        assertEquals("INCOMPLETE",service.current(ADMIN).state());assertEquals(f.hosts,service.current(ADMIN).missingHostIds());
        assertEquals("NATIVE_FLEET_CURRENT_METADATA_UNAVAILABLE",assertThrows(EnterpriseException.class,service::declaredMetadata).code());
        byte[] raw=bytes(f.snapshot(now().minusSeconds(1),true));service.ingest(ADMIN,"fixture-collector",f.sign(raw),raw);
        var current=service.current(ADMIN);assertEquals("CURRENT_DECLARED_METADATA",current.state());assertTrue(current.missingHostIds().isEmpty());assertEquals("UNVERIFIED",current.retirementConclusion());
        assertTrue(current.blockedReasons().containsAll(List.of("FLEET_COMPLETENESS_NOT_ATTESTED","NATIVE_PROCESS_SET_NOT_CONNECTED","DOCKER_EVENT_HISTORY_NOT_CONNECTED","PROVIDER_AND_FEES_NOT_RECONCILED")));
        assertFalse(current.blockedReasons().contains("COLLECTOR_PROVENANCE_NOT_CONNECTED"));
        var declared=service.declaredMetadata();
        assertEquals(current.manifestRevision(),declared.manifestRevision());assertEquals(current.observations().stream().map(NativeFleetContracts.Receipt::captureId).toList(),declared.captureIds());
        assertEquals(f.hosts,declared.hosts().stream().map(NativeFleetContracts.HostObservation::hostId).toList());
        assertEquals("UNVERIFIED",declared.retirementConclusion());
    }
    @Test void incompleteSourceCannotHideAnUnavailableHost() throws Exception {
        var s=f.snapshot(now().minusSeconds(1),false);row(s).put("state","UNAVAILABLE");row(s).put("observedEngineId",null);row(s).put("issues",List.of("DOCKER_READ_FAILED"));s.put("observationIssues",List.of("HOST_OBSERVATION_INCOMPLETE"));
        byte[] raw=bytes(s);service.ingest(ADMIN,"fixture-collector",f.sign(raw),raw);assertEquals("INCOMPLETE",service.current(ADMIN).state());assertTrue(service.current(ADMIN).blockedReasons().contains("HOST_OBSERVATION_INCOMPLETE"));
        assertEquals("NATIVE_FLEET_CURRENT_METADATA_UNAVAILABLE",assertThrows(EnterpriseException.class,service::declaredMetadata).code());
    }
    @Test void staleNewCaptureCannotBeRefreshedByArrival() throws Exception {
        byte[] raw=bytes(f.snapshot(now().minusSeconds(301),false));assertEquals("NATIVE_FLEET_OBSERVATION_STALE",assertThrows(EnterpriseException.class,()->service.ingest(ADMIN,"fixture-collector",f.sign(raw),raw)).code());assertEquals(0,count());
    }
    @Test void sourceConfigurationRotationRetainsOriginalHistoryButRequiresNewCurrentObservation() throws Exception {
        byte[] raw=bytes(f.snapshot(now().minusSeconds(1),false));var first=service.ingest(ADMIN,"fixture-collector",f.sign(raw),raw);
        f.trust.put("issuedAt",f.clock.minusSeconds(3599).toString());var rotated=new NativeFleetService(store,f.load());
        assertEquals(first,rotated.get(ADMIN,first.captureId()));assertEquals("INCOMPLETE",rotated.current(ADMIN).state());assertEquals(f.hosts,rotated.current(ADMIN).missingHostIds());
        assertEquals("NATIVE_FLEET_CURRENT_METADATA_UNAVAILABLE",assertThrows(EnterpriseException.class,rotated::declaredMetadata).code());
        assertThrows(EnterpriseException.class,()->rotated.ingest(ADMIN,"fixture-collector",f.sign(raw),raw));
    }
    @Test void unconfiguredSourceHasNoDefaultAndNonAdminOrRevokedAdminCannotReadOrImport() throws Exception {
        var unavailable=new NativeFleetService(store,NativeFleetTrust.load("","","","",JSON));assertEquals("NOT_CONFIGURED",unavailable.current(ADMIN).state());
        assertEquals("NATIVE_FLEET_CURRENT_METADATA_UNAVAILABLE",assertThrows(EnterpriseException.class,unavailable::declaredMetadata).code());
        byte[] raw=bytes(f.snapshot(now().minusSeconds(1),false));String sig=f.sign(raw);
        assertThrows(EnterpriseException.class,()->unavailable.ingest(ADMIN,"fixture-collector",sig,raw));
        for(var actor:List.of(new EnterpriseActor(2,"fixture",EnterpriseActor.DEPARTMENT_ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.WEB),
            new EnterpriseActor(2,"fixture",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.DESKTOP),new EnterpriseActor(2,"fixture",EnterpriseActor.ADMIN,EnterpriseActor.CHANGE_PASSWORD,1,EnterpriseActor.WEB)))
            assertThrows(EnterpriseException.class,()->service.current(actor));
        jdbc.update("update sys_user set auth_version=2 where user_id=2");assertThrows(EnterpriseException.class,()->service.ingest(ADMIN,"fixture-collector",sig,raw));assertEquals(0,count());
    }
    @Test void concurrentIdenticalImportsReturnOneOriginalReceipt() throws Exception {
        byte[] raw=bytes(f.snapshot(now().minusSeconds(1),false));String sig=f.sign(raw);var pool=Executors.newFixedThreadPool(2);var gate=new CountDownLatch(1);
        try {Callable<NativeFleetContracts.Receipt> call=()->{gate.await();return new NativeFleetService(store,trust).ingest(ADMIN,"fixture-collector",sig,raw);};
            var a=pool.submit(call);var b=pool.submit(call);gate.countDown();assertEquals(a.get(10,TimeUnit.SECONDS),b.get(10,TimeUnit.SECONDS));assertEquals(1,count());
        }finally{pool.shutdownNow();assertTrue(pool.awaitTermination(5,TimeUnit.SECONDS));}
    }
    @Test void failedCommitDoesNotPublishAReceiptOrRetainAnObservation() throws Exception {
        byte[] raw=bytes(f.snapshot(now().minusSeconds(1),false));String sig=f.sign(raw);
        var manager=new DataSourceTransactionManager(Objects.requireNonNull(jdbc.getDataSource())) {
            @Override protected void doCommit(org.springframework.transaction.support.DefaultTransactionStatus status){throw new org.springframework.transaction.TransactionSystemException("explicit commit failure");}
        };
        manager.setRollbackOnCommitFailure(true);var failingStore=new EnterpriseStore(jdbc,manager,new CommandDigest(JsonMapper.builder().build(),"fixture","fixture:"+Base64.getEncoder().encodeToString(new byte[32])));
        assertThrows(org.springframework.transaction.TransactionException.class,()->new NativeFleetService(failingStore,trust).ingest(ADMIN,"fixture-collector",sig,raw));assertEquals(0,count());
        assertThrows(IllegalStateException.class,()->store.tx(()->service.ingest(ADMIN,"fixture-collector",sig,raw)));assertEquals(0,count());
        assertNotNull(service.ingest(ADMIN,"fixture-collector",sig,raw));assertEquals(1,count());
    }
    @Test void repeatedExpiredCaptureKeepsItsOriginalReceiptAndCannotRestoreCurrentCoverage() throws Exception {
        byte[] raw=bytes(f.snapshot(now().minusMillis(298_000),false));String sig=f.sign(raw);var first=service.ingest(ADMIN,"fixture-collector",sig,raw);
        long remaining=java.time.Duration.between(now(),Instant.parse(first.usableUntil())).toMillis();assertTrue(remaining>0 && remaining<=2000);
        Thread.sleep(remaining+100);assertEquals(first,service.ingest(ADMIN,"fixture-collector",sig,raw));
        assertEquals("INCOMPLETE",service.current(ADMIN).state());assertEquals(f.hosts,service.current(ADMIN).missingHostIds());assertEquals(1,count());
        assertEquals("NATIVE_FLEET_CURRENT_METADATA_UNAVAILABLE",assertThrows(EnterpriseException.class,service::declaredMetadata).code());
    }
    @Test @SuppressWarnings("unchecked") void everyIndependentlyAssignedHostMustHaveItsOwnSignedCurrentObservation() throws Exception {
        f=new NativeFleetFixture(root.resolve("two"),f.enterprise,now(),2);var secondKey=java.security.KeyPairGenerator.getInstance("Ed25519").generateKeyPair();
        f.trust.put("collectors",List.of(Map.of("id","fixture-collector","publicKey",Base64.getEncoder().encodeToString(f.keys.getPublic().getEncoded()),"hostIds",List.of(f.hosts.getFirst())),
            Map.of("id","second-collector","publicKey",Base64.getEncoder().encodeToString(secondKey.getPublic().getEncoded()),"hostIds",List.of(f.hosts.getLast()))));
        service=new NativeFleetService(store,f.load());var first=f.snapshot(now().minusSeconds(1),true);byte[] raw=bytes(first);
        service.ingest(ADMIN,"fixture-collector",f.sign(raw),raw);assertEquals(List.of(f.hosts.getLast()),service.current(ADMIN).missingHostIds());
        var second=f.snapshot(now().minusSeconds(1),true);row(second).put("hostId",f.hosts.getLast());row(second).put("dockerContext","fixture-1");row(second).put("expectedEngineId","engine-1");row(second).put("observedEngineId","engine-1");
        var binding=new LinkedHashMap<>((Map<String,Object>)second.get("hostBinding"));binding.put("hostId",f.hosts.getLast());second.put("hostBinding",binding);second.put("hostBindingSha256",digest(binding));
        byte[] other=bytes(second);assertThrows(EnterpriseException.class,()->service.ingest(ADMIN,"fixture-collector",f.sign(other),other));
        service.ingest(ADMIN,"second-collector",sign("second-collector",other,secondKey),other);assertTrue(service.current(ADMIN).missingHostIds().isEmpty());assertEquals(2,service.current(ADMIN).observations().size());
        var declared=service.declaredMetadata();assertEquals(new HashSet<>(f.hosts),new HashSet<>(declared.hosts().stream().map(NativeFleetContracts.HostObservation::hostId).toList()));
        assertEquals(2,declared.captureIds().size());assertEquals("UNVERIFIED",declared.retirementConclusion());
    }
    @Test void existingRetirementDependencyProjectionRemainsUnchanged() throws Exception {
        String before=jdbc.queryForObject("select pg_get_viewdef('enterprise_ai_revision_retirement_dependency'::regclass,true)",String.class);
        byte[] raw=bytes(f.snapshot(now().minusSeconds(1),false));service.ingest(ADMIN,"fixture-collector",f.sign(raw),raw);
        assertEquals(before,jdbc.queryForObject("select pg_get_viewdef('enterprise_ai_revision_retirement_dependency'::regclass,true)",String.class));
    }
    @Test void actualHttpGateControllerSignatureCommitAndReadOnlyReceipts() throws Exception {
        // Login transport is an explicit fixture. Gate, HTTP controller, signatures, current DB actor and PG commits are actual.
        var sessions=org.mockito.Mockito.mock(EnterpriseSessions.class);var auth=org.mockito.Mockito.mock(EnterpriseAuthService.class);
        var ingress=directIngress();
        org.mockito.Mockito.when(sessions.resolve(org.mockito.ArgumentMatchers.any())).thenAnswer(call->httpActor(call.getArgument(0)));
        org.mockito.Mockito.when(sessions.requireAiAdmin()).thenAnswer(call->{var actor=httpActor(org.dromara.common.core.utils.ServletUtils.getRequest());actor.requireAiAdmin();return actor;});
        var application=new org.springframework.web.context.support.AnnotationConfigWebApplicationContext();
        application.getEnvironment().getPropertySources().addFirst(new org.springframework.core.env.MapPropertySource("fleet-http-fixture",Map.of("enterprise.enabled","true")));
        application.addBeanFactoryPostProcessor(factory->{factory.registerSingleton("sessions",sessions);factory.registerSingleton("fleet",service);factory.registerSingleton("processCensus",census);factory.registerSingleton("hostPidMaps",pidMaps);factory.registerSingleton("directIngress",ingress);});application.register(HttpConfiguration.class);
        var factory=new org.springframework.boot.jetty.servlet.JettyServletWebServerFactory();factory.setPort(0);factory.setAddress(java.net.InetAddress.getLoopbackAddress());
        var server=factory.getWebServer(context->{application.setServletContext(context);var servlet=context.addServlet("fleet",new org.springframework.web.servlet.DispatcherServlet(application));servlet.setLoadOnStartup(1);servlet.addMapping("/");
            context.addFilter("enterprise-gate",new EnterpriseGateFilter(auth,sessions)).addMappingForUrlPatterns(java.util.EnumSet.of(jakarta.servlet.DispatcherType.REQUEST),false,"/*");});
        var client=java.net.http.HttpClient.newBuilder().connectTimeout(java.time.Duration.ofSeconds(5)).build();
        try {server.start();String base="http://localhost:"+server.getPort()+"/enterprise/ai/native-fleet";var source=f.snapshot(now().minusSeconds(2),true);byte[] raw=bytes(source);String signature=f.sign(raw);
            java.util.function.Function<String,java.net.http.HttpRequest.Builder> request=path->java.net.http.HttpRequest.newBuilder(java.net.URI.create(base+path)).timeout(java.time.Duration.ofSeconds(10))
                .header("Authorization","Bearer fixture-admin").header("X-Daswork-AI-Contract","LITELLM_NATIVE_V1");
            for(String role:List.of("fixture-employee","fixture-department","fixture-desktop","fixture-password")) {
                var denied=request.apply("/current").setHeader("Authorization","Bearer "+role).GET().build();assertEquals(403,client.send(denied,java.net.http.HttpResponse.BodyHandlers.ofString()).statusCode());
            }
            var noSignature=request.apply("/observations").header("Content-Type","application/octet-stream").header("X-Daswork-Fleet-Collector","fixture-collector").header("X-Daswork-Fleet-Signature",Base64.getEncoder().encodeToString(new byte[64])).POST(java.net.http.HttpRequest.BodyPublishers.ofByteArray(raw)).build();
            assertEquals(400,client.send(noSignature,java.net.http.HttpResponse.BodyHandlers.ofString()).statusCode());assertEquals(0,count());
            var post=request.apply("/observations").header("Content-Type","application/octet-stream").header("X-Daswork-Fleet-Collector","fixture-collector").header("X-Daswork-Fleet-Signature",signature).POST(java.net.http.HttpRequest.BodyPublishers.ofByteArray(raw)).build();
            var first=client.send(post,java.net.http.HttpResponse.BodyHandlers.ofString());assertEquals(200,first.statusCode(),first.body());assertEquals("no-store",first.headers().firstValue("Cache-Control").orElseThrow());
            assertEquals(first.body(),client.send(post,java.net.http.HttpResponse.BodyHandlers.ofString()).body());assertEquals(1,count());
            String capture=JSON.read(new String(raw,java.nio.charset.StandardCharsets.UTF_8),Map.class).get("captureId").toString();
            var get=client.send(request.apply("/observations/"+capture).GET().build(),java.net.http.HttpResponse.BodyHandlers.ofString());assertEquals(200,get.statusCode());assertEquals(first.body(),get.body());
            var current=client.send(request.apply("/current").GET().build(),java.net.http.HttpResponse.BodyHandlers.ofString());assertEquals(200,current.statusCode());assertTrue(current.body().contains("CURRENT_DECLARED_METADATA"));
            for(String forbidden:List.of("snapshot_bytes","snapshotBytes","publicKey","signature","dockerContext","pid","server.key","api_key"))assertFalse(current.body().contains("\""+forbidden+"\""),forbidden);
            assertEquals(400,client.send(request.apply("/current?ignored=1").GET().build(),java.net.http.HttpResponse.BodyHandlers.ofString()).statusCode());
            assertEquals(404,client.send(java.net.http.HttpRequest.newBuilder(java.net.URI.create(base+"/current")).header("Authorization","Bearer fixture-admin").GET().build(),java.net.http.HttpResponse.BodyHandlers.ofString()).statusCode());
            assertEquals(405,client.send(request.apply("/observations/"+capture).DELETE().build(),java.net.http.HttpResponse.BodyHandlers.ofString()).statusCode());
            var process=f.census(source,now().minusSeconds(1));byte[] processRaw=bytes(process);String processSignature=f.signCensus(processRaw);
            var processPost=request.apply("/process-censuses").header("Content-Type","application/octet-stream")
                .header("X-Daswork-Fleet-Collector","fixture-collector").header("X-Daswork-Fleet-Signature",processSignature)
                .POST(java.net.http.HttpRequest.BodyPublishers.ofByteArray(processRaw)).build();
            assertEquals(403,client.send(request.apply("/process-censuses").setHeader("Authorization","Bearer fixture-employee")
                .header("Content-Type","application/octet-stream").header("X-Daswork-Fleet-Collector","fixture-collector")
                .header("X-Daswork-Fleet-Signature",processSignature).POST(java.net.http.HttpRequest.BodyPublishers.ofByteArray(processRaw)).build(),
                java.net.http.HttpResponse.BodyHandlers.ofString()).statusCode());
            var processAccepted=client.send(processPost,java.net.http.HttpResponse.BodyHandlers.ofString());
            assertEquals(200,processAccepted.statusCode(),processAccepted.body());
            assertEquals(processAccepted.body(),client.send(processPost,java.net.http.HttpResponse.BodyHandlers.ofString()).body());
            String processCapture=process.get("captureId").toString();
            var processGet=client.send(request.apply("/process-censuses/"+processCapture).GET().build(),java.net.http.HttpResponse.BodyHandlers.ofString());
            assertEquals(200,processGet.statusCode());assertEquals(processAccepted.body(),processGet.body());
            for(String forbidden:List.of("census_bytes","censusBytes","signature","engineHostPid","pidNamespaceInode","dockerContext"))
                assertFalse(processGet.body().contains("\""+forbidden+"\""),forbidden);
            assertEquals(405,client.send(request.apply("/process-censuses/"+processCapture).DELETE().build(),java.net.http.HttpResponse.BodyHandlers.ofString()).statusCode());
            var map=f.pidMap(process,now());byte[] mapRaw=bytes(map);String mapSignature=f.signPidMap(mapRaw);
            var mapPost=request.apply("/host-pid-maps").header("Content-Type","application/octet-stream")
                .header("X-Daswork-Fleet-Collector","fixture-collector").header("X-Daswork-Fleet-Signature",mapSignature)
                .POST(java.net.http.HttpRequest.BodyPublishers.ofByteArray(mapRaw)).build();
            assertEquals(403,client.send(request.apply("/host-pid-maps").setHeader("Authorization","Bearer fixture-employee")
                .header("Content-Type","application/octet-stream").header("X-Daswork-Fleet-Collector","fixture-collector")
                .header("X-Daswork-Fleet-Signature",mapSignature).POST(java.net.http.HttpRequest.BodyPublishers.ofByteArray(mapRaw)).build(),
                java.net.http.HttpResponse.BodyHandlers.ofString()).statusCode());
            var mapAccepted=client.send(mapPost,java.net.http.HttpResponse.BodyHandlers.ofString());
            assertEquals(200,mapAccepted.statusCode(),mapAccepted.body());
            assertEquals(mapAccepted.body(),client.send(mapPost,java.net.http.HttpResponse.BodyHandlers.ofString()).body());
            String mapCapture=map.get("captureId").toString();
            var mapGet=client.send(request.apply("/host-pid-maps/"+mapCapture).GET().build(),java.net.http.HttpResponse.BodyHandlers.ofString());
            assertEquals(200,mapGet.statusCode());assertEquals(mapAccepted.body(),mapGet.body());
            for(String forbidden:List.of("pid_map_bytes","pidMapBytes","signature","engineHostPid","namespacePid","hostStartTicks","pidNamespaceInode"))
                assertFalse(mapGet.body().contains("\""+forbidden+"\""),forbidden);
            assertEquals(405,client.send(request.apply("/host-pid-maps/"+mapCapture).DELETE().build(),java.net.http.HttpResponse.BodyHandlers.ofString()).statusCode());
            byte[] ingressRaw=bytes(ingressDocument(source,now()));String ingressSignature=signIngress(ingressRaw);
            var ingressPost=request.apply("/direct-ingresses").header("Content-Type","application/octet-stream")
                .header("X-Daswork-Fleet-Collector","fixture-collector").header("X-Daswork-Fleet-Signature",ingressSignature)
                .POST(java.net.http.HttpRequest.BodyPublishers.ofByteArray(ingressRaw)).build();
            for(String role:List.of("fixture-employee","fixture-department","fixture-desktop","fixture-password"))
                assertEquals(403,client.send(request.apply("/direct-ingresses").setHeader("Authorization","Bearer "+role)
                    .header("Content-Type","application/octet-stream").header("X-Daswork-Fleet-Collector","fixture-collector")
                    .header("X-Daswork-Fleet-Signature",ingressSignature).POST(java.net.http.HttpRequest.BodyPublishers.ofByteArray(ingressRaw)).build(),
                    java.net.http.HttpResponse.BodyHandlers.ofString()).statusCode());
            var ingressAccepted=client.send(ingressPost,java.net.http.HttpResponse.BodyHandlers.ofString());
            assertEquals(200,ingressAccepted.statusCode(),ingressAccepted.body());
            assertEquals("no-store",ingressAccepted.headers().firstValue("Cache-Control").orElseThrow());
            assertEquals(ingressAccepted.body(),client.send(ingressPost,java.net.http.HttpResponse.BodyHandlers.ofString()).body());
            String ingressCapture=JSON.read(new String(ingressRaw,java.nio.charset.StandardCharsets.UTF_8),Map.class).get("captureId").toString();
            var ingressGet=client.send(request.apply("/direct-ingresses/"+ingressCapture).GET().build(),java.net.http.HttpResponse.BodyHandlers.ofString());
            assertEquals(200,ingressGet.statusCode());assertEquals(ingressAccepted.body(),ingressGet.body());
            for(String forbidden:List.of("observation_bytes","observationBytes","signature","entryEngineHostPid","containerId","origin","commandSha256"))
                assertFalse(ingressGet.body().contains("\""+forbidden+"\""),forbidden);
            assertEquals(400,client.send(request.apply("/direct-ingresses/"+ingressCapture+"?ignored=1").GET().build(),java.net.http.HttpResponse.BodyHandlers.ofString()).statusCode());
            assertEquals(405,client.send(request.apply("/direct-ingresses/"+ingressCapture).DELETE().build(),java.net.http.HttpResponse.BodyHandlers.ofString()).statusCode());
            jdbc.update("update sys_user set auth_version=2 where user_id=2");assertEquals(401,client.send(post,java.net.http.HttpResponse.BodyHandlers.ofString()).statusCode());assertEquals(1,count());
        }finally {server.stop();application.close();client.close();}
    }
    private EnterpriseActor httpActor(jakarta.servlet.http.HttpServletRequest request) {
        String token=Objects.toString(request.getHeader("Authorization"),"");
        return switch(token) {
            case "Bearer fixture-admin"->ADMIN;
            case "Bearer fixture-employee"->new EnterpriseActor(2,"fixture",EnterpriseActor.EMPLOYEE,EnterpriseActor.NORMAL,1,EnterpriseActor.WEB);
            case "Bearer fixture-department"->new EnterpriseActor(2,"fixture",EnterpriseActor.DEPARTMENT_ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.WEB);
            case "Bearer fixture-desktop"->new EnterpriseActor(2,"fixture",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.DESKTOP);
            case "Bearer fixture-password"->new EnterpriseActor(2,"fixture",EnterpriseActor.ADMIN,EnterpriseActor.CHANGE_PASSWORD,1,EnterpriseActor.WEB);
            default->throw new EnterpriseException("UNAUTHENTICATED",401,"explicit login fixture");
        };
    }
    @org.springframework.boot.test.context.TestConfiguration(proxyBeanMethods=false)
    @org.springframework.web.servlet.config.annotation.EnableWebMvc
    @org.springframework.context.annotation.Import({NativeFleetController.class,NativeProcessCensusController.class,NativeHostPidMapController.class,NativeDirectIngressController.class,EnterpriseGateConfig.Errors.class})
    static class HttpConfiguration { }
    private int count(){return Objects.requireNonNull(jdbc.queryForObject("select count(*) from enterprise_ai_native_fleet_observation",Integer.class));}
    private Instant now(){return jdbc.queryForObject("select clock_timestamp()",Timestamp.class).toInstant();}
}
