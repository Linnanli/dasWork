package org.dromara.web.enterprise.deployment;

import cn.hutool.extra.spring.SpringUtil;
import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.command.CommandDigest;
import org.dromara.web.enterprise.credential.*;
import org.dromara.web.enterprise.integration.AiJson;
import org.dromara.web.enterprise.model.AiCatalogContracts.RevisionView;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.support.DefaultListableBeanFactory;
import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.*;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.junit.jupiter.*;
import org.testcontainers.utility.MountableFile;
import tools.jackson.databind.json.JsonMapper;
import java.nio.file.Path;
import java.security.*;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.*;
import static org.dromara.web.enterprise.deployment.DeploymentEvidenceVerifier.*;
import static org.dromara.web.enterprise.deployment.DeploymentLeaseService.*;
import static org.dromara.web.enterprise.deployment.DeploymentPackageService.*;
import static org.dromara.web.enterprise.deployment.ServingSetService.*;
import static org.junit.jupiter.api.Assertions.*;

/** Real PG, secret volume, signed immutable packages and actual Ed25519 evidence. Synthetic nodes do not prove a LiteLLM load. */
@Tag("integration") @Testcontainers
class ServingSetIT {
    private static final JsonMapper JSON=JsonMapper.builder().build();
    private static final String PASSWORD=UUID.randomUUID().toString();
    @Container static final GenericContainer<?> postgres=new GenericContainer<>("postgres:17-alpine")
        .withEnv("POSTGRES_DB","serving_test").withEnv("POSTGRES_USER","serving_test").withEnv("POSTGRES_PASSWORD",PASSWORD).withExposedPorts(5432)
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise").toAbsolutePath().normalize()),"/opt/enterprise-database")
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise/bootstrap.sh").toAbsolutePath().normalize()),"/docker-entrypoint-initdb.d/000-enterprise-bootstrap.sh")
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n",2));
    @TempDir Path temporary;
    private final AiJson json=new AiJson(JSON);
    private JdbcTemplate jdbc;
    private EnterpriseStore store;
    private DeploymentLeaseService leases;
    private ResourceReferenceService resources;
    private DeploymentPackageService packages;
    private DeploymentEvidenceVerifier verifier;
    private ServingSetService serving;
    private Map<String,KeyPair> keys;
    private Lease lease;
    private Release release;
    private String proxyIncarnation,operation;
    private List<Target> targets;
    @BeforeAll static void context() {var beans=new DefaultListableBeanFactory();beans.registerSingleton("jsonMapper",JSON);new SpringUtil().postProcessBeanFactory(beans);}
    @BeforeEach void setup() throws Exception {
        var source=new DriverManagerDataSource("jdbc:postgresql://"+postgres.getHost()+":"+postgres.getMappedPort(5432)+"/serving_test","serving_test",PASSWORD);
        jdbc=new JdbcTemplate(source);jdbc.execute("truncate enterprise_ai_deployment_environment,enterprise_ai_provider,enterprise_ai_origin_session,enterprise_command,enterprise_command_claim,enterprise_audit,sys_oper_log,sys_user_role,sys_user restart identity cascade");
        jdbc.update("update enterprise_ai_control_state set catalog_version=1 where instance_id=1");
        jdbc.update("insert into sys_user(user_id,user_name,nick_name,account_status) values(1,'fixture.admin','管理员','ACTIVE')");
        store=new EnterpriseStore(jdbc,new DataSourceTransactionManager(source),new CommandDigest(JSON,"outer","outer:"+Base64.getEncoder().encodeToString(new byte[32])));
        leases=new DeploymentLeaseService(store,json);var metadata=new CredentialMetadataRepository(jdbc,json);resources=new ResourceReferenceService(store,leases,metadata);
        keys=Map.of("node-a",key(),"node-b",key(),"proxy",key());
        verifier=new DeploymentEvidenceVerifier(json,Map.of("node-a",keys.get("node-a").getPublic(),"node-b",keys.get("node-b").getPublic()),Map.of("proxy",keys.get("proxy").getPublic()));
        var artifactKey=key();var artifacts=new SignedArtifactStore(temporary.toRealPath().resolve("artifacts"),json,"release-key",artifactKey.getPrivate(),Map.of("release-key",artifactKey.getPublic()),Set.of("https://provider.test"));
        packages=new DeploymentPackageService(store,json,leases,resources,metadata,artifacts,Set.of("https://provider.test"));
        serving=new ServingSetService(store,json,leases,resources,packages,verifier);operation=operation();
        store.tx(()-> {leases.register(new Environment("business",Purpose.BUSINESS,4,60,2));
            jdbc.update("insert into enterprise_ai_provider(id,name,current_config_version) values(20,'fixture provider',1)");
            jdbc.update("insert into enterprise_ai_provider_config_revision(provider_id,revision,protocol_profile_id,endpoint) values(20,1,'OPENAI_CHAT_COMPLETIONS_V1','https://provider.test/v1')");return null;});
        var vault=new EncryptedVolumeSecretStore(JSON,temporary.toRealPath().resolve("vault").toString(),"enc","enc:"+material(1),"fp","fp:"+material(2));String command=UUID.randomUUID().toString();
        var staged=vault.stage(new SecretVersionStore.Request(1,1,command,20,null,1,SecretVersionStore.Mutation.REPLACE,List.of(new SecretVersionStore.Field("apiKey",SecretVersionStore.Action.REPLACE,"synthetic-serving-test-key"))));
        store.tx(()-> {metadata.register(staged);metadata.bind(command,operation);metadata.available(staged.secretRef(),operation);
            jdbc.update("insert into enterprise_ai_model(id,alias,display_name) values(100,'fixture','模型')");
            var revision=new RevisionView("100","1","20","1","1","deepseek-flash","deepseek-flash",List.of("TEXT"),8192L,128L,List.of("STREAMING","TOOLS","MULTI_TURN"),"a".repeat(64),List.of(),null);
            jdbc.update("insert into enterprise_ai_model_revision(model_id,revision,provider_id,provider_config_version,credential_version,config_digest,snapshot) values(100,1,20,1,1,?,?::jsonb)",revision.configDigest(),json.write(revision));
            packages.queue(operation,"business",new Mapping(100,1));return null;});
        lease=store.tx(()->leases.claim("business",operation,"worker",UUID.randomUUID().toString()).orElseThrow());release=publish();
        targets=List.of(target("a","node-a"),target("b","node-b"));proxyIncarnation=UUID.randomUUID().toString();
        store.tx(()-> {serving.registerProxy(lease,proxyIncarnation,"proxy");return serving.stage(lease,release.id(),targets);});
    }

