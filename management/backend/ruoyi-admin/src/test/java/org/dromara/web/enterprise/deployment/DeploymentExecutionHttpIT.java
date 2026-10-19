package org.dromara.web.enterprise.deployment;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.credential.*;
import org.dromara.web.enterprise.integration.AiJson;
import org.dromara.web.enterprise.model.AiCatalogContracts.RevisionView;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.*;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.*;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.junit.jupiter.*;
import org.testcontainers.utility.MountableFile;
import tools.jackson.databind.json.JsonMapper;
import java.net.URI;
import java.net.http.*;
import java.nio.file.*;
import java.nio.file.attribute.PosixFilePermissions;
import java.util.concurrent.TimeUnit;
import java.security.*;
import java.time.*;
import java.util.*;
import static org.dromara.web.enterprise.deployment.DeploymentLeaseService.*;
import static org.dromara.web.enterprise.deployment.DeploymentPackageService.*;
import static org.dromara.web.enterprise.deployment.DeploymentEvidenceVerifier.*;
import static org.dromara.web.enterprise.deployment.DeploymentCoordinatorService.*;
import static org.junit.jupiter.api.Assertions.*;

/** Real Spring/Jetty HTTP, client certificates, PG, Redis, encrypted credential volume and signed artifacts. Actual nodes use the pinned LiteLLM image; no inference requests are sent. */
@Tag("integration") @Testcontainers @ActiveProfiles({"management","enterprise"})
@SpringBootTest(classes=org.dromara.DromaraApplication.class,webEnvironment=SpringBootTest.WebEnvironment.RANDOM_PORT)
class DeploymentExecutionHttpIT {
    private static final DeploymentTestTls TLS=new DeploymentTestTls();
    private static final String PASSWORD=UUID.randomUUID().toString();
    private static final KeyPair ARTIFACT=key(),NODE=key(),PROXY=key();
    private static final String IMAGE="ghcr.io/berriai/litellm@sha256:3d88bd757134a00e8c00237b85a021ab1f6d54abb9c1df750f411dbe7256a500";
    private static final String NETWORK_OWNER=UUID.randomUUID().toString(),NETWORK="dw-http-execution-"+NETWORK_OWNER;
    private static final Path DOCKER=docker(),NODE_FILE=signerFile("node",NODE),PROXY_FILE=signerFile("proxy",PROXY);
    private static boolean networkCreated;
    private static final Path DATABASE=Path.of("../../database/enterprise").toAbsolutePath().normalize();
    @Container static final GenericContainer<?> postgres=new GenericContainer<>("postgres:17-alpine")
        .withEnv("POSTGRES_DB","deployment_test").withEnv("POSTGRES_USER","deployment_test").withEnv("POSTGRES_PASSWORD",PASSWORD).withExposedPorts(5432)
        .withCopyToContainer(MountableFile.forHostPath(DATABASE),"/opt/enterprise-database")
        .withCopyToContainer(MountableFile.forHostPath(DATABASE.resolve("bootstrap.sh")),"/docker-entrypoint-initdb.d/000-enterprise-bootstrap.sh")
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n",2));
    @Container static final GenericContainer<?> redis=redis(),delivery=redis();
    private static GenericContainer<?> redis(){return new GenericContainer<>("redis:7.4-alpine").withExposedPorts(6379).withCommand("redis-server","--requirepass",PASSWORD,"--save","","--appendonly","no").waitingFor(Wait.forLogMessage(".*Ready to accept connections.*\\n",1));}
    @DynamicPropertySource static void properties(DynamicPropertyRegistry p) {
        p.add("spring.datasource.dynamic.datasource.master.url",()->"jdbc:postgresql://"+postgres.getHost()+":"+postgres.getMappedPort(5432)+"/deployment_test");p.add("spring.datasource.dynamic.datasource.master.username",()->"deployment_test");p.add("spring.datasource.dynamic.datasource.master.password",()->PASSWORD);
        p.add("spring.data.redis.host",redis::getHost);p.add("spring.data.redis.port",()->redis.getMappedPort(6379));p.add("spring.data.redis.password",()->PASSWORD);
        p.add("MANAGEMENT_JWT_SECRET",()->PASSWORD+PASSWORD);p.add("ENTERPRISE_COMMAND_KEY_ID",()->"outer");p.add("ENTERPRISE_COMMAND_KEYS",()->"outer:"+material(1));p.add("ENTERPRISE_DELIVERY_KEY",()->material(2));p.add("ENTERPRISE_DELIVERY_REDIS_PASSWORD",()->PASSWORD);
        p.add("enterprise.delivery.redis.host",delivery::getHost);p.add("enterprise.delivery.redis.port",()->delivery.getMappedPort(6379));p.add("enterprise.import.validated",()->true);
        p.add("enterprise.ai.allowed-provider-hosts",()->"provider.test");p.add("enterprise.ai.settlement-currency",()->"CNY");
        p.add("enterprise.ai.secrets.root",()->TLS.root.resolve("vault").toString());p.add("enterprise.ai.secrets.encryption-key-id",()->"enc");p.add("enterprise.ai.secrets.encryption-keys",()->"enc:"+material(3));p.add("enterprise.ai.secrets.fingerprint-key-id",()->"fp");p.add("enterprise.ai.secrets.fingerprint-keys",()->"fp:"+material(4));
        p.add("enterprise.ai.deployment.enabled",()->true);p.add("enterprise.ai.deployment.artifact-root",()->TLS.root.resolve("artifacts").toString());p.add("enterprise.ai.deployment.signing-key-id",()->"release");p.add("enterprise.ai.deployment.signing-key",()->Base64.getEncoder().encodeToString(ARTIFACT.getPrivate().getEncoded()));
        p.add("enterprise.ai.deployment.verification-keys",()->ring("release",ARTIFACT));p.add("enterprise.ai.deployment.node-verification-keys",()->ring("node",NODE));p.add("enterprise.ai.deployment.proxy-verification-keys",()->ring("proxy",PROXY));p.add("enterprise.ai.deployment.endpoint-origins",()->"https://provider.test");
        p.add("enterprise.ai.deployment.tls.port",()->0);p.add("enterprise.ai.deployment.tls.key-store",()->TLS.server.toString());p.add("enterprise.ai.deployment.tls.key-store-password",()->TLS.password);p.add("enterprise.ai.deployment.tls.trust-store",()->TLS.trust.toString());p.add("enterprise.ai.deployment.tls.trust-store-password",()->TLS.password);
        p.add("enterprise.ai.deployment.environments",()->"business:BUSINESS:2:1:60,diagnostic:DIAGNOSTIC:2:1:60");p.add("enterprise.ai.deployment.service-identities",()->"worker-service:coordinator:"+pin("worker")+":business,diagnostic-service:diagnostic-worker:"+pin("diagnostic")+":diagnostic");
        p.add("enterprise.ai.deployment.executor.enabled",()->true);p.add("enterprise.ai.deployment.executor.root",()->TLS.root.resolve("executor").toString());
        p.add("enterprise.ai.deployment.executor.docker",()->DOCKER.toString());p.add("enterprise.ai.deployment.executor.image",()->IMAGE);p.add("enterprise.ai.deployment.executor.network",DeploymentExecutionHttpIT::network);
        p.add("enterprise.ai.deployment.node-observer.enabled",()->true);p.add("enterprise.ai.deployment.node-observer.root",()->TLS.root.resolve("observations").toString());
        p.add("enterprise.ai.deployment.node-observer.key-id",()->"node");p.add("enterprise.ai.deployment.node-observer.key-file",()->NODE_FILE.toString());
        p.add("enterprise.ai.deployment.proxy-observer.enabled",()->true);p.add("enterprise.ai.deployment.proxy-observer.root",()->TLS.root.resolve("proxy-observations").toString());
        p.add("enterprise.ai.deployment.proxy-observer.key-id",()->"proxy");p.add("enterprise.ai.deployment.proxy-observer.key-file",()->PROXY_FILE.toString());
        p.add("logging.file.path",()->"target/deployment-integration-logs");
    }
    @Autowired EnterpriseStore store;@Autowired JdbcTemplate jdbc;@Autowired AiJson json;@Autowired CredentialMetadataRepository metadata;
    @Autowired SecretVersionStore vault;@Autowired DeploymentLeaseService leases;@Autowired DeploymentPackageService packages;@Autowired ServingSetService serving;
    @Autowired DeploymentServiceIdentity identities;@Autowired DeploymentTlsTransport transport;@Autowired DeploymentEvidenceVerifier verifier;
    @Autowired DeploymentLoadAuthority loadAuthority;@Autowired DockerPackageLoader loader;@Autowired DeploymentNodeObserver observer;
    @Autowired DeploymentProxyAuthority proxyAuthority;@Autowired DeploymentProxyObserver proxyObserver;
    @Autowired ResourceReferenceService resources;
    @Autowired DeploymentDeletionAuthority deletions;@Autowired SignedArtifactStore artifacts;@Autowired DeploymentSecretSource deploymentSecrets;
    @Value("${local.server.port}") int webPort;
    private String operation,proxyIncarnation;private Release release;private ServingSetService.Target target;private List<ServingSetService.Target> targets;private Lease coordinatorLease;
    private final HttpClient plain=HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();
    /** A fresh PG fixture needs a fresh test-owned host namespace; never reset the production fence inside a scenario. */
    private void resetHostFixture() throws Exception {
        Path executor=TLS.root.resolve("executor").toRealPath(),identity=executor.resolve(".identity");String owner=Files.readString(identity).strip();
        assertEquals(owner,UUID.fromString(owner).toString());
        assertTrue(command("container","ls","-aq","--filter","label=daswork.executor="+owner).isBlank(),"The previous fixture still owns containers");
        try(var paths=Files.walk(executor)) {
            for(Path path:paths.sorted(Comparator.reverseOrder()).toList())if(!path.equals(executor) && !path.equals(identity))Files.delete(path);
        }
    }
    @BeforeEach void reset(TestInfo info) throws Exception {
        resetHostFixture();
        int replicas=info.getTestMethod().orElseThrow().getName().startsWith("actualProxy")?2:1;
        jdbc.execute("truncate enterprise_ai_deployment_environment,enterprise_ai_deployment_service_identity,enterprise_ai_provider,enterprise_ai_origin_session,enterprise_command,enterprise_command_claim,enterprise_audit,sys_user_role,sys_user restart identity cascade");jdbc.update("update enterprise_ai_control_state set catalog_version=1 where instance_id=1");
        jdbc.update("insert into sys_user(user_id,user_name,nick_name,account_status) values(1,'fixture.admin','管理员','ACTIVE')");operation=operation();
        store.tx(()-> {leases.register(new Environment("business",Purpose.BUSINESS,2,60,replicas));leases.register(new Environment("diagnostic",Purpose.DIAGNOSTIC,2,60));
            identities.register(new DeploymentServiceIdentity.Registration("worker-service","coordinator",pin("worker"),Set.of("business")));identities.register(new DeploymentServiceIdentity.Registration("diagnostic-service","diagnostic-worker",pin("diagnostic"),Set.of("diagnostic")));
            jdbc.update("insert into enterprise_ai_provider(id,name,current_config_version) values(20,'fixture',1)");jdbc.update("insert into enterprise_ai_provider_config_revision(provider_id,revision,protocol_profile_id,endpoint) values(20,1,'OPENAI_CHAT_COMPLETIONS_V1','https://provider.test/v1')");return null;});
        String command=UUID.randomUUID().toString();var staged=vault.stage(new SecretVersionStore.Request(1,1,command,20,null,1,SecretVersionStore.Mutation.REPLACE,List.of(new SecretVersionStore.Field("apiKey",SecretVersionStore.Action.REPLACE,"synthetic-coordinator-key"))));
        store.tx(()-> {metadata.register(staged);metadata.bind(command,operation);metadata.available(staged.secretRef(),operation);
            jdbc.update("insert into enterprise_ai_model(id,alias,display_name) values(100,'fixture','模型')");var revision=new RevisionView("100","1","20","1","1","deepseek-flash","deepseek-flash",List.of("TEXT"),8192L,128L,List.of("STREAMING","TOOLS","MULTI_TURN"),"a".repeat(64),List.of(),null);
            jdbc.update("insert into enterprise_ai_model_revision(model_id,revision,provider_id,provider_config_version,credential_version,config_digest,snapshot) values(100,1,20,1,1,?,?::jsonb)",revision.configDigest(),json.write(revision));packages.queue(operation,"business",new Mapping(100,1));return null;});
        Lease builder=store.tx(()->leases.claim("business",operation,"java-builder",UUID.randomUUID().toString()).orElseThrow());Release plan=store.tx(()->packages.prepare(builder,UUID.randomUUID().toString()));release=packages.publish(builder,plan.id());target=new ServingSetService.Target("node-1",UUID.randomUUID().toString(),"node");proxyIncarnation=UUID.randomUUID().toString();
        targets=replicas==2?List.of(target,new ServingSetService.Target("node-2",UUID.randomUUID().toString(),"node")):List.of(target);
        store.tx(()-> {serving.registerProxy(builder,proxyIncarnation,"proxy");serving.stage(builder,release.id(),targets);leases.release(builder);return null;});
    }
    @Test void conditionalDeletionUsesOnlyTheAuthenticatedExactResourceAndReturnsConfirmedAbsence() throws Exception {
        var client=TLS.client("worker");claim();var loaded=awaitReady(client);renew(client);
        var resource=ServingSetService.process("business",target.identity());var request=new DeploymentCoordinatorController.DeleteRequest(1,coordinatorLease.id(),coordinatorLease.fence(),resource,UUID.randomUUID().toString());
        String path="/resources/actions/delete";
        assertError(request(TLS.client("diagnostic"),"POST",path,request),403,"SERVICE_ENVIRONMENT_DENIED");
        var forged=new LinkedHashMap<String,Object>(json.map(request));forged.put("containerId",loaded.containerId());
        assertError(request(client,"POST",path,forged),400,"VALIDATION_ERROR");
        assertError(request(client,"POST",path,request),409,"DEPLOYMENT_DELETE_TARGET_DENIED");
        store.tx(()-> {serving.isolate(coordinatorLease,target.identity());
            jdbc.update("update enterprise_ai_package_request set state='SETTLED',settled_at=clock_timestamp() where operation_id=?::uuid",operation);
            for(var reference:resources.references(resource))resources.change(resource,new ResourceReferenceService.Owner(reference.type(),reference.ownerId(),reference.operationId()),ResourceReferenceService.ReferenceState.RELEASED);
            return null;});
        assertError(request(client,"POST",path,request),409,"DEPLOYMENT_PROCESS_NOT_DRAINED");
        command("stop","--time","2",loaded.containerId());renew(client);
        var response=request(client,"POST",path,request);assertEquals(200,response.statusCode(),response.body());
        var result=data(response,DockerPackageLoader.DeletedNode.class);assertEquals("CONFIRMED",result.state());assertEquals(resource,result.resource());assertEquals(loaded.containerId(),result.containerId());
        assertEquals("DELETED",jdbc.queryForObject("select state from enterprise_ai_deployment_resource where resource_id=? and incarnation=?::uuid",String.class,resource.resourceId(),resource.incarnation()));
        assertEquals("REMOVED",jdbc.queryForObject("select state from enterprise_ai_serving_member where incarnation=?::uuid",String.class,target.incarnation()));
        var repeated=request(client,"POST",path,request);assertEquals(200,repeated.statusCode(),repeated.body());assertEquals(result,data(repeated,DockerPackageLoader.DeletedNode.class));
        assertFalse(response.body().contains(TLS.root.toString()));assertFalse(response.body().contains("synthetic-coordinator-key"));
    }
    @Test void actualProxyRetirementDeletionRejectsCurrentIdentityAndAllOwnersAndPreservesItsRunningReplacement() throws Exception {
        var client=TLS.client("worker");claim();
        for(var fixed:targets){awaitReady(client,fixed);renew(client);}recordAllNodes(client);
        var original=awaitProxyReady(client);renew(client);var resource=ServingSetService.proxy("business",original.incarnation());
        var deletion=proxyDelete(resource,UUID.randomUUID().toString());String path="/resources/actions/delete";
        assertError(request(TLS.client("diagnostic"),"POST",path,deletion),403,"SERVICE_ENVIRONMENT_DENIED");
        var forged=new LinkedHashMap<String,Object>(json.map(deletion));forged.put("containerId",original.containerId());
        assertError(request(client,"POST",path,forged),400,"VALIDATION_ERROR");
        assertError(request(client,"POST",path,deletion),409,"DEPLOYMENT_DELETE_TARGET_DENIED");
        var protectedOwner=assertThrows(org.springframework.transaction.TransactionSystemException.class,()->store.tx(()-> {releaseProxyFixtureReferences(resource);return null;}));
        assertTrue(protectedOwner.getMostSpecificCause().getMessage().contains("current proxy requires its exact live physical resource ownership"));
        assertFalse(resources.references(resource).isEmpty());
        store.tx(()->serving.registerProxy(coordinatorLease,UUID.randomUUID().toString(),"proxy"));
        assertError(request(client,"POST",path,deletion),409,"RESOURCE_REFERENCED");
        var unregistered=ServingSetService.proxy("business",UUID.randomUUID().toString());String executor=Files.readString(TLS.root.resolve("executor/.identity")).strip();
        store.tx(()-> {resources.register(unregistered,ResourceReferenceService.Kind.PROCESS,List.of());resources.bindExecutor(unregistered,executor);return null;});
        assertError(request(client,"POST",path,proxyDelete(unregistered,UUID.randomUUID().toString())),409,"DEPLOYMENT_DELETE_TARGET_DENIED");
        var unknown=new ResourceReferenceService.Owner(ResourceReferenceService.OwnerType.UNKNOWN,"fixture-unresolved-proxy-request",operation);
        store.tx(()-> {resources.add(resource,unknown,ResourceReferenceService.ReferenceState.UNKNOWN);releaseProxyFixtureReferences(resource);return null;});
        assertError(request(client,"POST",path,deletion),409,"RESOURCE_REFERENCED");
        assertEquals(ResourceReferenceService.ReferenceState.UNKNOWN,resources.references(resource).getFirst().state());
        store.tx(()-> {resources.change(resource,unknown,ResourceReferenceService.ReferenceState.RELEASED);return null;});
        assertError(request(client,"POST",path,deletion),409,"DEPLOYMENT_PROCESS_NOT_DRAINED");
        var grant=deletions.authorize(identities.authenticate(TLS.certificate("worker")),coordinatorLease.id(),coordinatorLease.fence(),resource,deletion.stepId());
        var wrong=new DockerPackageLoader(TLS.root.resolve("wrong-proxy-executor"),DOCKER,IMAGE,NETWORK,json,artifacts,verifier,deploymentSecrets);
        assertEquals("DEPLOYMENT_EXECUTOR_IDENTITY_DENIED",assertThrows(EnterpriseException.class,()->wrong.delete(grant)).code());
        renew(client);recordAllNodes(client);var replacement=awaitProxyReady(client);renew(client);
        String started=command("inspect","--format","{{.State.StartedAt}}",replacement.containerId());
        assertNotEquals(original.containerId(),replacement.containerId());command("stop","--time","2",original.containerId());
        Path proxy=TLS.root.resolve("executor/proxy-"+original.incarnation());String script=Files.readString(proxy.resolve("receiver.py"));
        Files.writeString(proxy.resolve("receiver.py"),script+"\n# fixture alteration\n");
        assertError(request(client,"POST",path,deletion),409,"DEPLOYMENT_EXECUTOR_CONFLICT");
        assertEquals("exited",command("inspect","--format","{{.State.Status}}",original.containerId()).strip());Files.writeString(proxy.resolve("receiver.py"),script);
        var response=request(client,"POST",path,deletion);assertEquals(200,response.statusCode(),response.body());
        var result=data(response,DockerPackageLoader.DeletedNode.class);assertEquals("CONFIRMED",result.state());assertEquals(original.containerId(),result.containerId());
        assertTrue(command("container","ls","-a","--no-trunc","--filter","id="+original.containerId(),"--format","{{.ID}}").isBlank());
        assertEquals("DELETED",proxyResourceState(resource));assertFalse(Files.exists(proxy.resolve("secrets.env")));assertFalse(Files.exists(proxy.resolve("master.key")));
        var replay=request(client,"POST",path,deletion);assertEquals(200,replay.statusCode(),replay.body());assertEquals(result,data(replay,DockerPackageLoader.DeletedNode.class));
        assertEquals("running",command("inspect","--format","{{.State.Status}}",replacement.containerId()).strip());
        assertEquals(started,command("inspect","--format","{{.State.StartedAt}}",replacement.containerId()));
        assertEquals(replacement.incarnation(),snapshot().proxyIncarnation());assertFalse(resources.references(ServingSetService.proxy("business",replacement.incarnation())).isEmpty());
        assertFalse(jdbc.queryForObject("select enabled from enterprise_ai_model where id=100",Boolean.class));
        recordProxyDeletionProof("retired-proxy-exact-delete",original,replacement,result,false);
    }
    @Test void actualProxyLostRemoveReceiptRequiresOriginalStepAndHigherFenceBeforeMaterialCleanup() throws Exception {
        var client=TLS.client("worker");claim();
        for(var fixed:targets){awaitReady(client,fixed);renew(client);}recordAllNodes(client);
        var original=awaitProxyReady(client);renew(client);var resource=ServingSetService.proxy("business",original.incarnation());
        store.tx(()-> {serving.registerProxy(coordinatorLease,UUID.randomUUID().toString(),"proxy");releaseProxyFixtureReferences(resource);return null;});
        recordAllNodes(client);var replacement=awaitProxyReady(client);renew(client);command("stop","--time","2",original.containerId());
        var deletion=proxyDelete(resource,UUID.randomUUID().toString());
        var grant=deletions.authorize(identities.authenticate(TLS.certificate("worker")),coordinatorLease.id(),coordinatorLease.fence(),resource,deletion.stepId());
        Path wrapper=TLS.root.resolve("proxy-remove-receipt-loss.sh");String executable="'"+DOCKER.toString().replace("'","'\"'\"'")+"'";
        Files.writeString(wrapper,"#!/bin/sh\nif [ \"$1\" = rm ]; then\n  "+executable+" \"$@\" >/dev/null || exit $?\n  exit 42\nfi\nexec "+executable+" \"$@\"\n");
        Files.setPosixFilePermissions(wrapper,PosixFilePermissions.fromString("rwx------"));
        var losing=new DockerPackageLoader(TLS.root.resolve("executor"),wrapper,IMAGE,NETWORK,json,artifacts,verifier,deploymentSecrets);
        assertEquals("DEPLOYMENT_EXECUTOR_UNKNOWN",assertThrows(EnterpriseException.class,()->losing.delete(grant)).code());
        Path proxy=TLS.root.resolve("executor/proxy-"+original.incarnation());String intent=Files.readString(proxy.resolve("delete.intent.json"));
        assertEquals("DELETING",proxyResourceState(resource));assertEquals("UNKNOWN",jdbc.queryForObject("select state from enterprise_ai_resource_cleanup_claim where step_id=?::uuid",String.class,deletion.stepId()));
        assertTrue(Files.exists(proxy.resolve("secrets.env")));assertTrue(Files.exists(proxy.resolve("master.key")));assertFalse(Files.exists(proxy.resolve("delete.absent.json")));
        assertTrue(command("container","ls","-a","--no-trunc","--filter","id="+original.containerId(),"--format","{{.ID}}").isBlank());
        Lease old=coordinatorLease;store.tx(()-> {leases.release(old);return null;});claim();assertTrue(coordinatorLease.fence()>old.fence());
        assertError(request(client,"POST","/resources/actions/delete",deletion),409,"DEPLOYMENT_FENCE_STALE");
        assertError(request(client,"POST","/resources/actions/delete",proxyDelete(resource,UUID.randomUUID().toString())),409,"RESOURCE_DELETION_IN_PROGRESS");
        var response=request(client,"POST","/resources/actions/delete",proxyDelete(resource,deletion.stepId()));assertEquals(200,response.statusCode(),response.body());
        var result=data(response,DockerPackageLoader.DeletedNode.class);assertEquals("CONFIRMED",result.state());assertEquals(original.containerId(),result.containerId());
        assertEquals(intent,Files.readString(proxy.resolve("delete.intent.json")));assertEquals("DELETED",proxyResourceState(resource));
        assertFalse(Files.exists(proxy.resolve("secrets.env")));assertFalse(Files.exists(proxy.resolve("master.key")));
        assertEquals("running",command("inspect","--format","{{.State.Status}}",replacement.containerId()).strip());assertEquals(replacement.incarnation(),snapshot().proxyIncarnation());
        recordProxyDeletionProof("retired-proxy-lost-remove-receipt",original,replacement,result,true);
    }
    private DeploymentCoordinatorController.DeleteRequest proxyDelete(ResourceReferenceService.Resource resource,String step) {
        return new DeploymentCoordinatorController.DeleteRequest(1,coordinatorLease.id(),coordinatorLease.fence(),resource,step);
    }
    /** Explicit fixture completion of candidate ownership, not evidence of business request/generation draining. */
    private void releaseProxyFixtureReferences(ResourceReferenceService.Resource resource) {
        for(var reference:resources.references(resource))if(reference.type()==ResourceReferenceService.OwnerType.CANDIDATE)
            resources.change(resource,new ResourceReferenceService.Owner(reference.type(),reference.ownerId(),reference.operationId()),ResourceReferenceService.ReferenceState.RELEASED);
    }
    private String proxyResourceState(ResourceReferenceService.Resource resource) {
        return jdbc.queryForObject("select state from enterprise_ai_deployment_resource where environment_id=? and resource_id=? and incarnation=?::uuid",String.class,resource.environmentId(),resource.resourceId(),resource.incarnation());
    }
    private void recordProxyDeletionProof(String name,DockerPackageLoader.LoadedProxy original,DockerPackageLoader.LoadedProxy replacement,DockerPackageLoader.DeletedNode result,boolean receiptLost) throws Exception {
        String directory=System.getProperty("deployment.test.evidence");if(directory==null)return;Path evidence=Path.of(directory);Files.createDirectories(evidence);
        Files.writeString(evidence.resolve(name+".json"),json.write(Map.of("originalContainerId",original.containerId(),"replacementContainerId",replacement.containerId(),
            "resource",result.resource(),"cleanupId",result.cleanupId(),"state",result.state(),"actualRemoveReceiptLost",receiptLost,
            "candidateReferenceReleaseScope","explicit internal fixture; not business drain evidence","paidCalls",0,"costCny","0.00"))+"\n");
    }
    @Test void actualProxyRequiresBothReplicasAndFreshEpochAndNeverAcceptsCallerDestinations() throws Exception {
        var client=TLS.client("worker");claim();
        var principal=identities.authenticate(TLS.certificate("worker"));var grant=proxyAuthority.authorize(principal,coordinatorLease.id(),coordinatorLease.fence(),release.id());
        assertThrows(IllegalStateException.class,()->store.tx(()->loader.receive(grant)));
        var absent=proxyProbe(client,proxyProbeRequest());assertEquals(ObservedState.UNKNOWN,absent.payload().state());assertTrue(absent.payload().receivers().isEmpty());
        assertError(request(client,"POST",receivePath(),receiveRequest()),409,"SERVING_SET_NOT_READY");
        var forged=new LinkedHashMap<String,Object>(json.map(receiveRequest()));forged.put("receivers",List.of(Map.of("address","127.0.0.1","port",4000)));
        assertError(request(client,"POST",receivePath(),forged),400,"VALIDATION_ERROR");
        assertError(request(TLS.client("diagnostic"),"POST",receivePath(),receiveRequest()),403,"SERVICE_ENVIRONMENT_DENIED");
        assertError(request(client,"POST",receivePath(),new DeploymentCoordinatorController.ReceiveRequest(2,coordinatorLease.id(),coordinatorLease.fence())),400,"VALIDATION_ERROR");
        assertError(request(TLS.client("diagnostic"),"POST",proxyProbePath(),proxyProbeRequest()),403,"SERVICE_ENVIRONMENT_DENIED");
        var loaded=new ArrayList<DockerPackageLoader.LoadedNode>();
        for(var fixed:targets){loaded.add(awaitReady(client,fixed));renew(client);}
        recordAllNodes(client);
        var proxy=awaitProxyReady(client);assertEquals(targets.stream().map(ServingSetService.Target::identity).sorted().toList(),proxy.receivers());
        String started=command("inspect","--format","{{.State.StartedAt}}",proxy.containerId());
        var initialRequest=proxyProbeRequest();var initial=proxyProbe(client,initialRequest);assertEquals(ObservedState.READY,initial.payload().state());verifier.verify(initial);
        assertFalse(Instant.parse(initial.payload().stamp().expiresAt()).isAfter(proxy.expiresAt()));assertEquals(initial,proxyProbe(client,initialRequest));
        var resumed=new DeploymentProxyObserver(TLS.root.resolve("proxy-observations"),"proxy",PROXY_FILE,json,store,serving,verifier,loader);
        assertEquals(initial,resumed.probe(grant,initialRequest.eventId(),initialRequest.evidenceRef()));
        var switched=reconcile(client,initial);assertNull(switched.readyProof());assertEquals(proxy.receivers(),switched.servingSet().receivers());assertTrue(switched.servingSet().epoch()>initial.payload().stamp().servingSetEpoch());
        assertError(request(client,"POST",proxyProbePath(),initialRequest),409,"PROXY_OBSERVATION_CONFLICT");
        assertEquals("DEPLOYMENT_PROXY_CHANGED",assertThrows(EnterpriseException.class,grant::requireCurrent).code());
        renew(client);recordAllNodes(client);var updated=awaitProxyReady(client);assertEquals(proxy.containerId(),updated.containerId());
        assertEquals(started,command("inspect","--format","{{.State.StartedAt}}",proxy.containerId()));
        var currentRequest=proxyProbeRequest();var current=proxyProbe(client,currentRequest);assertEquals(ObservedState.READY,current.payload().state());
        var ready=reconcile(client,current);assertNotNull(ready.readyProof());assertEquals(snapshot().epoch(),ready.readyProof().epoch());
        var health=new HashSet<String>();for(int i=0;i<4;i++){var actual=proxyHttp(proxy.containerId(),"GET","/__dw/route-health",true);assertEquals(200,((Number)actual.get("status")).intValue());var body=json.map(actual.get("body"));health.add(body.get("nodeId").toString());assertEquals(release.manifestDigest(),body.get("manifestDigest"));}
        assertEquals(Set.of("node-1","node-2"),health);
        assertEquals(401,((Number)proxyHttp(proxy.containerId(),"GET","/__dw/state",false).get("status")).intValue());
        var closed=proxyHttp(proxy.containerId(),"POST","/v1/chat/completions",true);assertEquals(503,((Number)closed.get("status")).intValue());assertEquals("GATEWAY_ADMISSION_UNAVAILABLE",json.map(closed.get("body")).get("errorCode"));
        Path live=TLS.root.resolve("executor/proxy-"+proxyIncarnation+"/live/receivers.json");String original=Files.readString(live);var envelope=json.read(original,Map.class);
        var shortened=new LinkedHashMap<String,Object>(json.map(envelope.get("payload")));shortened.put("receivers",List.of(((List<?>)shortened.get("receivers")).getFirst()));
        Files.writeString(live,json.write(Map.of("payload",shortened,"digest",verifier.contentDigest(shortened))));
        var partial=proxyProbe(client,proxyProbeRequest());assertEquals(ObservedState.UNKNOWN,partial.payload().state());assertNull(reconcile(client,partial).readyProof());
        assertEquals(current,proxyProbe(client,currentRequest));assertNull(reconcile(client,current).readyProof());
        assertEquals(partial.payload().stamp().eventId(),jdbc.queryForObject("select latest_observation_id::text from enterprise_ai_serving_set where environment_id='business'",String.class));
        Files.writeString(live,original);awaitProxyReady(client);assertNotNull(reconcile(client,proxyProbe(client,proxyProbeRequest())).readyProof());
        command("stop","--time","2",loaded.getFirst().containerId());renew(client);
        var failed=proxyProbe(client,proxyProbeRequest());assertEquals(ObservedState.UNKNOWN,failed.payload().state());assertNull(reconcile(client,failed).readyProof());
        assertError(request(client,"POST",receivePath(),receiveRequest()),409,"SERVING_SET_NOT_READY");
        assertEquals(started,command("inspect","--format","{{.State.StartedAt}}",proxy.containerId()));
        var cancelled=proxyProbeRequest();jdbc.update("update enterprise_ai_operation set cancel_requested=true where id=?::uuid",operation);
        assertError(request(client,"POST",proxyProbePath(),cancelled),409,"DEPLOYMENT_OPERATION_NOT_APPLICABLE");
        assertError(request(client,"POST",receivePath(),receiveRequest()),409,"DEPLOYMENT_OPERATION_NOT_APPLICABLE");
        assertFalse(Files.exists(TLS.root.resolve("proxy-observations").resolve(cancelled.eventId()+".intent.json")));
        assertFalse(jdbc.queryForObject("select enabled from enterprise_ai_model where id=100",Boolean.class));assertNull(jdbc.queryForObject("select active_revision from enterprise_ai_model where id=100",Long.class));
    }
    @Test void actualHttpLoadAndHostSignatureReplayRequireFreshAuthorityAndActualReadback() throws Exception {
        var client=TLS.client("worker");claim();var grant=loadAuthority.authorize(identities.authenticate(TLS.certificate("worker")),coordinatorLease.id(),coordinatorLease.fence(),release.id(),target);
        assertThrows(IllegalStateException.class,()->store.tx(()->loader.inspect(grant)));
        var initial=probeRequest();var absent=probe(client,initial);assertEquals(ObservedState.UNKNOWN,absent.payload().state());assertTrue(absent.payload().routeDigests().isEmpty());
        assertTrue(command("container","ls","-aq","--filter","label=daswork.executor="+Files.readString(TLS.root.resolve("executor/.identity")).strip()).isBlank());
        assertFalse(submit(client,absent).qualified());
        Files.delete(TLS.root.resolve("observations").resolve(initial.eventId()+".result.json"));
        assertError(request(client,"POST",probePath(),initial),503,"NODE_OBSERVATION_UNKNOWN");
        var forged=new LinkedHashMap<String,Object>(json.map(probeRequest()));forged.put("ready",true);forged.put("routeDigests",verifier.routeDigests(release.manifest()));
        assertError(request(client,"POST",probePath(),forged),400,"VALIDATION_ERROR");
        assertError(request(TLS.client("diagnostic"),"POST",probePath(),probeRequest()),403,"SERVICE_ENVIRONMENT_DENIED");
        var unsupported=probeRequest();assertError(request(client,"POST",probePath(),new DeploymentCoordinatorController.ProbeRequest(2,unsupported.leaseId(),unsupported.fence(),target,unsupported.eventId(),unsupported.evidenceRef())),400,"VALIDATION_ERROR");
        var loaded=awaitReady(client);renew(client);
        assertEquals(verifier.routeDigests(release.manifest()),loaded.routeDigests());assertEquals("true",command("network","inspect","--format","{{.Internal}}",NETWORK).strip());
        String started=command("inspect","--format","{{.State.StartedAt}}",loaded.containerId());
        var readyRequest=probeRequest();var ready=probe(client,readyRequest);assertEquals(ObservedState.READY,ready.payload().state());assertEquals(loaded.routeDigests(),ready.payload().routeDigests());verifier.verify(ready);
        assertEquals(ready,probe(client,readyRequest));
        var concurrent=probeRequest();
        try(var pool=java.util.concurrent.Executors.newFixedThreadPool(2)) {
            var first=pool.submit(()->probe(client,concurrent));var second=pool.submit(()->probe(client,concurrent));
            assertEquals(first.get(20,TimeUnit.SECONDS),second.get(20,TimeUnit.SECONDS));
        }
        var resumed=new DeploymentNodeObserver(TLS.root.resolve("observations"),"node",NODE_FILE,json,store,serving,verifier,loader);
        var current=loadAuthority.authorize(identities.authenticate(TLS.certificate("worker")),coordinatorLease.id(),coordinatorLease.fence(),release.id(),target);
        assertEquals(ready,resumed.probe(current,readyRequest.eventId(),readyRequest.evidenceRef()));assertTrue(submit(client,ready).qualified());assertTrue(submit(client,ready).qualified());
        actualWorkerProcessDeathResumesTheOriginalSignedEventAndContainer(loaded,started);claim();
        var changed=new DeploymentCoordinatorController.ProbeRequest(1,coordinatorLease.id(),coordinatorLease.fence(),target,readyRequest.eventId(),UUID.randomUUID().toString());
        assertError(request(client,"POST",probePath(),changed),409,"NODE_OBSERVATION_CONFLICT");
        var altered=new NodeEvidence(ready.payload().stamp(),target.nodeId(),target.incarnation(),"b".repeat(64),ready.payload().routeDigests(),ObservedState.READY);
        assertError(request(client,"POST","/releases/"+release.id()+"/observations",new ObservationRequest(coordinatorLease.id(),new SignedNode("node",altered,ready.signature()))),401,"DEPLOYMENT_EVIDENCE_UNTRUSTED");
        command("stop","--time","2",loaded.containerId());renew(client);
        var stopped=probe(client,probeRequest());assertEquals(ObservedState.UNKNOWN,stopped.payload().state());var receipt=submit(client,stopped);assertTrue(receipt.applied());assertFalse(receipt.qualified());
        assertEquals(ready,probe(client,readyRequest));submit(client,ready);
        assertEquals(stopped.payload().stamp().eventId(),jdbc.queryForObject("select latest_observation_id::text from enterprise_ai_serving_member where environment_id='business'",String.class));
        assertEquals("SERVING_SET_NOT_READY",assertThrows(EnterpriseException.class,()->store.tx(()->serving.switchReceivers(coordinatorLease,release.id(),null))).code());
        assertEquals("exited",command("inspect","--format","{{.State.Status}}",loaded.containerId()).strip());assertEquals(started,command("inspect","--format","{{.State.StartedAt}}",loaded.containerId()));
        long previous=snapshot().epoch();store.tx(()->serving.registerProxy(coordinatorLease,UUID.randomUUID().toString(),"proxy"));assertTrue(snapshot().epoch()>previous);
        assertError(request(client,"POST",probePath(),readyRequest),409,"NODE_OBSERVATION_CONFLICT");
        assertEquals(snapshot().epoch(),probe(client,probeRequest()).payload().stamp().servingSetEpoch());
        Lease old=coordinatorLease;store.tx(()-> {leases.release(old);return null;});claim();assertTrue(coordinatorLease.fence()>old.fence());
        assertError(request(client,"POST",probePath(),readyRequest),409,"DEPLOYMENT_FENCE_STALE");
        var reused=new DeploymentCoordinatorController.ProbeRequest(1,coordinatorLease.id(),coordinatorLease.fence(),target,readyRequest.eventId(),readyRequest.evidenceRef());
        assertError(request(client,"POST",probePath(),reused),409,"NODE_OBSERVATION_CONFLICT");
        assertEquals(coordinatorLease.fence(),probe(client,probeRequest()).payload().stamp().fence());
        var cancelled=probeRequest();jdbc.update("update enterprise_ai_operation set cancel_requested=true where id=?::uuid",operation);
        assertError(request(client,"POST",probePath(),cancelled),409,"DEPLOYMENT_OPERATION_NOT_APPLICABLE");
        assertFalse(Files.exists(TLS.root.resolve("observations").resolve(cancelled.eventId()+".intent.json")));
        assertError(request(client,"POST","/releases/"+release.id()+"/actions/load",new DeploymentCoordinatorController.LoadRequest(1,coordinatorLease.id(),coordinatorLease.fence(),target)),409,"DEPLOYMENT_OPERATION_NOT_APPLICABLE");
        assertFalse(jdbc.queryForObject("select enabled from enterprise_ai_model where id=100",Boolean.class));assertNull(jdbc.queryForObject("select active_revision from enterprise_ai_model where id=100",Long.class));
    }
    @Test void actualProxyWorkerDeathReplaysOriginalEvidenceAndReobservesBothReplicasAtNewEpoch() throws Exception {
        var client=TLS.client("worker");claim();var loaded=new ArrayList<DockerPackageLoader.LoadedNode>();
        for(var fixed:targets){loaded.add(awaitReady(client,fixed));renew(client);}
        Path config=TLS.root.resolve("proxy-worker-client.json"),journal=TLS.root.resolve("proxy-worker-journal"),marker=TLS.root.resolve("proxy-worker-crash-marker");
        Files.writeString(config,json.write(new DeploymentCoordinatorWorker.Configuration(1,"https://localhost:"+transport.localPort()+"/internal/ai/deployment","coordinator","business",journal.toString(),TLS.clients.get("worker").toString(),TLS.trust.toString(),TLS.password,TLS.password,"RECEIVING_SET")));
        Files.setPosixFilePermissions(config,PosixFilePermissions.fromString("rw-------"));
        var crashed=child(DeploymentWorkerCrashFixture.class,config,marker,"PROXY_EVIDENCE_PERSISTED");
        try {
            Instant until=Instant.now().plusSeconds(40);while(!Files.exists(marker) && crashed.isAlive() && Instant.now().isBefore(until))Thread.sleep(100);
            assertTrue(Files.exists(marker),"Child JVM did not reach its durable actual proxy evidence boundary");
            assertEquals(0L,jdbc.queryForObject("select count(*) from enterprise_ai_deployment_observation where source_kind='PROXY'",Long.class));assertTrue(snapshot().receivers().isEmpty());
        }finally{crashed.destroyForcibly();assertTrue(crashed.waitFor(10,TimeUnit.SECONDS));}
        List<Path> files;try(var paths=Files.list(journal)){files=paths.filter(path->path.getFileName().toString().startsWith("proxy-") && path.getFileName().toString().endsWith(".signed.json")).toList();}
        assertEquals(1,files.size());String original=Files.readString(files.getFirst());var proof=json.read(original,SignedProxy.class);assertEquals(ObservedState.READY,proof.payload().state());assertEquals(targets.stream().map(ServingSetService.Target::identity).sorted().toList(),proof.payload().receivers());
        var current=proxyAuthority.authorize(identities.authenticate(TLS.certificate("worker")),coordinatorLease.id(),coordinatorLease.fence(),release.id());var actual=loader.inspectProxy(current);assertTrue(actual.ready());
        String started=command("inspect","--format","{{.State.StartedAt}}",actual.containerId());
        var recovered=child(DeploymentCoordinatorWorker.class,config,null);
        try{assertTrue(recovered.waitFor(60,TimeUnit.SECONDS));assertEquals(0,recovered.exitValue(),Files.readString(TLS.root.resolve(DeploymentCoordinatorWorker.class.getSimpleName()+".log")));}finally{if(recovered.isAlive())recovered.destroyForcibly();}
        assertEquals(original,Files.readString(files.getFirst()));assertTrue(Files.exists(journal.resolve("proxy-"+proof.payload().stamp().eventId()+".receipt.json")));
        var result=json.read(Files.readString(TLS.root.resolve(DeploymentCoordinatorWorker.class.getSimpleName()+".log")).strip(),DeploymentCoordinatorWorker.Result.class);
        assertEquals("RECEIVING_SET_OBSERVED",result.status());assertEquals(2,result.observedNodes());assertEquals(2,result.qualifiedNodes());
        assertEquals(2L,jdbc.queryForObject("select count(*) from enterprise_ai_deployment_observation where source_kind='PROXY'",Long.class));assertTrue(snapshot().epoch()>proof.payload().stamp().servingSetEpoch());
        assertEquals(targets.stream().map(ServingSetService.Target::identity).sorted().toList(),snapshot().receivers());
        assertEquals(started,command("inspect","--format","{{.State.StartedAt}}",actual.containerId()));for(var node:loaded)assertEquals("running",command("inspect","--format","{{.State.Status}}",node.containerId()).strip());
        coordinatorLease=claim().lease();assertNotNull(store.tx(()->serving.requireReady(coordinatorLease,release.id())));
        command("stop","--time","2",actual.containerId());renew(client);recordAllNodes(client);
        var stopped=request(client,"POST",receivePath(),receiveRequest());assertEquals(200,stopped.statusCode(),stopped.body());assertFalse(data(stopped,DockerPackageLoader.LoadedProxy.class).ready());
        assertEquals("exited",command("inspect","--format","{{.State.Status}}",actual.containerId()).strip());assertEquals(started,command("inspect","--format","{{.State.StartedAt}}",actual.containerId()));
        var unknown=proxyProbe(client,proxyProbeRequest());assertEquals(ObservedState.UNKNOWN,unknown.payload().state());assertNull(reconcile(client,unknown).readyProof());
        assertFalse(jdbc.queryForObject("select enabled from enterprise_ai_model where id=100",Boolean.class));assertNull(jdbc.queryForObject("select active_revision from enterprise_ai_model where id=100",Long.class));
    }
    @Test void signingKeyMustBePrivateCanonicalAndMatchTheIndependentNodeTrustRing() throws Exception {
        Path wrong=TLS.root.resolve("wrong-node.pkcs8");Files.write(wrong,key().getPrivate().getEncoded());Files.setPosixFilePermissions(wrong,PosixFilePermissions.fromString("rw-------"));
        assertEquals("NODE_OBSERVER_CONFIGURATION_UNAVAILABLE",assertThrows(EnterpriseException.class,()->new DeploymentNodeObserver(TLS.root.resolve("bad-observer"),"node",wrong,json,store,serving,verifier,loader)).code());
        Files.setPosixFilePermissions(wrong,PosixFilePermissions.fromString("rw-r-----"));
        assertEquals("NODE_OBSERVER_CONFIGURATION_UNAVAILABLE",assertThrows(EnterpriseException.class,()->new DeploymentNodeObserver(TLS.root.resolve("bad-observer"),"node",wrong,json,store,serving,verifier,loader)).code());
        Path link=TLS.root.resolve("node-key-link");Files.createSymbolicLink(link,NODE_FILE);
        assertEquals("NODE_OBSERVER_CONFIGURATION_UNAVAILABLE",assertThrows(EnterpriseException.class,()->new DeploymentNodeObserver(TLS.root.resolve("bad-observer"),"node",link,json,store,serving,verifier,loader)).code());
        assertEquals("PROXY_OBSERVER_CONFIGURATION_UNAVAILABLE",assertThrows(EnterpriseException.class,()->new DeploymentProxyObserver(TLS.root.resolve("bad-proxy-observer"),"proxy",NODE_FILE,json,store,serving,verifier,loader)).code());
        assertEquals("PROXY_OBSERVER_CONFIGURATION_UNAVAILABLE",assertThrows(EnterpriseException.class,()->new DeploymentProxyObserver(TLS.root.resolve("bad-proxy-observer"),"proxy",wrong,json,store,serving,verifier,loader)).code());
        Path config=TLS.root.resolve("insecure-worker.json");Files.writeString(config,json.write(new DeploymentCoordinatorWorker.Configuration(1,"http://localhost:"+transport.localPort()+"/internal/ai/deployment","coordinator","business",TLS.root.resolve("invalid-worker").toString(),TLS.clients.get("worker").toString(),TLS.trust.toString(),TLS.password,TLS.password)));
        Files.setPosixFilePermissions(config,PosixFilePermissions.fromString("rw-------"));
        assertEquals("DEPLOYMENT_WORKER_CONFIGURATION_UNAVAILABLE",assertThrows(EnterpriseException.class,()->new DeploymentCoordinatorWorker(config)).code());
        Files.setPosixFilePermissions(config,PosixFilePermissions.fromString("rw-r-----"));
        assertEquals("DEPLOYMENT_WORKER_CONFIGURATION_UNAVAILABLE",assertThrows(EnterpriseException.class,()->new DeploymentCoordinatorWorker(config)).code());
    }
    private DeploymentCoordinatorController.ProbeRequest probeRequest(){return new DeploymentCoordinatorController.ProbeRequest(1,coordinatorLease.id(),coordinatorLease.fence(),target,UUID.randomUUID().toString(),UUID.randomUUID().toString());}
    private void actualWorkerProcessDeathResumesTheOriginalSignedEventAndContainer(DockerPackageLoader.LoadedNode loaded,String started) throws Exception {
        Path config=TLS.root.resolve("worker-client.json"),journal=TLS.root.resolve("worker-journal"),marker=TLS.root.resolve("worker-crash-marker");
        Files.writeString(config,json.write(new DeploymentCoordinatorWorker.Configuration(1,"https://localhost:"+transport.localPort()+"/internal/ai/deployment","coordinator","business",journal.toString(),TLS.clients.get("worker").toString(),TLS.trust.toString(),TLS.password,TLS.password)));
        Files.setPosixFilePermissions(config,PosixFilePermissions.fromString("rw-------"));
        long before=jdbc.queryForObject("select count(*) from enterprise_ai_deployment_observation",Long.class);
        var crashed=child(DeploymentWorkerCrashFixture.class,config,marker);
        try {
            Instant deadline=Instant.now().plusSeconds(25);
            while(!Files.exists(marker) && crashed.isAlive() && Instant.now().isBefore(deadline))Thread.sleep(100);
            assertTrue(Files.exists(marker),"Child JVM did not reach its durable evidence boundary");
            assertEquals(before,jdbc.queryForObject("select count(*) from enterprise_ai_deployment_observation",Long.class));
        }finally{crashed.destroyForcibly();assertTrue(crashed.waitFor(10,TimeUnit.SECONDS));}
        List<Path> signed;try(var paths=Files.list(journal)){signed=paths.filter(path->path.getFileName().toString().endsWith(".signed.json")).toList();}
        assertEquals(1,signed.size());String original=Files.readString(signed.getFirst());var evidence=json.read(original,SignedNode.class);
        assertFalse(Files.exists(journal.resolve(evidence.payload().stamp().eventId()+".receipt.json")));
        var recovered=child(DeploymentCoordinatorWorker.class,config,null);
        try{assertTrue(recovered.waitFor(30,TimeUnit.SECONDS));assertEquals(0,recovered.exitValue(),Files.readString(TLS.root.resolve(DeploymentCoordinatorWorker.class.getSimpleName()+".log")));}finally{if(recovered.isAlive())recovered.destroyForcibly();}
        assertEquals(original,Files.readString(signed.getFirst()));assertTrue(Files.exists(journal.resolve(evidence.payload().stamp().eventId()+".receipt.json")));
        assertEquals(before+1,jdbc.queryForObject("select count(*) from enterprise_ai_deployment_observation",Long.class));
        assertEquals(evidence.payload().stamp().eventId(),jdbc.queryForObject("select latest_observation_id::text from enterprise_ai_serving_member where environment_id='business'",String.class));
        var result=json.read(Files.readString(TLS.root.resolve(DeploymentCoordinatorWorker.class.getSimpleName()+".log")).strip(),DeploymentCoordinatorWorker.Result.class);
        assertEquals("NODES_OBSERVED",result.status());assertEquals(1,result.qualifiedNodes());assertEquals(1,result.observedNodes());
        var another=child(DeploymentCoordinatorWorker.class,config,null);
        try{assertTrue(another.waitFor(30,TimeUnit.SECONDS));assertEquals(0,another.exitValue(),Files.readString(TLS.root.resolve(DeploymentCoordinatorWorker.class.getSimpleName()+".log")));}finally{if(another.isAlive())another.destroyForcibly();}
        assertEquals(before+2,jdbc.queryForObject("select count(*) from enterprise_ai_deployment_observation",Long.class));assertEquals(original,Files.readString(signed.getFirst()));
        assertEquals(started,command("inspect","--format","{{.State.StartedAt}}",loaded.containerId()));
    }
    private static Process child(Class<?> type,Path configuration,Path marker) throws Exception {
        return child(type,configuration,marker,null);
    }
    private static Process child(Class<?> type,Path configuration,Path marker,String phase) throws Exception {
        Path log=TLS.root.resolve(type.getSimpleName()+".log");if(!Files.exists(log))Files.createFile(log,PosixFilePermissions.asFileAttribute(PosixFilePermissions.fromString("rw-------")));
        var args=new ArrayList<String>();
        if(type==DeploymentCoordinatorWorker.class)args.addAll(List.of("python3",Path.of("../../scripts/deployment-coordinator").toAbsolutePath().normalize().toString(),"--config",configuration.toString(),"--jar",Path.of("target/ruoyi-admin.jar").toAbsolutePath().normalize().toString()));
        else args.addAll(List.of(Path.of(System.getProperty("java.home"),"bin/java").toString(),"-cp",System.getProperty("surefire.test.class.path",System.getProperty("java.class.path")),type.getName(),configuration.toString()));
        if(marker!=null)args.add(marker.toString());if(phase!=null)args.add(phase);var builder=new ProcessBuilder(args).redirectErrorStream(true).redirectOutput(log.toFile());builder.environment().put("JAVA_HOME",System.getProperty("java.home"));return builder.start();
    }
    private String probePath(){return "/releases/"+release.id()+"/observations/probe";}
    private SignedNode probe(HttpClient client,DeploymentCoordinatorController.ProbeRequest input) throws Exception {
        var response=request(client,"POST",probePath(),input);assertEquals(200,response.statusCode(),response.body());assertFalse(response.body().contains("synthetic-coordinator-key"));assertFalse(response.body().contains(TLS.root.toString()));return data(response,SignedNode.class);
    }
    private ServingSetService.Receipt submit(HttpClient client,SignedNode node) throws Exception {
        var response=request(client,"POST","/releases/"+release.id()+"/observations",new ObservationRequest(coordinatorLease.id(),node));assertEquals(200,response.statusCode(),response.body());return data(response,ServingSetService.Receipt.class);
    }
    private String receivePath(){return "/releases/"+release.id()+"/actions/receive";}
    private String proxyProbePath(){return "/releases/"+release.id()+"/observations/proxy-probe";}
    private DeploymentCoordinatorController.ReceiveRequest receiveRequest(){return new DeploymentCoordinatorController.ReceiveRequest(1,coordinatorLease.id(),coordinatorLease.fence());}
    private DeploymentCoordinatorController.ProxyProbeRequest proxyProbeRequest(){return new DeploymentCoordinatorController.ProxyProbeRequest(1,coordinatorLease.id(),coordinatorLease.fence(),UUID.randomUUID().toString(),UUID.randomUUID().toString());}
    private SignedProxy proxyProbe(HttpClient client,DeploymentCoordinatorController.ProxyProbeRequest input) throws Exception {
        var response=request(client,"POST",proxyProbePath(),input);assertEquals(200,response.statusCode(),response.body());assertFalse(response.body().contains("synthetic-coordinator-key"));assertFalse(response.body().contains(TLS.root.toString()));return data(response,SignedProxy.class);
    }
    private Reconciliation reconcile(HttpClient client,SignedProxy proof) throws Exception {
        var response=request(client,"POST","/releases/"+release.id()+"/reconcile",new ReconcileRequest(coordinatorLease.id(),coordinatorLease.fence(),proof));assertEquals(200,response.statusCode(),response.body());return data(response,Reconciliation.class);
    }
    private void recordAllNodes(HttpClient client) throws Exception {
        for(var fixed:targets){var request=new DeploymentCoordinatorController.ProbeRequest(1,coordinatorLease.id(),coordinatorLease.fence(),fixed,UUID.randomUUID().toString(),UUID.randomUUID().toString());var proof=probe(client,request);assertEquals(ObservedState.READY,proof.payload().state());assertTrue(submit(client,proof).qualified());}
    }
    private DockerPackageLoader.LoadedProxy awaitProxyReady(HttpClient client) throws Exception {
        Instant until=Instant.now().plusSeconds(20);DockerPackageLoader.LoadedProxy value;
        do {var response=request(client,"POST",receivePath(),receiveRequest());assertEquals(200,response.statusCode(),response.body());value=data(response,DockerPackageLoader.LoadedProxy.class);if(value.ready())return value;Thread.sleep(500);}while(Instant.now().isBefore(until));
        assertTrue(value.ready(),"Actual receiving proxy did not read the fixed complete configuration");return value;
    }
    private Map<String,Object> proxyHttp(String container,String method,String path,boolean authorized) throws Exception {
        String script="""
            import http.client, json, os, sys
            connection=http.client.HTTPConnection('127.0.0.1',4001,timeout=5)
            headers={'Authorization':'Bearer '+os.environ['DW_PROXY_MASTER_KEY']} if sys.argv[3]=='true' else {}
            connection.request(sys.argv[1],sys.argv[2],headers=headers)
            response=connection.getresponse()
            print(json.dumps({'status':response.status,'body':json.loads(response.read(65537))}))
            connection.close()
            """;
        return json.read(command("exec",container,"python","-c",script,method,path,Boolean.toString(authorized)),Map.class);
    }
    private void renew(HttpClient client) throws Exception {
        var response=request(client,"POST","/claims/"+operation+"/renew",new RenewRequest(coordinatorLease.id(),coordinatorLease.fence(),coordinatorLease.sequence()));assertEquals(200,response.statusCode(),response.body());coordinatorLease=data(response,Lease.class);
    }
    private DockerPackageLoader.LoadedNode awaitReady(HttpClient client) throws Exception {
        return awaitReady(client,target);
    }
    private DockerPackageLoader.LoadedNode awaitReady(HttpClient client,ServingSetService.Target fixed) throws Exception {
        Instant until=Instant.now().plusSeconds(45);DockerPackageLoader.LoadedNode value;
        do {
            var response=request(client,"POST","/releases/"+release.id()+"/actions/load",new DeploymentCoordinatorController.LoadRequest(1,coordinatorLease.id(),coordinatorLease.fence(),fixed));
            assertEquals(200,response.statusCode(),response.body());assertFalse(response.body().contains("synthetic-coordinator-key"));assertFalse(response.body().contains(TLS.root.toString()));value=data(response,DockerPackageLoader.LoadedNode.class);
            if(value.ready())return value;Thread.sleep(1500);
        }while(Instant.now().isBefore(until));assertTrue(value.ready(),"Actual HTTP-loaded LiteLLM did not become ready");return value;
    }
    @AfterEach void removeOnlyThisExecutorContainers() throws Exception {
        String owner=Files.readString(TLS.root.resolve("executor/.identity")).strip();assertEquals(owner,UUID.fromString(owner).toString());
        for(String id:command("container","ls","-aq","--filter","label=daswork.executor="+owner).lines().toList()) {
            assertTrue(id.matches("[0-9a-f]{12,64}"));assertEquals(owner,command("inspect","--format","{{index .Config.Labels \"daswork.executor\"}}",id).strip());command("rm","--force",id);
        }
    }
    @AfterAll static void cleanup() throws Exception {
        try {if(networkCreated){assertEquals(NETWORK_OWNER,command("network","inspect","--format","{{index .Labels \"daswork.http-execution-test\"}}",NETWORK).strip());command("network","rm",NETWORK);}}finally{TLS.close();}
    }
    private static synchronized String network(){try{if(!networkCreated){command("network","create","--internal","--label","daswork.http-execution-test="+NETWORK_OWNER,NETWORK);networkCreated=true;}return NETWORK;}catch(Exception failure){throw new IllegalStateException("Cannot create isolated execution network",failure);}}
    private static Path signerFile(String name,KeyPair pair){try{Path path=TLS.root.resolve(name+".pkcs8");Files.write(path,pair.getPrivate().getEncoded());Files.setPosixFilePermissions(path,PosixFilePermissions.fromString("rw-------"));return path;}catch(Exception failure){throw new IllegalStateException(failure);}}
    private static Path docker(){String configured=System.getProperty("deployment.test.docker");if(configured!=null)return Path.of(configured);for(String folder:System.getenv("PATH").split(java.io.File.pathSeparator)){Path file=Path.of(folder).resolve("docker");if(Files.isExecutable(file))return file;}throw new IllegalStateException("Docker executable required for physical acceptance");}
    private static String command(String... arguments) throws Exception {
        var args=new ArrayList<String>();args.add(DOCKER.toString());args.addAll(List.of(arguments));var child=new ProcessBuilder(args).redirectError(ProcessBuilder.Redirect.DISCARD).start();
        try {assertTrue(child.waitFor(30,TimeUnit.SECONDS),"Isolated Docker command timed out");String result=new String(child.getInputStream().readNBytes(65537),java.nio.charset.StandardCharsets.UTF_8);assertEquals(0,child.exitValue(),"Isolated Docker command failed");return result;}finally{if(child.isAlive())child.destroyForcibly();}
    }
    private Claim claim() throws Exception {var response=request(TLS.client("worker"),"POST","/claims",new ClaimsRequest("coordinator","business"));assertEquals(200,response.statusCode(),response.body());var value=data(response,Claim.class);coordinatorLease=value.lease();return value;}
    private ServingSetService.Snapshot snapshot(){return store.tx(()->serving.snapshot("business"));}
    private <T>T data(HttpResponse<String> response,Class<T> type){return json.read(json.write(json.read(response.body(),Map.class).get("data")),type);}
    private HttpResponse<String> request(HttpClient client,String method,String path,Object body) throws Exception {var request=HttpRequest.newBuilder(URI.create("https://localhost:"+transport.localPort()+"/internal/ai/deployment"+path)).timeout(Duration.ofSeconds(40)).header("Content-Type","application/json").method(method,body==null?HttpRequest.BodyPublishers.noBody():HttpRequest.BodyPublishers.ofString(json.write(body))).build();return client.send(request,HttpResponse.BodyHandlers.ofString());}
    private void assertError(HttpResponse<String> response,int status,String code){assertEquals(status,response.statusCode(),response.body());assertEquals(code,json.read(response.body(),Map.class).get("errorCode"));}
    private String operation(){String id=UUID.randomUUID().toString(),command=UUID.randomUUID().toString(),session=UUID.randomUUID().toString();store.tx(()-> {
        jdbc.update("insert into enterprise_command(command_id,actor_id,command_type,target,request_hash,result,command_hash_key_id,hash_algorithm,canonical_version) values(?,1,'AI_FIXTURE','100',repeat('a',64),'{}'::jsonb,'outer','HMAC_SHA256','COMMAND_JSON_V1')",command);
        jdbc.update("insert into enterprise_ai_origin_session(ref,token_fingerprint,actor_id,auth_version,expires_at,last_activity) values(?::uuid,?,1,1,now()+interval '1 hour',now())",session,UUID.randomUUID().toString().replace("-","")+"a".repeat(32));
        jdbc.update("insert into enterprise_ai_operation(id,origin_command_id,actor_id,actor_login,actor_auth_version,origin_session_ref,kind,target_type,target_id,phase,intent) values(?::uuid,?,1,'fixture.admin',1,?::uuid,'RESOURCE_CLEANUP','MODEL',100,'CLEANUP','{}'::jsonb)",id,command,session);return null;});return id;}
    private static String pin(String identity){try{return DeploymentServiceIdentity.fingerprint(TLS.certificate(identity));}catch(Exception failure){throw new IllegalStateException(failure);}}
    private static String ring(String id,KeyPair key){return id+":"+Base64.getEncoder().encodeToString(key.getPublic().getEncoded());}
    private static KeyPair key(){try{return KeyPairGenerator.getInstance("Ed25519").generateKeyPair();}catch(GeneralSecurityException failure){throw new IllegalStateException(failure);}}
    private static String sign(KeyPair key,byte[] payload){try{var signer=Signature.getInstance("Ed25519");signer.initSign(key.getPrivate());signer.update(payload);return Base64.getEncoder().encodeToString(signer.sign());}catch(GeneralSecurityException failure){throw new IllegalStateException(failure);}}
    private static String material(int value){byte[] bytes=new byte[32];Arrays.fill(bytes,(byte)value);return Base64.getEncoder().encodeToString(bytes);}
}
