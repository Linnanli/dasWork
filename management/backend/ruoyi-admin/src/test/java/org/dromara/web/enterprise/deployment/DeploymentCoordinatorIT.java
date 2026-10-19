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
import java.nio.file.Path;
import java.security.*;
import java.time.*;
import java.util.*;
import static org.dromara.web.enterprise.deployment.DeploymentLeaseService.*;
import static org.dromara.web.enterprise.deployment.DeploymentPackageService.*;
import static org.dromara.web.enterprise.deployment.DeploymentEvidenceVerifier.*;
import static org.dromara.web.enterprise.deployment.DeploymentCoordinatorService.*;
import static org.junit.jupiter.api.Assertions.*;

/** Real Spring/Jetty HTTP, client certificates, PG, Redis, encrypted credential volume and signed artifacts. Nodes remain synthetic. */
@Tag("integration") @Testcontainers @ActiveProfiles({"management","enterprise"})
@SpringBootTest(classes=org.dromara.DromaraApplication.class,webEnvironment=SpringBootTest.WebEnvironment.RANDOM_PORT)
class DeploymentCoordinatorIT {
    private static final DeploymentTestTls TLS=new DeploymentTestTls();
    private static final String PASSWORD=UUID.randomUUID().toString();
    private static final KeyPair ARTIFACT=key(),NODE=key(),PROXY=key();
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
        p.add("logging.file.path",()->"target/deployment-integration-logs");
    }
    @Autowired EnterpriseStore store;@Autowired JdbcTemplate jdbc;@Autowired AiJson json;@Autowired CredentialMetadataRepository metadata;
    @Autowired SecretVersionStore vault;@Autowired DeploymentLeaseService leases;@Autowired DeploymentPackageService packages;@Autowired ServingSetService serving;
    @Autowired DeploymentServiceIdentity identities;@Autowired DeploymentTlsTransport transport;@Autowired DeploymentEvidenceVerifier verifier;
    @Autowired DeploymentLoadAuthority loadAuthority;
    @Value("${local.server.port}") int webPort;
    private String operation,proxyIncarnation;private Release release;private ServingSetService.Target target;private Lease coordinatorLease;
    private final HttpClient plain=HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();
    @BeforeEach void reset() throws Exception {
        jdbc.execute("truncate enterprise_ai_deployment_environment,enterprise_ai_deployment_service_identity,enterprise_ai_provider,enterprise_ai_origin_session,enterprise_command,enterprise_command_claim,enterprise_audit,sys_user_role,sys_user restart identity cascade");jdbc.update("update enterprise_ai_control_state set catalog_version=1 where instance_id=1");
        jdbc.update("insert into sys_user(user_id,user_name,nick_name,account_status) values(1,'fixture.admin','管理员','ACTIVE')");operation=operation();
        store.tx(()-> {leases.register(new Environment("business",Purpose.BUSINESS,2,60));leases.register(new Environment("diagnostic",Purpose.DIAGNOSTIC,2,60));
            identities.register(new DeploymentServiceIdentity.Registration("worker-service","coordinator",pin("worker"),Set.of("business")));identities.register(new DeploymentServiceIdentity.Registration("diagnostic-service","diagnostic-worker",pin("diagnostic"),Set.of("diagnostic")));
            jdbc.update("insert into enterprise_ai_provider(id,name,current_config_version) values(20,'fixture',1)");jdbc.update("insert into enterprise_ai_provider_config_revision(provider_id,revision,protocol_profile_id,endpoint) values(20,1,'OPENAI_CHAT_COMPLETIONS_V1','https://provider.test/v1')");return null;});
        String command=UUID.randomUUID().toString();var staged=vault.stage(new SecretVersionStore.Request(1,1,command,20,null,1,SecretVersionStore.Mutation.REPLACE,List.of(new SecretVersionStore.Field("apiKey",SecretVersionStore.Action.REPLACE,"synthetic-coordinator-key"))));
        store.tx(()-> {metadata.register(staged);metadata.bind(command,operation);metadata.available(staged.secretRef(),operation);
            jdbc.update("insert into enterprise_ai_model(id,alias,display_name) values(100,'fixture','模型')");var revision=new RevisionView("100","1","20","1","1","deepseek-flash","deepseek-flash",List.of("TEXT"),8192L,128L,List.of("STREAMING","TOOLS","MULTI_TURN"),"a".repeat(64),List.of(),null);
            jdbc.update("insert into enterprise_ai_model_revision(model_id,revision,provider_id,provider_config_version,credential_version,config_digest,snapshot) values(100,1,20,1,1,?,?::jsonb)",revision.configDigest(),json.write(revision));packages.queue(operation,"business",new Mapping(100,1));return null;});
        Lease builder=store.tx(()->leases.claim("business",operation,"java-builder",UUID.randomUUID().toString()).orElseThrow());Release plan=store.tx(()->packages.prepare(builder,UUID.randomUUID().toString()));release=packages.publish(builder,plan.id());target=new ServingSetService.Target("node-1",UUID.randomUUID().toString(),"node");proxyIncarnation=UUID.randomUUID().toString();
        store.tx(()-> {serving.registerProxy(builder,proxyIncarnation,"proxy");serving.stage(builder,release.id(),List.of(target));leases.release(builder);return null;});
    }
    @AfterAll static void cleanup() throws Exception {TLS.close();}
    @Test void clientCertificateAndPhysicalServicePortAreRequiredRegardlessOfHeadersOrWebRoute() throws Exception {
        var forged=HttpRequest.newBuilder(URI.create("http://127.0.0.1:"+webPort+"/internal/ai/deployment/claims")).header("Content-Type","application/json")
            .header("X-Forwarded-Client-Cert",pin("worker")).header("X-SSL-Client-Verify","SUCCESS").header("Authorization","Bearer web-session")
            .POST(HttpRequest.BodyPublishers.ofString(json.write(new ClaimsRequest("coordinator","business")))).build();assertError(plain.send(forged,HttpResponse.BodyHandlers.ofString()),403,"SERVICE_CHANNEL_REQUIRED");
        assertThrows(java.io.IOException.class,()->request(TLS.client(null),"GET","/releases/"+release.id(),null));
        assertThrows(java.io.IOException.class,()->request(TLS.client("expired"),"GET","/releases/"+release.id(),null));
        assertError(request(TLS.client("outsider"),"GET","/releases/"+release.id(),null),401,"SERVICE_IDENTITY_UNTRUSTED");
        var other=HttpRequest.newBuilder(URI.create("https://localhost:"+transport.localPort()+"/enterprise/setup/status")).GET().build();assertError(TLS.client("worker").send(other,HttpResponse.BodyHandlers.ofString()),403,"SERVICE_ROUTE_DENIED");
        assertThrows(java.io.IOException.class,()->TLS.client("worker").send(HttpRequest.newBuilder(URI.create("https://127.0.0.1:"+transport.localPort()+"/internal/ai/deployment/releases/"+release.id())).GET().build(),HttpResponse.BodyHandlers.ofString()));
    }
    @Test void environmentWorkerAndStrictBodyChecksDoNotCreateUnauthorizedClaims() throws Exception {
        assertError(request(TLS.client("diagnostic"),"POST","/claims",new ClaimsRequest("diagnostic-worker","business")),403,"SERVICE_ENVIRONMENT_DENIED");
        assertError(request(TLS.client("worker"),"POST","/claims",new ClaimsRequest("diagnostic-worker","business")),403,"SERVICE_WORKER_DENIED");
        assertError(request(TLS.client("worker"),"POST","/claims",Map.of("workerId","coordinator","environmentId","business","downloadUrl","https://untrusted.test/package")),400,"VALIDATION_ERROR");
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_deployment_service_claim",Long.class));assertEquals(204,request(TLS.client("diagnostic"),"POST","/claims",new ClaimsRequest("diagnostic-worker","diagnostic")).statusCode());
        assertError(request(TLS.client("diagnostic"),"GET","/releases/"+release.id(),null),403,"SERVICE_ENVIRONMENT_DENIED");
    }
    @Test void actualD01ThroughD05PreservesFixedArtifactRequiresEpochReprobeAndNeverEnablesModel() throws Exception {
        var first=claim();var second=claim();assertEquals(first.lease().id(),second.lease().id());assertEquals(first.desiredVersion(),second.desiredVersion());
        var renewal=request(TLS.client("worker"),"POST","/claims/"+operation+"/renew",new RenewRequest(coordinatorLease.id(),coordinatorLease.fence(),coordinatorLease.sequence()));assertEquals(200,renewal.statusCode());
        assertError(request(TLS.client("worker"),"POST","/claims/"+operation+"/renew",new RenewRequest(coordinatorLease.id(),coordinatorLease.fence(),coordinatorLease.sequence())),409,"DEPLOYMENT_FENCE_STALE");
        var projection=request(TLS.client("worker"),"GET","/releases/"+release.id(),null);assertEquals(200,projection.statusCode());assertTrue(projection.body().contains(release.artifactRef()));assertFalse(projection.body().contains("synthetic-coordinator-key"));assertFalse(projection.body().contains(TLS.root.toString()));
        SignedNode node=node();var observation=request(TLS.client("worker"),"POST","/releases/"+release.id()+"/observations",new ObservationRequest(coordinatorLease.id(),node));assertEquals(200,observation.statusCode());assertTrue(observation.body().contains("CURRENT_MATCH"));
        assertEquals(observation.body(),request(TLS.client("worker"),"POST","/releases/"+release.id()+"/observations",new ObservationRequest(coordinatorLease.id(),node)).body());
        var before=snapshot();var reconcile=reconcile();assertNull(reconcile.readyProof());assertEquals(before.epoch()+1,reconcile.servingSet().epoch());assertEquals(List.of(target.identity()),reconcile.servingSet().receivers());
        assertEquals(200,request(TLS.client("worker"),"POST","/releases/"+release.id()+"/observations",new ObservationRequest(coordinatorLease.id(),node())).statusCode());assertNotNull(reconcile().readyProof());
        assertFalse(jdbc.queryForObject("select enabled from enterprise_ai_model where id=100",Boolean.class));assertNull(jdbc.queryForObject("select active_revision from enterprise_ai_model where id=100",Long.class));
    }
    @Test void pgScopeAndIdentityRevocationApplyToExistingTlsSessionsAndArePermanent() throws Exception {
        HttpClient client=TLS.client("worker");claim();assertEquals(200,request(client,"GET","/releases/"+release.id(),null).statusCode());
        store.tx(()-> {identities.revoke("worker-service","business");return null;});assertError(request(client,"POST","/claims/"+operation+"/renew",new RenewRequest(coordinatorLease.id(),coordinatorLease.fence(),coordinatorLease.sequence())),403,"SERVICE_ENVIRONMENT_DENIED");
        assertError(request(client,"GET","/releases/"+release.id(),null),403,"SERVICE_ENVIRONMENT_DENIED");assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update("update enterprise_ai_deployment_service_scope set state='LIVE',revoked_at=null"));
        store.tx(()-> {identities.revoke("worker-service",null);return null;});assertError(request(client,"GET","/releases/"+release.id(),null),401,"SERVICE_IDENTITY_UNTRUSTED");
        assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update("update enterprise_ai_deployment_service_identity set certificate_fingerprint=repeat('a',64) where id='worker-service'"));
    }
    @Test void d05RequiresExactActualProxyTargetsAndRejectsAnOldReadyReplayAfterARecentFailure() throws Exception {
        claim();assertEquals(200,observe(node(),coordinatorLease).statusCode());long epoch=snapshot().epoch();
        var empty=reconcile(proxyEvidence(List.of(),ObservedState.READY));assertTrue(empty.receipt().qualified());
        assertEquals("SERVING_SET_NOT_READY",empty.readinessReason());assertTrue(empty.servingSet().receivers().isEmpty());
        var wrong=reconcile(proxyEvidence(List.of(new NodeIdentity(target.nodeId(),UUID.randomUUID().toString())),ObservedState.READY));
        assertEquals("RECEIVER_SET_MISMATCH",wrong.receipt().reason());assertEquals(epoch,wrong.servingSet().epoch());
        var wrongPackage=reconcile(proxyEvidence(new ProxyEvidence(stamp(),proxyIncarnation,"b".repeat(64),List.of(target.identity()),ObservedState.READY)));
        assertEquals("RECEIVER_SET_MISMATCH",wrongPackage.receipt().reason());assertEquals(epoch,wrongPackage.servingSet().epoch());
        var wrongProxy=reconcile(proxyEvidence(new ProxyEvidence(stamp(),UUID.randomUUID().toString(),release.manifestDigest(),List.of(target.identity()),ObservedState.READY)));
        assertFalse(wrongProxy.receipt().applied());assertEquals("WRONG_PROXY_IDENTITY",wrongProxy.receipt().reason());assertEquals(epoch,wrongProxy.servingSet().epoch());
        Stamp current=stamp();var oldEpoch=new Stamp(current.eventId(),current.evidenceRef(),current.releaseId(),current.environmentId(),current.stepId(),current.workerId(),current.fence(),epoch-1,current.observedAt(),current.expiresAt());
        var stale=reconcile(proxyEvidence(new ProxyEvidence(oldEpoch,proxyIncarnation,release.manifestDigest(),List.of(target.identity()),ObservedState.READY)));
        assertEquals("OLD_EPOCH",stale.receipt().reason());assertEquals(epoch,stale.servingSet().epoch());
        var first=proxyEvidence(List.of(target.identity()),ObservedState.READY);
        var verified=verifier.verify(first);store.tx(()->serving.observe(coordinatorLease,verified));
        var failed=reconcile(proxyEvidence(List.of(target.identity()),ObservedState.UNKNOWN));
        assertEquals("STATE_UNREADY",failed.receipt().reason());assertTrue(failed.servingSet().receivers().isEmpty());
        var replay=reconcile(first);assertTrue(replay.receipt().applied());assertEquals("RECEIVER_SET_MISMATCH",replay.receipt().reason());
        assertNull(replay.readyProof());assertEquals("SERVING_SET_NOT_READY",replay.readinessReason());assertEquals(epoch,replay.servingSet().epoch());
        assertEquals(failed.receipt().eventId(),jdbc.queryForObject("select latest_observation_id::text from enterprise_ai_serving_set where environment_id='business'",String.class));
        var fresh=reconcile();assertEquals(epoch+1,fresh.servingSet().epoch());assertNull(fresh.readyProof());
        assertEquals(200,observe(node(),coordinatorLease).statusCode());assertNotNull(reconcile().readyProof());
        assertFalse(jdbc.queryForObject("select enabled from enterprise_ai_model where id=100",Boolean.class));
    }
    @Test void tamperedSignaturesAndReusedEventsCannotReplaceAcceptedNodeFacts() throws Exception {
        claim();SignedNode original=node();var payload=original.payload();
        var altered=new NodeEvidence(payload.stamp(),target.nodeId(),target.incarnation(),"b".repeat(64),payload.routeDigests(),ObservedState.READY);
        assertError(observe(new SignedNode("node",altered,original.signature()),coordinatorLease),401,"DEPLOYMENT_EVIDENCE_UNTRUSTED");
        assertEquals(0L,jdbc.queryForObject("select count(*) from enterprise_ai_deployment_observation",Long.class));
        assertEquals(200,observe(original,coordinatorLease).statusCode());
        var conflicting=new NodeEvidence(payload.stamp(),target.nodeId(),target.incarnation(),release.manifestDigest(),payload.routeDigests(),ObservedState.FAILED);
        assertError(observe(new SignedNode("node",conflicting,sign(NODE,verifier.signingBytes("NODE","node",conflicting))),coordinatorLease),409,"DEPLOYMENT_EVENT_CONFLICT");
        assertEquals(1L,jdbc.queryForObject("select count(*) from enterprise_ai_deployment_observation",Long.class));
        var missingStamp=new NodeEvidence(null,target.nodeId(),target.incarnation(),release.manifestDigest(),payload.routeDigests(),ObservedState.READY);
        assertError(observe(new SignedNode("node",missingStamp,original.signature()),coordinatorLease),400,"VALIDATION_ERROR");
    }
    @Test void higherFenceAfterCoordinatorRestartAuditsLateWorkerWithoutAdvancingReceivers() throws Exception {
        claim();Lease old=coordinatorLease;SignedNode late=node();
        var oldProxy=new ProxyEvidence(stamp(),proxyIncarnation,release.manifestDigest(),snapshot().receivers(),ObservedState.READY);
        var signedProxy=new SignedProxy("proxy",oldProxy,sign(PROXY,verifier.signingBytes("PROXY","proxy",oldProxy)));
        store.tx(()-> {leases.release(old);return null;});claim();assertTrue(coordinatorLease.fence()>old.fence());
        assertError(request(TLS.client("worker"),"POST","/claims/"+operation+"/renew",new RenewRequest(old.id(),old.fence(),old.sequence())),409,"DEPLOYMENT_FENCE_STALE");
        var receipt=data(observe(late,old),ServingSetService.Receipt.class);assertFalse(receipt.applied());assertFalse(receipt.qualified());assertEquals("OLD_FENCE",receipt.reason());
        assertError(request(TLS.client("worker"),"POST","/releases/"+release.id()+"/reconcile",new ReconcileRequest(old.id(),old.fence(),signedProxy)),409,"DEPLOYMENT_FENCE_STALE");
        assertTrue(snapshot().receivers().isEmpty());assertEquals(200,observe(node(),coordinatorLease).statusCode());
        assertEquals(2L,jdbc.queryForObject("select count(*) from enterprise_ai_deployment_service_claim",Long.class));
    }
    @Test void cancellationStopsReceivingAdvancementWhileRetainingAuthenticatedObservationAudit() throws Exception {
        claim();assertEquals(200,observe(node(),coordinatorLease).statusCode());
        jdbc.update("update enterprise_ai_operation set cancel_requested=true where id=?::uuid",operation);
        assertEquals(204,request(TLS.client("worker"),"POST","/claims",new ClaimsRequest("coordinator","business")).statusCode());
        var result=reconcile();assertNull(result.readyProof());assertEquals("DEPLOYMENT_OPERATION_NOT_APPLICABLE",result.readinessReason());
        assertTrue(result.servingSet().receivers().isEmpty());assertEquals("QUARANTINED",result.servingSet().members().getFirst().state());
        assertEquals(2L,jdbc.queryForObject("select count(*) from enterprise_ai_deployment_observation",Long.class));
        assertFalse(jdbc.queryForObject("select enabled from enterprise_ai_model where id=100",Boolean.class));
    }
    @Test void concurrentNodeAndProxyEventCollisionCommitsOneFactAndReturnsConflictForTheOther() throws Exception {
        claim();SignedNode node=node();var proxy=new ProxyEvidence(node.payload().stamp(),proxyIncarnation,release.manifestDigest(),snapshot().receivers(),ObservedState.READY);
        var signed=new SignedProxy("proxy",proxy,sign(PROXY,verifier.signingBytes("PROXY","proxy",proxy)));
        var start=new java.util.concurrent.CountDownLatch(1);
        try(var pool=java.util.concurrent.Executors.newFixedThreadPool(2)) {
            var nodeResponse=pool.submit(()-> {start.await();return observe(node,coordinatorLease);});
            var proxyResponse=pool.submit(()-> {start.await();return request(TLS.client("worker"),"POST","/releases/"+release.id()+"/reconcile",new ReconcileRequest(coordinatorLease.id(),coordinatorLease.fence(),signed));});
            start.countDown();var responses=List.of(nodeResponse.get(15,java.util.concurrent.TimeUnit.SECONDS),proxyResponse.get(15,java.util.concurrent.TimeUnit.SECONDS));
            assertEquals(List.of(200,409),responses.stream().map(HttpResponse::statusCode).sorted().toList());
            assertError(responses.stream().filter(r->r.statusCode()==409).findFirst().orElseThrow(),409,"DEPLOYMENT_EVENT_CONFLICT");
        }
        assertEquals(1L,jdbc.queryForObject("select count(*) from enterprise_ai_deployment_observation",Long.class));assertTrue(snapshot().receivers().isEmpty());
    }
    @Test void fixedLoaderGrantOwnsExactMaterialAndWipesBorrowedCopiesEvenWhenConsumerFails() throws Exception {
        claim();var principal=identities.authenticate(TLS.certificate("worker"));
        var grant=loadAuthority.authorize(principal,coordinatorLease.id(),coordinatorLease.fence(),release.id(),target);
        var source=assertInstanceOf(DeploymentSecretSource.class,vault);var borrowed=new java.util.concurrent.atomic.AtomicReference<char[]>();
        source.consume(grant,material-> {
            assertEquals(Set.of(release.manifest().routes().getFirst().secretRef()),material.keySet());
            var fields=material.values().iterator().next();assertEquals(Set.of("apiKey"),fields.keySet());borrowed.set(fields.get("apiKey"));
            assertTrue(Arrays.equals("synthetic-coordinator-key".toCharArray(),borrowed.get()));
            assertThrows(UnsupportedOperationException.class,fields::clear);
        });
        assertTrue(Arrays.equals(new char[borrowed.get().length],borrowed.get()));
        assertThrows(IllegalStateException.class,()->source.consume(grant,material-> {borrowed.set(material.values().iterator().next().get("apiKey"));throw new IllegalStateException("injected consumer failure");}));
        assertTrue(Arrays.equals(new char[borrowed.get().length],borrowed.get()));
        assertError(request(TLS.client("worker"),"POST","/releases/"+release.id()+"/actions/load",new DeploymentCoordinatorController.LoadRequest(1,coordinatorLease.id(),coordinatorLease.fence(),target)),503,"DEPLOYMENT_EXECUTOR_UNAVAILABLE");
        assertError(request(TLS.client("worker"),"POST","/releases/"+release.id()+"/actions/load",new DeploymentCoordinatorController.LoadRequest(2,coordinatorLease.id(),coordinatorLease.fence(),target)),400,"VALIDATION_ERROR");
        assertError(request(TLS.client("diagnostic"),"POST","/releases/"+release.id()+"/actions/load",new DeploymentCoordinatorController.LoadRequest(1,coordinatorLease.id(),coordinatorLease.fence(),target)),403,"SERVICE_ENVIRONMENT_DENIED");
        var probe=new DeploymentCoordinatorController.ProbeRequest(1,coordinatorLease.id(),coordinatorLease.fence(),target,UUID.randomUUID().toString(),UUID.randomUUID().toString());
        assertError(request(TLS.client("worker"),"POST","/releases/"+release.id()+"/observations/probe",probe),503,"NODE_OBSERVER_UNAVAILABLE");
        var receive=new DeploymentCoordinatorController.ReceiveRequest(1,coordinatorLease.id(),coordinatorLease.fence());
        var proxyProbe=new DeploymentCoordinatorController.ProxyProbeRequest(1,coordinatorLease.id(),coordinatorLease.fence(),UUID.randomUUID().toString(),UUID.randomUUID().toString());
        assertError(request(TLS.client("worker"),"POST","/releases/"+release.id()+"/actions/receive",receive),503,"DEPLOYMENT_EXECUTOR_UNAVAILABLE");
        assertError(request(TLS.client("worker"),"POST","/releases/"+release.id()+"/observations/proxy-probe",proxyProbe),503,"PROXY_OBSERVER_UNAVAILABLE");
        jdbc.update("update enterprise_ai_operation set cancel_requested=true where id=?::uuid",operation);
        var denied=assertThrows(EnterpriseException.class,()->source.consume(grant,material->fail("Cancelled grant exposed material")));
        assertEquals("DEPLOYMENT_OPERATION_NOT_APPLICABLE",denied.code());
        assertError(request(TLS.client("worker"),"POST","/releases/"+release.id()+"/actions/load",new DeploymentCoordinatorController.LoadRequest(1,coordinatorLease.id(),coordinatorLease.fence(),target)),409,"DEPLOYMENT_OPERATION_NOT_APPLICABLE");
        assertError(request(TLS.client("worker"),"POST","/releases/"+release.id()+"/observations/probe",probe),409,"DEPLOYMENT_OPERATION_NOT_APPLICABLE");
        assertError(request(TLS.client("worker"),"POST","/releases/"+release.id()+"/actions/receive",receive),409,"DEPLOYMENT_OPERATION_NOT_APPLICABLE");
        assertError(request(TLS.client("worker"),"POST","/releases/"+release.id()+"/observations/proxy-probe",proxyProbe),409,"DEPLOYMENT_OPERATION_NOT_APPLICABLE");
    }
    private HttpResponse<String> observe(SignedNode signed,Lease lease) throws Exception {
        return request(TLS.client("worker"),"POST","/releases/"+release.id()+"/observations",new ObservationRequest(lease.id(),signed));
    }
    private Claim claim() throws Exception {var response=request(TLS.client("worker"),"POST","/claims",new ClaimsRequest("coordinator","business"));assertEquals(200,response.statusCode(),response.body());var value=data(response,Claim.class);coordinatorLease=value.lease();return value;}
    private Reconciliation reconcile() throws Exception {
        return reconcile(proxyEvidence(List.of(target.identity()),ObservedState.READY));
    }
    private SignedProxy proxyEvidence(List<NodeIdentity> receivers,ObservedState state) {
        return proxyEvidence(new ProxyEvidence(stamp(),proxyIncarnation,release.manifestDigest(),receivers,state));
    }
    private SignedProxy proxyEvidence(ProxyEvidence value) {return new SignedProxy("proxy",value,sign(PROXY,verifier.signingBytes("PROXY","proxy",value)));}
    private Reconciliation reconcile(SignedProxy signed) throws Exception {
        var response=request(TLS.client("worker"),"POST","/releases/"+release.id()+"/reconcile",new ReconcileRequest(coordinatorLease.id(),coordinatorLease.fence(),signed));assertEquals(200,response.statusCode(),response.body());return data(response,Reconciliation.class);
    }
    private SignedNode node(){var value=new NodeEvidence(stamp(),target.nodeId(),target.incarnation(),release.manifestDigest(),verifier.routeDigests(release.manifest()),ObservedState.READY);return new SignedNode("node",value,sign(NODE,verifier.signingBytes("NODE","node",value)));}
    private Stamp stamp(){Instant now=EnterpriseStore.instant(jdbc.queryForObject("select clock_timestamp()",java.sql.Timestamp.class));return new Stamp(UUID.randomUUID().toString(),UUID.randomUUID().toString(),release.id(),"business",coordinatorLease.stepId(),coordinatorLease.workerId(),coordinatorLease.fence(),snapshot().epoch(),now.toString(),now.plusSeconds(60).toString());}
    private ServingSetService.Snapshot snapshot(){return store.tx(()->serving.snapshot("business"));}
    private <T>T data(HttpResponse<String> response,Class<T> type){return json.read(json.write(json.read(response.body(),Map.class).get("data")),type);}
    private HttpResponse<String> request(HttpClient client,String method,String path,Object body) throws Exception {var request=HttpRequest.newBuilder(URI.create("https://localhost:"+transport.localPort()+"/internal/ai/deployment"+path)).timeout(Duration.ofSeconds(10)).header("Content-Type","application/json").method(method,body==null?HttpRequest.BodyPublishers.noBody():HttpRequest.BodyPublishers.ofString(json.write(body))).build();return client.send(request,HttpResponse.BodyHandlers.ofString());}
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