    @Test void fixedReplicaCountPartialFailureAndEpochReprobePreventPrematureReadiness() {
        assertCode("DEPLOYMENT_STEP_CONFLICT",()->store.tx(()->serving.stage(lease,release.id(),List.of(targets.getFirst()))));
        assertTrue(snapshot().receivers().isEmpty());assertTrue(node(targets.getFirst(),ObservedState.READY).qualified());
        assertCode("SERVING_SET_NOT_READY",()->switchTargets());
        assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_serving_member set state='SERVING' where node_id='a'"));
        assertEquals("QUARANTINED",snapshot().members().getFirst().state());
        assertTrue(node(targets.getLast(),ObservedState.FAILED).applied());assertCode("SERVING_SET_NOT_READY",()->switchTargets());
        readyNodes();long prior=snapshot().epoch();Snapshot switched=switchTargets();assertEquals(prior+1,switched.epoch());
        assertCode("SERVING_SET_NOT_READY",this::readyProof);proxy(switched.receivers(),ObservedState.READY);assertCode("SERVING_SET_NOT_READY",this::readyProof);
        readyNodes();ReadyProof proof=readyProof();assertEquals(2,proof.nodeEventIds().size());assertEquals(switched.epoch(),proof.epoch());
        assertFalse(jdbc.queryForObject("select enabled from enterprise_ai_model where id=100",Boolean.class));assertNull(jdbc.queryForObject("select active_revision from enterprise_ai_model where id=100",Long.class));
    }
    @Test void authenticPackageMismatchAndLaterFailureInvalidateAnEarlierReadyReceipt() {
        enterServing();Target target=targets.getFirst();
        var wrong=new NodeEvidence(stamp(),target.nodeId(),target.incarnation(),release.manifestDigest(),Map.of(),ObservedState.READY);
        Receipt missing=record(sign(target.keyId(),wrong));assertTrue(missing.applied());assertEquals("PACKAGE_MISMATCH",missing.reason());assertCode("SERVING_SET_NOT_READY",this::readyProof);
        node(target,ObservedState.READY);assertNotNull(readyProof());
        assertEquals("STATE_UNREADY",node(target,ObservedState.UNKNOWN).reason());assertCode("SERVING_SET_NOT_READY",this::readyProof);
        node(target,ObservedState.READY);assertNotNull(readyProof());
        wrong=new NodeEvidence(stamp(),target.nodeId(),target.incarnation(),"b".repeat(64),verifier.routeDigests(release.manifest()),ObservedState.READY);
        assertEquals("PACKAGE_MISMATCH",record(sign(target.keyId(),wrong)).reason());assertCode("SERVING_SET_NOT_READY",this::readyProof);
    }
    @Test void freshNodesCannotAdvanceTheRegistryWithoutTheLatestRecordedActualProxyTargetSet() {
        readyNodes();long epoch=snapshot().epoch();
        assertCode("SERVING_SET_NOT_READY",()->store.tx(()->serving.switchReceivers(lease,release.id(),null)));
        assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_serving_member set state='SERVING'"));
        var full=targets.stream().map(Target::identity).sorted().toList();
        var unrecorded=verifier.verify(proxyEvidence(full,ObservedState.READY));
        assertCode("SERVING_SET_NOT_READY",()->store.tx(()->serving.switchReceivers(lease,release.id(),unrecorded)));
        for(var receivers:List.of(List.<NodeIdentity>of(),List.of(full.getFirst()),List.of(new NodeIdentity(full.getFirst().nodeId(),UUID.randomUUID().toString()),full.getLast()))) {
            var actual=verifier.verify(proxyEvidence(receivers,ObservedState.READY));
            var receipt=store.tx(()->serving.observe(lease,actual));assertTrue(receipt.applied());
            assertCode("SERVING_SET_NOT_READY",()->store.tx(()->serving.switchReceivers(lease,release.id(),actual)));
            assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_serving_member set state='SERVING'"));
        }
        for(var state:List.of(ObservedState.FAILED,ObservedState.UNKNOWN)) {
            var actual=verifier.verify(proxyEvidence(full,state));store.tx(()->serving.observe(lease,actual));
            assertCode("SERVING_SET_NOT_READY",()->store.tx(()->serving.switchReceivers(lease,release.id(),actual)));
            assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_serving_member set state='SERVING'"));
        }
        var valid=verifier.verify(proxyEvidence(full,ObservedState.READY));
        var receipt=store.tx(()->serving.observe(lease,valid));assertTrue(receipt.applied());assertFalse(receipt.qualified());assertEquals("RECEIVER_SET_MISMATCH",receipt.reason());
        proxy(full,ObservedState.UNKNOWN);assertEquals(receipt,store.tx(()->serving.observe(lease,valid)));
        assertCode("SERVING_SET_NOT_READY",()->store.tx(()->serving.switchReceivers(lease,release.id(),valid)));
        assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_serving_member set state='SERVING'"));
        assertEquals(epoch,snapshot().epoch());assertTrue(snapshot().receivers().isEmpty());
        assertTrue(snapshot().members().stream().allMatch(member->member.state().equals("QUARANTINED")));
        var fresh=verifier.verify(proxyEvidence(full,ObservedState.READY));
        store.tx(()->serving.observe(lease,fresh));
        assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_serving_member set state='SERVING' where node_id='a'"));
        assertEquals(epoch,snapshot().epoch());assertTrue(snapshot().receivers().isEmpty());
        assertEquals(epoch+1,store.tx(()->serving.switchReceivers(lease,release.id(),fresh)).epoch());
        assertCode("SERVING_SET_NOT_READY",this::readyProof);assertCode("SERVING_SET_NOT_READY",()->store.tx(()->serving.switchReceivers(lease,release.id(),fresh)));
        readyNodes();proxy(full,ObservedState.READY);assertNotNull(readyProof());
    }
    @Test void expiredProxyTargetsAndCachedProofsFromARotatedTrustRingCannotAdvanceReceivers() throws Exception {
        readyNodes();var full=targets.stream().map(Target::identity).sorted().toList();Instant now=clock();
        var shortLived=new ProxyEvidence(stamp(now,now.plusMillis(500)),proxyIncarnation,release.manifestDigest(),full,ObservedState.READY);
        var expired=verifier.verify(new SignedProxy("proxy",shortLived,signature("PROXY","proxy",shortLived)));
        store.tx(()->serving.observe(lease,expired));jdbc.queryForObject("select pg_sleep(0.6)",Object.class);
        assertCode("SERVING_SET_NOT_READY",()->store.tx(()->serving.switchReceivers(lease,release.id(),expired)));
        assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_serving_member set state='SERVING'"));
        var cached=verifier.verify(proxyEvidence(full,ObservedState.READY));store.tx(()->serving.observe(lease,cached));
        var changed=key();var replacement=new DeploymentEvidenceVerifier(json,Map.of("node-a",keys.get("node-a").getPublic(),"node-b",keys.get("node-b").getPublic()),Map.of("proxy",changed.getPublic()));
        var refreshed=new ServingSetService(store,json,leases,resources,packages,replacement);
        assertCode("SERVING_SET_NOT_READY",()->store.tx(()->refreshed.switchReceivers(lease,release.id(),cached)));
        assertTrue(snapshot().receivers().isEmpty());
    }
    @Test void proxyTargetsUseTheWireIdentityOrderRegardlessOfDatabaseLocale() {
        release=publish();targets=List.of(target("Z","node-a"),target("a","node-b"));
        store.tx(()->serving.stage(lease,release.id(),targets));readyNodes();
        assertEquals(List.of("Z","a"),switchTargets().receivers().stream().map(NodeIdentity::nodeId).toList());
        readyNodes();proxy(snapshot().receivers(),ObservedState.READY);assertNotNull(readyProof());
    }
    @Test void actualProxyReceivingSetMustHaveEveryExactIncarnationAndNoExtraNode() {
        enterServing();var actual=snapshot().receivers();
        assertEquals("RECEIVER_SET_MISMATCH",proxy(List.of(actual.getFirst()),ObservedState.READY).reason());assertCode("SERVING_SET_NOT_READY",this::readyProof);
        proxy(actual,ObservedState.READY);assertNotNull(readyProof());
        var extra=new ArrayList<>(actual);extra.add(new NodeIdentity("extra",UUID.randomUUID().toString()));extra.sort(Comparator.naturalOrder());
        assertTrue(proxy(extra,ObservedState.READY).applied());assertCode("SERVING_SET_NOT_READY",this::readyProof);
        proxy(actual,ObservedState.READY);assertNotNull(readyProof());
        var old=new ArrayList<>(actual);old.set(0,new NodeIdentity(actual.getFirst().nodeId(),UUID.randomUUID().toString()));old.sort(Comparator.naturalOrder());
        assertEquals("RECEIVER_SET_MISMATCH",proxy(old,ObservedState.READY).reason());assertCode("SERVING_SET_NOT_READY",this::readyProof);
    }
    @Test void tamperedSignaturesWrongDomainAndAnotherNodesKeyCannotChangeAuthority() {
        enterServing();Target target=targets.getFirst();var valid=sign(target.keyId(),payload(target,ObservedState.READY));
        var changed=new NodeEvidence(valid.payload().stamp(),target.nodeId(),target.incarnation(),"c".repeat(64),valid.payload().routeDigests(),ObservedState.READY);
        long count=count();assertCode("DEPLOYMENT_EVIDENCE_UNTRUSTED",()->record(new SignedNode(valid.keyId(),changed,valid.signature())));
        assertCode("DEPLOYMENT_EVIDENCE_UNTRUSTED",()->record(new SignedNode(valid.keyId(),valid.payload(),signature("PROXY",valid.keyId(),valid.payload()))));
        assertCode("DEPLOYMENT_EVIDENCE_UNTRUSTED",()->record(new SignedNode("unknown",valid.payload(),valid.signature())));assertEquals(count,count());
        Receipt wrongIdentity=record(sign("node-b",payload(target,ObservedState.READY)));assertFalse(wrongIdentity.applied());assertEquals("WRONG_MEMBER_IDENTITY",wrongIdentity.reason());assertNotNull(readyProof());
        assertThrows(IllegalStateException.class,()->store.tx(()->verifier.verify(valid)));
    }
    @Test void proxyIdentityRotationAndMembershipExitInvalidateOldEpochWithoutFreeingProcess() {
        enterServing();Snapshot old=snapshot();var delayed=sign(targets.getFirst().keyId(),payload(targets.getFirst(),ObservedState.READY));
        proxyIncarnation=UUID.randomUUID().toString();store.tx(()->serving.registerProxy(lease,proxyIncarnation,"proxy"));assertEquals(old.epoch()+1,snapshot().epoch());
        assertEquals("OLD_EPOCH",record(delayed).reason());assertCode("SERVING_SET_NOT_READY",this::readyProof);readyNodes();proxy(snapshot().receivers(),ObservedState.READY);assertNotNull(readyProof());
        Snapshot drained=store.tx(()->serving.isolate(lease,targets.getFirst().identity()));assertEquals(1,drained.receivers().size());assertCode("SERVING_SET_NOT_READY",this::readyProof);
        assertCode("SERVING_SET_NOT_READY",()->store.tx(()->serving.removeConfirmedAbsent(lease,targets.getFirst().identity())));
        assertCode("RESOURCE_REFERENCED",()->store.tx(()->resources.reserve(process("business",targets.getFirst().identity()),lease,UUID.randomUUID().toString())));
        assertEquals("PRESENT",jdbc.queryForObject("select state from enterprise_ai_deployment_resource where resource_id='process:a'",String.class));
    }
    @Test void replacementIncarnationsCoexistWithOldDrainAndExhaustedCapacityRejectsAnotherPackage() {
        enterServing();var oldTargets=targets;Release oldRelease=release;release=publish();targets=List.of(target("a","node-a"),target("b","node-b"));
        store.tx(()->serving.stage(lease,release.id(),targets));assertEquals(4,snapshot().members().size());assertEquals(2,snapshot().receivers().size());
        node(targets.getFirst(),ObservedState.READY);assertCode("SERVING_SET_NOT_READY",()->switchTargets());
        readyNodes();switchTargets();assertEquals(2,snapshot().members().stream().filter(m->m.state().equals("DRAINING")).count());
        readyNodes();proxy(snapshot().receivers(),ObservedState.READY);assertNotNull(readyProof());
        var stale=oldTargets.getFirst();Receipt wrong=record(sign(stale.keyId(),new NodeEvidence(stamp(),stale.nodeId(),stale.incarnation(),release.manifestDigest(),verifier.routeDigests(release.manifest()),ObservedState.READY)));
        assertFalse(wrong.applied());assertEquals("WRONG_MEMBER_IDENTITY",wrong.reason());
        Release third=publish();assertCode("DEPLOYMENT_CAPACITY_UNAVAILABLE",()->store.tx(()->serving.stage(lease,third.id(),List.of(target("a","node-a"),target("b","node-b")))));
        assertEquals(4,snapshot().members().size());assertCode("DEPLOYMENT_DESIRED_CHANGED",this::readyProof);assertEquals("REGISTERED",packages.get(oldRelease.id()).state());
    }
    @Test void higherFenceAndRestartRequireFreshProofAndRetainTheOriginalTargetPlan() {
        enterServing();Lease old=lease;var delayed=sign(targets.getFirst().keyId(),payload(targets.getFirst(),ObservedState.READY));
        store.tx(()-> {leases.release(old);return null;});lease=store.tx(()->leases.claim("business",operation,"replacement-worker",old.stepId()).orElseThrow());
        assertTrue(lease.fence()>old.fence());assertEquals("OLD_FENCE",record(delayed).reason());assertCode("SERVING_SET_NOT_READY",this::readyProof);
        serving=new ServingSetService(store,json,leases,resources,packages,verifier);assertEquals(snapshot(),store.tx(()->serving.stage(lease,release.id(),targets)));
        readyNodes();proxy(snapshot().receivers(),ObservedState.READY);assertEquals(lease.fence(),readyProof().fence());
        assertCode("DEPLOYMENT_FENCE_STALE",()->store.tx(()->serving.switchReceivers(old,release.id(),null)));
        assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_deployment_target_plan set targets='[]'::jsonb"));
    }
    @Test void expiredAndOutOfOrderEvidenceCannotRestoreReadinessAndRealExpiryBlocksCas() {
        enterServing();Target target=targets.getFirst();var delayed=sign(target.keyId(),payload(target,ObservedState.READY));
        node(target,ObservedState.FAILED);assertEquals("OUT_OF_ORDER",record(delayed).reason());assertCode("SERVING_SET_NOT_READY",this::readyProof);
        Instant now=clock();Stamp expired=stamp(now.minusSeconds(30),now.minusSeconds(1));
        assertEquals("EXPIRED_EVIDENCE",record(sign(target.keyId(),new NodeEvidence(expired,target.nodeId(),target.incarnation(),release.manifestDigest(),verifier.routeDigests(release.manifest()),ObservedState.READY))).reason());
        now=clock();Stamp future=stamp(now.plusSeconds(10),now.plusSeconds(30));
        assertEquals("FUTURE_EVIDENCE",record(sign(target.keyId(),new NodeEvidence(future,target.nodeId(),target.incarnation(),release.manifestDigest(),verifier.routeDigests(release.manifest()),ObservedState.READY))).reason());
        now=clock();Stamp shortLived=stamp(now,now.plusMillis(500));
        assertTrue(record(sign(target.keyId(),new NodeEvidence(shortLived,target.nodeId(),target.incarnation(),release.manifestDigest(),verifier.routeDigests(release.manifest()),ObservedState.READY))).qualified());
        assertNotNull(readyProof());jdbc.queryForObject("select pg_sleep(0.6)",Object.class);assertCode("SERVING_SET_NOT_READY",this::readyProof);
    }
    @Test void sameEventIsIdempotentDifferentContentConflictsAndConcurrentDeliveryIsSingleFact() throws Exception {
        var signed=sign(targets.getFirst().keyId(),payload(targets.getFirst(),ObservedState.READY));var verified=verifier.verify(signed);var barrier=new CyclicBarrier(2);
        try(var pool=Executors.newFixedThreadPool(2)) {
            Callable<Receipt> accept=()-> {barrier.await(10,TimeUnit.SECONDS);return store.tx(()->serving.observe(lease,verified));};
            var first=pool.submit(accept);var second=pool.submit(accept);assertEquals(first.get(15,TimeUnit.SECONDS),second.get(15,TimeUnit.SECONDS));
        }
        assertEquals(1,count());assertEquals(record(signed),record(signed));
        var original=signed.payload();var changed=new NodeEvidence(original.stamp(),original.nodeId(),original.incarnation(),original.manifestDigest(),original.routeDigests(),ObservedState.FAILED);
        assertCode("DEPLOYMENT_EVENT_CONFLICT",()->record(sign(signed.keyId(),changed)));assertEquals(1,count());
        assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_deployment_observation set qualified=false"));
        assertThrows(DataAccessException.class,()->jdbc.update("delete from enterprise_ai_deployment_observation"));
    }
    @Test void latePointerWriteFailureRollsBackObservationAndKeepsOldReadyFact() {
        enterServing();long count=count();
        jdbc.execute("create function reject_node_pointer() returns trigger language plpgsql as $$ begin if new.latest_observation_id is distinct from old.latest_observation_id then raise exception 'injected'; end if; return new; end $$");
        jdbc.execute("create trigger reject_node_pointer before update on enterprise_ai_serving_member for each row execute function reject_node_pointer()");
        try{assertThrows(DataAccessException.class,()->node(targets.getFirst(),ObservedState.FAILED));}
        finally{jdbc.execute("drop trigger reject_node_pointer on enterprise_ai_serving_member");jdbc.execute("drop function reject_node_pointer()");}
        assertEquals(count,count());assertNotNull(readyProof());
    }
    @Test void rawSqlCannotReleaseReceivingOwnerReviveDrainingNodeOrAlterCapacity() {
        enterServing();assertThrows(org.springframework.transaction.TransactionSystemException.class,()->store.tx(()-> {
            resources.change(process("business",targets.getFirst().identity()),memberOwner(targets.getFirst().incarnation(),operation),ResourceReferenceService.ReferenceState.RELEASED);return null;
        }));assertNotNull(readyProof());
        assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_deployment_environment set serving_members=1"));
        store.tx(()->serving.isolate(lease,targets.getFirst().identity()));assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_serving_member set state='SERVING' where node_id='a'"));
        assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_serving_member set incarnation=?::uuid where node_id='b'",UUID.randomUUID().toString()));
        assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_serving_set set epoch=epoch-1"));
        assertEquals(snapshot().epoch(),jdbc.queryForObject("select count(*) from enterprise_ai_serving_set_history",Long.class));
        assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_serving_set_history set members='[]'::jsonb"));
        assertThrows(DataAccessException.class,()->jdbc.update("delete from enterprise_ai_serving_set_history"));
    }
    @Test void currentProxyCannotLoseItsExactResourceOwnershipThroughAnotherSqlWriter() {
        var proxy=ServingSetService.proxy("business",proxyIncarnation);var references=resources.references(proxy);assertEquals(1,references.size());var reference=references.getFirst();
        assertThrows(org.springframework.transaction.TransactionSystemException.class,()->store.tx(()-> {
            resources.change(proxy,new ResourceReferenceService.Owner(reference.type(),reference.ownerId(),reference.operationId()),ResourceReferenceService.ReferenceState.RELEASED);return null;
        }));
        assertEquals(references,resources.references(proxy));
        assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_serving_set set proxy_incarnation=?::uuid,epoch=epoch+1,latest_observation_id=null where environment_id='business'",UUID.randomUUID().toString()));
        assertEquals(proxyIncarnation,snapshot().proxyIncarnation());
        String prior=proxyIncarnation;proxyIncarnation=UUID.randomUUID().toString();store.tx(()->serving.registerProxy(lease,proxyIncarnation,"proxy"));
        assertFalse(resources.references(ServingSetService.proxy("business",prior)).isEmpty());assertFalse(resources.references(ServingSetService.proxy("business",proxyIncarnation)).isEmpty());
        assertCode("RESOURCE_REFERENCED",()->store.tx(()->resources.reserve(ServingSetService.proxy("business",prior),lease,UUID.randomUUID().toString())));
    }
    @Test void reusingAKeyAliasWithDifferentPublicKeyCannotImpersonateARegisteredIncarnation() throws Exception {
        enterServing();var old=sign(targets.getFirst().keyId(),payload(targets.getFirst(),ObservedState.READY));
        keys=Map.of("node-a",key(),"node-b",keys.get("node-b"),"proxy",keys.get("proxy"));
        verifier=new DeploymentEvidenceVerifier(json,Map.of("node-a",keys.get("node-a").getPublic(),"node-b",keys.get("node-b").getPublic()),Map.of("proxy",keys.get("proxy").getPublic()));
        serving=new ServingSetService(store,json,leases,resources,packages,verifier);
        assertCode("DEPLOYMENT_EVIDENCE_UNTRUSTED",()->record(old));assertCode("SERVING_SET_NOT_READY",this::readyProof);
        Receipt replacement=node(targets.getFirst(),ObservedState.READY);assertFalse(replacement.applied());assertEquals("WRONG_MEMBER_IDENTITY",replacement.reason());
        assertCode("SERVING_SET_NOT_READY",this::readyProof);
    }
    @Test void confirmedSpecificResourceDeletionIsRequiredToRemoveDrainedMemberAndReleaseCapacity() {
        enterServing();Target target=targets.getFirst();var resource=process("business",target.identity());store.tx(()->serving.isolate(lease,target.identity()));
        store.tx(()-> {
            // Fixture's cleanup operation settles its queue before releasing that exact drained process's owners.
            jdbc.update("update enterprise_ai_package_request set state='SETTLED',settled_at=clock_timestamp() where operation_id=?::uuid",operation);
            for(var reference:resources.references(resource)) resources.change(resource,new ResourceReferenceService.Owner(reference.type(),reference.ownerId(),reference.operationId()),ResourceReferenceService.ReferenceState.RELEASED);
            return null;
        });
        var permit=store.tx(()->resources.reserve(resource,lease,UUID.randomUUID().toString()));store.tx(()->resources.begin(permit,lease));
        assertCode("SERVING_SET_NOT_READY",()->store.tx(()->serving.removeConfirmedAbsent(lease,target.identity())));
        store.tx(()-> {resources.confirmAbsent(permit,lease);return null;});long prior=snapshot().epoch();Snapshot removed=store.tx(()->serving.removeConfirmedAbsent(lease,target.identity()));
        assertEquals(prior+1,removed.epoch());assertEquals("REMOVED",removed.members().stream().filter(m->m.target().equals(target)).findFirst().orElseThrow().state());
        assertEquals(removed,store.tx(()->serving.removeConfirmedAbsent(lease,target.identity())));
    }
    @Test void lateEpochHistoryFailureRollsBackWholeStagingAdmissionAndAllNewProcessOwnership() {
        enterServing();Release next=publish();long priorEpoch=snapshot().epoch(),priorResources=jdbc.queryForObject("select count(*) from enterprise_ai_deployment_resource",Long.class);
        jdbc.execute("create function reject_later_epoch() returns trigger language plpgsql as $$ begin if jsonb_array_length(new.members)>2 then raise exception 'injected'; end if; return new; end $$");
        jdbc.execute("create trigger reject_later_epoch before insert on enterprise_ai_serving_set_history for each row execute function reject_later_epoch()");
        try{assertThrows(DataAccessException.class,()->store.tx(()->serving.stage(lease,next.id(),List.of(target("a","node-a"),target("b","node-b")))));}
        finally{jdbc.execute("drop trigger reject_later_epoch on enterprise_ai_serving_set_history");jdbc.execute("drop function reject_later_epoch()");}
        assertEquals(priorEpoch,snapshot().epoch());assertEquals(2,snapshot().members().size());assertEquals(priorResources,jdbc.queryForObject("select count(*) from enterprise_ai_deployment_resource",Long.class));
        assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_ai_deployment_target_plan",Long.class));assertEquals(2,snapshot().receivers().size());assertCode("DEPLOYMENT_DESIRED_CHANGED",this::readyProof);
    }
    @Test void cancellationStopsNewReplicaAdmissionSwitchAndReadinessButAllowsIsolationForCleanup() {
        readyNodes();Release next=publish();long epoch=snapshot().epoch(),resourceCount=jdbc.queryForObject("select count(*) from enterprise_ai_deployment_resource",Long.class);
        jdbc.update("update enterprise_ai_operation set cancel_requested=true where id=?::uuid",operation);
        assertCode("DEPLOYMENT_OPERATION_NOT_APPLICABLE",()->store.tx(()->serving.stage(lease,next.id(),List.of(target("a","node-a"),target("b","node-b")))));
        assertCode("DEPLOYMENT_OPERATION_NOT_APPLICABLE",()->switchTargets());assertCode("DEPLOYMENT_OPERATION_NOT_APPLICABLE",this::readyProof);
        assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_serving_member set state='SERVING'"));assertEquals(epoch,snapshot().epoch());
        assertEquals(resourceCount,jdbc.queryForObject("select count(*) from enterprise_ai_deployment_resource",Long.class));assertTrue(snapshot().receivers().isEmpty());
        assertEquals("DRAINING",store.tx(()->serving.isolate(lease,targets.getFirst().identity())).members().getFirst().state());
    }

