package org.dromara.web.enterprise.deployment;

import cn.hutool.extra.spring.SpringUtil;
import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.command.CommandDigest;
import org.dromara.web.enterprise.credential.*;
import org.dromara.web.enterprise.integration.AiJson;
import org.dromara.web.enterprise.gateway.*;
import org.dromara.web.enterprise.model.AiCatalogContracts.RevisionView;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.support.DefaultListableBeanFactory;
import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.utility.MountableFile;
import tools.jackson.databind.json.JsonMapper;
import java.nio.file.*;
import java.security.*;
import java.util.*;
import java.time.*;
import java.nio.charset.StandardCharsets;
import static org.dromara.web.enterprise.deployment.DeploymentLeaseService.*;
import static org.dromara.web.enterprise.deployment.DeploymentPackageService.*;
import static org.dromara.web.enterprise.deployment.ResourceReferenceService.*;
import static org.junit.jupiter.api.Assertions.*;

/** Real PG plus encrypted secret volume and signed artifact files; no provider call or model activation is performed. */
@Tag("integration")
@Testcontainers
class DeploymentPackageIT {
    private static final String PASSWORD=UUID.randomUUID().toString();
    private static final JsonMapper JSON=JsonMapper.builder().build();
    @TempDir Path temporary;
    private JdbcTemplate jdbc;
    private EnterpriseStore store;
    private DeploymentLeaseService leases;
    private ResourceReferenceService resources;
    private CredentialMetadataRepository metadata;
    private DeploymentPackageService packages;
    private SignedArtifactStore artifacts;
    private final AiJson json=new AiJson(JSON);
    private String operation;
    private static final String SECRET="synthetic-package-api-key";
    @Container static final GenericContainer<?> postgres=new GenericContainer<>("postgres:17-alpine")
        .withEnv("POSTGRES_DB","package_test").withEnv("POSTGRES_USER","package_test").withEnv("POSTGRES_PASSWORD",PASSWORD).withExposedPorts(5432)
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise").toAbsolutePath().normalize()),"/opt/enterprise-database")
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise/bootstrap.sh").toAbsolutePath().normalize()),"/docker-entrypoint-initdb.d/000-enterprise-bootstrap.sh")
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n",2));
    @BeforeAll static void context() {var beans=new DefaultListableBeanFactory();beans.registerSingleton("jsonMapper",JSON);new SpringUtil().postProcessBeanFactory(beans);}
    @BeforeEach void setup() throws Exception {
        var source=new DriverManagerDataSource("jdbc:postgresql://"+postgres.getHost()+":"+postgres.getMappedPort(5432)+"/package_test","package_test",PASSWORD);
        jdbc=new JdbcTemplate(source);
        jdbc.execute("truncate enterprise_ai_task,enterprise_ai_deployment_environment,enterprise_ai_provider,enterprise_ai_origin_session,enterprise_command,enterprise_command_claim,enterprise_audit,sys_oper_log,sys_user_role,sys_user,enterprise_ai_budget_account,enterprise_ai_body_capacity restart identity cascade");
        jdbc.update("update enterprise_ai_control_state set catalog_version=1 where instance_id=1");
        jdbc.update("insert into sys_user(user_id,user_name,nick_name,account_status) values (1,'fixture.admin','管理员','ACTIVE')");
        store=new EnterpriseStore(jdbc,new DataSourceTransactionManager(source),new CommandDigest(JSON,"outer","outer:"+Base64.getEncoder().encodeToString(new byte[32])));
        metadata=new CredentialMetadataRepository(jdbc,json);leases=new DeploymentLeaseService(store,json);resources=new ResourceReferenceService(store,leases,metadata);
        operation=operation();var key=KeyPairGenerator.getInstance("Ed25519").generateKeyPair();
        artifacts=new SignedArtifactStore(temporary.toRealPath().resolve("artifacts"),json,"deployment-test",key.getPrivate(),Map.of("deployment-test",key.getPublic()),Set.of("https://provider.test"));
        packages=new DeploymentPackageService(store,json,leases,resources,metadata,artifacts,Set.of("https://provider.test"));
        store.tx(()-> {leases.register(new Environment("business",Purpose.BUSINESS,2,60));leases.register(new Environment("diagnostic",Purpose.DIAGNOSTIC,2,60));
            jdbc.update("insert into enterprise_ai_provider(id,name,current_config_version) values (20,'fixture provider',1)");
            jdbc.update("insert into enterprise_ai_provider_config_revision(provider_id,revision,protocol_profile_id,endpoint) values (20,1,'OPENAI_CHAT_COMPLETIONS_V1','https://provider.test/v1')");return null;});
        var vault=new EncryptedVolumeSecretStore(JSON,temporary.toRealPath().resolve("vault").toString(),"enc","enc:"+key(1),"fp","fp:"+key(2));
        String command=UUID.randomUUID().toString();
        var staged=vault.stage(new SecretVersionStore.Request(1,1,command,20,null,1,SecretVersionStore.Mutation.REPLACE,List.of(new SecretVersionStore.Field("apiKey",SecretVersionStore.Action.REPLACE,SECRET))));
        store.tx(()-> {metadata.register(staged);metadata.bind(command,operation);metadata.available(staged.secretRef(),operation);
            jdbc.update("insert into enterprise_ai_model(id,alias,display_name) values (100,'one','模型一'),(200,'two','模型二')");
            revision(100,1);revision(100,2);revision(200,1);return null;});
    }

