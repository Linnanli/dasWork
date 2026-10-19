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
        jdbc=new JdbcTemplate(source);jdbc.execute("truncate enterprise_ai_native_host_pid_map,enterprise_ai_native_process_census,enterprise_ai_native_fleet_observation");
        jdbc.update("insert into sys_user(user_id,user_name,nick_name,account_status) values(2,'fleet.fixture.admin','Fleet fixture','ACTIVE') on conflict(user_id) do update set account_status='ACTIVE',auth_version=1");
        jdbc.update("insert into sys_user_role(user_id,role_id) select 2,role_id from sys_role where role_key='ENTERPRISE_ADMIN' on conflict do nothing");
        store=new EnterpriseStore(jdbc,new DataSourceTransactionManager(source),new CommandDigest(JsonMapper.builder().build(),"fixture","fixture:"+Base64.getEncoder().encodeToString(new byte[32])));
        f=new NativeFleetFixture(root,jdbc.queryForObject("select public_id::text from enterprise_ai_desktop_identity where instance_id=1",String.class),now(),1);
        trust=f.load();service=new NativeFleetService(store,trust);census=new NativeProcessCensusService(store,trust);pidMaps=new NativeHostPidMapService(store,trust);
    }
    @BeforeAll static void jsonContext(){var beans=new org.springframework.beans.factory.support.DefaultListableBeanFactory();beans.registerSingleton("jsonMapper",JsonMapper.builder().build());new cn.hutool.extra.spring.SpringUtil().postProcessBeanFactory(beans);}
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
        org.mockito.Mockito.when(sessions.resolve(org.mockito.ArgumentMatchers.any())).thenAnswer(call->httpActor(call.getArgument(0)));
        org.mockito.Mockito.when(sessions.requireAiAdmin()).thenAnswer(call->{var actor=httpActor(org.dromara.common.core.utils.ServletUtils.getRequest());actor.requireAiAdmin();return actor;});
        var application=new org.springframework.web.context.support.AnnotationConfigWebApplicationContext();
        application.getEnvironment().getPropertySources().addFirst(new org.springframework.core.env.MapPropertySource("fleet-http-fixture",Map.of("enterprise.enabled","true")));
        application.addBeanFactoryPostProcessor(factory->{factory.registerSingleton("sessions",sessions);factory.registerSingleton("fleet",service);factory.registerSingleton("processCensus",census);factory.registerSingleton("hostPidMaps",pidMaps);});application.register(HttpConfiguration.class);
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
    @org.springframework.context.annotation.Import({NativeFleetController.class,NativeProcessCensusController.class,NativeHostPidMapController.class,EnterpriseGateConfig.Errors.class})
    static class HttpConfiguration { }
    private int count(){return Objects.requireNonNull(jdbc.queryForObject("select count(*) from enterprise_ai_native_fleet_observation",Integer.class));}
    private Instant now(){return jdbc.queryForObject("select clock_timestamp()",Timestamp.class).toInstant();}
}