    private Snapshot snapshot() {return store.tx(()->serving.snapshot("business"));}
    private ReadyProof readyProof() {return store.tx(()->serving.requireReady(lease,release.id()));}
    private Snapshot switchTargets() {
        var verified=verifier.verify(proxyEvidence(targets.stream().map(Target::identity).sorted().toList(),ObservedState.READY));
        return store.tx(()-> {serving.observe(lease,verified);return serving.switchReceivers(lease,release.id(),verified);});
    }
    private void enterServing() {readyNodes();switchTargets();readyNodes();proxy(snapshot().receivers(),ObservedState.READY);assertNotNull(readyProof());}
    private void readyNodes() {targets.forEach(target->assertTrue(node(target,ObservedState.READY).qualified()));}
    private Receipt node(Target target,ObservedState state) {return record(sign(target.keyId(),payload(target,state)));}
    private NodeEvidence payload(Target target,ObservedState state) {return new NodeEvidence(stamp(),target.nodeId(),target.incarnation(),release.manifestDigest(),verifier.routeDigests(release.manifest()),state);}
    private Stamp stamp() {Instant now=clock();return stamp(now,now.plusSeconds(60));}
    private Stamp stamp(Instant from,Instant until) {return new Stamp(UUID.randomUUID().toString(),UUID.randomUUID().toString(),release.id(),"business",lease.stepId(),lease.workerId(),lease.fence(),snapshot().epoch(),from.toString(),until.toString());}
    private Instant clock() {return EnterpriseStore.instant(jdbc.queryForObject("select clock_timestamp()",java.sql.Timestamp.class));}
    private Receipt record(SignedNode signed) {var verified=verifier.verify(signed);return store.tx(()->serving.observe(lease,verified));}
    private SignedProxy proxyEvidence(List<NodeIdentity> receivers,ObservedState state) {var value=new ProxyEvidence(stamp(),proxyIncarnation,release.manifestDigest(),receivers,state);return new SignedProxy("proxy",value,signature("PROXY","proxy",value));}
    private Receipt proxy(List<NodeIdentity> receivers,ObservedState state) {var verified=verifier.verify(proxyEvidence(receivers,state));return store.tx(()->serving.observe(lease,verified));}
    private SignedNode sign(String id,NodeEvidence value) {return new SignedNode(id,value,signature("NODE",id,value));}
    private String signature(String kind,String id,Object value) {
        try{var signer=Signature.getInstance("Ed25519");signer.initSign(keys.get(id).getPrivate());signer.update(verifier.signingBytes(kind,id,value));return Base64.getEncoder().encodeToString(signer.sign());}
        catch(GeneralSecurityException failure){throw new IllegalStateException(failure);}
    }
    private Release publish() {Release plan=store.tx(()->packages.prepare(lease,UUID.randomUUID().toString()));return packages.publish(lease,plan.id());}
    private long count() {return jdbc.queryForObject("select count(*) from enterprise_ai_deployment_observation",Long.class);}
    private static Target target(String node,String keyId) {return new Target(node,UUID.randomUUID().toString(),keyId);}
    private static KeyPair key() throws GeneralSecurityException {return KeyPairGenerator.getInstance("Ed25519").generateKeyPair();}
    private static String material(int value) {byte[] bytes=new byte[32];Arrays.fill(bytes,(byte)value);return Base64.getEncoder().encodeToString(bytes);}
    private String operation() {
        String id=UUID.randomUUID().toString(),command=UUID.randomUUID().toString(),session=UUID.randomUUID().toString();
        store.tx(()-> {jdbc.update("insert into enterprise_command(command_id,actor_id,command_type,target,request_hash,result,command_hash_key_id,hash_algorithm,canonical_version) values(?,1,'AI_FIXTURE','100',repeat('a',64),'{}'::jsonb,'outer','HMAC_SHA256','COMMAND_JSON_V1')",command);
            jdbc.update("insert into enterprise_ai_origin_session(ref,token_fingerprint,actor_id,auth_version,expires_at,last_activity) values(?::uuid,?,1,1,now()+interval '1 hour',now())",session,UUID.randomUUID().toString().replace("-","")+"a".repeat(32));
            jdbc.update("insert into enterprise_ai_operation(id,origin_command_id,actor_id,actor_login,actor_auth_version,origin_session_ref,kind,target_type,target_id,phase,intent) values(?::uuid,?,1,'fixture.admin',1,?::uuid,'RESOURCE_CLEANUP','MODEL',100,'CLEANUP','{}'::jsonb)",id,command,session);return null;});return id;
    }
    private static void assertCode(String code,org.junit.jupiter.api.function.Executable action) {assertEquals(code,assertThrows(EnterpriseException.class,action).code());}
}
