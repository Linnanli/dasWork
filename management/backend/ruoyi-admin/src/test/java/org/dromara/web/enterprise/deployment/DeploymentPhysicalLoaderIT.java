package org.dromara.web.enterprise.deployment;

import cn.hutool.extra.spring.SpringUtil;
import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.command.CommandDigest;
import org.dromara.web.enterprise.credential.*;
import org.dromara.web.enterprise.integration.AiJson;
import org.dromara.web.enterprise.model.AiCatalogContracts.RevisionView;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.support.DefaultListableBeanFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.*;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.junit.jupiter.*;
import org.testcontainers.utility.MountableFile;
import tools.jackson.databind.json.JsonMapper;
import java.nio.file.*;
import java.security.*;
import java.time.*;
import java.util.*;
import java.util.concurrent.TimeUnit;
import static org.dromara.web.enterprise.deployment.DeploymentLeaseService.*;
import static org.dromara.web.enterprise.deployment.DeploymentPackageService.*;
import static org.dromara.web.enterprise.deployment.DeploymentEvidenceVerifier.*;
import static org.junit.jupiter.api.Assertions.*;

/** Real PG, fixed signed package, sealed synthetic credential and actual LiteLLM image on an isolated internal network. */
@Tag("integration") @Testcontainers
class DeploymentPhysicalLoaderIT {
    private static final String IMAGE="ghcr.io/berriai/litellm@sha256:3d88bd757134a00e8c00237b85a021ab1f6d54abb9c1df750f411dbe7256a500";
    private static final String PASSWORD=UUID.randomUUID().toString();
    private static final JsonMapper JSON=JsonMapper.builder().build();
    private static final Path DATABASE=Path.of("../../database/enterprise").toAbsolutePath().normalize();
    private static final DeploymentTestTls TLS=new DeploymentTestTls();
    @Container static final GenericContainer<?> postgres=new GenericContainer<>("postgres:17-alpine")
        .withEnv("POSTGRES_DB","physical_test").withEnv("POSTGRES_USER","physical_test").withEnv("POSTGRES_PASSWORD",PASSWORD).withExposedPorts(5432)
        .withCopyToContainer(MountableFile.forHostPath(DATABASE),"/opt/enterprise-database")
        .withCopyToContainer(MountableFile.forHostPath(DATABASE.resolve("bootstrap.sh")),"/docker-entrypoint-initdb.d/000-enterprise-bootstrap.sh")
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n",2));
    @TempDir Path temporary;
    private final AiJson json=new AiJson(JSON);
    private JdbcTemplate jdbc;private EnterpriseStore store;private DeploymentLeaseService leases;
    private DeploymentServiceIdentity identities;private DeploymentLoadAuthority authority;
    private ResourceReferenceService resources;private DeploymentPackageService packages;private DeploymentDeletionAuthority deletions;
    private SignedArtifactStore artifacts;private DeploymentEvidenceVerifier verifier;private EncryptedVolumeSecretStore vault;private ServingSetService serving;private KeyPair nodeKey,artifactKey,proxyKey;
    private Release release;private ServingSetService.Target target,second;private Lease lease;private String operation;
    private Path root,docker;private String network,networkOwner;
    @BeforeAll static void context(){var beans=new DefaultListableBeanFactory();beans.registerSingleton("jsonMapper",JSON);new SpringUtil().postProcessBeanFactory(beans);}
    @AfterAll static void closeTls() throws Exception {TLS.close();}
    @BeforeEach void fixture() throws Exception {
        docker=docker();root=temporary.toRealPath().resolve("executor");networkOwner=UUID.randomUUID().toString();network="dw-physical-"+networkOwner;
        command("network","create","--internal","--label","daswork.physical-test="+networkOwner,network);
        var source=new DriverManagerDataSource("jdbc:postgresql://"+postgres.getHost()+":"+postgres.getMappedPort(5432)+"/physical_test","physical_test",PASSWORD);
        jdbc=new JdbcTemplate(source);store=new EnterpriseStore(jdbc,new DataSourceTransactionManager(source),new CommandDigest(JSON,"outer","outer:"+Base64.getEncoder().encodeToString(new byte[32])));
        jdbc.execute("truncate enterprise_ai_deployment_environment,enterprise_ai_deployment_service_identity,enterprise_ai_provider,enterprise_ai_origin_session,enterprise_command,enterprise_command_claim,enterprise_audit,sys_user_role,sys_user restart identity cascade");jdbc.update("update enterprise_ai_control_state set catalog_version=1 where instance_id=1");
        jdbc.update("insert into sys_user(user_id,user_name,nick_name,account_status) values(1,'fixture.admin','管理员','ACTIVE')");
        var metadata=new CredentialMetadataRepository(jdbc,json);leases=new DeploymentLeaseService(store,json);resources=new ResourceReferenceService(store,leases,metadata);identities=new DeploymentServiceIdentity(store);
        var artifact=key();nodeKey=key();var proxy=key();artifactKey=artifact;proxyKey=proxy;artifacts=new SignedArtifactStore(temporary.toRealPath().resolve("artifacts"),json,"release",artifact.getPrivate(),Map.of("release",artifact.getPublic()),Set.of("https://provider.test"));
        packages=new DeploymentPackageService(store,json,leases,resources,metadata,artifacts,Set.of("https://provider.test"));verifier=new DeploymentEvidenceVerifier(json,Map.of("node",nodeKey.getPublic()),Map.of("proxy",proxy.getPublic()));
        serving=new ServingSetService(store,json,leases,resources,packages,verifier);authority=new DeploymentLoadAuthority(store,json,identities,leases,packages,metadata,resources);operation=operation();
        deletions=new DeploymentDeletionAuthority(store,identities,leases,resources,packages,serving);
        store.tx(()-> {leases.register(new Environment("business",Purpose.BUSINESS,4,60,2));
            identities.register(new DeploymentServiceIdentity.Registration("worker-service","coordinator",pin(),Set.of("business")));
            jdbc.update("insert into enterprise_ai_provider(id,name,current_config_version) values(20,'fixture',1)");
            jdbc.update("insert into enterprise_ai_provider_config_revision(provider_id,revision,protocol_profile_id,endpoint) values(20,1,'OPENAI_CHAT_COMPLETIONS_V1','https://provider.test/v1')");return null;});
        vault=new EncryptedVolumeSecretStore(JSON,temporary.toRealPath().resolve("vault").toString(),"enc","enc:"+material(1),"fp","fp:"+material(2));
        String command=UUID.randomUUID().toString();var staged=vault.stage(new SecretVersionStore.Request(1,1,command,20,null,1,SecretVersionStore.Mutation.REPLACE,List.of(new SecretVersionStore.Field("apiKey",SecretVersionStore.Action.REPLACE,"synthetic-offline-loader-key"))));
        store.tx(()-> {metadata.register(staged);metadata.bind(command,operation);metadata.available(staged.secretRef(),operation);
            jdbc.update("insert into enterprise_ai_model(id,alias,display_name) values(100,'fixture','模型')");
            var revision=new RevisionView("100","1","20","1","1","deepseek-flash","deepseek-flash",List.of("TEXT"),8192L,128L,List.of("STREAMING","TOOLS","MULTI_TURN"),"a".repeat(64),List.of(),null);
            jdbc.update("insert into enterprise_ai_model_revision(model_id,revision,provider_id,provider_config_version,credential_version,config_digest,snapshot) values(100,1,20,1,1,?,?::jsonb)",revision.configDigest(),json.write(revision));packages.queue(operation,"business",new Mapping(100,1));return null;});
        Lease builder=store.tx(()->leases.claim("business",operation,"java-builder",UUID.randomUUID().toString()).orElseThrow());
        Release plan=store.tx(()->packages.prepare(builder,UUID.randomUUID().toString()));release=packages.publish(builder,plan.id());target=new ServingSetService.Target("node-1",UUID.randomUUID().toString(),"node");second=new ServingSetService.Target("node-2",UUID.randomUUID().toString(),"node");
        store.tx(()-> {serving.registerProxy(builder,UUID.randomUUID().toString(),"proxy");serving.stage(builder,release.id(),List.of(target,second));leases.release(builder);return null;});
        claim();
    }
    @Test void oneActualReplicaExitSupersedesReadyEvidenceAndCannotAdvanceTheWholeReceivingSet() throws Exception {
        var loader=loader();var first=awaitReady(loader,grant());renew();assertTrue(observe(first).qualified());
        var secondGrant=authority.authorize(identities.authenticate(TLS.certificate("worker")),lease.id(),lease.fence(),release.id(),second);
        var other=awaitReady(loader,secondGrant);renew();assertTrue(observe(other).qualified());
        assertEquals("true",command("inspect","--format","{{.State.Running}}",first.containerId()).strip());
        String started=command("inspect","--format","{{.State.StartedAt}}",other.containerId());command("stop","--time","2",other.containerId());
        var exited=loader().load(secondGrant);assertFalse(exited.ready());assertEquals(other.containerId(),exited.containerId());
        assertEquals("exited",command("inspect","--format","{{.State.Status}}",other.containerId()).strip());assertEquals(started,command("inspect","--format","{{.State.StartedAt}}",other.containerId()));
        var receipt=observe(exited);assertTrue(receipt.applied());assertFalse(receipt.qualified());assertEquals("STATE_UNREADY",receipt.reason());
        assertEquals("SERVING_SET_NOT_READY",assertThrows(EnterpriseException.class,()->store.tx(()->serving.switchReceivers(lease,release.id(),null))).code());
        var snapshot=store.tx(()->serving.snapshot("business"));assertTrue(snapshot.receivers().isEmpty());assertEquals(2,snapshot.members().size());assertTrue(snapshot.members().stream().allMatch(m->m.state().equals("QUARANTINED")));
        assertTrue(loader().load(grant()).ready());assertFalse(jdbc.queryForObject("select enabled from enterprise_ai_model where id=100",Boolean.class));assertNull(jdbc.queryForObject("select active_revision from enterprise_ai_model where id=100",Long.class));
    }
    private void renew(){lease=store.tx(()->leases.renew(lease));}
    private ServingSetService.Receipt observe(DockerPackageLoader.LoadedNode fact) throws Exception {
        var snapshot=store.tx(()->serving.snapshot("business"));Instant now=EnterpriseStore.instant(jdbc.queryForObject("select clock_timestamp()",java.sql.Timestamp.class));
        var stamp=new Stamp(UUID.randomUUID().toString(),UUID.randomUUID().toString(),release.id(),"business",lease.stepId(),lease.workerId(),lease.fence(),snapshot.epoch(),now.toString(),now.plusSeconds(60).toString());
        var payload=new NodeEvidence(stamp,fact.nodeId(),fact.incarnation(),fact.manifestDigest(),fact.routeDigests(),fact.ready()?ObservedState.READY:ObservedState.UNKNOWN);
        var signer=Signature.getInstance("Ed25519");signer.initSign(nodeKey.getPrivate());signer.update(verifier.signingBytes("NODE","node",payload));
        var verified=verifier.verify(new SignedNode("node",payload,Base64.getEncoder().encodeToString(signer.sign())));return store.tx(()->serving.observe(lease,verified));
    }
    @Test void lostCreateAndStartRepliesReconcileActualContainerWithoutRepeatingEitherEffect() throws Exception {
        var grant=grant();var interrupted=new DockerPackageLoader(root,faultCommand(false),IMAGE,network,json,artifacts,verifier,vault);
        assertEquals("DEPLOYMENT_EXECUTOR_UNKNOWN",assertThrows(EnterpriseException.class,()->interrupted.load(grant)).code());
        assertTrue(Files.exists(root.resolve(target.incarnation()).resolve("create.intent")));assertFalse(Files.exists(root.resolve(target.incarnation()).resolve("create.confirmed")));
        assertEquals("DEPLOYMENT_EXECUTOR_UNKNOWN",assertThrows(EnterpriseException.class,()->interrupted.load(grant)).code());
        assertTrue(Files.exists(root.resolve(target.incarnation()).resolve("create.confirmed")));assertFalse(Files.exists(root.resolve(target.incarnation()).resolve("start.confirmed")));
        String owner=Files.readString(root.resolve(".identity")).strip();String id=command("container","ls","-aq","--filter","label=daswork.executor="+owner).strip();assertTrue(id.matches("[0-9a-f]{12,64}"));
        String started=command("inspect","--format","{{.State.StartedAt}}",id);var recovered=awaitReady(loader(),grant);assertEquals(started,command("inspect","--format","{{.State.StartedAt}}",recovered.containerId()));
        assertTrue(Files.exists(root.resolve(target.incarnation()).resolve("start.confirmed")));assertEquals(1,command("container","ls","-aq","--filter","label=daswork.executor="+owner).lines().count());
    }
    @Test void unknownAcceptedCreateWithNoVisibleContainerBlocksRetryAndOtherReplicaEffects() throws Exception {
        var grant=grant();var interrupted=new DockerPackageLoader(root,faultCommand(true),IMAGE,network,json,artifacts,verifier,vault);
        assertEquals("DEPLOYMENT_EXECUTOR_UNKNOWN",assertThrows(EnterpriseException.class,()->interrupted.load(grant)).code());
        assertEquals("DEPLOYMENT_EXECUTOR_UNKNOWN",assertThrows(EnterpriseException.class,()->loader().load(grant)).code());
        var other=authority.authorize(identities.authenticate(TLS.certificate("worker")),lease.id(),lease.fence(),release.id(),second);
        assertEquals("DEPLOYMENT_EXECUTOR_UNKNOWN",assertThrows(EnterpriseException.class,()->loader().load(other)).code());
        String owner=Files.readString(root.resolve(".identity")).strip();assertTrue(command("container","ls","-aq","--filter","label=daswork.executor="+owner).isBlank());
        assertTrue(Files.exists(root.resolve(target.incarnation()).resolve("create.intent")));assertFalse(Files.exists(root.resolve(second.incarnation())));
    }
    @ParameterizedTest @ValueSource(strings={"create","start"})
    void killedHostJvmRecoversTheOriginalActualDockerEffectWithoutRepeatingIt(String phase) throws Exception {
        var original=lease;var oldGrant=grant();var host=heldHost(phase,false);List<ProcessHandle> descendants=List.of();
        try {
            descendants=killHostAtMarker(host);
            Path node=root.resolve(target.incarnation());String intent=Files.readString(node.resolve("create.intent"));
            String originalId=ownedContainer();assertTrue(originalId.matches("[0-9a-f]{64}"));
            String started=command("inspect","--format","{{.State.StartedAt}}",originalId);
            assertFalse(Files.exists(node.resolve(phase+".confirmed")));
            assertFalse(Files.exists(host.result()));
            store.tx(()-> {leases.release(original);return null;});claim();assertTrue(lease.fence()>original.fence());
            var recovery=tracingLoader(host.trace());
            assertEquals("DEPLOYMENT_FENCE_STALE",assertThrows(EnterpriseException.class,()->recovery.load(oldGrant)).code());
            var loaded=awaitReady(recovery,grant());assertEquals(originalId,loaded.containerId());
            if(phase.equals("start"))assertEquals(started,command("inspect","--format","{{.State.StartedAt}}",originalId));
            String recoveredStart=command("inspect","--format","{{.State.StartedAt}}",originalId);
            releaseHostCommand(host);
            assertEquals(intent,Files.readString(node.resolve("create.intent")));
            assertFalse(Files.exists(host.result()),"A dead host cannot adopt the late command reply");
            assertEquals(originalId,awaitReady(recovery,grant()).containerId());
            assertEquals(recoveredStart,command("inspect","--format","{{.State.StartedAt}}",originalId));
            assertEquals(List.of("create","start"),Files.readAllLines(host.actions()));
            recordHostProof("host-"+phase+"-receipt-crash",host,original,originalId,true);
        } finally {finishHost(host,descendants);}
    }
    @Test void lateOriginalCliCreateAfterHostDeathAndRealLeaseExpiryCannotBecomeFalseAbsenceOrAnotherCreate() throws Exception {
        var original=lease;var oldGrant=grant();var host=heldHost("create",true);List<ProcessHandle> descendants=List.of();
        try {
            descendants=killHostAtMarker(host);Path node=root.resolve(target.incarnation());
            assertTrue(Files.exists(node.resolve("create.intent")));assertFalse(Files.exists(node.resolve("create.confirmed")));
            assertTrue(ownedContainer().isBlank());assertTrue(Files.readAllLines(host.actions()).isEmpty());
            Instant deadline=Instant.now().plusSeconds(75);
            while(!Boolean.TRUE.equals(jdbc.queryForObject("select lease_until<=clock_timestamp() from enterprise_ai_deployment_claim where id=?::uuid",Boolean.class,original.id()))
                && Instant.now().isBefore(deadline))Thread.sleep(250);
            assertTrue(jdbc.queryForObject("select lease_until<=clock_timestamp() from enterprise_ai_deployment_claim where id=?::uuid",Boolean.class,original.id()),"Expiry must use the real PG clock");
            claim();assertTrue(lease.fence()>original.fence());
            assertEquals("EXPIRED",jdbc.queryForObject("select state from enterprise_ai_deployment_claim where id=?::uuid",String.class,original.id()));
            var recovery=tracingLoader(host.trace());
            assertEquals("DEPLOYMENT_FENCE_STALE",assertThrows(EnterpriseException.class,()->recovery.load(oldGrant)).code());
            assertEquals("DEPLOYMENT_EXECUTOR_UNKNOWN",assertThrows(EnterpriseException.class,()->recovery.load(grant())).code());
            var other=authority.authorize(identities.authenticate(TLS.certificate("worker")),lease.id(),lease.fence(),release.id(),second);
            assertEquals("DEPLOYMENT_EXECUTOR_UNKNOWN",assertThrows(EnterpriseException.class,()->recovery.load(other)).code());
            assertFalse(Files.exists(root.resolve(second.incarnation())));assertTrue(Files.readAllLines(host.actions()).isEmpty());
            assertEquals("PRESENT",resourceState("enterprise_ai_deployment_resource"));
            assertTrue(jdbc.queryForObject("select count(*) from enterprise_ai_resource_reference where environment_id='business' and resource_id=? and incarnation=?::uuid and state<>'RELEASED'",Long.class,"process:"+target.nodeId(),target.incarnation())>0);
            String intent=Files.readString(node.resolve("create.intent"));releaseHostCommand(host);
            String lateId=ownedContainer();assertTrue(lateId.matches("[0-9a-f]{64}"));
            assertFalse(Files.exists(node.resolve("create.confirmed")));assertFalse(Files.exists(host.result()));
            var loaded=awaitReady(recovery,grant());assertEquals(lateId,loaded.containerId());
            assertEquals(intent,Files.readString(node.resolve("create.intent")));
            assertEquals(List.of("create","start"),Files.readAllLines(host.actions()));
            recordHostProof("host-late-cli-create-expired-lease",host,original,lateId,false);
        } finally {finishHost(host,descendants);}
    }
    private record HeldHost(Process process,Path marker,Path release,Path completed,Path result,Path trace,Path actions) { }
    private HeldHost heldHost(String phase,boolean beforeEffect) throws Exception {
        Path folder=temporary.toRealPath().resolve("host-crash");Files.createDirectory(folder,java.nio.file.attribute.PosixFilePermissions.asFileAttribute(java.nio.file.attribute.PosixFilePermissions.fromString("rwx------")));
        Path marker=folder.resolve("command-held"),releaseFile=folder.resolve("command-release"),completed=folder.resolve("command-completed"),result=folder.resolve("host-result.json"),trace=folder.resolve("docker-trace"),actions=folder.resolve("actions");
        Files.createFile(actions,java.nio.file.attribute.PosixFilePermissions.asFileAttribute(java.nio.file.attribute.PosixFilePermissions.fromString("rw-------")));
        Files.writeString(trace,"#!/bin/sh\numask 077\ncase \"$1\" in create|start) printf '%s\\n' \"$1\" >> "+quote(actions)+" ;; esac\nexec "+quote(docker.toRealPath())+" \"$@\"\n");
        Files.setPosixFilePermissions(trace,java.nio.file.attribute.PosixFilePermissions.fromString("rwx------"));
        String hold="printf '%s\\n' \"$$\" > "+quote(marker)+"\nwhile [ ! -f "+quote(releaseFile)+" ]; do sleep 0.1; done\n";
        Path held=folder.resolve("docker-held"),reply=folder.resolve("command-reply");
        Files.writeString(held,"#!/bin/sh\numask 077\nif [ \"$1\" = "+phase+" ]; then\n"+(beforeEffect?hold:"")+quote(trace)+" \"$@\" > "+quote(reply)+"\nrc=$?\nif [ \"$rc\" != 0 ]; then exit \"$rc\"; fi\n"+(beforeEffect?"":hold)+"printf DONE > "+quote(completed)+"\ncat "+quote(reply)+"\nexit 0\nfi\nexec "+quote(trace)+" \"$@\"\n");
        Files.setPosixFilePermissions(held,java.nio.file.attribute.PosixFilePermissions.fromString("rwx------"));
        var config=new DeploymentHostExecutorFixture.Configuration("jdbc:postgresql://"+postgres.getHost()+":"+postgres.getMappedPort(5432)+"/physical_test",PASSWORD,root.toString(),held.toString(),network,
            temporary.toRealPath().resolve("artifacts").toString(),temporary.toRealPath().resolve("vault").toString(),Base64.getEncoder().encodeToString(artifactKey.getPublic().getEncoded()),
            Base64.getEncoder().encodeToString(nodeKey.getPublic().getEncoded()),Base64.getEncoder().encodeToString(proxyKey.getPublic().getEncoded()),Base64.getEncoder().encodeToString(TLS.certificate("worker").getEncoded()),lease.id(),lease.fence(),release.id(),target,result.toString());
        Path file=folder.resolve("fixture.json");Files.writeString(file,json.write(config));Files.setPosixFilePermissions(file,java.nio.file.attribute.PosixFilePermissions.fromString("rw-------"));
        var child=new ProcessBuilder(Path.of(System.getProperty("java.home"),"bin/java").toString(),"-cp",System.getProperty("surefire.test.class.path",System.getProperty("java.class.path")),DeploymentHostExecutorFixture.class.getName(),file.toString())
            .redirectErrorStream(true).redirectOutput(folder.resolve("child.log").toFile()).start();
        return new HeldHost(child,marker,releaseFile,completed,result,trace,actions);
    }
    private List<ProcessHandle> killHostAtMarker(HeldHost host) throws Exception {
        Instant until=Instant.now().plusSeconds(35);
        while(!Files.exists(host.marker()) && host.process().isAlive() && Instant.now().isBefore(until))Thread.sleep(100);
        assertTrue(Files.exists(host.marker()),"Actual host JVM did not reach the held Docker CLI boundary");assertTrue(host.process().isAlive());
        long cli=Long.parseLong(Files.readString(host.marker()).strip());var descendants=host.process().descendants().toList();
        assertTrue(descendants.stream().anyMatch(p->p.pid()==cli),"Held command must be the actual host's descendant");
        host.process().destroyForcibly();assertTrue(host.process().waitFor(10,TimeUnit.SECONDS));assertFalse(host.process().isAlive());
        return descendants;
    }
    private void releaseHostCommand(HeldHost host) throws Exception {
        if(!Files.exists(host.release()))Files.writeString(host.release(),"RELEASE");
        Instant until=Instant.now().plusSeconds(30);while(!Files.exists(host.completed()) && Instant.now().isBefore(until))Thread.sleep(100);
        assertTrue(Files.exists(host.completed()),"Original real Docker command must finish before teardown");
    }
    private void finishHost(HeldHost host,List<ProcessHandle> descendants) throws Exception {
        try {releaseHostCommand(host);}finally {
            for(var child:descendants)if(child.isAlive())child.destroyForcibly();
            if(host.process().isAlive()){host.process().destroyForcibly();assertTrue(host.process().waitFor(10,TimeUnit.SECONDS));}
        }
    }
    private DockerPackageLoader tracingLoader(Path trace){return new DockerPackageLoader(root,trace,IMAGE,network,json,artifacts,verifier,vault);}
    private String ownedContainer() throws Exception {return command("container","ls","-aq","--no-trunc","--filter","label=daswork.executor="+Files.readString(root.resolve(".identity")).strip()).strip();}
    private static String quote(Path path){return "'"+path.toString().replace("'","'\\''")+"'";}
    private void recordHostProof(String name,HeldHost host,Lease original,String container,boolean replyWasHeld) throws Exception {
        String directory=System.getProperty("deployment.test.evidence");if(directory==null)return;Path folder=Path.of(directory);Files.createDirectories(folder);
        var proof=new LinkedHashMap<String,Object>();proof.put("hostJvmPid",host.process().pid());proof.put("hostJvmKilled",!host.process().isAlive());proof.put("originalLeaseId",original.id());proof.put("originalFence",original.fence());proof.put("recoveryLeaseId",lease.id());proof.put("recoveryFence",lease.fence());proof.put("originalContainerId",container);proof.put("actualDockerActions",Files.readAllLines(host.actions()));proof.put("actualDaemonReplyHeld",replyWasHeld);proof.put("pendingBeforeForwardIsDaemonAcceptanceEvidence",false);proof.put("sourceAuthenticationScope","internal test certificate/actual PG authority; not runtime attestation");proof.put("paidCalls",0);proof.put("costCny","0.00");
        Files.writeString(folder.resolve(name+".json"),json.write(proof)+"\n");
    }
    /** Controlled command boundary faults; successful branches still execute the actual fixed Docker image. */
    private Path faultCommand(boolean beforeCreate) throws Exception {
        Path path=temporary.toRealPath().resolve("docker-command-fault");String executable="'"+docker.toRealPath().toString().replace("'","'\\''")+"'";
        String script="#!/bin/sh\n"+(beforeCreate?"if [ \"$1\" = create ]; then exit 71; fi\n":"")+executable+" \"$@\"\nresult=$?\n"+
            (beforeCreate?"":"if [ \"$result\" = 0 ]; then case \"$1\" in create|start) exit 71 ;; esac; fi\n")+"exit \"$result\"\n";
        Files.writeString(path,script);Files.setPosixFilePermissions(path,java.nio.file.attribute.PosixFilePermissions.fromString("rwx------"));return path;
    }
    @AfterEach void removeOnlyOwnedTestContainers() throws Exception {
        if(root!=null && Files.exists(root.resolve(".identity"))) {
            String owner=Files.readString(root.resolve(".identity")).strip();assertEquals(owner,UUID.fromString(owner).toString());
            String found=command("container","ls","-aq","--filter","label=daswork.executor="+owner);
            for(String id:found.lines().toList()) {
                assertTrue(id.matches("[0-9a-f]{12,64}"));assertEquals(owner,command("inspect","--format","{{index .Config.Labels \"daswork.executor\"}}",id).strip());
                command("rm","--force",id);
            }
        }
        if(network!=null){assertEquals(networkOwner,command("network","inspect","--format","{{index .Labels \"daswork.physical-test\"}}",network).strip());command("network","rm",network);}
    }
    @Test void actualFixedPackageLoadsAndRestartResumesOriginalContainerWhileOldFenceAndCancelAreRejected() throws Exception {
        var grant=grant();var loader=loader();var loaded=awaitReady(loader,grant);
        assertEquals(target.nodeId(),loaded.nodeId());assertEquals(target.incarnation(),loaded.incarnation());assertEquals(release.manifestDigest(),loaded.manifestDigest());assertEquals(verifier.routeDigests(release.manifest()),loaded.routeDigests());
        assertEquals("1.104.2",command("exec",loaded.containerId(),"python","-c","import importlib.metadata; print(importlib.metadata.version('litellm'))").strip());
        assertEquals(network,command("inspect","--format","{{.HostConfig.NetworkMode}}",loaded.containerId()).strip());assertEquals("true",command("network","inspect","--format","{{.Internal}}",network).strip());
        String started=command("inspect","--format","{{.State.StartedAt}}",loaded.containerId());
        var resumed=loader().load(grant);assertTrue(resumed.ready());assertEquals(loaded.containerId(),resumed.containerId());assertEquals(started,command("inspect","--format","{{.State.StartedAt}}",resumed.containerId()));
        Lease old=lease;store.tx(()-> {leases.release(old);return null;});claim();assertTrue(lease.fence()>old.fence());
        assertEquals("DEPLOYMENT_FENCE_STALE",assertThrows(EnterpriseException.class,()->loader().load(grant)).code());
        var takeover=loader().load(grant());assertTrue(takeover.ready());assertEquals(loaded.containerId(),takeover.containerId());assertEquals(started,command("inspect","--format","{{.State.StartedAt}}",takeover.containerId()));
        assertEquals(Long.toString(lease.fence()),Files.readString(root.resolve("business.fence")));
        var cancelled=grant();jdbc.update("update enterprise_ai_operation set cancel_requested=true where id=?::uuid",operation);
        assertEquals("DEPLOYMENT_OPERATION_NOT_APPLICABLE",assertThrows(EnterpriseException.class,()->loader().load(cancelled)).code());
        assertEquals(started,command("inspect","--format","{{.State.StartedAt}}",loaded.containerId()));
        assertFalse(jdbc.queryForObject("select enabled from enterprise_ai_model where id=100",Boolean.class));assertNull(jdbc.queryForObject("select active_revision from enterprise_ai_model where id=100",Long.class));
    }
    @Test void businessDeletionRemovesOnlyTheStoppedExactIncarnationAndConfirmsItsAbsenceBeforeReleasingSecrets() throws Exception {
        var loader=loader();var loaded=awaitReady(loader,grant());renew();
        assertEquals("DEPLOYMENT_DELETE_TARGET_DENIED",assertThrows(EnterpriseException.class,()->deletion(UUID.randomUUID().toString())).code());
        drain();String step=UUID.randomUUID().toString();
        var grant=deletion(step);
        assertEquals("DEPLOYMENT_PROCESS_NOT_DRAINED",assertThrows(EnterpriseException.class,()->loader.delete(grant)).code());
        assertEquals("running",command("inspect","--format","{{.State.Status}}",loaded.containerId()).strip());
        assertEquals("RESERVED",resourceState("enterprise_ai_resource_cleanup_claim"));
        command("stop","--time","10",loaded.containerId());renew();
        var result=loader.delete(deletion(step));assertEquals("CONFIRMED",result.state());assertEquals(loaded.containerId(),result.containerId());
        assertEquals("",command("container","ls","-a","--no-trunc","--filter","id="+loaded.containerId(),"--format","{{.ID}}").strip());
        assertEquals("DELETED",resourceState("enterprise_ai_deployment_resource"));assertEquals("CONFIRMED",resourceState("enterprise_ai_resource_cleanup_claim"));
        assertFalse(Files.exists(root.resolve(target.incarnation()).resolve("secrets.env")));assertFalse(Files.exists(root.resolve(target.incarnation()).resolve("master.key")));
        assertEquals("REMOVED",jdbc.queryForObject("select state from enterprise_ai_serving_member where node_id=? and incarnation=?::uuid",String.class,target.nodeId(),target.incarnation()));
        assertEquals(0L,jdbc.queryForObject("select count(*) from enterprise_ai_resource_secret b join enterprise_ai_secret_reference f on f.reference_kind=b.reference_kind and f.owner_id=b.secret_owner_id and f.provider_id=b.provider_id and f.credential_version=b.credential_version where b.incarnation=?::uuid and f.state<>'RELEASED'",Long.class,target.incarnation()));
        assertEquals(result,loader().delete(deletion(step)));assertFalse(jdbc.queryForObject("select enabled from enterprise_ai_model where id=100",Boolean.class));
        Lease old=lease;store.tx(()-> {leases.release(old);return null;});claim();assertEquals(result,loader().delete(deletion(step)));
    }
    @Test void wrongExecutorCannotDeleteAndUnresolvedCreateNeverProvesAbsence() throws Exception {
        var loaded=awaitReady(loader(),grant());renew();
        var wrong=new DockerPackageLoader(temporary.toRealPath().resolve("wrong-executor"),docker,IMAGE,network,json,artifacts,verifier,vault);
        assertEquals("DEPLOYMENT_EXECUTOR_IDENTITY_DENIED",assertThrows(EnterpriseException.class,()->wrong.load(grant())).code());
        assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update("update enterprise_ai_resource_executor set executor_id=?::uuid where incarnation=?::uuid",UUID.randomUUID().toString(),target.incarnation()));
        drain();String step=UUID.randomUUID().toString();var grant=deletion(step);
        assertEquals("DEPLOYMENT_EXECUTOR_IDENTITY_DENIED",assertThrows(EnterpriseException.class,()->wrong.delete(grant)).code());
        command("stop","--time","10",loaded.containerId());Files.delete(root.resolve(target.incarnation()).resolve("create.confirmed"));
        command("rm",loaded.containerId());
        assertEquals("DEPLOYMENT_EXECUTOR_UNKNOWN",assertThrows(EnterpriseException.class,()->loader().delete(grant)).code());
        assertEquals("PRESENT",resourceState("enterprise_ai_deployment_resource"));assertEquals("RESERVED",resourceState("enterprise_ai_resource_cleanup_claim"));
        assertTrue(jdbc.queryForObject("select exists(select 1 from enterprise_ai_secret_reference where reference_kind='DEPLOYMENT' and state<>'RELEASED')",Boolean.class));
    }
    @Test void changedCatalogInvalidatesTheReservedDeleteBeforeAnyActualRemoval() throws Exception {
        var loaded=awaitReady(loader(),grant());renew();drain();String step=UUID.randomUUID().toString();var old=deletion(step);
        command("stop","--time","10",loaded.containerId());jdbc.update("update enterprise_ai_control_state set catalog_version=catalog_version+1 where instance_id=1");
        assertEquals("DEPLOYMENT_STEP_CONFLICT",assertThrows(EnterpriseException.class,()->loader().delete(old)).code());
        assertEquals("exited",command("inspect","--format","{{.State.Status}}",loaded.containerId()).strip());assertEquals("PRESENT",resourceState("enterprise_ai_deployment_resource"));
        assertEquals("CONFIRMED",loader().delete(deletion(UUID.randomUUID().toString())).state());
        assertEquals("SUPERSEDED",jdbc.queryForObject("select state from enterprise_ai_resource_cleanup_claim where step_id=?::uuid",String.class,step));
    }
    @Test void aQueuedReuseRevokesTheReservedPhysicalDeletionAndTheLateExecutorPreservesTheContainer() throws Exception {
        var loaded=awaitReady(loader(),grant());renew();drain();String step=UUID.randomUUID().toString();var old=deletion(step);
        String takeover=operation();store.tx(()-> {packages.queue(takeover,"business",new Mapping(100,1));return null;});
        command("stop","--time","10",loaded.containerId());
        assertEquals("DEPLOYMENT_FENCE_STALE",assertThrows(EnterpriseException.class,()->loader().delete(old)).code());
        assertEquals("SKIPPED_REFERENCED",resourceState("enterprise_ai_resource_cleanup_claim"));assertEquals("PRESENT",resourceState("enterprise_ai_deployment_resource"));
        assertEquals(takeover,jdbc.queryForObject("select takeover_operation_id::text from enterprise_ai_resource_cleanup_claim where step_id=?::uuid",String.class,step));
        assertEquals("exited",command("inspect","--format","{{.State.Status}}",loaded.containerId()).strip());assertFalse(Files.exists(root.resolve(target.incarnation()).resolve("delete.intent.json")));
    }
    @Test void lostActualRemoveReceiptKeepsSecretsUntilFencedRecoveryAndPreservesTheSameLogicalNodesReplacement() throws Exception {
        var originalTarget=target;var loaded=awaitReady(loader(),grant());renew();drain();String step=UUID.randomUUID().toString();var oldGrant=deletion(step);
        command("stop","--time","10",loaded.containerId());
        Path wrapper=temporary.resolve("remove-receipt-loss.sh");String executable="'"+docker.toString().replace("'","'\"'\"'")+"'";
        Files.writeString(wrapper,"#!/bin/sh\nif [ \"$1\" = rm ]; then\n  "+executable+" \"$@\" >/dev/null || exit $?\n  exit 42\nfi\nexec "+executable+" \"$@\"\n");
        Files.setPosixFilePermissions(wrapper,java.nio.file.attribute.PosixFilePermissions.fromString("rwx------"));
        var losing=new DockerPackageLoader(root,wrapper,IMAGE,network,json,artifacts,verifier,vault);
        assertEquals("DEPLOYMENT_EXECUTOR_UNKNOWN",assertThrows(EnterpriseException.class,()->losing.delete(oldGrant)).code());
        assertEquals("UNKNOWN",resourceState("enterprise_ai_resource_cleanup_claim"));assertEquals("DELETING",resourceState("enterprise_ai_deployment_resource"));
        assertFalse(Files.exists(root.resolve(target.incarnation()).resolve("delete.absent.json")));
        assertTrue(Files.exists(root.resolve(target.incarnation()).resolve("secrets.env")));
        String originalIntent=Files.readString(root.resolve(target.incarnation()).resolve("delete.intent.json"));
        assertEquals(lease.fence(),((Number)json.read(originalIntent,Map.class).get("fence")).longValue());
        assertTrue(jdbc.queryForObject("select exists(select 1 from enterprise_ai_resource_secret b join enterprise_ai_secret_reference f on f.owner_id=b.secret_owner_id and f.reference_kind=b.reference_kind and f.provider_id=b.provider_id and f.credential_version=b.credential_version where b.incarnation=?::uuid and f.state<>'RELEASED')",Boolean.class,target.incarnation()));
        Lease previous=lease;store.tx(()-> {leases.release(previous);return null;});claim();assertTrue(lease.fence()>previous.fence());
        assertEquals("DEPLOYMENT_FENCE_STALE",assertThrows(EnterpriseException.class,()->loader().delete(oldGrant)).code());
        Release next=store.tx(()->packages.prepare(lease,UUID.randomUUID().toString()));next=packages.publish(lease,next.id());
        var replacement=new ServingSetService.Target(target.nodeId(),UUID.randomUUID().toString(),target.keyId());
        var replacementOther=new ServingSetService.Target(second.nodeId(),UUID.randomUUID().toString(),second.keyId());String nextId=next.id();
        store.tx(()->serving.stage(lease,nextId,List.of(replacement,replacementOther)));
        var replacementGrant=authority.authorize(identities.authenticate(TLS.certificate("worker")),lease.id(),lease.fence(),next.id(),replacement);
        var replacementActual=awaitReady(loader(),replacementGrant);renew();String started=command("inspect","--format","{{.State.StartedAt}}",replacementActual.containerId());
        assertEquals("CONFIRMED",loader().delete(deletion(step)).state());
        assertEquals(originalIntent,Files.readString(root.resolve(target.incarnation()).resolve("delete.intent.json")));
        assertFalse(Files.exists(root.resolve(target.incarnation()).resolve("secrets.env")));
        assertEquals("running",command("inspect","--format","{{.State.Status}}",replacementActual.containerId()).strip());
        assertEquals(started,command("inspect","--format","{{.State.StartedAt}}",replacementActual.containerId()));
        assertEquals("REMOVED",jdbc.queryForObject("select state from enterprise_ai_serving_member where incarnation=?::uuid",String.class,originalTarget.incarnation()));
        assertEquals(1L,jdbc.queryForObject("select count(*) from enterprise_ai_deployment_event where event_type='CLEANUP_CONFIRMED' and details->>'cleanupId'=?",Long.class,oldGrant.permit().id()));
        assertEquals("PRESENT",jdbc.queryForObject("select state from enterprise_ai_deployment_resource where incarnation=?::uuid",String.class,replacement.incarnation()));
    }
    private DeploymentDeletionAuthority.Grant deletion(String step) throws Exception {return deletions.authorize(identities.authenticate(TLS.certificate("worker")),lease.id(),lease.fence(),ServingSetService.process("business",target.identity()),step);}
    private String resourceState(String table) {return jdbc.queryForObject("select state from "+table+" where environment_id='business' and resource_id=? and incarnation=?::uuid",String.class,"process:"+target.nodeId(),target.incarnation());}
    private void drain() {store.tx(()-> {serving.isolate(lease,target.identity());
        jdbc.update("update enterprise_ai_package_request set state='SETTLED',settled_at=clock_timestamp() where operation_id=?::uuid",operation);
        var resource=ServingSetService.process("business",target.identity());for(var reference:resources.references(resource))
            resources.change(resource,new ResourceReferenceService.Owner(reference.type(),reference.ownerId(),reference.operationId()),ResourceReferenceService.ReferenceState.RELEASED);
        return null;});}
    private DockerPackageLoader.LoadedNode awaitReady(DockerPackageLoader loader,DeploymentLoadAuthority.Grant grant) throws Exception {
        Instant until=Instant.now().plusSeconds(45);DockerPackageLoader.LoadedNode value;
        do {value=loader.load(grant);if(value.ready())return value;Thread.sleep(1500);}while(Instant.now().isBefore(until));
        String state=command("inspect","--format","{{.State.Status}} exit={{.State.ExitCode}}",value.containerId()).strip();
        System.out.println("Physical fixture state: "+state);
        if(state.startsWith("running"))System.out.println("Physical fixture safe projection: "+command("exec",value.containerId(),"python","-c","""
            import json, os, urllib.request, importlib.metadata
            try:
                request=urllib.request.Request('http://127.0.0.1:4000/v1/model/info',headers={'Authorization':'Bearer '+os.environ['DW_MASTER_KEY']})
                with urllib.request.urlopen(request,timeout=2) as response: rows=json.loads(response.read(4194304))['data']
                print(json.dumps({'version':importlib.metadata.version('litellm'), 'routes':[{'model_name':r.get('model_name'), 'info_keys':list(r.get('model_info',{})), 'route':r.get('model_info',{}).get('daswork_route'), 'digest':r.get('model_info',{}).get('daswork_route_digest'), 'params':{k:r.get('litellm_params',{}).get(k) for k in ('model','api_base','max_tokens')}} for r in rows]}))
            except Exception as failure: print(json.dumps({'errorType':type(failure).__name__,'httpStatus':getattr(failure,'code',None)}))
            """));
        assertTrue(value.ready(),"Actual LiteLLM full route projection did not become ready");return value;
    }
    private DockerPackageLoader loader(){return new DockerPackageLoader(root,docker,IMAGE,network,json,artifacts,verifier,vault);}
    private DeploymentLoadAuthority.Grant grant() throws Exception {return authority.authorize(identities.authenticate(TLS.certificate("worker")),lease.id(),lease.fence(),release.id(),target);}
    private void claim(){lease=store.tx(()-> {var value=leases.claim("business",operation,"coordinator",release.stepId()).orElseThrow();jdbc.update("insert into enterprise_ai_deployment_service_claim(claim_id,identity_id) values (?::uuid,'worker-service')",value.id());return value;});}
    private String operation(){String id=UUID.randomUUID().toString(),command=UUID.randomUUID().toString(),session=UUID.randomUUID().toString();store.tx(()-> {
        jdbc.update("insert into enterprise_command(command_id,actor_id,command_type,target,request_hash,result,command_hash_key_id,hash_algorithm,canonical_version) values(?,1,'AI_FIXTURE','100',repeat('a',64),'{}'::jsonb,'outer','HMAC_SHA256','COMMAND_JSON_V1')",command);
        jdbc.update("insert into enterprise_ai_origin_session(ref,token_fingerprint,actor_id,auth_version,expires_at,last_activity) values(?::uuid,?,1,1,now()+interval '1 hour',now())",session,UUID.randomUUID().toString().replace("-","")+"a".repeat(32));
        jdbc.update("insert into enterprise_ai_operation(id,origin_command_id,actor_id,actor_login,actor_auth_version,origin_session_ref,kind,target_type,target_id,phase,intent) values(?::uuid,?,1,'fixture.admin',1,?::uuid,'RESOURCE_CLEANUP','MODEL',100,'CLEANUP','{}'::jsonb)",id,command,session);return null;});return id;}
    private static Path docker(){String configured=System.getProperty("deployment.test.docker");if(configured!=null)return Path.of(configured);for(String folder:System.getenv("PATH").split(java.io.File.pathSeparator)){Path file=Path.of(folder).resolve("docker");if(Files.isExecutable(file))return file;}throw new IllegalStateException("Docker executable required for physical acceptance");}
    private String command(String... arguments) throws Exception {
        var args=new ArrayList<String>();args.add(docker.toString());args.addAll(List.of(arguments));var child=new ProcessBuilder(args).redirectError(ProcessBuilder.Redirect.DISCARD).start();
        try(var pool=java.util.concurrent.Executors.newSingleThreadExecutor()) {
            var output=pool.submit(()->child.getInputStream().readNBytes(65_537));if(!child.waitFor(30,TimeUnit.SECONDS)){child.destroyForcibly();throw new IllegalStateException("Bounded test Docker command timed out");}
            byte[] bytes=output.get(2,TimeUnit.SECONDS);assertEquals(0,child.exitValue(),"Test Docker command failed");assertTrue(bytes.length<=65_536);return new String(bytes,java.nio.charset.StandardCharsets.UTF_8);
        }
    }
    private static KeyPair key() throws Exception {return KeyPairGenerator.getInstance("Ed25519").generateKeyPair();}
    private static String pin(){try{return DeploymentServiceIdentity.fingerprint(TLS.certificate("worker"));}catch(Exception failure){throw new IllegalStateException(failure);}}
    private static String material(int value){byte[] bytes=new byte[32];Arrays.fill(bytes,(byte)value);return Base64.getEncoder().encodeToString(bytes);}
}