    @Test void queuedCommandBuildsFromLatestWholeCatalogAndPreservesAllActiveRoutes() {
        queue(operation,"business",new Mapping(100,2));
        // The queue was accepted before a later catalog update. The plan is deliberately built after that update.
        active(100,1);active(200,1);jdbc.update("update enterprise_ai_control_state set catalog_version=2 where instance_id=1");
        Lease lease=claim("business",operation);Release plan=prepare(lease);
        assertEquals("2",plan.manifest().catalogVersion());assertEquals(Set.of("m-100-r-1","m-100-r-2","m-200-r-1"),routeIds(plan));
        Release registered=packages.publish(lease,plan.id());assertEquals("REGISTERED",registered.state());
        assertEquals(1L,jdbc.queryForObject("select active_revision from enterprise_ai_model where id=100",Long.class));
        assertEquals(1L,jdbc.queryForObject("select active_revision from enterprise_ai_model where id=200",Long.class));
        assertFalse(jdbc.queryForObject("select bool_or(enabled) from enterprise_ai_model",Boolean.class));
        String manifest=jdbc.queryForObject("select manifest::text from enterprise_ai_deployment_release where id=?::uuid",String.class,plan.id());
        assertFalse(manifest.contains(SECRET));assertTrue(manifest.contains("secretRef"));
    }
    @Test void diagnosticPackageCannotInheritBusinessActiveRoutes() {
        active(200,1);queue(operation,"diagnostic",new Mapping(100,2));
        Lease lease=claim("diagnostic",operation);Release release=prepare(lease);
        assertEquals(Purpose.DIAGNOSTIC,release.manifest().purpose());assertEquals(Set.of("m-100-r-2"),routeIds(release));
        packages.publish(lease,release.id());assertEquals(0L,jdbc.queryForObject("select count(*) from enterprise_ai_deployment_release where environment_id='business'",Long.class));
    }
    @Test void changedCatalogRequiresNewReleaseAndCannotOverwriteOriginalPlanOrSignedFile() throws Exception {
        queue(operation,"business",new Mapping(100,2));Lease lease=claim("business",operation);Release original=prepare(lease);
        active(200,1);jdbc.update("update enterprise_ai_control_state set catalog_version=2 where instance_id=1");
        assertCode("PACKAGE_PLAN_STALE",()->packages.publish(lease,original.id()));
        assertEquals("PLANNED",packages.get(original.id()).state());assertEquals(original,store.tx(()->packages.prepare(lease,original.id())));
        Release fresh=prepare(lease);assertNotEquals(original.id(),fresh.id());assertEquals(Set.of("m-100-r-2","m-200-r-1"),routeIds(fresh));
        assertEquals("REGISTERED",packages.publish(lease,fresh.id()).state());
        try(var paths=Files.list(temporary.toRealPath().resolve("artifacts"))) {assertEquals(2,paths.filter(p->p.toString().endsWith(".manifest.json")).count());}
        assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_deployment_release set manifest='{}'::jsonb where id=?::uuid",original.id()));
    }
    @Test void newUnknownRuntimeDependencyInvalidatesOldPlanWithoutNeedingCatalogChange() {
        queue(operation,"business",new Mapping(100,2));Lease lease=claim("business",operation);Release old=prepare(lease);
        Resource process=new Resource("business","shared-process",UUID.randomUUID().toString());
        store.tx(()-> {resources.register(process,Kind.PROCESS,List.of(new SecretBinding(20,1)));packages.bind(process,new Mapping(100,1));
            resources.add(process,new Owner(OwnerType.UNKNOWN,"attempt-unknown",null),ReferenceState.UNKNOWN);return null;});
        assertCode("PACKAGE_PLAN_STALE",()->packages.publish(lease,old.id()));
        Release fresh=prepare(lease);assertEquals(Set.of("m-100-r-1","m-100-r-2"),routeIds(fresh));assertEquals("REGISTERED",packages.publish(lease,fresh.id()).state());
        assertEquals(ReferenceState.UNKNOWN,resources.references(process).getFirst().state());
    }
    @Test void queuedRollbackTakesOverReservedDeletionAndProtectsLaterIncarnations() {
        Resource route=new Resource("business","route-100-r-1",UUID.randomUUID().toString());
        store.tx(()-> {resources.register(route,Kind.ROUTE,List.of(new SecretBinding(20,1)));packages.bind(route,new Mapping(100,1));return null;});
        Lease cleanup=claim("business",operation);DeletePermit old=store.tx(()->resources.reserve(route,cleanup,UUID.randomUUID().toString()));
        String rollback=operation();queue(rollback,"business",new Mapping(100,1));
        assertEquals("SKIPPED_REFERENCED",jdbc.queryForObject("select state from enterprise_ai_resource_cleanup_claim where id=?::uuid",String.class,old.id()));
        assertCode("DEPLOYMENT_FENCE_STALE",()->store.tx(()->resources.begin(old,cleanup)));
        Resource replacement=new Resource("business",route.resourceId(),UUID.randomUUID().toString());
        store.tx(()-> {resources.register(replacement,Kind.ROUTE,List.of(new SecretBinding(20,1)));packages.bind(replacement,new Mapping(100,1));return null;});
        assertTrue(resources.references(replacement).stream().anyMatch(r->r.type()==OwnerType.QUEUED && rollback.equals(r.operationId())));
        assertThrows(DataAccessException.class,()->store.tx(()-> {jdbc.update("insert into enterprise_ai_resource_route(environment_id,resource_id,incarnation,model_id,revision) values ('business',?,?::uuid,100,2)",replacement.resourceId(),replacement.incarnation());return null;}));
    }
    @Test void unlinkedUnknownDependencyStopsPackageConstructionAndNeverMeansZeroReferences() {
        queue(operation,"business",new Mapping(100,2));Lease lease=claim("business",operation);
        Resource unknown=new Resource("business","unverified-process",UUID.randomUUID().toString());
        store.tx(()-> {resources.register(unknown,Kind.PROCESS,List.of(new SecretBinding(20,1)));resources.add(unknown,new Owner(OwnerType.UNKNOWN,"uncertain",null),ReferenceState.UNKNOWN);return null;});
        assertCode("RESOURCE_DEPENDENCIES_UNVERIFIED",()->prepare(lease));assertEquals(0L,jdbc.queryForObject("select count(*) from enterprise_ai_deployment_release",Long.class));
    }
    @Test void registeredAndRetiredNoSecretProxiesKeepResourceReferencesWithoutInventingModelBindings() throws Exception {
        queue(operation,"business",new Mapping(100,2));Lease lease=claim("business",operation);
        var proxyKey=KeyPairGenerator.getInstance("Ed25519").generateKeyPair();var nodeKey=KeyPairGenerator.getInstance("Ed25519").generateKeyPair();
        var verifier=new DeploymentEvidenceVerifier(json,Map.of("node",nodeKey.getPublic()),Map.of("proxy",proxyKey.getPublic()));
        var serving=new ServingSetService(store,json,leases,resources,packages,verifier);
        String first=UUID.randomUUID().toString(),replacement=UUID.randomUUID().toString();
        store.tx(()-> {serving.registerProxy(lease,first,"proxy");return null;});
        Release initial=prepare(lease);assertEquals(Set.of("m-100-r-2"),routeIds(initial));assertEquals("REGISTERED",packages.publish(lease,initial.id()).state());
        store.tx(()-> {serving.registerProxy(lease,replacement,"proxy");return null;});
        Release next=prepare(lease);assertEquals(Set.of("m-100-r-2"),routeIds(next));assertEquals("REGISTERED",packages.publish(lease,next.id()).state());
        for(String incarnation:List.of(first,replacement)) {
            Resource proxy=ServingSetService.proxy("business",incarnation);assertFalse(resources.references(proxy).isEmpty());
            assertCode("RESOURCE_REFERENCED",()->store.tx(()->resources.reserve(proxy,lease,UUID.randomUUID().toString())));
            assertCode("DEPLOYMENT_STEP_CONFLICT",()->store.tx(()-> {resources.register(proxy,Kind.PROCESS,List.of(new SecretBinding(20,1)));return null;}));
        }
        assertEquals(0L,jdbc.queryForObject("select count(*) from enterprise_ai_resource_route where resource_id='proxy'",Long.class));
        assertEquals(0L,jdbc.queryForObject("select count(*) from enterprise_ai_resource_secret where resource_id='proxy'",Long.class));
    }
    @Test void aNoSecretProcessNamedProxyIsStillUnverifiedWithoutImmutableProxyRegistration() {
        queue(operation,"business",new Mapping(100,2));Lease lease=claim("business",operation);Resource named=ServingSetService.proxy("business",UUID.randomUUID().toString());
        store.tx(()-> {resources.register(named,Kind.PROCESS,List.of());resources.add(named,new Owner(OwnerType.UNKNOWN,"unregistered-proxy",null),ReferenceState.UNKNOWN);return null;});
        assertCode("RESOURCE_DEPENDENCIES_UNVERIFIED",()->prepare(lease));assertEquals(0L,jdbc.queryForObject("select count(*) from enterprise_ai_deployment_release",Long.class));
        assertEquals(ReferenceState.UNKNOWN,resources.references(named).getFirst().state());
    }
    @Test void databaseRejectsRawQueuedIntentWithoutResourceOwnerAndEarlyReferenceRelease() {
        Resource route=new Resource("business","queued-route",UUID.randomUUID().toString());
        store.tx(()-> {resources.register(route,Kind.ROUTE,List.of(new SecretBinding(20,1)));packages.bind(route,new Mapping(100,1));return null;});
        assertQueuedConstraint(()->store.tx(()-> {
            jdbc.update("insert into enterprise_ai_package_request(operation_id,environment_id,model_id,revision) values (?::uuid,'business',100,1)",operation);return null;
        }));
        assertEquals(0L,jdbc.queryForObject("select count(*) from enterprise_ai_package_request",Long.class));
        queue(operation,"business",new Mapping(100,1));
        Reference queued=resources.references(route).getFirst();assertEquals(OwnerType.QUEUED,queued.type());
        assertQueuedConstraint(()->store.tx(()-> {resources.change(route,new Owner(OwnerType.QUEUED,queued.ownerId(),operation),ReferenceState.RELEASED);return null;}));
        assertEquals(ReferenceState.LIVE,resources.references(route).getFirst().state());
        Lease lease=claim("business",operation);
        assertCode("RESOURCE_REFERENCED",()->store.tx(()->resources.reserve(route,lease,UUID.randomUUID().toString())));
    }
    @Test void lateAuditFailureRollsBackPlanArtifactOwnershipAndSecretReferencesTogether() {
        queue(operation,"business",new Mapping(100,2));Lease lease=claim("business",operation);
        jdbc.execute("create function reject_candidate_audit() returns trigger language plpgsql as $$ begin if new.details->>'ownerType'='CANDIDATE' then raise exception 'injected'; end if; return new; end $$");
        jdbc.execute("create trigger reject_candidate_audit before insert on enterprise_ai_deployment_event for each row execute function reject_candidate_audit()");
        try {assertThrows(DataAccessException.class,()->prepare(lease));}
        finally {jdbc.execute("drop trigger reject_candidate_audit on enterprise_ai_deployment_event");jdbc.execute("drop function reject_candidate_audit()");}
        assertEquals(0L,jdbc.queryForObject("select count(*) from enterprise_ai_deployment_release",Long.class));
        assertEquals(0L,jdbc.queryForObject("select count(*) from enterprise_ai_deployment_resource",Long.class));
        assertEquals(0L,jdbc.queryForObject("select count(*) from enterprise_ai_secret_reference",Long.class));
        assertEquals(1L,jdbc.queryForObject("select count(*) from enterprise_ai_package_request",Long.class));
    }
    @Test void restartWithHigherFenceResumesOriginalArtifactAndCannotPublishWithOldLease() {
        queue(operation,"business",new Mapping(100,2));Lease first=claim("business",operation);Release plan=prepare(first);
        Release registered=packages.publish(first,plan.id());store.tx(()-> {leases.release(first);return null;});
        Lease next=claim("business",operation);assertTrue(next.fence()>first.fence());
        var restarted=new DeploymentPackageService(store,json,leases,resources,metadata,artifacts,Set.of("https://provider.test"));
        assertEquals(registered,store.tx(()->restarted.prepare(next,registered.id())));
        assertEquals(registered,restarted.publish(next,registered.id()));assertCode("DEPLOYMENT_FENCE_STALE",()->packages.publish(first,registered.id()));
        assertEquals(1L,jdbc.queryForObject("select count(*) from enterprise_ai_deployment_release",Long.class));
        assertCode("REFERENCE_IN_USE",()->store.tx(()->metadata.reserveDestruction(registered.manifest().routes().getFirst().secretRef(),operation)));
    }
    @Test void retryingOlderRegisteredArtifactCannotRestoreSupersededDesiredIntent() {
        queue(operation,"business",new Mapping(100,2));Lease first=claim("business",operation);Release old=packages.publish(first,prepare(first).id());
        assertEquals(1L,jdbc.queryForObject("select version from enterprise_ai_deployment_desired where environment_id='business'",Long.class));
        store.tx(()-> {leases.release(first);return null;});Lease next=claim("business",operation);Release current=packages.publish(next,prepare(next).id());
        assertNotEquals(old.id(),current.id());assertEquals(2L,jdbc.queryForObject("select version from enterprise_ai_deployment_desired where environment_id='business'",Long.class));
        assertEquals(old,packages.publish(next,old.id()));
        assertEquals(current.id(),jdbc.queryForObject("select release_id::text from enterprise_ai_deployment_desired where environment_id='business'",String.class));
        assertEquals(2L,jdbc.queryForObject("select version from enterprise_ai_deployment_desired where environment_id='business'",Long.class));
        assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_deployment_desired set version=1 where environment_id='business'"));
        assertThrows(DataAccessException.class,()->jdbc.update("delete from enterprise_ai_deployment_desired where environment_id='business'"));
    }
    @Test void generationAndRequestProtectEveryExactMappedIncarnationAndLeaseRevocationDoesNotReleaseThem() {
        Resource route=physical("m-100-r-1",Kind.ROUTE),process=physical("node-1",Kind.PROCESS),artifact=physical("artifact-one",Kind.ARTIFACT);
        String binding=runtime();var temporal=new GatewayBindingLeaseService(store,json);var lease=temporal.issue(binding,uuid());
        GatewayAccountingService accounting=accounting();var request=accounting.recordReservation(request(binding));
        assertEquals(request,accounting.recordReservation(originalRequest(request)));
        for(Resource resource:List.of(route,process,artifact)) {
            assertEquals(Set.of(OwnerType.GENERATION,OwnerType.REQUEST,OwnerType.ATTEMPT),resources.references(resource).stream().map(Reference::type).collect(java.util.stream.Collectors.toSet()));
            assertCode("RESOURCE_REFERENCED",()->store.tx(()->resources.reserve(resource,claim("business",operation),uuid())));
        }
        long version=jdbc.queryForObject("select reference_version from enterprise_ai_deployment_resource where environment_id='business' and resource_id=? and incarnation=?::uuid",Long.class,route.resourceId(),route.incarnation());
        temporal.renew(lease.id(),1);temporal.revoke(lease.id());
        assertEquals(3,resources.references(route).size());
        assertEquals(version,jdbc.queryForObject("select reference_version from enterprise_ai_deployment_resource where environment_id='business' and resource_id=? and incarnation=?::uuid",Long.class,route.resourceId(),route.incarnation()));
    }
    @Test void accountingSettlementAloneDoesNotReleaseInFlightExecution() {
        Resource route=physical("m-100-r-1",Kind.ROUTE);String binding=runtime();var accounting=accounting();var receipt=accounting.recordReservation(request(binding));
        dispatch(receipt,"DISPATCHED");assertEquals("SETTLED",accounting.settleVerified(receipt.attemptId(),uuid(),"0.1","fixture:usage"));
        closeGeneration(binding);assertEquals(2,resources.references(route).size());
        assertCode("RESOURCE_REFERENCED",()->store.tx(()->resources.reserve(route,claim("business",operation),uuid())));
        dispatch(receipt,"SUCCEEDED");assertTrue(resources.references(route).isEmpty());
        assertEquals(CleanupState.RESERVED,store.tx(()->resources.reserve(route,claim("business",operation),uuid())).state());
    }
    @Test void cancellationWithoutVerifiedAccountingRetainsResourcesAndUnknownCannotBeDowngradedOrReleased() {
        Resource route=physical("m-100-r-1",Kind.ROUTE);String binding=runtime();var accounting=accounting();var receipt=accounting.recordReservation(request(binding));
        dispatch(receipt,"CANCELLED");closeGeneration(binding);assertEquals(2,resources.references(route).size());
        assertEquals("UNKNOWN",accounting.markUnknown(receipt.attemptId(),uuid(),"fixture:lost-usage"));
        assertEquals("CANCELLED",jdbc.queryForObject("select dispatch_state from enterprise_ai_attempt where id=?::uuid",String.class,receipt.attemptId()));
        assertTrue(resources.references(route).stream().allMatch(r->r.state()==ReferenceState.UNKNOWN));
        assertCode("DISPATCH_RESULT_UNKNOWN",()->accounting.rejectBeforeDispatch(receipt.attemptId(),uuid(),"fixture:cancel"));
        assertThrows(org.springframework.transaction.TransactionSystemException.class,()->store.tx(()->{jdbc.update("update enterprise_ai_resource_reference set state='RELEASED' where owner_type='ATTEMPT'");return null;}));
        assertThrows(org.springframework.transaction.TransactionSystemException.class,()->store.tx(()->{jdbc.update("update enterprise_ai_resource_reference set state='LIVE' where owner_type='REQUEST'");return null;}));
        assertEquals("SETTLED",accounting.settleVerified(receipt.attemptId(),uuid(),"0.1","fixture:late-usage"));assertTrue(resources.references(route).isEmpty());
    }
    @Test void unknownDispatchRemainsProtectedAfterLateCostSettlementAndRebuildInheritsOriginalUnknownOwners() {
        Resource first=physical("m-100-r-1",Kind.ROUTE);String binding=runtime();var accounting=accounting();var receipt=accounting.recordReservation(request(binding));
        dispatch(receipt,"DISPATCHED");accounting.markUnknown(receipt.attemptId(),uuid(),"fixture:network");closeGeneration(binding);
        var restarted=new GatewayAccountingService(store,json,"CNY","Asia/Shanghai");assertEquals("SETTLED",restarted.settleVerified(receipt.attemptId(),uuid(),"0.1","fixture:late-bill"));
        assertTrue(resources.references(first).stream().allMatch(r->r.state()==ReferenceState.UNKNOWN));
        Resource replacement=physical("m-100-r-1",Kind.ROUTE);assertEquals(2,resources.references(replacement).size());
        assertTrue(resources.references(replacement).stream().allMatch(r->r.state()==ReferenceState.UNKNOWN));
        assertEquals(Set.of(receipt.requestId(),receipt.attemptId()),resources.references(replacement).stream().map(Reference::ownerId).collect(java.util.stream.Collectors.toSet()));
        dispatch(receipt,"FAILED");assertTrue(resources.references(first).isEmpty());assertTrue(resources.references(replacement).isEmpty());
    }
    @Test void upperBoundReviewAndTerminalExecutionKeepOriginalResources() {
        Resource route=physical("m-100-r-1",Kind.ROUTE);String binding=runtime();var accounting=accounting();var receipt=accounting.recordReservation(request(binding));
        dispatch(receipt,"FAILED");assertEquals("REVIEW_REQUIRED",accounting.settleVerified(receipt.attemptId(),uuid(),"0.6","fixture:over-bound"));closeGeneration(binding);
        assertEquals(2,resources.references(route).size());assertTrue(resources.references(route).stream().allMatch(r->r.state()==ReferenceState.UNKNOWN));
        assertCode("RESOURCE_REFERENCED",()->store.tx(()->resources.reserve(route,claim("business",operation),uuid())));
    }
    @Test void rejectionBeforeDispatchReleasesOnlyRequestAndAttemptUntilGenerationCloses() {
        Resource route=physical("m-100-r-1",Kind.ROUTE);String binding=runtime();var accounting=accounting();var receipt=accounting.recordReservation(request(binding));
        assertEquals("RELEASED",accounting.rejectBeforeDispatch(receipt.attemptId(),uuid(),"fixture:revoked"));
        assertEquals(List.of(OwnerType.GENERATION),resources.references(route).stream().map(Reference::type).toList());
        closeGeneration(binding);assertTrue(resources.references(route).isEmpty());
    }
    @Test void executingDeletionRejectsNewGenerationAndRollsBackItsOwnership() {
        Resource route=physical("m-100-r-1",Kind.ROUTE);var lease=claim("business",operation);
        var permit=store.tx(()->resources.reserve(route,lease,uuid()));store.tx(()->resources.begin(permit,lease));
        assertCode("RESOURCE_DELETION_IN_PROGRESS",this::runtime);assertEquals(0L,jdbc.queryForObject("select count(*) from enterprise_ai_generation",Long.class));
        assertEquals(0L,jdbc.queryForObject("select count(*) from enterprise_ai_binding",Long.class));assertTrue(resources.references(route).isEmpty());
    }
    @Test void newGenerationTakesOverReservedCleanupAndOldDeletePermitCannotExecute() {
        Resource route=physical("m-100-r-1",Kind.ROUTE);var lease=claim("business",operation);var permit=store.tx(()->resources.reserve(route,lease,uuid()));
        String binding=runtime();assertEquals("SKIPPED_REFERENCED",jdbc.queryForObject("select state from enterprise_ai_resource_cleanup_claim where id=?::uuid",String.class,permit.id()));
        assertEquals("GENERATION",jdbc.queryForObject("select takeover_owner_type from enterprise_ai_resource_cleanup_claim where id=?::uuid",String.class,permit.id()));
        assertCode("DEPLOYMENT_FENCE_STALE",()->store.tx(()->resources.begin(permit,lease)));
        closeGeneration(binding);assertTrue(resources.references(route).isEmpty());
        assertEquals(CleanupState.RESERVED,store.tx(()->resources.reserve(route,lease,uuid())).state());
    }
    @Test void lateReferenceAuditFailureRollsBackRequestBudgetBodyAndOwnerChangesTogether() {
        Resource route=physical("m-100-r-1",Kind.ROUTE);String binding=runtime();var accounting=accounting();
        jdbc.execute("create function reject_attempt_reference_audit() returns trigger language plpgsql as $$ begin if new.details->>'ownerType'='ATTEMPT' then raise exception 'injected'; end if; return new; end $$");
        jdbc.execute("create trigger reject_attempt_reference_audit before insert on enterprise_ai_deployment_event for each row execute function reject_attempt_reference_audit()");
        try {assertThrows(DataAccessException.class,()->accounting.recordReservation(request(binding)));}
        finally {jdbc.execute("drop trigger reject_attempt_reference_audit on enterprise_ai_deployment_event");jdbc.execute("drop function reject_attempt_reference_audit()");}
        for(String table:List.of("enterprise_ai_request","enterprise_ai_attempt","enterprise_ai_body_chunk","enterprise_ai_ledger_entry","enterprise_ai_capacity_reservation"))assertEquals(0L,jdbc.queryForObject("select count(*) from "+table,Long.class));
        assertEquals(0,jdbc.queryForObject("select reserved from enterprise_ai_budget_account",java.math.BigDecimal.class).signum());
        assertEquals(List.of(OwnerType.GENERATION),resources.references(route).stream().map(Reference::type).toList());
    }
    @Test void rawGenerationOrOwnerReleaseCannotBypassTheSameTransactionRegistry() {
        Resource route=physical("m-100-r-1",Kind.ROUTE);
        assertThrows(org.springframework.transaction.TransactionSystemException.class,()->store.tx(()->{runtimeRows();return null;}));
        assertEquals(0L,jdbc.queryForObject("select count(*) from enterprise_ai_generation",Long.class));String binding=runtime();
        assertThrows(org.springframework.transaction.TransactionSystemException.class,()->store.tx(()->{jdbc.update("update enterprise_ai_resource_reference set state='RELEASED' where owner_type='GENERATION'");return null;}));
        assertEquals(1,resources.references(route).size());closeGeneration(binding);assertTrue(resources.references(route).isEmpty());
    }
    @Test void dependencyCensusReadsOriginalGenerationBindingLeaseAndAttemptFromTheSamePgSnapshot() {
        Resource route=physical("m-100-r-1",Kind.ROUTE);String binding=runtime();
        var lease=new GatewayBindingLeaseService(store,json).issue(binding,uuid());var receipt=accounting().recordReservation(request(binding));
        var snapshot=new GatewayDependencySnapshotService(store).resource(route);
        assertEquals(route,snapshot.resource());assertEquals("PRESENT",snapshot.physicalState());assertEquals(1,snapshot.catalogVersion());
        assertEquals(jdbc.queryForObject("select reference_version from enterprise_ai_deployment_resource where environment_id=? and resource_id=? and incarnation=?::uuid",Long.class,route.environmentId(),route.resourceId(),route.incarnation()),snapshot.referenceVersion());
        assertEquals(3,snapshot.references().size());assertEquals(1,snapshot.generations().size());assertEquals(1,snapshot.bindings().size());assertEquals(1,snapshot.leases().size());assertEquals(1,snapshot.attempts().size());
        var generation=snapshot.generations().getFirst();assertEquals(lease.taskId(),generation.taskId());assertEquals(1,generation.generation());assertEquals("READY",generation.state());assertEquals("100",generation.modelId());assertEquals(1,generation.modelRevision());
        assertEquals(binding,snapshot.bindings().getFirst().id());assertEquals("BUSINESS",snapshot.bindings().getFirst().purpose());assertNull(snapshot.bindings().getFirst().checkId());
        assertEquals(lease.id(),snapshot.leases().getFirst().id());assertTrue(snapshot.leases().getFirst().fresh());assertEquals(1,snapshot.leases().getFirst().sequence());
        assertEquals(receipt.requestId(),snapshot.attempts().getFirst().requestId());assertEquals(receipt.attemptId(),snapshot.attempts().getFirst().id());assertEquals("RESERVED",snapshot.attempts().getFirst().dispatchState());assertEquals("RESERVED",snapshot.attempts().getFirst().accountingState());
        assertFalse(snapshot.asOf().isBefore(lease.issuedAt()));assertTrue(snapshot.asOf().isBefore(lease.expiresAt()));
        String serialized=json.write(snapshot);for(String privateValue:List.of(SECRET,lease.sessionRef(),lease.executionInstanceId(),"fixture","secretRef","payload_hash","authorization"))assertFalse(serialized.contains(privateValue));
    }
    @Test void dependencyCensusKeepsClosedGenerationAndRevokedLeaseWhenOriginalDispatchRemainsUnknown() {
        Resource route=physical("m-100-r-1",Kind.ROUTE);String binding=runtime();var temporal=new GatewayBindingLeaseService(store,json);var lease=temporal.issue(binding,uuid());
        var accounting=accounting();var receipt=accounting.recordReservation(request(binding));dispatch(receipt,"DISPATCHED");accounting.markUnknown(receipt.attemptId(),uuid(),"fixture:lost-terminal");
        temporal.revoke(lease.id());closeGeneration(binding);accounting.settleVerified(receipt.attemptId(),uuid(),"0.1","fixture:late-bill");
        var snapshot=new GatewayDependencySnapshotService(store).resource(route);
        assertEquals("CLOSED",snapshot.generations().getFirst().state());assertEquals("ACTIVE",snapshot.bindings().getFirst().state());
        assertEquals("REVOKED",snapshot.leases().getFirst().state());assertEquals(2,snapshot.leases().getFirst().sequence());assertFalse(snapshot.leases().getFirst().fresh());
        assertEquals("UNKNOWN",snapshot.attempts().getFirst().dispatchState());assertEquals("SETTLED",snapshot.attempts().getFirst().accountingState());assertEquals(2,snapshot.references().size());assertTrue(snapshot.references().stream().allMatch(r->r.state()==ReferenceState.UNKNOWN));
        assertCode("RESOURCE_REFERENCED",()->store.tx(()->resources.reserve(route,claim("business",operation),uuid())));
    }
    @Test void emptyDependencyCensusIsVersionedAndDoesNotAuthorizeLaterCleanup() {
        Resource route=physical("m-100-r-1",Kind.ROUTE);String binding=runtime();var accounting=accounting();var receipt=accounting.recordReservation(request(binding));
        dispatch(receipt,"CANCELLED");accounting.settleVerified(receipt.attemptId(),uuid(),"0.1","fixture:complete");closeGeneration(binding);
        var query=new GatewayDependencySnapshotService(store);var empty=query.resource(route);
        assertTrue(empty.references().isEmpty());assertTrue(empty.generations().isEmpty());assertTrue(empty.bindings().isEmpty());assertTrue(empty.leases().isEmpty());assertTrue(empty.attempts().isEmpty());
        String next=runtime();var fresh=query.resource(route);assertTrue(fresh.referenceVersion()>empty.referenceVersion());assertFalse(fresh.asOf().isBefore(empty.asOf()));assertEquals(1,fresh.references().size());assertEquals(next,fresh.bindings().getFirst().id());
        assertCode("RESOURCE_REFERENCED",()->store.tx(()->resources.reserve(route,claim("business",operation),uuid())));
        assertEquals(1L,jdbc.queryForObject("select count(*) from enterprise_ai_request",Long.class));assertEquals(1L,jdbc.queryForObject("select count(*) from enterprise_ai_ledger_entry where event_type='SETTLE'",Long.class));
    }
    @Test void missingDependencySourceReturnsUnavailableAndNeverAnEmptyCensus() {
        Resource route=physical("m-100-r-1",Kind.ROUTE);runtime();var query=new GatewayDependencySnapshotService(store);var before=query.resource(route);
        jdbc.execute("alter view enterprise_ai_gateway_resource_requirement rename to injected_unavailable_resource_requirement");
        try {var failure=assertThrows(EnterpriseException.class,()->query.resource(route));assertEquals("GATEWAY_DEPENDENCY_SNAPSHOT_UNAVAILABLE",failure.code());assertEquals(503,failure.status());assertFalse(failure.getMessage().contains("injected_unavailable"));}
        finally {jdbc.execute("alter view injected_unavailable_resource_requirement rename to enterprise_ai_gateway_resource_requirement");}
        var after=query.resource(route);assertEquals(before.referenceVersion(),after.referenceVersion());assertEquals(before.references(),after.references());
    }
    @Test void exactIncarnationAndUnresolvableOriginalOwnerAreRequiredForACensus() {
        Resource route=physical("m-100-r-1",Kind.ROUTE);var query=new GatewayDependencySnapshotService(store);
        assertCode("GATEWAY_DEPENDENCY_SNAPSHOT_UNAVAILABLE",()->query.resource(new Resource(route.environmentId(),route.resourceId(),uuid())));
        String absent="generation:"+uuid()+":1";store.tx(()->{resources.add(route,new Owner(OwnerType.GENERATION,absent,null),ReferenceState.LIVE);return null;});
        assertCode("GATEWAY_DEPENDENCY_SNAPSHOT_UNAVAILABLE",()->query.resource(route));assertEquals(absent,resources.references(route).getFirst().ownerId());
    }
    @Test void dependencyCensusWaitsForTheOwnerTransactionAndDoesNotMixBeforeAndAfterFacts() throws Exception {
        Resource route=physical("m-100-r-1",Kind.ROUTE);String binding=runtime();var accounting=accounting();var receipt=accounting.recordReservation(request(binding));
        dispatch(receipt,"DISPATCHED");
        var entered=new java.util.concurrent.CountDownLatch(1);var release=new java.util.concurrent.CountDownLatch(1);var queryStarted=new java.util.concurrent.CountDownLatch(1);
        try(var workers=java.util.concurrent.Executors.newFixedThreadPool(2)) {
            var writer=workers.submit(()->store.tx(()->{accounting.markUnknown(receipt.attemptId(),uuid(),"fixture:concurrent");entered.countDown();try{if(!release.await(10,java.util.concurrent.TimeUnit.SECONDS))throw new IllegalStateException("fixture writer timed out");}catch(InterruptedException failure){Thread.currentThread().interrupt();throw new IllegalStateException(failure);}return null;}));
            try {
                assertTrue(entered.await(5,java.util.concurrent.TimeUnit.SECONDS));
                var reader=workers.submit(()->{queryStarted.countDown();return new GatewayDependencySnapshotService(store).resource(route);});assertTrue(queryStarted.await(5,java.util.concurrent.TimeUnit.SECONDS));
                assertThrows(java.util.concurrent.TimeoutException.class,()->reader.get(250,java.util.concurrent.TimeUnit.MILLISECONDS));release.countDown();writer.get(5,java.util.concurrent.TimeUnit.SECONDS);
                var snapshot=reader.get(5,java.util.concurrent.TimeUnit.SECONDS);assertEquals("UNKNOWN",snapshot.attempts().getFirst().dispatchState());assertEquals("UNKNOWN",snapshot.attempts().getFirst().accountingState());
                assertEquals(2,snapshot.references().stream().filter(r->r.state()==ReferenceState.UNKNOWN).count());assertEquals(1,snapshot.references().stream().filter(r->r.type()==OwnerType.GENERATION && r.state()==ReferenceState.LIVE).count());
            }finally {release.countDown();}
        }
    }
    private Resource physical(String id,Kind kind) {return store.tx(()->{
        Resource resource=new Resource("business",id,uuid());resources.register(resource,kind,List.of(new SecretBinding(20,1)));packages.bind(resource,new Mapping(100,1));return resource;});}
    private String runtime() {return store.tx(()->{String binding=runtimeRows();new GatewayResourceDependencyService(store,resources).reconcileBinding(binding);return binding;});}
    private String runtimeRows() {
        if(jdbc.queryForList("select 1 from enterprise_ai_price_revision where model_id=100 and revision=1").isEmpty())jdbc.update("insert into enterprise_ai_price_revision(id,model_id,revision,model_revision,currency,effective_at,snapshot) values(100,100,1,1,'CNY',now(),'{}')");
        String task=uuid(),binding=uuid();jdbc.update("insert into enterprise_ai_task(id,instance_id,subject_type,subject_id,created_session_ref,created_instance_id) values(?::uuid,1,'USER','1',?::uuid,?::uuid)",task,uuid(),uuid());
        jdbc.update("insert into enterprise_ai_generation(task_id,generation,session_ref,execution_instance_id,model_id,model_revision,policy_epoch,state) values(?::uuid,1,?::uuid,?::uuid,100,1,1,'READY')",task,uuid(),uuid());
        jdbc.update("insert into enterprise_ai_binding(id,task_id,generation,model_id,model_revision,purpose,state) values(?::uuid,?::uuid,1,100,1,'BUSINESS','ACTIVE')",binding,task);return binding;
    }
    private GatewayAccountingService accounting() {var accounting=new GatewayAccountingService(store,json,"CNY","Asia/Shanghai");
        store.tx(()->{new GatewayServiceIdentity(store).register(new GatewayServiceIdentity.Registration("gateway-service","gateway","b".repeat(64)));return null;});
        accounting.configureCapacity(new GatewayAccountingService.Capacity(10000,1000,2000,60,30));accounting.configureAccount(new GatewayAccountingService.Scope(GatewayAccountingService.ScopeType.ENTERPRISE,"1"),YearMonth.now(ZoneId.of("Asia/Shanghai")).toString(),"10",0);return accounting;}
    private GatewayAccountingService.RecordedRequest lastRequest;
    private GatewayAccountingService.RecordedRequest request(String binding) {byte[] body="{\"input\":\"fixture\"}".getBytes(StandardCharsets.UTF_8);
        lastRequest=new GatewayAccountingService.RecordedRequest("gateway",uuid(),binding,1,"0.5",Instant.now(),body,GatewayAccountingService.hash(body),100,1,Map.of(),List.of(new GatewayAccountingService.Scope(GatewayAccountingService.ScopeType.ENTERPRISE,"1"),new GatewayAccountingService.Scope(GatewayAccountingService.ScopeType.USER,"1")));return lastRequest;}
    private GatewayAccountingService.RecordedRequest originalRequest(GatewayAccountingService.Receipt receipt) {assertEquals(lastRequest.exchangeId(),jdbc.queryForObject("select exchange_id::text from enterprise_ai_request where id=?::uuid",String.class,receipt.requestId()));return lastRequest;}
    private void closeGeneration(String binding) {store.tx(()->{var row=jdbc.queryForMap("select task_id,generation from enterprise_ai_binding where id=?::uuid",binding);
        jdbc.update("update enterprise_ai_generation set state='CLOSED' where task_id=?::uuid and generation=?",row.get("task_id").toString(),row.get("generation"));new GatewayResourceDependencyService(store,resources).reconcileBinding(binding);return null;});}
    private void dispatch(GatewayAccountingService.Receipt receipt,String state) {store.tx(()->{jdbc.update("update enterprise_ai_attempt set dispatch_state=?,version=version+1 where id=?::uuid",state,receipt.attemptId());new GatewayResourceDependencyService(store,resources).reconcileRequest(receipt.requestId());return null;});}
    private static String uuid(){return UUID.randomUUID().toString();}
    private void revision(long model,long revision) {
        var snapshot=new RevisionView(String.valueOf(model),String.valueOf(revision),"20","1","1","deepseek-flash","deepseek-flash",List.of("TEXT"),8192L,128L,
            List.of("STREAMING","TOOLS","MULTI_TURN"),(revision==1?"a":"b").repeat(64),List.of(),null);
        jdbc.update("insert into enterprise_ai_model_revision(model_id,revision,provider_id,provider_config_version,credential_version,config_digest,snapshot) values (?,?,20,1,1,?,?::jsonb)",model,revision,snapshot.configDigest(),json.write(snapshot));
    }
    private void active(long model,long revision) {store.tx(()-> {
        jdbc.update("insert into enterprise_ai_price_revision(id,model_id,revision,model_revision,currency,effective_at,snapshot) values (?,?,1,?,'CNY',now(),'{}'::jsonb)",model,model,revision);
        jdbc.update("update enterprise_ai_model set active_revision=?,active_price_revision=1,active_release_id=?::uuid where id=?",revision,UUID.randomUUID().toString(),model);return null;});}
    private String operation() {
        String operation=UUID.randomUUID().toString(),command=UUID.randomUUID().toString(),session=UUID.randomUUID().toString();
        store.tx(()-> {jdbc.update("insert into enterprise_command(command_id,actor_id,command_type,target,request_hash,result,command_hash_key_id,hash_algorithm,canonical_version) values (?,1,'AI_FIXTURE','100',repeat('a',64),'{}'::jsonb,'outer','HMAC_SHA256','COMMAND_JSON_V1')",command);
            jdbc.update("insert into enterprise_ai_origin_session(ref,token_fingerprint,actor_id,auth_version,expires_at,last_activity) values (?::uuid,?,1,1,now()+interval '1 hour',now())",session,UUID.randomUUID().toString().replace("-","")+"a".repeat(32));
            jdbc.update("insert into enterprise_ai_operation(id,origin_command_id,actor_id,actor_login,actor_auth_version,origin_session_ref,kind,target_type,target_id,phase,intent) values (?::uuid,?,1,'fixture.admin',1,?::uuid,'RESOURCE_CLEANUP','MODEL',100,'CLEANUP','{}'::jsonb)",operation,command,session);return null;});return operation;
    }
    private void queue(String operation,String environment,Mapping mapping) {store.tx(()-> {packages.queue(operation,environment,mapping);return null;});}
    private Lease claim(String environment,String operation) {return store.tx(()->leases.claim(environment,operation,"worker",UUID.randomUUID().toString()).orElseThrow());}
    private Release prepare(Lease lease) {return store.tx(()->packages.prepare(lease,UUID.randomUUID().toString()));}
    private static Set<String> routeIds(Release release) {return new HashSet<>(release.manifest().routes().stream().map(DeploymentManifest.Route::routeId).toList());}
    private static String key(int value) {byte[] bytes=new byte[32];Arrays.fill(bytes,(byte)value);return Base64.getEncoder().encodeToString(bytes);}
    private static void assertCode(String code,org.junit.jupiter.api.function.Executable action) {assertEquals(code,assertThrows(EnterpriseException.class,action).code());}
    private static void assertQueuedConstraint(org.junit.jupiter.api.function.Executable action) {
        var failure=assertThrows(org.springframework.transaction.TransactionSystemException.class,action);
        var database=assertInstanceOf(java.sql.SQLException.class,failure.getCause());
        assertEquals("P0001",database.getSQLState());assertTrue(database.getMessage().contains("queued package requires exact physical resource ownership"));
    }
}
